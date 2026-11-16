// 联机房间纯逻辑测试：node --test tests/room.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {createRoom,handleMessage,handleDeadline,publicView,isRoomCode,generateRoomCode,nextAlarmAt,ROOM_TTL_MS} from "../server/room-core.js";

const R=globalThis.KPL_BP_RULES;
const A={clientId:"client-aaaaaaaa"},B={clientId:"client-bbbbbbbb"},C={clientId:"client-cccccccc"};

function seated(turnSeconds=0){
  const room=createRoom({code:"ABC234",now:1000,turnSeconds});
  const a=handleMessage(room,{},{type:"join",clientId:A.clientId,seat:"blue",name:"星辰"},1000);
  const b=handleMessage(room,{},{type:"join",clientId:B.clientId,seat:"auto",name:"夜雨"},1000);
  return {room,blue:{clientId:A.clientId,seat:a.seat},red:{clientId:B.clientId,seat:b.seat}};
}
function legal(room){ return R.heroList().map(h=>h.name).find(n=>!R.heroStatus(room.state,n).disabled); }
function act(room,conn,hero=legal(room),now=2000,extra={}){
  return handleMessage(room,conn,{type:"act",hero,version:room.version,actionId:extra.actionId,...extra},now);
}
function turnConn(ctx){ return R.currentStep(ctx.room.state).team==="blue"?ctx.blue:ctx.red; }

test("房间号格式与生成",()=>{
  assert.ok(isRoomCode(generateRoomCode()));
  assert.ok(!isRoomCode("abc123"));
  assert.ok(!isRoomCode("ABCDE0"));
});

test("加入：自动分配席位、重连保留席位、席位被占拒绝",()=>{
  const ctx=seated();
  assert.equal(ctx.blue.seat,"blue");
  assert.equal(ctx.red.seat,"red");
  assert.equal(ctx.room.state.teams.A.name,"星辰");
  assert.equal(handleMessage(ctx.room,{},{type:"join",clientId:C.clientId,seat:"blue"},1).error.code,"seat-taken");
  assert.equal(handleMessage(ctx.room,{},{type:"join",clientId:C.clientId,seat:"auto"},1).seat,"spectator");
  assert.equal(handleMessage(ctx.room,{},{type:"join",clientId:A.clientId,seat:"red"},1).seat,"blue","重连应回到原席位");
  assert.equal(handleMessage(ctx.room,{},{type:"join",clientId:"x",seat:"red"},1).error.code,"bad-client");
});

test("公开视图不泄露客户端标识",()=>{
  const ctx=seated();
  const text=JSON.stringify(publicView(ctx.room,1,{blue:true}));
  assert.ok(!text.includes(A.clientId)&&!text.includes(B.clientId));
});

test("等待对手：单人不能开始",()=>{
  const room=createRoom({code:"ABC234",now:0});
  const a=handleMessage(room,{},{type:"join",clientId:A.clientId,seat:"blue"},0);
  assert.equal(act(room,{clientId:A.clientId,seat:a.seat}).error.code,"waiting-opponent");
});

test("回合校验：越权、观战、过期版本、冒用席位都被拒绝",()=>{
  const ctx=seated();
  assert.equal(act(ctx.room,ctx.red).error.code,"not-your-turn");
  assert.equal(act(ctx.room,{clientId:C.clientId,seat:"spectator"}).error.code,"not-player");
  assert.equal(act(ctx.room,{clientId:C.clientId,seat:"blue"}).error.code,"not-player");
  assert.equal(handleMessage(ctx.room,ctx.blue,{type:"act",hero:"廉颇",version:ctx.room.version-1},1).error.code,"stale");
  const v=ctx.room.version;
  assert.ok(act(ctx.room,ctx.blue,"廉颇").changed);
  assert.equal(ctx.room.version,v+1);
  assert.equal(ctx.room.state.games[0].blue.bans[0],"廉颇");
});

