// KPL BP 规则核心（联机服务端的权威实现）。
// 与 index.html 中的单机实现保持同一语义；两者由 tests/suites.js 的 parity 套件逐英雄对照。
// 写成经典脚本：浏览器 <script>、Node 与 Cloudflare Worker 都通过 globalThis.KPL_BP_RULES 读取。
(function(root){
"use strict";

function S(type,team,slot,label){ return {type,team,slot,label}; }

const NORMAL_STEPS=Object.freeze([
  S("ban","blue",0,"蓝方 Ban 1"),S("ban","red",0,"红方 Ban 1"),
  S("ban","blue",1,"蓝方 Ban 2"),S("ban","red",1,"红方 Ban 2"),
  S("pick","blue",0,"蓝方 Pick 1"),
  S("pick","red",0,"红方 Pick 1"),S("pick","red",1,"红方 Pick 2"),
  S("pick","blue",1,"蓝方 Pick 2"),S("pick","blue",2,"蓝方 Pick 3"),
  S("pick","red",2,"红方 Pick 3"),
  S("ban","red",2,"红方 Ban 3"),S("ban","blue",2,"蓝方 Ban 3"),
  S("ban","red",3,"红方 Ban 4"),S("ban","blue",3,"蓝方 Ban 4"),
  S("ban","red",4,"红方 Ban 5"),S("ban","blue",4,"蓝方 Ban 5"),
  S("pick","red",3,"红方 Pick 4"),
  S("pick","blue",3,"蓝方 Pick 4"),S("pick","blue",4,"蓝方 Pick 5"),
  S("pick","red",4,"红方 Pick 5")
]);
const PEAK_STEPS=Object.freeze([
  S("pick","blue",0,"巅峰对决：蓝方 1"),S("pick","blue",1,"巅峰对决：蓝方 2"),S("pick","blue",2,"巅峰对决：蓝方 3"),S("pick","blue",3,"巅峰对决：蓝方 4"),S("pick","blue",4,"巅峰对决：蓝方 5"),
  S("pick","red",0,"巅峰对决：红方 1"),S("pick","red",1,"巅峰对决：红方 2"),S("pick","red",2,"巅峰对决：红方 3"),S("pick","red",3,"巅峰对决：红方 4"),S("pick","red",4,"巅峰对决：红方 5")
]);
const LANE_KEYS=Object.freeze(["top","jungle","mid","farm","roam"]);
const LANE_NAMES={top:"对抗路",jungle:"打野",mid:"中路",farm:"发育路",roam:"游走"};
const TEAMS=Object.freeze(["blue","red"]);
const GAME_COUNT=7;

function heroList(){ return root.KPL_HERO_LIST||[]; }
function heroByName(name){ return heroList().find(h=>h.name===name)||null; }

function createGame(i){
  return {
    mode:i===GAME_COUNT-1?"peak":"normal",
    stepIndex:0,
    complete:false,
    winner:null,
    blue:{bans:Array(5).fill(null),picks:Array.from({length:5},()=>({hero:null,lane:null}))},
    red:{bans:Array(5).fill(null),picks:Array.from({length:5},()=>({hero:null,lane:null}))},
    history:[]
  };
}
function createFreshState(names={}){
  return {
    version:3,
    gameIndex:0,
    teams:{blueName:String(names.blueName||"蓝方"),redName:String(names.redName||"红方")},
    games:Array.from({length:GAME_COUNT},(_,i)=>createGame(i))
  };
}
function clone(value){ return JSON.parse(JSON.stringify(value)); }
function currentGame(state){ return state.games[state.gameIndex]; }
function stepsFor(game){ return game.mode==="peak"?PEAK_STEPS:NORMAL_STEPS; }
function currentStep(state){
  const g=currentGame(state);
  if(!g||g.complete) return null;
  return stepsFor(g)[g.stepIndex]||null;
}
function teamLabel(state,team){ return team==="blue"?state.teams.blueName:state.teams.redName; }
function allBans(g){ return [...g.blue.bans,...g.red.bans].filter(Boolean); }
function allPicks(g){ return [...g.blue.picks,...g.red.picks].map(p=>p&&p.hero).filter(Boolean); }
function usedByTeamBefore(state,team,upto=state.gameIndex){
  const used=new Set();
  for(let i=0;i<upto;i++) for(const p of state.games[i][team].picks) if(p&&p.hero) used.add(p.hero);
  return used;
}
function teamHasFamily(g,team,family){
  if(!family) return false;
  return g[team].picks.some(p=>{const h=heroByName(p&&p.hero);return h&&h.family===family;});
}

// 与 index.html heroStatus() 在非“重选 Ban”状态下的语义一致。
function heroStatus(state,name){
  const hero=heroByName(name);
  if(!hero) return {disabled:true,reason:"未知英雄"};
  const g=currentGame(state);
  const step=currentStep(state);
  if(!step) return {disabled:true,reason:"本局完成"};
  if(step.type==="ban"){
    if(allBans(g).includes(name)) return {disabled:true,reason:"已禁用"};
    if(allPicks(g).includes(name)) return {disabled:true,reason:"已选用"};
    return {disabled:false,reason:""};
  }
  if(g.mode==="peak") return {disabled:false,reason:""};
  if(hero.family&&teamHasFamily(g,step.team,hero.family)) return {disabled:true,reason:"己方本局已选其他元流形态"};
  if(allBans(g).includes(name)) return {disabled:true,reason:"已禁用"};
  if(allPicks(g).includes(name)) return {disabled:true,reason:"本局已选"};
  if(usedByTeamBefore(state,step.team).has(name)) return {disabled:true,reason:"己方已用"};
  return {disabled:false,reason:""};
}

function advance(g){
  g.stepIndex++;
  if(g.stepIndex>=stepsFor(g).length) g.complete=true;
}
function fail(code,message){ return {ok:false,code,message}; }

// 提交一次 Ban/Pick。返回新状态，不修改入参。
function applyHero(state,name,team){
  const step=currentStep(state);
  if(!step) return fail("game-complete","本局已经完成。");
  if(team&&team!==step.team) return fail("not-your-turn","还没轮到你。");
  const status=heroStatus(state,name);
  if(status.disabled) return fail("hero-unavailable",`${name} 不可用：${status.reason}`);
  const next=clone(state),g=currentGame(next);
  if(step.type==="ban"){
    g[step.team].bans[step.slot]=name;
    g.history.push({text:`${teamLabel(next,step.team)} 禁用 ${name}`});
  }else{
    g[step.team].picks[step.slot]={hero:name,lane:null};
    g.history.push({text:`${teamLabel(next,step.team)} 选择 ${name}（位置待定）`});
  }
  advance(g);
  return {ok:true,state:next,step,hero:name};
}

// 计时到期：Ban 记为空 Ban；Pick 随机选一名合法英雄（与职业赛超时规则同向）。
function applyTimeout(state,random=Math.random){
  const step=currentStep(state);
  if(!step) return fail("game-complete","本局已经完成。");
  if(step.type==="ban"){
    const next=clone(state),g=currentGame(next);
    g.history.push({text:`${teamLabel(next,step.team)} 超时，Ban ${step.slot+1} 放弃`});
    advance(g);
    return {ok:true,state:next,step,hero:null};
  }
  const legal=heroList().map(h=>h.name).filter(name=>!heroStatus(state,name).disabled);
  if(!legal.length) return fail("no-legal-hero","没有可选英雄。");
  const name=legal[Math.min(legal.length-1,Math.floor(random()*legal.length))];
  const result=applyHero(state,name);
  if(result.ok) currentGame(result.state).history.push({text:`${teamLabel(result.state,step.team)} 超时，系统随机选择 ${name}`});
  return result;
}

function picksLocked(g,team){ return g[team].picks.every(p=>p&&p.hero); }

// 分配或清除位置；同队已有该位置时互换。
function setLane(state,team,pickIndex,lane){
  if(!TEAMS.includes(team)) return fail("bad-team","队伍无效。");
  if(lane!==null&&!LANE_KEYS.includes(lane)) return fail("bad-lane","位置无效。");
  const g=currentGame(state);
  if(!Number.isInteger(pickIndex)||pickIndex<0||pickIndex>4) return fail("bad-pick","选手位置无效。");
  if(!picksLocked(g,team)) return fail("picks-not-locked","请先选满本队五名英雄，再分配位置。");
  const next=clone(state),ng=currentGame(next),pick=ng[team].picks[pickIndex];
  if(lane===null){
    if(!pick.lane) return fail("no-change","该英雄还没有位置。");
    pick.lane=null;
    ng.history.push({text:`${teamLabel(next,team)} 清除 ${pick.hero} 的位置`});
    return {ok:true,state:next};
  }
  const other=ng[team].picks.find((p,i)=>i!==pickIndex&&p.lane===lane);
  if(other) other.lane=pick.lane||null;
  pick.lane=lane;
  ng.history.push({text:`${teamLabel(next,team)} 确定 ${pick.hero} 走${LANE_NAMES[lane]}`});
  return {ok:true,state:next};
}

function firstIncompleteBefore(state,index){
  for(let i=0;i<index&&i<state.games.length;i++) if(!state.games[i].complete) return i;
  return -1;
}
// 普通局里同一方跨局重复选用。G7 巅峰对决不参与。同一英雄出现在多局时，每局都与第一次选用配对。
function findSeriesConflicts(state){
  const conflicts=[];
  for(const team of TEAMS){
    const firstGame=new Map();
    for(let i=0;i<state.games.length;i++){
      const game=state.games[i];
      if(!game||game.mode==="peak") continue;
      const seen=new Set();
      for(const pick of game[team].picks){
        const hero=pick&&pick.hero;
        if(!hero||seen.has(hero)) continue;
        seen.add(hero);
        if(firstGame.has(hero)) conflicts.push({team,hero,games:[firstGame.get(hero),i]});
        else firstGame.set(hero,i);
      }
    }
  }
  return conflicts;
}
function nextGame(state){
  if(!currentGame(state).complete) return fail("game-not-complete","本局 BP 还没完成。");
  if(state.gameIndex>=GAME_COUNT-1) return fail("series-complete","已经是 BO7 最后一局。");
  const blocked=firstIncompleteBefore(state,state.gameIndex);
  if(blocked!==-1) return fail("previous-game-incomplete",`请先完成第 ${blocked+1} 局`);
  const next=clone(state);
  next.gameIndex++;
  return {ok:true,state:next};
}

root.KPL_BP_RULES=Object.freeze({
  NORMAL_STEPS,PEAK_STEPS,LANE_KEYS,LANE_NAMES,TEAMS,GAME_COUNT,
  heroList,heroByName,createGame,createFreshState,currentGame,currentStep,stepsFor,
  usedByTeamBefore,heroStatus,applyHero,applyTimeout,setLane,nextGame,picksLocked,findSeriesConflicts,firstIncompleteBefore
});
})(typeof globalThis!=="undefined"?globalThis:this);
