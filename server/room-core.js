// 联机房间的纯逻辑：不碰网络与存储，便于在 Node 里直接测试。
// Durable Object（server/worker.js）负责连接、持久化和广播。
import "../shared/heroes.js";
import "../shared/bp-rules.js";

const R=globalThis.KPL_BP_RULES;

export const ROOM_TTL_MS=24*60*60*1000;
export function allowRoomCreate(hits,now,limit=10,windowMs=60*1000){
  const recent=(Array.isArray(hits)?hits:[]).filter(t=>Number.isFinite(t)&&now-t<windowMs);
  if(recent.length>=limit) return {ok:false,hits:recent};
  recent.push(now);
  return {ok:true,hits:recent};
}
export const TURN_SECONDS_OPTIONS=[0,30,45,60];
export const MAX_UNDO=40;
const CODE_ALPHABET="ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const SEATS=["A","B"];

export function generateRoomCode(random=Math.random){
  let code="";
  for(let i=0;i<6;i++) code+=CODE_ALPHABET[Math.floor(random()*CODE_ALPHABET.length)];
  return code;
}
export function isRoomCode(code){ return typeof code==="string"&&/^[A-HJ-NP-Z2-9]{6}$/.test(code); }

export function createRoom({code,now,turnSeconds=0,firstSide="blue"}){
  const seconds=TURN_SECONDS_OPTIONS.includes(Number(turnSeconds))?Number(turnSeconds):0;
  const state=R.createFreshState();
  if(firstSide==="red") state.games[0].sides={blue:"B",red:"A"};
  return {
    code,createdAt:now,updatedAt:now,version:0,
    settings:{turnSeconds:seconds,firstSide:firstSide==="red"?"red":"blue"},
    seats:{A:null,B:null},
    state,
    undo:[],
    pendingUndo:null,
    deadline:null,
    recentActions:[]
  };
}
export function migrateRoom(room){
  if(!room||typeof room!=="object") return room;
  if(room.seats&&(Object.prototype.hasOwnProperty.call(room.seats,"blue")||Object.prototype.hasOwnProperty.call(room.seats,"red"))&&!room.seats.A){
    room.seats={A:room.seats.blue||null,B:room.seats.red||null};
  }
  if(!room.seats) room.seats={A:null,B:null};
  room.state=R.normalizeState(room.state||{});
  return room;
}

