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
    sides:{blue:"A",red:"B"},
    sideChosen:false,
    blue:{bans:Array(5).fill(null),picks:Array.from({length:5},()=>({hero:null,lane:null}))},
    red:{bans:Array(5).fill(null),picks:Array.from({length:5},()=>({hero:null,lane:null}))},
    history:[]
  };
}
function createFreshState(names={}){
  return {
    version:4,
    gameIndex:0,
    teams:{
      A:{name:String(names.A||names.blueName||"蓝方")},
      B:{name:String(names.B||names.redName||"红方")}
    },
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
function teamIdOn(game,color){ return game&&game.sides&&(game.sides[color]==="A"||game.sides[color]==="B")?game.sides[color]:(color==="blue"?"A":"B"); }
function teamLabel(state,color){
  const id=teamIdOn(currentGame(state),color);
  return state.teams&&state.teams[id]?state.teams[id].name:id;
}
function allBans(g){ return [...g.blue.bans,...g.red.bans].filter(Boolean); }
function allPicks(g){ return [...g.blue.picks,...g.red.picks].map(p=>p&&p.hero).filter(Boolean); }
function sidePlaying(game,teamId){
  if(!game||!game.sides) return null;
  if(game.sides.blue===teamId) return "blue";
  if(game.sides.red===teamId) return "red";
  return null;
}
function usedByTeamBefore(state,color,upto=state.gameIndex){
  const teamId=teamIdOn(state.games[upto]||currentGame(state),color);
  const used=new Set();
  for(let i=0;i<upto;i++){
    const side=sidePlaying(state.games[i],teamId);
    if(!side) continue;
    for(const p of state.games[i][side].picks) if(p&&p.hero) used.add(p.hero);
  }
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
    const occupied=new Set(g[step.team].picks.map(pick=>pick&&pick.lane).filter(Boolean));
    const lane=defaultLaneForPick(heroByName(name),occupied);
    g[step.team].picks[step.slot]={hero:name,lane};
    g.history.push({text:`${teamLabel(next,step.team)} 选择 ${name}（${lane?LANE_NAMES[lane]:"位置待定"}）`});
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

// 按主位置、自身摇摆位、再按官方分路顺序，取本队第一个空闲路。不修改已占用的路。
function defaultLaneForPick(hero,occupied){
  const taken=occupied instanceof Set?occupied:new Set(occupied||[]);
  const preferred=[];
  for(const lane of (hero&&Array.isArray(hero.lanes)?hero.lanes:[])){
    if(LANE_KEYS.includes(lane)&&!preferred.includes(lane)) preferred.push(lane);
  }
  for(const lane of LANE_KEYS){
    if(!preferred.includes(lane)) preferred.push(lane);
  }
  return preferred.find(lane=>!taken.has(lane))||null;
}

// 只给缺失分路补默认值，不改写已经选定的位置。
function fillMissingLanes(picks){
  const next=(Array.isArray(picks)?picks:[]).map(pick=>{
    if(!pick||typeof pick!=="object") return {hero:null,lane:null};
    return {hero:pick.hero||null,lane:LANE_KEYS.includes(pick.lane)?pick.lane:null};
  });
  const occupied=new Set(next.map(pick=>pick.lane).filter(Boolean));
  for(const pick of next){
    if(pick.hero&&!pick.lane){
      const lane=defaultLaneForPick(heroByName(pick.hero),occupied);
      if(lane){ pick.lane=lane; occupied.add(lane); }
    }
  }
  return next;
}

// 分配或清除位置；同队已有该位置时互换。选满前只要该槽已有英雄就可以改。
function setLane(state,team,pickIndex,lane){
  if(!TEAMS.includes(team)) return fail("bad-team","队伍无效。");
  if(lane!==null&&!LANE_KEYS.includes(lane)) return fail("bad-lane","位置无效。");
  const g=currentGame(state);
  if(!Number.isInteger(pickIndex)||pickIndex<0||pickIndex>4) return fail("bad-pick","选手位置无效。");
  const existing=g[team].picks[pickIndex];
  if(!existing||!existing.hero) return fail("no-hero","该位置还没有英雄。");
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
  for(const teamId of ["A","B"]){
    const firstGame=new Map();
    for(let i=0;i<state.games.length;i++){
      const game=state.games[i];
      if(!game||game.mode==="peak") continue;
      const side=sidePlaying(game,teamId);
      if(!side) continue;
      const seen=new Set();
      for(const pick of game[side].picks){
        const hero=pick&&pick.hero;
        if(!hero||seen.has(hero)) continue;
        seen.add(hero);
        if(firstGame.has(hero)) conflicts.push({team:teamId,hero,games:[firstGame.get(hero),i]});
        else firstGame.set(hero,i);
      }
    }
  }
  return conflicts;
}
function scoreBefore(state,index){
  const score={A:0,B:0};
  for(let i=0;i<index&&i<state.games.length;i++){
    const winner=state.games[i].winner;
    if(winner==="A"||winner==="B") score[winner]++;
  }
  return score;
}
function seriesEntryBlock(state,index){
  if(index<=0) return null;
  const score=scoreBefore(state,index);
  if(score.A>=4||score.B>=4) return {code:"series-over",message:"系列赛已结束"};
  if(index>=GAME_COUNT-1&&!(score.A===3&&score.B===3)) return {code:"series-not-tied",message:"巅峰对决只在 3:3 时进行"};
  return null;
}
function nextGame(state){
  if(!currentGame(state).complete) return fail("game-not-complete","本局 BP 还没完成。");
  if(state.gameIndex>=GAME_COUNT-1) return fail("series-complete","已经是 BO7 最后一局。");
  const blocked=firstIncompleteBefore(state,state.gameIndex);
  if(blocked!==-1) return fail("previous-game-incomplete",`请先完成第 ${blocked+1} 局`);
  const block=seriesEntryBlock(state,state.gameIndex+1);
  if(block) return fail(block.code,block.message);
  const next=clone(state);
  const current=next.games[next.gameIndex];
  const upcoming=next.games[next.gameIndex+1];
  if(!upcoming.sideChosen) upcoming.sides={blue:current.sides.blue,red:current.sides.red};
  upcoming.sideChosen=false;
  next.gameIndex++;
  return {ok:true,state:next};
}

function canonicalHeroName(name){ return name==="成吉思汗"?"苍":name==="六耳"?"心魔六耳":name; }
function knownHeroName(name){
  const hero=heroByName(canonicalHeroName(name));
  return hero?hero.name:null;
}
// 与页面 normalizeState 相同的形状修复。校验要看修复后的槽位，同时保留原始越界游标的拒绝结果。
function normalizeState(raw){
  const next=raw&&typeof raw==="object"?clone(raw):createFreshState();
  const oldVersion=Number(next.version)||1;
  const migratedFrom=oldVersion;
  next.version=4;
  next.gameIndex=Math.max(0,Math.min(6,Number(next.gameIndex)||0));
  const rawTeams=next.teams&&typeof next.teams==="object"?next.teams:{};
  next.teams=migratedFrom>=4&&rawTeams.A&&rawTeams.B
    ?{A:{name:String(rawTeams.A.name||"蓝方")},B:{name:String(rawTeams.B.name||"红方")}}
    :{A:{name:String(rawTeams.blueName||rawTeams.A?.name||"蓝方")},B:{name:String(rawTeams.redName||rawTeams.B?.name||"红方")}};
  const oldGames=Array.isArray(next.games)?next.games:[];
  next.games=Array.from({length:GAME_COUNT},(_,i)=>{
    const fallback=createGame(i);
    const game=oldGames[i]&&typeof oldGames[i]==="object"?oldGames[i]:fallback;
    game.mode=i===GAME_COUNT-1?"peak":"normal";
    if(migratedFrom<4){ game.sides={blue:"A",red:"B"}; game.winner=null; game.sideChosen=false; }
    else{
      const sides=game.sides;
      game.sides=sides&&sides.blue!==sides.red&&(sides.blue==="A"||sides.blue==="B")&&(sides.red==="A"||sides.red==="B")?{blue:sides.blue,red:sides.red}:{blue:"A",red:"B"};
      if(game.winner!=="A"&&game.winner!=="B") game.winner=null;
      game.sideChosen=Boolean(game.sideChosen);
    }
    game.history=(Array.isArray(game.history)?game.history:[])
      .map(item=>({text:String(item&&item.text||"")}))
      .filter(item=>item.text)
      .slice(-50);
    game.complete=Boolean(game.complete);
    game.stepIndex=Math.max(0,Number(game.stepIndex)||0);
    if(oldVersion<2&&game.mode==="normal"&&game.stepIndex>=14&&!game.complete) game.stepIndex+=2;
    for(const team of TEAMS){
      const side=game[team]&&typeof game[team]==="object"?game[team]:{};
      const oldBans=Array.isArray(side.bans)?side.bans:[];
      const oldPicks=Array.isArray(side.picks)?side.picks:[];
      side.bans=Array.from({length:5},(_,slot)=>knownHeroName(oldBans[slot]));
      side.picks=Array.from({length:5},(_,slot)=>{
        const pick=oldPicks[slot];
        if(!pick||typeof pick!=="object") return {hero:null,lane:null};
        const hero=knownHeroName(pick.hero);
        return {hero,lane:hero&&LANE_KEYS.includes(pick.lane)?pick.lane:null};
      });
      game[team]=side;
    }
    if(oldVersion<3&&game.mode==="normal"&&!game.complete&&game.stepIndex>=10&&game.stepIndex<=16){
      const secondBanSteps=NORMAL_STEPS.slice(10,16);
      const firstMissing=secondBanSteps.findIndex(step=>!game[step.team].bans[step.slot]);
      game.stepIndex=firstMissing===-1?16:10+firstMissing;
    }
    const stepLimit=stepsFor(game).length;
    game.stepIndex=Math.min(stepLimit,game.stepIndex);
    if(game.stepIndex>=stepLimit) game.complete=true;
    return game;
  });
  return next;
}
function pushError(errors,code,message){ errors.push({code,message}); }
function validateState(raw){
  if(!raw||typeof raw!=="object"||Array.isArray(raw)||!Array.isArray(raw.games))
    return {ok:false,errors:[{code:"shape",message:"数据结构不正确"}]};
  const errors=[];
  const gameIndexBad=raw.gameIndex!==undefined&&raw.gameIndex!==null&&(!Number.isInteger(raw.gameIndex)||raw.gameIndex<0||raw.gameIndex>6);
  if(gameIndexBad) pushError(errors,"game-index","对局序号必须是 0 到 6 的整数");
  const stepBad=new Set();
  for(let i=0;i<raw.games.length&&i<GAME_COUNT;i++){
    const game=raw.games[i];
    if(!game||typeof game!=="object"||game.stepIndex===undefined||game.stepIndex===null) continue;
    const limit=i===GAME_COUNT-1?PEAK_STEPS.length:NORMAL_STEPS.length;
    if(!Number.isInteger(game.stepIndex)){
      stepBad.add(i);
      pushError(errors,"step-not-integer",`第 ${i+1} 局的步骤不是整数`);
    }else if(game.stepIndex<0||game.stepIndex>limit){
      stepBad.add(i);
      pushError(errors,"step-out-of-range",`第 ${i+1} 局的步骤超出范围`);
    }
  }
  let normalized;
  try{ normalized=normalizeState(raw); }
  catch{ return {ok:false,errors:[{code:"shape",message:"数据结构不正确"}]}; }
  for(let i=0;i<GAME_COUNT;i++){
    if(stepBad.has(i)) continue;
    const game=normalized.games[i];
    const steps=stepsFor(game);
    let ahead=game.mode==="peak"&&TEAMS.some(team=>game[team].bans.some(Boolean));
    let emptyPick=false;
    steps.forEach((step,index)=>{
      const value=step.type==="ban"?game[step.team].bans[step.slot]:game[step.team].picks[step.slot].hero;
      if(step.type==="pick"&&game.stepIndex>=steps.length&&!value) emptyPick=true;
      if(index>=game.stepIndex&&value) ahead=true;
    });
    if(ahead) pushError(errors,"slot-ahead",`第 ${i+1} 局在当前步骤之后仍有已填的 Ban 或 Pick`);
    if(emptyPick) pushError(errors,"cursor-empty-picks",`第 ${i+1} 局的步骤已经走完，但还有英雄没选`);
    if(game.mode!=="peak"){
      const picks=[];
      for(const team of TEAMS) for(const pick of game[team].picks) if(pick.hero) picks.push(pick.hero);
      const bans=new Set([...game.blue.bans,...game.red.bans].filter(Boolean));
      if(picks.some(hero=>bans.has(hero))) pushError(errors,"ban-pick-overlap",`第 ${i+1} 局有英雄同时被禁用和选用`);
      if(new Set(picks).size!==picks.length) pushError(errors,"duplicate-pick",`第 ${i+1} 局有英雄被选了两次`);
      for(const team of TEAMS){
        const forms=game[team].picks.map(pick=>heroByName(pick.hero)).filter(hero=>hero&&hero.family==="yuanliu");
        if(forms.length>1){
          pushError(errors,"yuanliu-family",`第 ${i+1} 局${team==="blue"?"蓝方":"红方"}选择了多个元流形态`);
          break;
        }
      }
    }
    for(const team of TEAMS){
      const lanes=game[team].picks.map(pick=>pick.lane).filter(Boolean);
      if(new Set(lanes).size!==lanes.length){
        pushError(errors,"duplicate-lane",`第 ${i+1} 局${team==="blue"?"蓝方":"红方"}有两人占用同一分路`);
        break;
      }
    }
  }
  if(!gameIndexBad){
    for(let i=0;i<normalized.gameIndex;i++){
      if(!normalized.games[i].complete) pushError(errors,"previous-incomplete",`第 ${i+1} 局尚未完成，不能进入后面的局`);
    }
  }
  for(const conflict of findSeriesConflicts(normalized)){
    pushError(errors,"series-conflict",`${conflict.team} 在第 ${conflict.games[0]+1} 局和第 ${conflict.games[1]+1} 局重复选用 ${conflict.hero}`);
  }
  return {ok:errors.length===0,errors};
}

root.KPL_BP_RULES=Object.freeze({
  NORMAL_STEPS,PEAK_STEPS,LANE_KEYS,LANE_NAMES,TEAMS,GAME_COUNT,
  heroList,heroByName,createGame,createFreshState,currentGame,currentStep,stepsFor,
  usedByTeamBefore,heroStatus,applyHero,applyTimeout,defaultLaneForPick,fillMissingLanes,setLane,nextGame,picksLocked,findSeriesConflicts,firstIncompleteBefore,
  normalizeState,validateState,scoreBefore,seriesEntryBlock
});
})(typeof globalThis!=="undefined"?globalThis:this);