test("重复提交同一 actionId 只执行一次",()=>{
  const ctx=seated();
  act(ctx.room,ctx.blue,"廉颇",1,{actionId:"a1"});
  const before=JSON.stringify(ctx.room.state);
  const again=handleMessage(ctx.room,ctx.blue,{type:"act",hero:"小乔",version:ctx.room.version,actionId:"a1"},2);
  assert.equal(again.duplicate,true);
  assert.equal(JSON.stringify(ctx.room.state),before);
});

test("同一英雄被两方争抢时只有一次成功",()=>{
  const ctx=seated();
  const v=ctx.room.version;
  assert.ok(act(ctx.room,ctx.blue,"廉颇").changed);
  // 红方用旧版本号提交同一英雄：过期被拒
  assert.equal(handleMessage(ctx.room,ctx.red,{type:"act",hero:"廉颇",version:v},3).error.code,"stale");
  // 红方用新版本号提交：已被禁用
  assert.equal(act(ctx.room,ctx.red,"廉颇").error.code,"hero-unavailable");
});

test("完整 BO7 联机流程与全局 BP 约束",()=>{
  const ctx=seated();
  for(let game=0;game<7;game++){
    let guard=0;
    while(R.currentStep(ctx.room.state)&&guard++<40) assert.ok(act(ctx.room,turnConn(ctx)).changed);
    assert.ok(ctx.room.state.games[game].complete);
    for(const conn of [ctx.blue,ctx.red]){
      R.LANE_KEYS.forEach((lane,i)=>{
        assert.ok(handleMessage(ctx.room,conn,{type:"lane",team:conn.seat,pickIndex:i,lane},1).changed);
      });
    }
    assert.equal(handleMessage(ctx.room,ctx.blue,{type:"lane",team:"red",pickIndex:0,lane:"top"},1).error.code,"not-your-team");
    if(game<6){
      ctx.room.state.games[game].winner=game%2===0?"A":"B";
      assert.ok(handleMessage(ctx.room,ctx.red,{type:"next-game",version:ctx.room.version},1).changed);
    }
  }
  // 普通局同队不重复
  for(const team of ["blue","red"]){
    const used=ctx.room.state.games.slice(0,6).flatMap(g=>g[team].picks.map(p=>p.hero));
    assert.equal(new Set(used).size,used.length);
  }
  assert.equal(handleMessage(ctx.room,ctx.blue,{type:"next-game",version:ctx.room.version},1).error.code,"series-complete");
});

test("未完成对局不能进入下一局",()=>{
  const ctx=seated();
  assert.equal(handleMessage(ctx.room,ctx.blue,{type:"next-game",version:ctx.room.version},1).error.code,"game-not-complete");
});

test("撤销需要对方同意；拒绝、取消、自批都按规则处理",()=>{
  const ctx=seated();
  act(ctx.room,ctx.blue,"廉颇");
  act(ctx.room,ctx.red,"小乔");
  assert.ok(handleMessage(ctx.room,ctx.red,{type:"undo-request"},1).changed);
  assert.equal(act(ctx.room,ctx.blue).error.code,"undo-pending","撤销待定时不能继续 BP");
  assert.equal(handleMessage(ctx.room,ctx.red,{type:"undo-respond",accept:true},1).error.code,"self-approve");
  handleMessage(ctx.room,ctx.blue,{type:"undo-respond",accept:false},1);
  assert.equal(ctx.room.state.games[0].red.bans[0],"小乔","拒绝后不应撤销");
  handleMessage(ctx.room,ctx.red,{type:"undo-request"},1);
  handleMessage(ctx.room,ctx.red,{type:"undo-respond",accept:false},1);
  assert.equal(ctx.room.pendingUndo,null,"申请人可以取消");
  handleMessage(ctx.room,ctx.red,{type:"undo-request"},1);
  handleMessage(ctx.room,ctx.blue,{type:"undo-respond",accept:true},1);
  assert.equal(ctx.room.state.games[0].red.bans[0],null);
  assert.equal(ctx.room.state.games[0].stepIndex,1);
  assert.equal(ctx.room.state.teams.B.name,"夜雨");
});

