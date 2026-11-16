// 联机房间的纯逻辑：不碰网络与存储，便于在 Node 里直接测试。
// Durable Object（server/worker.js）负责连接、持久化和广播。
import "../shared/heroes.js";
import "../shared/bp-rules.js";

const R=globalThis.KPL_BP_RULES;

export const ROOM_TTL_MS=24*60*60*1000;
export const TURN_SECONDS_OPTIONS=[0,30,45,60];
export const MAX_UNDO=40;
const CODE_ALPHABET="ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const SEATS=["blue","red"];

export function generateRoomCode(random=Math.random){
  let code="";
  for(let i=0;i<6;i++) code+=CODE_ALPHABET[Math.floor(random()*CODE_ALPHABET.length)];
  return code;
}
export function isRoomCode(code){ return typeof code==="string"&&/^[A-HJ-NP-Z2-9]{6}$/.test(code); }

export function createRoom({code,now,turnSeconds=0}){
  const seconds=TURN_SECONDS_OPTIONS.includes(Number(turnSeconds))?Number(turnSeconds):0;
  return {
    code,createdAt:now,updatedAt:now,version:0,
    settings:{turnSeconds:seconds},
    seats:{blue:null,red:null},
    state:R.createFreshState(),
    undo:[],
    pendingUndo:null,
    deadline:null,
    recentActions:[]
  };
}

function cleanName(name,fallback){
  const text=String(name??"").replace(/[\u0000-\u001f\u007f]/g,"").trim().slice(0,18);
  return text||fallback;
}
function bothSeated(room){ return Boolean(room.seats.blue&&room.seats.red); }
function seatOf(room,clientId){ return SEATS.find(seat=>room.seats[seat]?.clientId===clientId)||null; }
function teamName(seat){ return seat==="blue"?"蓝方":"红方"; }

function refreshDeadline(room,now){
  const step=R.currentStep(room.state);
  room.deadline=room.settings.turnSeconds>0&&bothSeated(room)&&step&&!room.pendingUndo
    ?now+room.settings.turnSeconds*1000
    :null;
}
function touch(room,now){
  room.version++;
  room.updatedAt=now;
}
function rememberAction(room,actionId){
  if(!actionId) return;
  room.recentActions.push(String(actionId).slice(0,64));
  if(room.recentActions.length>64) room.recentActions.shift();
}
function syncTeamNames(room){
  if(!room.state.teams?.A||!room.state.teams?.B) room.state.teams={A:{name:"蓝方"},B:{name:"红方"}};
  // B1 起状态按队伍 A/B 记名。席位仍是蓝/红，G1 默认 A 执蓝、B 执红；B2 再按 sides 换算。
  room.state.teams.A.name=room.seats.blue?.name||"蓝方";
  room.state.teams.B.name=room.seats.red?.name||"红方";
}
function err(code,message,extra={}){ return {error:{code,message,...extra}}; }

// 把一次成功的状态变化写回房间。
function commit(room,next,now,{undoable=true,event=null,clearUndo=false}={}){
  if(clearUndo) room.undo=[];
  else if(undoable){
    room.undo.push(room.state);
    if(room.undo.length>MAX_UNDO) room.undo.shift();
  }
  room.state=next;
  room.pendingUndo=null;
  touch(room,now);
  refreshDeadline(room,now);
  return {changed:true,event};
}

/**
 * 处理一条客户端消息。
 * conn: {clientId, seat}，seat 为 blue/red/spectator/null（尚未加入）。
 * 返回 {changed, event?, error?, seat?}；changed 为 true 时调用方需要持久化并广播。
 */
