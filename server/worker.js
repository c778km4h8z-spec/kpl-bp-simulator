// Cloudflare Worker：静态页面 + 联机房间（每个房间一个 Durable Object）。
import {DurableObject} from "cloudflare:workers";
import {
  createRoom,generateRoomCode,isRoomCode,handleMessage,handleDeadline,
  isExpired,nextAlarmAt,publicView,migrateRoom,allowRoomCreate,TURN_SECONDS_OPTIONS
} from "./room-core.js";
import {
  allowAiReview,parseReviewRequestBody,publicErrorMessage,reviewWithDeepSeek
} from "./ai-review.js";

const MAX_MESSAGE_BYTES=2048;
const MAX_CONNECTIONS=64;

function json(data,status=200){
  return new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
}

export default {
  async fetch(request,env){
    const url=new URL(request.url);
    if(url.pathname==="/api/rooms"&&request.method==="POST"){
      const body=await request.json().catch(()=>({}));
      const turnSeconds=TURN_SECONDS_OPTIONS.includes(Number(body.turnSeconds))?Number(body.turnSeconds):0;
      const firstSide=body.firstSide==="red"?"red":"blue";
      const ip=request.headers.get("CF-Connecting-IP")||"local";
      const limiter=env.ROOMS.get(env.ROOMS.idFromName("create-rate-limit"));
      const gate=await limiter.fetch("https://room/rate-limit",{method:"POST",headers:{"CF-Connecting-IP":ip}});
      if(gate.status===429){
        const denied=await gate.json().catch(()=>({}));
        return json({error:denied.error||"创建房间过于频繁，请稍后再试。"},429);
      }
      for(let attempt=0;attempt<5;attempt++){
        const code=generateRoomCode(()=>crypto.getRandomValues(new Uint32Array(1))[0]/2**32);
        const stub=env.ROOMS.get(env.ROOMS.idFromName(code));
        const res=await stub.fetch("https://room/init",{method:"POST",body:JSON.stringify({code,turnSeconds,firstSide})});
        if(res.status===201) return json({code},201);
      }
      return json({error:"无法分配房间号，请重试。"},503);
    }
    if(url.pathname==="/api/ai-review"&&request.method==="POST"){
      const ip=request.headers.get("CF-Connecting-IP")||"local";
      const limiter=env.ROOMS.get(env.ROOMS.idFromName("ai-review-rate-limit"));
      const gate=await limiter.fetch("https://room/ai-rate-limit",{method:"POST",headers:{"CF-Connecting-IP":ip}});
      const gateBody=await gate.json().catch(()=>({}));
      if(gate.status===429){
        return json({error:gateBody.error||"今日 AI 评审次数已用完（每个网络地址每天 20 次）。",remaining:0},429);
      }
      const raw=await request.text();
      const parsed=parseReviewRequestBody(raw);
      if(parsed.error) return json({error:parsed.error},parsed.status||400);
      try{
        const result=await reviewWithDeepSeek({apiKey:env.DEEPSEEK_API_KEY,messages:parsed.messages});
        return json({...result,remaining:gateBody.remaining??null});
      }catch(error){
        const status=error.status||502;
        return json({error:publicErrorMessage(error),remaining:gateBody.remaining??null},status);
      }
    }
    const match=url.pathname.match(/^\/api\/rooms\/([^/]+)\/(ws|info)$/);
    if(match){
      const code=match[1].toUpperCase();
      if(!isRoomCode(code)) return json({error:"房间号格式不正确。"},400);
      const stub=env.ROOMS.get(env.ROOMS.idFromName(code));
      return stub.fetch(new Request(`https://room/${match[2]}`,request));
    }
    if(url.pathname.startsWith("/api/")) return json({error:"not found"},404);
    return env.ASSETS.fetch(request);
  }
};

export class BpRoom extends DurableObject {
  constructor(ctx,env){
    super(ctx,env);
    this.room=null;
    ctx.blockConcurrencyWhile(async()=>{
      const stored=await ctx.storage.get("room");
      if(!stored){ this.room=null; return; }
      const raw=JSON.stringify(stored);
      this.room=migrateRoom(stored);
      if(JSON.stringify(this.room)!==raw) await ctx.storage.put("room",this.room);
    });
  }