test("findSeriesConflicts 只报告普通局同队跨局重复",()=>{
  const fresh=R.createFreshState();
  assert.deepEqual(R.findSeriesConflicts(fresh),[]);
  const s=R.createFreshState();
  s.games[0].blue.picks[0].hero="廉颇";
  s.games[2].blue.picks[1].hero="廉颇";
  s.games[4].blue.picks[0].hero="廉颇";
  s.games[2].red.picks[0].hero="廉颇";
  s.games[6].mode="peak";
  s.games[6].blue.picks[0].hero="廉颇";
  s.games[6].red.picks[0].hero="廉颇";
  s.games[1].blue.picks[0].hero="小乔";
  s.games[0].blue.bans[0]="赵云";
  s.games[1].blue.bans[0]="赵云";
  assert.deepEqual(R.findSeriesConflicts(s),[
    {team:"A",hero:"廉颇",games:[0,2]},
    {team:"A",hero:"廉颇",games:[0,4]}
  ]);
  const hole=R.createFreshState();
  hole.games[0].complete=false;
  hole.games[1].complete=true;
  hole.gameIndex=1;
  assert.equal(R.nextGame(hole).code,"previous-game-incomplete");
  assert.equal(R.firstIncompleteBefore(hole,1),0);
});

test("进入下一局后不能撤销回上一局",()=>{
  const ctx=seated();
  let guard=0;
  while(R.currentStep(ctx.room.state)&&guard++<40) act(ctx.room,turnConn(ctx));
  handleMessage(ctx.room,ctx.blue,{type:"next-game",version:ctx.room.version},1);
  assert.equal(handleMessage(ctx.room,ctx.blue,{type:"undo-request"},1).error.code,"nothing-to-undo");
});

test("计时：双方入座后开始，超时 Ban 为空、Pick 随机合法，撤销待定时暂停",()=>{
  const ctx=seated(30);
  assert.equal(ctx.room.deadline,1000+30000);
  assert.equal(handleDeadline(ctx.room,1000+29999).changed,false,"未到期不应触发");
  assert.ok(handleDeadline(ctx.room,1000+30000,()=>0).changed);
  assert.equal(ctx.room.state.games[0].blue.bans[0],null);
  assert.equal(ctx.room.state.games[0].stepIndex,1);
  // 推进到第一次 Pick
  while(R.currentStep(ctx.room.state).type!=="pick") act(ctx.room,turnConn(ctx),undefined,5000);
  const deadline=ctx.room.deadline;
  assert.ok(handleDeadline(ctx.room,deadline,()=>.5).changed);
  const pick=ctx.room.state.games[0].blue.picks[0].hero;
  assert.ok(pick,"超时 Pick 应随机选择英雄");
  handleMessage(ctx.room,ctx.blue,{type:"undo-request"},6000);
  assert.equal(ctx.room.deadline,null,"撤销待定时计时暂停");
  assert.ok(nextAlarmAt(ctx.room)>ctx.room.updatedAt+ROOM_TTL_MS-1);
});

test("队名清理：控制字符去除、长度截断",()=>{
  const room=createRoom({code:"ABC234",now:0});
  handleMessage(room,{},{type:"join",clientId:A.clientId,seat:"blue",name:"\u0000<b>队伍名非常非常非常非常非常非常长长长长</b>"},0);
  assert.ok(room.seats.blue.name.length<=18);
  assert.ok(!room.seats.blue.name.includes("\u0000"));
});

test("shared/heroes.js 与 index.html 的英雄名单同步",async()=>{
  const {extractHeroes,renderHeroesFile}=await import("../scripts/sync-heroes.mjs");
  const {readFile}=await import("node:fs/promises");
  const current=await readFile(new URL("../shared/heroes.js",import.meta.url),"utf8");
  assert.equal(current,renderHeroesFile(await extractHeroes()),"请运行 npm run sync:heroes");
});