export function handleMessage(room,conn,msg,now){
  if(!msg||typeof msg!=="object"||typeof msg.type!=="string") return err("bad-message","消息格式不正确。");

  if(msg.type==="join"){
    const clientId=String(msg.clientId||"");
    if(!/^[A-Za-z0-9_-]{8,64}$/.test(clientId)) return err("bad-client","客户端标识无效。");
    const held=seatOf(room,clientId);
    if(held){
      const name=cleanName(msg.name,room.seats[held].name);
      const renamed=name!==room.seats[held].name;
      room.seats[held].name=name;
      if(renamed){syncTeamNames(room);touch(room,now);}
      return {changed:renamed,seat:held,clientId};
    }
    let seat=msg.seat;
    if(seat==="auto") seat=SEATS.find(s=>!room.seats[s])||"spectator";
    if(seat==="spectator") return {changed:false,seat:"spectator",clientId};
    if(!SEATS.includes(seat)) return err("bad-seat","席位无效。");
    if(room.seats[seat]) return err("seat-taken",`${teamName(seat)}已有玩家。`);
    room.seats[seat]={clientId,name:cleanName(msg.name,teamName(seat))};
    syncTeamNames(room);
    touch(room,now);
    refreshDeadline(room,now);
    return {changed:true,seat,clientId,event:`${room.seats[seat].name} 加入${teamName(seat)}`};
  }

  if(msg.type==="ping") return {changed:false};

  const seat=conn?.seat;
  if(!SEATS.includes(seat)||room.seats[seat]?.clientId!==conn.clientId) return err("not-player","观战者不能操作。");

  if(msg.type==="rename"){
    const name=cleanName(msg.name,room.seats[seat].name);
    if(name===room.seats[seat].name) return {changed:false};
    room.seats[seat].name=name;
    syncTeamNames(room);
    touch(room,now);
    return {changed:true};
  }

  if(!bothSeated(room)) return err("waiting-opponent","等待对手加入后才能开始。");

  if(msg.actionId&&room.recentActions.includes(String(msg.actionId))) return {changed:false,duplicate:true};

  if(msg.type==="act"){
    if(room.pendingUndo) return err("undo-pending","正在等待撤销申请的回复。");
    if(Number(msg.version)!==room.version) return err("stale","对局已更新，请以最新状态为准。");
    const result=R.applyHero(room.state,String(msg.hero||""),seat);
    if(!result.ok) return err(result.code,result.message);
    rememberAction(room,msg.actionId);
    const verb=result.step.type==="ban"?"禁用":"选择";
    return commit(room,result.state,now,{event:`${room.seats[seat].name} ${verb} ${result.hero}`});
  }

  if(msg.type==="lane"){
    if(msg.team!==seat) return err("not-your-team","只能为本队分配位置。");
    const lane=msg.lane===null?null:String(msg.lane);
    const result=R.setLane(room.state,seat,Number(msg.pickIndex),lane);
    if(!result.ok) return err(result.code,result.message);
    rememberAction(room,msg.actionId);
    return commit(room,result.state,now,{undoable:false});
  }

  if(msg.type==="undo-request"){
    if(!room.undo.length) return err("nothing-to-undo","没有可以撤销的操作。");
    if(room.pendingUndo) return err("undo-pending","已有撤销申请在等待回复。");
    room.pendingUndo={by:seat,at:now};
    touch(room,now);
    refreshDeadline(room,now);
    return {changed:true,event:`${room.seats[seat].name} 申请撤销上一步`};
  }

  if(msg.type==="undo-respond"){
    const pending=room.pendingUndo;
    if(!pending) return err("no-undo-request","没有待回复的撤销申请。");
    if(pending.by===seat){
      if(msg.accept) return err("self-approve","不能自己同意自己的撤销申请。");
      room.pendingUndo=null;
      touch(room,now);
      refreshDeadline(room,now);
      return {changed:true,event:`${room.seats[seat].name} 取消了撤销申请`};
    }
    room.pendingUndo=null;
    if(!msg.accept){
      touch(room,now);
      refreshDeadline(room,now);
      return {changed:true,event:`${room.seats[seat].name} 拒绝了撤销`};
    }
    const previous=room.undo.pop();
    room.state=previous;
    syncTeamNames(room);
    touch(room,now);
    refreshDeadline(room,now);
    return {changed:true,event:"已撤销上一步"};
  }

  if(msg.type==="next-game"){
    if(Number(msg.version)!==room.version) return err("stale","对局已更新，请以最新状态为准。");
    const result=R.nextGame(room.state);
    if(!result.ok) return err(result.code,result.message);
    rememberAction(room,msg.actionId);
    return commit(room,result.state,now,{clearUndo:true,event:`进入第 ${result.state.gameIndex+1} 局`});
  }

  return err("unknown-type","未知操作。");
}

// 计时到期：由 Durable Object 的 alarm 调用。
export function handleDeadline(room,now,random=Math.random){
  if(!room.deadline||now<room.deadline) return {changed:false};
  const step=R.currentStep(room.state);
  if(!step){room.deadline=null;return {changed:false};}
  const result=R.applyTimeout(room.state,random);
  if(!result.ok){room.deadline=null;return {changed:false};}
  const event=result.hero?`${room.seats[step.team]?.name||teamName(step.team)} 超时，系统随机选择 ${result.hero}`:`${room.seats[step.team]?.name||teamName(step.team)} 超时，空 Ban`;
  return commit(room,result.state,now,{event});
}

export function isExpired(room,now){ return now-room.updatedAt>ROOM_TTL_MS; }
export function nextAlarmAt(room){
  const expiry=room.updatedAt+ROOM_TTL_MS+1000;
  return room.deadline?Math.min(room.deadline,expiry):expiry;
}

// 发给浏览器的公开视图：不含任何 clientId。
export function publicView(room,now,presence={}){
  const seat=s=>room.seats[s]?{name:room.seats[s].name,online:Boolean(presence[s])}:null;
  return {
    code:room.code,
    version:room.version,
    settings:room.settings,
    seats:{blue:seat("blue"),red:seat("red")},
    spectators:presence.spectators||0,
    state:room.state,
    canUndo:room.undo.length>0,
    pendingUndo:room.pendingUndo?{by:room.pendingUndo.by}:null,
    deadline:room.deadline,
    serverNow:now
  };
}