function cleanName(name,fallback){
  const text=String(name??"").replace(/[\u0000-\u001f\u007f]/g,"").trim().slice(0,18);
  return text||fallback;
}
function bothSeated(room){ return Boolean(room.seats.A&&room.seats.B); }
function seatOf(room,clientId){ return SEATS.find(seat=>room.seats[seat]?.clientId===clientId)||null; }
function teamName(seat){ return seat==="A"?"A 队":"B 队"; }
function colorOf(room,seat){
  const sides=R.currentGame(room.state)?.sides;
  if(sides?.blue===seat) return "blue";
  if(sides?.red===seat) return "red";
  return null;
}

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
  if(!room.state.teams?.A||!room.state.teams?.B) room.state.teams={A:{name:"A队"},B:{name:"B队"}};
  room.state.teams.A.name=room.seats.A?.name||"A队";
  room.state.teams.B.name=room.seats.B?.name||"B队";
}
function acceptState(room,next,now,opts={}){
  const verdict=R.validateState(next);
  if(!verdict.ok) return err("invalid-state",verdict.errors[0]?.message||"状态不合法。");
  rememberAction(room,opts.actionId);
  return commit(room,next,now,opts);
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
 * conn: {clientId, seat}，seat 为 A/B/spectator/null（尚未加入）。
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
    const color=colorOf(room,seat);
    const result=R.applyHero(room.state,String(msg.hero||""),color);
    if(!result.ok) return err(result.code,result.message);
    const verb=result.step.type==="ban"?"禁用":"选择";
    return acceptState(room,result.state,now,{actionId:msg.actionId,event:`${room.seats[seat].name} ${verb} ${result.hero}`});
  }

  if(msg.type==="lane"){
    const color=String(msg.team||"");
    if(colorOf(room,seat)!==color) return err("not-your-team","只能为本队分配位置。");
    const lane=msg.lane===null?null:String(msg.lane);
    const result=R.setLane(room.state,color,Number(msg.pickIndex),lane);
    if(!result.ok) return err(result.code,result.message);
    return acceptState(room,result.state,now,{actionId:msg.actionId,undoable:false});
  }

  if(msg.type==="set-winner"){
    if(Number(msg.version)!==room.version) return err("stale","对局已更新，请以最新状态为准。");
    const index=Number(msg.gameIndex);
    if(!Number.isInteger(index)||index<0||index>=room.state.games.length) return err("bad-game","对局序号无效。");
    if(msg.winner!=="A"&&msg.winner!=="B") return err("bad-winner","胜负只能是 A 或 B。");
    if(!room.state.games[index].complete) return err("game-not-complete","本局 BP 还没完成。");
    const next=JSON.parse(JSON.stringify(room.state));
    next.games[index].winner=msg.winner;
    return acceptState(room,next,now,{actionId:msg.actionId,undoable:false,event:`${room.seats[seat].name} 记录第 ${index+1} 局 ${msg.winner} 胜`});
  }

  if(msg.type==="choose-side"){
    if(Number(msg.version)!==room.version) return err("stale","对局已更新，请以最新状态为准。");
    const game=R.currentGame(room.state);
    if(!game.complete) return err("game-not-complete","本局 BP 还没完成。");
    if(game.winner!=="A"&&game.winner!=="B") return err("winner-missing","请先录入本局胜负。");
    const loser=game.winner==="A"?"B":"A";
    if(seat!==loser) return err("not-loser","只有上一局败方能选择下一局的边。");
    const side=msg.side==="red"?"red":msg.side==="blue"?"blue":null;
    if(!side) return err("bad-side","边只能是蓝或红。");
    if(room.state.gameIndex>=6) return err("series-complete","已经是 BO7 最后一局。");
    const block=R.seriesEntryBlock(room.state,room.state.gameIndex+1);
    if(block) return err(block.code,block.message);
    const next=JSON.parse(JSON.stringify(room.state));
    const other=side==="blue"?"red":"blue";
    next.games[room.state.gameIndex+1].sides={[side]:loser,[other]:loser==="A"?"B":"A"};
    next.games[room.state.gameIndex+1].sideChosen=true;
    return acceptState(room,next,now,{actionId:msg.actionId,undoable:false,event:`${room.seats[seat].name} 选择下一局执${side==="blue"?"蓝":"红"}`});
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
    const previous=room.undo[room.undo.length-1];
    const verdict=R.validateState(previous);
    if(!verdict.ok) return err("invalid-state",verdict.errors[0]?.message||"状态不合法。");
    room.undo.pop();
    room.state=previous;
    syncTeamNames(room);
    touch(room,now);
    refreshDeadline(room,now);
    return {changed:true,event:"已撤销上一步"};
  }

  if(msg.type==="next-game"){
    if(Number(msg.version)!==room.version) return err("stale","对局已更新，请以最新状态为准。");
    if(room.state.gameIndex>=6) return err("series-complete","已经是 BO7 最后一局。");
    if(!R.currentGame(room.state).complete) return err("game-not-complete","本局 BP 还没完成。");
    if(R.currentGame(room.state).winner!=="A"&&R.currentGame(room.state).winner!=="B") return err("winner-missing","请先录入本局胜负。");
    const result=R.nextGame(room.state);
    if(!result.ok) return err(result.code,result.message);
    return acceptState(room,result.state,now,{actionId:msg.actionId,clearUndo:true,event:`进入第 ${result.state.gameIndex+1} 局`});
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
  const seat=room.state.games[room.state.gameIndex].sides[step.team];
  const name=room.seats[seat]?.name||teamName(seat);
  const event=result.hero?`${name} 超时，系统随机选择 ${result.hero}`:`${name} 超时，空 Ban`;
  return acceptState(room,result.state,now,{event});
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
    seats:{A:seat("A"),B:seat("B")},
    spectators:presence.spectators||0,
    state:room.state,
    canUndo:room.undo.length>0,
    pendingUndo:room.pendingUndo?{by:room.pendingUndo.by}:null,
    deadline:room.deadline,
    serverNow:now
  };
}