  async fetch(request){
    const url=new URL(request.url);
    const now=Date.now();
    if(url.pathname==="/rate-limit"){
      const ip=request.headers.get("CF-Connecting-IP")||"unknown";
      const stored=(await this.ctx.storage.get("createHits"))||{};
      const verdict=allowRoomCreate(stored[ip]||[],now);
      stored[ip]=verdict.hits;
      await this.ctx.storage.put("createHits",stored);
      return json({ok:verdict.ok,error:verdict.ok?null:"创建房间过于频繁，请稍后再试。"},verdict.ok?200:429);
    }
    if(url.pathname==="/ai-rate-limit"){
      const ip=request.headers.get("CF-Connecting-IP")||"unknown";
      const stored=(await this.ctx.storage.get("aiHits"))||{};
      const verdict=allowAiReview(stored[ip]||[],now);
      stored[ip]=verdict.hits;
      await this.ctx.storage.put("aiHits",stored);
      return json({ok:verdict.ok,remaining:verdict.remaining,error:verdict.ok?null:"今日 AI 评审次数已用完（每个网络地址每天 20 次）。"},verdict.ok?200:429);
    }
    if(url.pathname==="/init"){
      if(this.room&&!isExpired(this.room,now)) return json({error:"exists"},409);
      const {code,turnSeconds,firstSide}=await request.json();
      this.room=createRoom({code,now,turnSeconds,firstSide});
      await this.persist();
      return json({code},201);
    }
    if(!this.room||isExpired(this.room,now)) return json({error:"房间不存在或已过期。"},404);
    if(url.pathname==="/info") return json(publicView(this.room,now,this.presence()));
    if(url.pathname==="/ws"){
      if(request.headers.get("Upgrade")!=="websocket") return json({error:"需要 WebSocket"},426);
      if(this.ctx.getWebSockets().length>=MAX_CONNECTIONS) return json({error:"房间连接数已满。"},429);
      const pair=new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1]);
      pair[1].serializeAttachment({clientId:null,seat:null});
      return new Response(null,{status:101,webSocket:pair[0]});
    }
    return json({error:"not found"},404);
  }

  presence(){
    const result={A:false,B:false,spectators:0};
    for(const ws of this.ctx.getWebSockets()){
      const att=ws.deserializeAttachment()||{};
      if(att.seat==="A"||att.seat==="B") result[att.seat]=true;
      else if(att.seat==="spectator") result.spectators++;
    }
    return result;
  }

  async persist(){
    await this.ctx.storage.put("room",this.room);
    await this.ctx.storage.setAlarm(nextAlarmAt(this.room));
  }

  send(ws,payload){
    try{ ws.send(JSON.stringify(payload)); }catch{}
  }

  broadcast(event){
    const view=publicView(this.room,Date.now(),this.presence());
    for(const ws of this.ctx.getWebSockets()){
      const att=ws.deserializeAttachment()||{};
      if(att.seat) this.send(ws,{type:"state",room:view,event:event||null});
    }
  }

  async webSocketMessage(ws,data){
    if(typeof data!=="string"||data.length>MAX_MESSAGE_BYTES) return this.send(ws,{type:"error",code:"too-large",message:"消息过大。"});
    let msg;
    try{ msg=JSON.parse(data); }catch{ return this.send(ws,{type:"error",code:"bad-json",message:"消息格式不正确。"}); }
    const now=Date.now();
    if(!this.room||isExpired(this.room,now)){ this.send(ws,{type:"error",code:"room-gone",message:"房间不存在或已过期。"}); return ws.close(4404,"room gone"); }
    const att=ws.deserializeAttachment()||{};
    if(msg.type!=="join"&&!att.seat) return this.send(ws,{type:"error",code:"not-joined",message:"请先加入房间。"});
    const result=handleMessage(this.room,att,msg,now);
    if(result.error) return this.send(ws,{type:"error",...result.error,actionId:msg.actionId||null,room:publicView(this.room,now,this.presence())});
    if(msg.type==="join"){
      // 同一客户端在别处的旧连接让位给新连接，避免两个标签页同时操作同一席位。
      for(const other of this.ctx.getWebSockets()){
        if(other===ws) continue;
        const o=other.deserializeAttachment()||{};
        if(o.clientId===result.clientId&&o.seat!=="spectator"&&result.seat!=="spectator"){
          other.serializeAttachment({clientId:null,seat:null});
          this.send(other,{type:"error",code:"replaced",message:"你在另一个页面重新进入了房间。"});
          try{ other.close(4001,"replaced"); }catch{}
        }
      }
      ws.serializeAttachment({clientId:result.clientId,seat:result.seat});
      this.send(ws,{type:"welcome",seat:result.seat});
    }
    if(result.changed) await this.persist();
    if(msg.type==="ping") return this.send(ws,{type:"pong",serverNow:now});
    if(result.duplicate) return this.send(ws,{type:"state",room:publicView(this.room,now,this.presence()),event:null});
    // join 即使没有改变房间，也要广播在线状态变化。
    if(result.changed||msg.type==="join") this.broadcast(result.event);
  }

  async webSocketClose(ws){
    ws.serializeAttachment({clientId:null,seat:null});
    if(this.room) this.broadcast(null);
  }

  async webSocketError(ws){ return this.webSocketClose(ws); }

  async alarm(){
    if(!this.room) return;
    const now=Date.now();
    if(isExpired(this.room,now)){
      for(const ws of this.ctx.getWebSockets()) try{ ws.close(4404,"room expired"); }catch{}
      this.room=null;
      await this.ctx.storage.deleteAll();
      return;
    }
    const result=handleDeadline(this.room,now);
    await this.persist();
    if(result.changed) this.broadcast(result.event);
  }
}
