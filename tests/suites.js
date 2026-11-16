(function(){
"use strict";

const ALLOWED_LANES=["top","jungle","mid","farm","roam"];
const wait=(ms=0)=>new Promise(resolve=>setTimeout(resolve,ms));
const clone=value=>JSON.parse(JSON.stringify(value));
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

function assertion(condition,message,detail=""){
  if(!condition) throw new Error(detail?`${message}｜${detail}`:message);
}

async function runCase(suite,name,fn){
  const started=performance.now();
  try{
    await fn();
    suite.cases.push({name,passed:true,durationMs:Number((performance.now()-started).toFixed(1))});
  }catch(error){
    suite.cases.push({name,passed:false,durationMs:Number((performance.now()-started).toFixed(1)),error:String(error?.stack||error)});
  }
}

function createContext(frame){
  const win=()=>frame.contentWindow;
  const api=()=>win().__KPL_TEST_API__;
  const state=()=>api().snapshot();
  const defs=()=>api().definitions();
  const current=()=>api().uiState().currentStep;
  const status=name=>api().status(name);
  const hero=name=>win().heroByName(name);
  const choose=name=>win().pickHero(hero(name));
  const selectAndConfirm=name=>{win().selectHero(hero(name));win().confirmHeroSelection();};
  const available=(exclude=new Set())=>defs().heroes.find(item=>!exclude.has(item.name)&&!status(item.name).disabled)?.name;
  const reset=()=>api().reset();
  const runActions=count=>{
    const log=[];
    for(let i=0;i<count;i++){
      const before=state(),step=current(),name=available();
      assertion(step,`第 ${i+1} 次操作缺少当前步骤`);
      assertion(name,`第 ${i+1} 次操作没有可选英雄`);
      choose(name);
      const after=state();
      log.push({step,name,before:before.games[before.gameIndex].stepIndex,after:after.games[after.gameIndex].stepIndex});
    }
    return log;
  };
  const completeCurrentGame=()=>{
    let guard=0;
    while(!state().games[state().gameIndex].complete&&guard++<40) runActions(1);
    assertion(state().games[state().gameIndex].complete,"完整 BP 未在安全步数内结束");
  };
  const modalImport=payload=>{
    win().importState();
    const textarea=win().document.querySelector("#importText");
    assertion(textarea,"导入弹窗未打开");
    textarea.value=payload;
    win().document.querySelector("#doImport").click();
  };
  const exportObject=()=>{
    win().exportState();
    const textarea=win().document.querySelector("#exportText");
    assertion(textarea,"导出弹窗未打开");
    const result=JSON.parse(textarea.value);
    win().closeModal();
    return result;
  };
  return {frame,win,api,state,defs,current,status,hero,choose,selectAndConfirm,available,reset,runActions,completeCurrentGame,modalImport,exportObject};
}

async function bpSuite(ctx,suite){
  await runCase(suite,"真实调用完成一整局 5Ban/5Pick",()=>{
    ctx.reset();
    const expectedPrefix=[
      ["ban","blue",0],["ban","red",0],["ban","blue",1],["ban","red",1],
      ["pick","blue",0],["pick","red",0],["pick","red",1],["pick","blue",1],["pick","blue",2],["pick","red",2]
    ];
    const seen=[];
    while(!ctx.state().games[0].complete){
      const before=ctx.state(),step=ctx.current(),name=ctx.available();
      assertion(step&&name,"完整流程中断");
      ctx.selectAndConfirm(name);
      const after=ctx.state();
      assertion(after.games[0].stepIndex===before.games[0].stepIndex+1,"一次确认没有只推进一步");
      const stored=step.type==="ban"?after.games[0][step.team].bans[step.slot]:after.games[0][step.team].picks[step.slot].hero;
      assertion(stored===name,"英雄未写入当前步骤对应槽位");
      seen.push([step.type,step.team,step.slot]);
    }
    assertion(equal(seen.slice(0,10),expectedPrefix),"第一阶段 Ban/Pick 顺序变化");
    assertion(equal(seen[10],["ban","red",2]),"前三名英雄选完后不是红方先 Ban");
    const game=ctx.state().games[0];
    assertion(game.stepIndex===20&&game.complete,"一整局没有在 20 次操作后结束");
    assertion(game.blue.picks.every(p=>p.hero)&&game.red.picks.every(p=>p.hero),"第四或第五个英雄存在空槽");
  });

  await runCase(suite,"当前局重复 Ban/Pick 不推进流程",()=>{
    ctx.reset();
    const first=ctx.available();ctx.choose(first);
    const before=ctx.state().games[0].stepIndex;
    ctx.choose(first);
    assertion(ctx.state().games[0].stepIndex===before,"重复英雄错误推进步骤");
    assertion(ctx.status(first).disabled,"当前局已操作英雄未禁用");
  });

  await runCase(suite,"第二轮 Ban 的状态、提示与高亮一致",()=>{
    ctx.reset();ctx.runActions(10);
    const step=ctx.current(),doc=ctx.win().document;
    assertion(step.type==="ban"&&step.team==="red"&&step.slot===2,"第二轮首个 Ban 状态错误");
    assertion(doc.querySelector("#redTeam").classList.contains("turnActive"),"红方行动高亮缺失");
    assertion(doc.querySelectorAll("#redTeam .banSlot")[2].classList.contains("currentAction"),"红方 Ban3 槽未高亮");
    assertion(doc.querySelector("#nowStep").textContent.includes("红方"),"阶段提示未显示红方");
  });

  await runCase(suite,"未完成前序对局不能进入后一局，也不会跨局重复选用",()=>{
    ctx.reset();
    const tabs=()=>[...ctx.win().document.querySelectorAll("#gameTabs .tab")];
    tabs()[1].click();
    assertion(ctx.state().gameIndex===0,"未完成第 1 局时进入了第 2 局");
    assertion(tabs()[1].classList.contains("locked"),"不能进入的局没有锁定样式");
    assertion(ctx.win().document.querySelector("#toast").textContent.includes("请先完成第 1 局"),"没有提示先完成第 1 局");
    for(const name of ["小乔","赵云","墨子","妲己"]) ctx.choose(name);
    ctx.choose("廉颇");
    assertion(ctx.state().games[0].blue.picks[0].hero==="廉颇","蓝方没有在第 1 局选中廉颇");
    tabs()[1].click();
    assertion(ctx.state().gameIndex===0,"选完廉颇后仍能进入第 2 局");
    const used=ctx.state().games.flatMap(g=>[...g.blue.picks,...g.red.picks].map(p=>p.hero).filter(Boolean));
    assertion(used.filter(n=>n==="廉颇").length===1,"出现跨局重复选用廉颇");
    assertion(window.KPL_BP_RULES.findSeriesConflicts(ctx.state()).length===0,"未进入后一局时误报跨局冲突");
    ctx.win().nextGame();
    ctx.win().document.querySelector("#confirmAction").click();
    const g1=ctx.state().games[0];
    assertion(ctx.state().gameIndex===1&&g1.complete,"强制进入下一局没有把本局标成完成");
    assertion(g1.blue.picks.slice(1).every(p=>!p.hero)&&g1.blue.bans[4]===null,"强制完成填上了没选的空位");
    for(const name of ["小乔","赵云","墨子","妲己"]) ctx.choose(name);
    assertion(ctx.status("廉颇").disabled&&ctx.status("廉颇").reason==="己方已用","进入第 2 局后蓝方仍能再选廉颇");
    tabs()[0].click();
    assertion(ctx.state().gameIndex===0,"已完成的更早对局不能回去查看");
  });

  await runCase(suite,"换边后跨局限制跟着队伍而不是颜色",()=>{
    ctx.reset();
    for(const name of ["小乔","赵云","墨子","妲己"]) ctx.choose(name);
    ctx.choose("廉颇");
    ctx.completeCurrentGame();
    ctx.win().setSeriesWinner("B");
    ctx.win().nextGame();
    ctx.win().document.querySelector("#swapSides").click();
    ctx.win().document.querySelector("#confirmAction").click();
    const g2=ctx.state().games[1];
    assertion(ctx.state().gameIndex===1&&g2.sides.blue==="B"&&g2.sides.red==="A","换边后 A 没有改执红方");
    for(const name of ["小乔","赵云","墨子","妲己"]) ctx.choose(name);
    assertion(!ctx.status("廉颇").disabled,"B 执蓝时不能选用 A 已经用过的廉颇");
    ctx.choose("鲁班七号");
    assertion(ctx.status("廉颇").disabled&&ctx.status("廉颇").reason==="己方已用","A 换到红方后还能再选廉颇");
  });

  await runCase(suite,"先到 4 胜后后续局锁定，3:3 才能进 G7",()=>{
    ctx.reset();
    const four=ctx.state();
    for(let i=0;i<4;i++){ four.games[i].complete=true; four.games[i].winner="A"; }
    ctx.api().replaceState(four);
    ctx.win().setGameIndex(4);
    assertion(ctx.state().gameIndex===0,"四胜后仍能进入后续局");
    assertion(ctx.win().document.querySelector("#toast").textContent.includes("系列赛已结束"),"四胜后没有提示系列赛结束");
    assertion([...ctx.win().document.querySelectorAll("#gameTabs .tab")][4].classList.contains("locked"),"后续局没有锁定");
    const tied=ctx.state();
    for(let i=0;i<6;i++){ tied.games[i].complete=true; tied.games[i].winner=i%2===0?"A":"B"; }
    tied.gameIndex=5;
    ctx.api().replaceState(tied);
    ctx.win().setGameIndex(6);
    assertion(ctx.state().gameIndex===6,"3:3 不能进入巅峰对决");
    const early=ctx.state();
    early.games[5].winner=null;early.gameIndex=5;
    ctx.api().replaceState(early);
    ctx.win().setGameIndex(6);
    assertion(ctx.state().gameIndex===5,"未到 3:3 进入了巅峰对决");
    assertion(ctx.win().document.querySelector("#toast").textContent.includes("3:3"),"没有提示巅峰对决需要 3:3");
    assertion(ctx.win().document.querySelector(".seriesScore").textContent==="A 3 : 2 B","顶部比分不正确");
  });

  await runCase(suite,"历史英雄仍可进入任一方 Ban 池",()=>{
    ctx.reset();
    const fixture=ctx.state();fixture.games[0].blue.picks[0]={hero:"鲁班大师",lane:null};fixture.games[0].complete=true;fixture.games[0].stepIndex=20;fixture.gameIndex=1;fixture.games[1].stepIndex=0;
    ctx.api().replaceState(fixture);
    assertion(!ctx.status("鲁班大师").disabled,"蓝方不能 Ban 历史英雄");
    fixture.games[1].stepIndex=1;ctx.api().replaceState(fixture);
    assertion(!ctx.status("鲁班大师").disabled,"红方不能 Ban 对方历史英雄");
  });
  await runCase(suite,"选人后立即给出默认分路",()=>{
    ctx.reset();
    for(const name of ["小乔","赵云","墨子","妲己"]) ctx.choose(name);
    ctx.choose("廉颇");
    const pick=ctx.state().games[0].blue.picks[0];
    assertion(pick.hero==="廉颇"&&pick.lane==="top","选人后没有按主位置给出默认分路",JSON.stringify(pick));
    const slot=ctx.win().document.querySelector("#blueTeam [data-pick-index='0']");
    assertion(slot&&slot.classList.contains("assignable")&&slot.textContent.includes("对抗路"),"默认分路没有出现在可选位置槽上");
  });

  await runCase(suite,"主位置被占时摇摆英雄落到下一空闲分路",()=>{
    ctx.reset();
    for(const name of ["小乔","墨子","妲己","嬴政"]) ctx.choose(name);
    ctx.choose("廉颇");
    ctx.choose("镜");
    ctx.choose("后羿");
    ctx.choose("夏侯惇");
    const blue=ctx.state().games[0].blue.picks;
    assertion(blue[0].hero==="廉颇"&&blue[0].lane==="top","蓝方第一手默认分路不正确",JSON.stringify(blue[0]));
    assertion(blue[1].hero==="夏侯惇"&&blue[1].lane==="jungle","主位置被占时没有落到摇摆位",JSON.stringify(blue[1]));
  });

  await runCase(suite,"改到队友已占用的分路会互换",()=>{
    ctx.reset();
    for(const name of ["小乔","墨子","妲己","嬴政"]) ctx.choose(name);
    ctx.choose("廉颇");
    ctx.choose("镜");
    ctx.choose("后羿");
    ctx.choose("夏侯惇");
    assertion(ctx.win().setPickLane("blue",1,"top"),"改到已占用分路失败");
    const picks=ctx.state().games[0].blue.picks;
    assertion(picks[0].hero==="廉颇"&&picks[0].lane==="jungle"&&picks[1].hero==="夏侯惇"&&picks[1].lane==="top","冲突时没有互换分路",JSON.stringify(picks.slice(0,2)));
    assertion(ctx.win().setPickLane("blue",0,"mid"),"改到空分路失败");
    const moved=ctx.state().games[0].blue.picks;
    assertion(moved[0].lane==="mid"&&moved[1].lane==="top","改到空分路后原位置没有留空或误改队友",JSON.stringify(moved.slice(0,2)));
  });

  await runCase(suite,"五人选满后同一队没有重复分路",()=>{
    ctx.reset();
    ctx.completeCurrentGame();
    for(const team of ["blue","red"]){
      const lanes=ctx.state().games[0][team].picks.map(pick=>pick.lane);
      assertion(lanes.every(Boolean)&&new Set(lanes).size===5,"五人选满后出现空位或重复分路",JSON.stringify({team,lanes}));
      assertion(ALLOWED_LANES.every(lane=>lanes.includes(lane)),"五人选满后没有占满五条分路",JSON.stringify({team,lanes}));
    }
  });

  await runCase(suite,"页面与共享规则的默认分路算法一致",()=>{
    const R=window.KPL_BP_RULES;
    assertion(R&&typeof ctx.win().defaultLaneForPick==="function"&&typeof R.defaultLaneForPick==="function","缺少默认分路函数");
    const occupiedSets=[[],["top"],["top","jungle"],["mid","farm"],["top","jungle","mid","farm"]];
    for(const hero of ctx.defs().heroes){
      for(const occupied of occupiedSets){
        const page=ctx.win().defaultLaneForPick(hero,new Set(occupied));
        const shared=R.defaultLaneForPick({name:hero.name,lanes:hero.lanes},new Set(occupied));
        assertion(page===shared,`${hero.name} 在 ${occupied.join(",")||"空"} 时默认分路不一致`,JSON.stringify({page,shared}));
      }
    }
  });


}




async function undoSuite(ctx,suite){
  const checkpoints=[
    {name:"第一轮 Ban 后",actions:1,expectedStep:0,team:"blue",kind:"bans",slot:0},
    {name:"第一轮 Pick 后",actions:5,expectedStep:4,team:"blue",kind:"picks",slot:0},
    {name:"前三名英雄选择完成后",actions:10,expectedStep:9,team:"red",kind:"picks",slot:2},
    {name:"第二轮第一个 Ban 后",actions:11,expectedStep:10,team:"red",kind:"bans",slot:2},
    {name:"最后一个英雄选择前",actions:19,expectedStep:18,team:"blue",kind:"picks",slot:4},
    {name:"BP 完成后",actions:20,expectedStep:19,team:"red",kind:"picks",slot:4}
  ];
  for(const point of checkpoints){
    await runCase(suite,`撤销：${point.name}`,()=>{
      ctx.reset();const log=ctx.runActions(point.actions),last=log.at(-1);ctx.win().undo();
      const game=ctx.state().games[0],slot=game[point.team][point.kind][point.slot];
      assertion(game.stepIndex===point.expectedStep,`撤销后步骤错误：${game.stepIndex}`);
      assertion(point.kind==="bans"?slot===null:slot.hero===null,"撤销后槽位未清空");
      assertion(!ctx.status(last.name).disabled,"撤销后英雄未恢复可选");
      assertion(!game.complete,"撤销后仍错误标记完成");
    });
  }

  await runCase(suite,"连续撤销不会出现负索引",()=>{
    ctx.reset();ctx.runActions(8);
    for(let i=0;i<12;i++) ctx.win().undo();
    const game=ctx.state().games[0];
    assertion(game.stepIndex===0&&!game.complete,"连续撤销越过初始状态");
    assertion(ctx.api().undoDepth()===0,"撤销栈未正确耗尽");
  });

  await runCase(suite,"元流选择撤销后家族状态恢复",()=>{
    ctx.reset();ctx.runActions(4);ctx.choose("元流之子(坦克)");
    ctx.win().undo();
    assertion(ctx.state().games[0].stepIndex===4,"撤销元流选择后没有回到蓝方 Pick1");
    assertion(!ctx.status("元流之子(射手)").disabled&&!ctx.status("元流之子(辅助)").disabled,"撤销后元流家族仍被锁定");
  });

  await runCase(suite,"切换对局后撤销不会污染其他局",()=>{
    ctx.reset();ctx.runActions(1);
    ctx.win().nextGame();
    ctx.win().document.querySelector("#confirmAction").click();
    assertion(ctx.state().gameIndex===1&&ctx.state().games[0].complete,"强制进入下一局失败");
    const completed=clone(ctx.state().games[0]);
    ctx.win().undo();
    const after=ctx.state();
    assertion(after.gameIndex===1,"撤销把界面跳回其他局");
    assertion(equal(after.games[0],completed),"撤销错误改写其他局数据");
    ctx.win().setGameIndex(0);
    assertion(ctx.state().gameIndex===0,"已完成的对局不能回去查看");
    ctx.win().undo();
    assertion(equal(ctx.state().games[0],completed),"回到已完成对局后撤销改写了该局");
  });
}

async function yuanliuSuite(ctx,suite){
  await runCase(suite,"蓝方元坦只锁蓝方其他形态",()=>{
    ctx.reset();ctx.runActions(4);ctx.choose("元流之子(坦克)");
    assertion(!ctx.status("元流之子(射手)").disabled&&!ctx.status("元流之子(辅助)").disabled,"红方被错误锁定元流家族");
    const fixture=ctx.state();fixture.games[0].stepIndex=7;ctx.api().replaceState(fixture);
    assertion(ctx.status("元流之子(射手)").disabled&&ctx.status("元流之子(辅助)").disabled,"蓝方可以重复选择其他元流形态");
  });

  await runCase(suite,"红方选元流后锁红方其他形态",()=>{
    ctx.reset();ctx.runActions(5);ctx.choose("元流之子(射手)");
    assertion(ctx.current().team==="red"&&ctx.status("元流之子(辅助)").disabled,"红方元流家族限制未生效");
  });

  await runCase(suite,"Ban 具体元流形态不扩大到家族",()=>{
    ctx.reset();ctx.choose("元流之子(坦克)");
    assertion(ctx.status("元流之子(坦克)").disabled,"被 Ban 的具体形态仍可用");
    assertion(!ctx.status("元流之子(射手)").disabled&&!ctx.status("元流之子(辅助)").disabled,"Ban 一个形态错误封禁整个家族");
  });

  await runCase(suite,"同一具体元流形态不能被双方重复选择",()=>{
    ctx.reset();ctx.runActions(4);ctx.choose("元流之子(坦克)");
    assertion(ctx.status("元流之子(坦克)").disabled,"对方可以重复选择同一具体形态");
  });

  await runCase(suite,"跨局全局 BP 只记录具体形态",()=>{
    ctx.reset();const fixture=ctx.state();fixture.games[0].blue.picks[0]={hero:"元流之子(坦克)",lane:null};fixture.games[0].complete=true;fixture.games[0].stepIndex=20;fixture.gameIndex=1;fixture.games[1].stepIndex=4;ctx.api().replaceState(fixture);
    assertion(ctx.status("元流之子(坦克)").disabled,"己方历史具体形态未被全局 BP 禁止");
    assertion(!ctx.status("元流之子(射手)").disabled&&!ctx.status("元流之子(辅助)").disabled,"跨局错误封禁整个元流家族");
  });
}

async function laneSuite(ctx,suite){
  await runCase(suite,"指定英雄分路数据正确",()=>{
    ctx.reset();const map=Object.fromEntries(ctx.defs().heroes.map(h=>[h.name,h]));
    assertion(equal(map["大禹"].lanes,["roam"]),"大禹不是游走 only");
    assertion(equal(map["空空儿"].lanes,["roam"]),"空空儿不是游走 only");
    assertion(map["夏侯惇"].lanes.includes("top")&&map["夏侯惇"].lanes.includes("jungle"),"夏侯惇缺少对抗路或打野");
    assertion(map["梦奇"].lanes.includes("top")&&map["梦奇"].lanes.includes("jungle"),"梦奇缺少对抗路或打野");
    assertion(["top","jungle","roam"].every(l=>map["元流之子(坦克)"].lanes.includes(l)),"元流坦克合理位置不完整");
    assertion(map["蚩奼"].lanes.includes("farm"),"蚩奼缺少发育路");
  });

  await runCase(suite,"打野池包含非刺客",()=>{
    const junglers=ctx.defs().heroes.filter(h=>h.lanes.includes("jungle"));
    const nonAssassins=junglers.filter(h=>!h.roles.includes("刺客"));
    assertion(nonAssassins.some(h=>h.roles.includes("坦克")),"没有坦克打野");
    assertion(nonAssassins.some(h=>h.roles.includes("战士")),"没有非刺客战士打野");
    assertion(nonAssassins.some(h=>h.roles.includes("法师")),"没有特殊法系打野");
  });

  await runCase(suite,"所有多分路英雄出现在全部对应筛选",()=>{
    ctx.reset();const doc=ctx.win().document,multi=ctx.defs().heroes.filter(h=>h.lanes.length>1);
    for(const lane of ALLOWED_LANES){
      const button=[...doc.querySelectorAll("#filters button")].find(b=>b.textContent===ctx.defs().lanes.find(l=>l.key===lane).name);
      assertion(button,`缺少 ${lane} 筛选按钮`);button.click();
      const shown=new Set([...doc.querySelectorAll("#heroGrid .heroCard")].map(card=>card.dataset.hero));
      for(const h of multi.filter(hero=>hero.lanes.includes(lane))) assertion(shown.has(h.name),`${h.name} 未出现在 ${lane} 筛选`);
    }
  });

  await runCase(suite,"分路数组无空值、未知值和重复值",()=>{
    for(const h of ctx.defs().heroes){
      assertion(Array.isArray(h.lanes)&&h.lanes.length>0,`${h.name} 分路为空`);
      assertion(h.lanes.every(l=>ALLOWED_LANES.includes(l)),`${h.name} 包含未知分路`);
      assertion(new Set(h.lanes).size===h.lanes.length,`${h.name} 包含重复分路`);
    }
  });
}

async function dataSuite(ctx,suite){
  await runCase(suite,"全部英雄 ID 与名称唯一",()=>{
    const heroes=ctx.defs().heroes,ids=heroes.map(h=>String(h.id)),names=heroes.map(h=>h.name);
    assertion(ids.every(Boolean)&&new Set(ids).size===ids.length,"英雄 ID 缺失或重复");
    assertion(names.every(name=>name.trim())&&new Set(names).size===names.length,"英雄名称为空或重复");
  });

  await runCase(suite,"元流 family 字段完整一致",()=>{
    const heroes=ctx.defs().heroes,yuanliu=heroes.filter(h=>h.name.includes("元流之子"));
    assertion(yuanliu.length===5,"元流职业形态数量异常");
    assertion(yuanliu.every(h=>h.family==="yuanliu"),"元流 family 标记不一致");
    assertion(heroes.every(h=>typeof h.family==="string"),"family 字段类型不一致");
  });

  await runCase(suite,"图片字段和回退 ID 格式有效",()=>{
    for(const h of ctx.defs().heroes){
      assertion(!h.icon||/^https:\/\//.test(h.icon)||/^assets\//.test(h.icon),`${h.name} 图片路径格式无效`);
      assertion(h.icon||Number.isFinite(Number(h.id)),`${h.name} 既无图片也无可回退 ID`);
    }
  });

  await runCase(suite,"别名规范化后不存在重复英雄",()=>{
    const canonical=ctx.defs().heroes.map(h=>ctx.win().canonicalHeroName(h.name));
    assertion(new Set(canonical).size===canonical.length,"英雄别名造成重复录入");
  });

  await runCase(suite,"全部筛选可处理所有英雄且不抛异常",()=>{
    ctx.reset();const doc=ctx.win().document;
    for(const button of [...doc.querySelectorAll("#filters button")]) button.click();
    const input=doc.querySelector("#searchInput");
    for(const hero of ctx.defs().heroes){input.value=hero.name;input.dispatchEvent(new Event("input",{bubbles:true}));}
    input.value="";input.dispatchEvent(new Event("input",{bubbles:true}));
    assertion(ctx.api().errors().length===0,"筛选英雄时产生运行时错误",JSON.stringify(ctx.api().errors()));
  });

  await runCase(suite,"位置矩阵覆盖全部英雄且无非数值结果",()=>{
    const audit=ctx.win().runHeroPositionMatrixAudit();
    assertion(audit.heroCount===ctx.defs().heroes.length&&audit.combinationCount===ctx.defs().heroes.length*ALLOWED_LANES.length,"位置矩阵覆盖不完整");
    assertion(audit.rows.every(row=>Number.isFinite(row.baseFit)&&Number.isFinite(row.evidenceScore)&&Number.isFinite(row.firstClear)),"位置矩阵包含 NaN/undefined 数值");
  });
}

async function dataCoverageSuite(ctx,suite){
  await runCase(suite,"全部英雄均有机制记录且来源字段完整",()=>{
    const defs=ctx.defs(),audit=defs.mechanicsCoverageAudit,records=ctx.api().coverage().mechanics;
    assertion(audit.passed&&audit.totalHeroCount===defs.heroes.length,"机制覆盖审计失败",JSON.stringify(audit.errors));
    assertion(Object.keys(records).length===defs.heroes.length,"机制记录没有覆盖全部英雄");
    for(const hero of defs.heroes){const record=records[hero.name];assertion(DATA_RECORD_FIELDS(record),`${hero.name} 机制记录字段不完整`,JSON.stringify(record));}
  });

  await runCase(suite,"未导入机制保持中性且不伪造置信度",()=>{
    const {mechanics}=ctx.api().coverage(),neutral=Object.values(mechanics).filter(record=>record.status==="notImported");
    assertion(neutral.length>0,"当前没有被明确标记为未导入的机制记录");
    assertion(neutral.every(record=>record.confidence===0&&record.sampleSize===null),"未导入机制记录没有保持中性",JSON.stringify(neutral.slice(0,3)));
  });

  await runCase(suite,"高频英雄机制画像按统一标准分层校准",()=>{
    const defs=ctx.defs(),coverage=ctx.api().coverage(),mechanics=coverage.mechanics,calibration=coverage.mechanicCalibration;
    assertion(defs.mechanicsCoverageAudit.calibrationCounts.verified>=40,"手工校准英雄数量不足 40 名");
    assertion(defs.mechanicsCoverageAudit.calibrationCounts.partial>0,"没有导入任何部分校准画像");
    for(const hero of defs.heroes){
      const record=mechanics[hero.name],item=calibration[hero.name];
      assertion(item&&item.status===record.status&&Array.isArray(item.calibratedFields)&&Array.isArray(item.neutralFields),`${hero.name} 机制校准分层不完整`);
      if(record.status==="partial")assertion(record.confidence>0&&record.neutralFields.length>0,`${hero.name} 部分校准缺少中性字段`);
      if(record.status==="notImported")assertion(record.confidence===0&&record.neutralFields.length===7,`${hero.name} 未导入画像未保持中性`);
      if(record.status==="verified")assertion(record.confidence>0&&record.neutralFields.length===0,`${hero.name} 已校准画像仍有中性数值字段`);
    }
  });

  await runCase(suite,"职业统计记录覆盖全部英雄并区分 exact 与未导入",()=>{
    const defs=ctx.defs(),audit=defs.professionalDataAudit,records=ctx.api().coverage().professional;
    assertion(audit.passed&&audit.totalHeroCount===defs.heroes.length,"职业数据覆盖审计失败",JSON.stringify(audit.errors));
    assertion(Object.keys(records).length===defs.heroes.length&&audit.importedCount>17&&audit.neutralCount>0,"最近一年 KPL 数据没有明显扩充且保留中性记录");
    for(const hero of defs.heroes){const record=records[hero.name];assertion(DATA_RECORD_FIELDS(record),`${hero.name} 职业记录字段不完整`,JSON.stringify(record));assertion(record.dataWindow?.start===audit.recentWindow.start&&record.dataWindow?.end===audit.recentWindow.end,`${hero.name} 职业记录缺少最近一年窗口`);if(record.status==="exact")assertion(record.sampleSize===record.picks&&record.sampleSize>0&&record.recentEvents.length>0,`${hero.name} exact 样本量或分赛事记录无效`);}
  });

  await runCase(suite,"最近一年 KPL 英文标签映射可追溯且不产生重复归因",()=>{
    const defs=ctx.defs(),summary=ctx.api().coverage().professionalSummary;
    assertion(summary.dataWindow.start==="2025-07-21"&&summary.dataWindow.end==="2026-07-21","KPL 最近一年窗口边界错误");
    assertion(summary.eventRowCount>100,"最近一年 KPL 分赛事记录过少");
    assertion(Array.isArray(summary.unmatchedLabels)&&Array.isArray(summary.duplicateRows),"KPL 映射审计字段缺失");
    assertion(summary.unmatchedLabels.length===0,"存在未确认的 KPL 英文标签，不能进入精确聚合",JSON.stringify(summary.unmatchedLabels));
    assertion(summary.duplicateRows.length===1&&summary.duplicateRows.every(row=>row.name==="影"),"存在未解释的 KPL 英文标签重复归因",JSON.stringify(summary.duplicateRows));
    for(const name of ["海月","海诺","李元芳","暃","苍","少司缘","元流之子(坦克)"]){const record=ctx.api().coverage().professional[name];assertion(record.status==="exact"&&record.recentEvents.length>0,`${name} 最近一年 KPL 记录缺失`);}
  });

  await runCase(suite,"巅峰千强统计覆盖全部英雄且保留 proxy 状态",()=>{
    const defs=ctx.defs(),audit=defs.ladderDataAudit,records=ctx.api().coverage().ladder;
    assertion(audit.passed&&audit.totalHeroCount===defs.heroes.length&&audit.coveredCount===defs.heroes.length,"巅峰数据覆盖审计失败",JSON.stringify(audit.errors));
    const postQuery=new Set(["卢雅那","王维"]);
    for(const hero of defs.heroes){const record=records[hero.name];assertion(DATA_RECORD_FIELDS(record),`${hero.name} 巅峰记录字段不完整`,JSON.stringify(record));if(postQuery.has(hero.name)){assertion(record.status==="unavailable"&&record.winRate===null&&record.pickRate===null&&record.banRate===null,`${hero.name} 在查询日之后上线，不得估算巅峰胜率`,JSON.stringify(record));continue;}assertion(record.status==="proxy"&&record.sampleSize===null,`${hero.name} 巅峰记录不应伪装为精确样本`,JSON.stringify(record));assertion(Number.isFinite(record.winRate)&&Number.isFinite(record.pickRate)&&Number.isFinite(record.banRate),`${hero.name} 巅峰记录包含无效数值`);}
  });

  await runCase(suite,"实际位置统计覆盖全部英雄且只使用允许分路",()=>{
    const defs=ctx.defs(),audit=defs.ladderPositionAudit,records=ctx.api().coverage().actualPositions;
    assertion(audit.passed&&audit.totalHeroCount===defs.heroes.length&&audit.coveredCount===defs.heroes.length,"实际位置覆盖审计失败",JSON.stringify(audit.errors));
    const postQuery=new Set(["卢雅那","王维"]);
    for(const hero of defs.heroes){const record=records[hero.name];assertion(DATA_RECORD_FIELDS(record),`${hero.name} 实际位置记录字段不完整`,JSON.stringify(record));if(postQuery.has(hero.name))assertion(record.status==="unavailable"&&Object.keys(record.positions||{}).length===0,`${hero.name} 不得估算查询日之后的分路占比`,JSON.stringify(record));assertion(Object.keys(record.positions||{}).every(lane=>ALLOWED_LANES.includes(lane)),`${hero.name} 实际位置包含未知分路`,JSON.stringify(record.positions));}
  });

  await runCase(suite,"全部英雄×5 位置组合均有版本、来源、样本量和状态",()=>{
    const defs=ctx.defs(),audit=defs.positionEvidenceAudit,records=ctx.api().coverage().positions,expected=defs.heroes.length*ALLOWED_LANES.length;
    assertion(audit.passed&&audit.totalCombinations===expected,"位置证据覆盖审计失败",JSON.stringify(audit.errors));
    let count=0;for(const hero of defs.heroes)for(const lane of ALLOWED_LANES){count++;const record=records[hero.name]?.[lane];assertion(DATA_RECORD_FIELDS(record),`${hero.name}·${lane} 位置记录字段不完整`,JSON.stringify(record));if(record.status==="notImported")assertion(record.confidence===0,`${hero.name}·${lane} 未导入位置没有保持中性`);}
    assertion(count===expected,"位置组合计数异常");
  });

  await runCase(suite,"数据覆盖只影响证据层，不改写原有评分和 BP 状态",()=>{
    const stateBefore=ctx.state(),blue=evaluationDraft("廉颇","镜","王昭君","后羿","张飞"),red=evaluationDraft("吕布","赵云","弈星","公孙离","牛魔"),before=ctx.api().evaluate(blue,red),snapshot={blue:before.blue.scoreBreakdown,red:before.red.scoreBreakdown,rawScoreDiff:before.rawScoreDiff},after=ctx.api().evaluate(blue,red);
    assertion(equal(snapshot,{blue:after.blue.scoreBreakdown,red:after.red.scoreBreakdown,rawScoreDiff:after.rawScoreDiff}),"数据覆盖读取改变了评分结果");
    assertion(equal(stateBefore,ctx.state()),"数据覆盖读取污染 BP 状态");
  });
}

function DATA_RECORD_FIELDS(record){
  return record&&typeof record.version==="string"&&record.version.length>0&&Array.isArray(record.sourceIds)&&record.sourceIds.length>0&&record.sampleSize!==undefined&&typeof record.status==="string";
}

async function modeSuite(ctx,suite){
  await runCase(suite,"连续完成三局全局 BP 且英雄池独立",()=>{
    ctx.reset();
    for(let gameIndex=0;gameIndex<3;gameIndex++){
      ctx.completeCurrentGame();
      const current=ctx.state().games[gameIndex];
      assertion(current.blue.picks.every(p=>p.hero)&&current.red.picks.every(p=>p.hero),`G${gameIndex+1} 未选满`);
      if(gameIndex<2){ctx.win().nextGame();ctx.win().document.querySelector("#confirmAction").click();assertion(ctx.state().gameIndex===gameIndex+1,"进入下一局失败");}
    }
    for(const team of ["blue","red"]){
      const picks=ctx.state().games.slice(0,3).flatMap(g=>g[team].picks.map(p=>p.hero));
      assertion(new Set(picks).size===picks.length,`${team} 跨局重复使用英雄`);
    }
  });

  await runCase(suite,"对方历史英雄仍可被本方选用",()=>{
    ctx.reset();const fixture=ctx.state();fixture.games[0].blue.picks[0]={hero:"小乔",lane:null};fixture.games[0].complete=true;fixture.games[0].stepIndex=20;fixture.gameIndex=1;fixture.games[1].stepIndex=5;ctx.api().replaceState(fixture);
    assertion(!ctx.status("小乔").disabled,"对方历史 Pick 错误污染本方英雄池");
  });

  await runCase(suite,"巅峰对决解禁历史英雄并允许双方同英雄",()=>{
    ctx.reset();const fixture=ctx.state();fixture.games[0].blue.picks[0]={hero:"小乔",lane:null};fixture.games[0].complete=true;fixture.games[0].stepIndex=20;fixture.gameIndex=6;fixture.games[6].stepIndex=0;ctx.api().replaceState(fixture);
    assertion(!ctx.status("小乔").disabled,"巅峰对决未解禁历史英雄");
    ctx.choose("小乔");const next=ctx.state();next.games[6].stepIndex=5;ctx.api().replaceState(next);
    assertion(!ctx.status("小乔").disabled,"巅峰对决不允许双方使用同一英雄");
  });

  await runCase(suite,"巅峰对决不保留元流家族互斥",()=>{
    ctx.reset();const fixture=ctx.state();fixture.gameIndex=6;ctx.api().replaceState(fixture);
    ctx.choose("元流之子(坦克)");
    assertion(ctx.state().games[6].blue.picks[0].hero==="元流之子(坦克)","巅峰对决未录入第一种元流形态");
    assertion(!ctx.status("元流之子(法师)").disabled,"巅峰对决错误保留元流家族互斥");
    ctx.choose("元流之子(法师)");
    assertion(ctx.state().games[6].blue.picks[1].hero==="元流之子(法师)","巅峰对决同队无法录入第二种元流形态");
  });

  await runCase(suite,"巅峰对决无 Ban 且能完成 10 个 Pick",()=>{
    ctx.reset();const fixture=ctx.state();fixture.gameIndex=6;ctx.api().replaceState(fixture);
    assertion(ctx.defs().peakSteps.every(step=>step.type==="pick"),"巅峰对决混入 Ban 步骤");
    ctx.completeCurrentGame();const game=ctx.state().games[6];
    assertion(game.stepIndex===10&&game.complete,"巅峰对决未正常完成");
    assertion(game.blue.bans.every(x=>x===null)&&game.red.bans.every(x=>x===null),"巅峰对决产生 Ban 数据");
  });

  await runCase(suite,"巅峰对决同队重复英雄仍可生成赛训报告",()=>{
    ctx.reset();const fixture=ctx.state(),game=fixture.games[6],repeat=evaluationDraft("小乔","小乔","小乔","小乔","小乔");
    fixture.gameIndex=6;game.blue.picks=clone(repeat);game.red.picks=clone(repeat);game.stepIndex=10;game.complete=true;ctx.api().replaceState(fixture);
    let reportText="";ctx.win().showDraftEvaluation();
    try{reportText=ctx.win().document.querySelector("#modal").textContent;assertion(reportText.includes("职责所有者与并发冲突")&&!reportText.includes("暂时无法评审"),"巅峰重复英雄无法生成完整评审报告");}
    finally{ctx.win().closeModal();}
    assertion(ctx.api().errors().length===0,"巅峰重复英雄评审产生运行时错误",JSON.stringify(ctx.api().errors()));
  });

  await runCase(suite,"重置整场比赛清空所有模式状态",()=>{
    ctx.reset();ctx.runActions(6);
    const fixture=ctx.state();fixture.gameIndex=6;
    ctx.api().replaceState(fixture);
    ctx.runActions(2);ctx.win().resetAll();
    ctx.win().document.querySelector("#confirmAction").click();
    const state=ctx.state();
    assertion(state.gameIndex===0,"重置后未回到 G1");
    assertion(state.games.every((g,i)=>g.stepIndex===0&&!g.complete&&g.blue.bans.every(x=>x===null)&&g.red.bans.every(x=>x===null)&&g.blue.picks.every(p=>!p.hero)&&g.red.picks.every(p=>!p.hero)&&g.mode===(i===6?"peak":"normal")),"重置后仍有模式数据残留");
  });
}

async function importSuite(ctx,suite){
  await runCase(suite,"导出再导入完整恢复比赛",()=>{
    ctx.reset();ctx.completeCurrentGame();ctx.win().nextGame();ctx.win().document.querySelector("#confirmAction").click();ctx.runActions(12);const before=ctx.state(),exported=ctx.exportObject();
    ctx.reset();ctx.modalImport(JSON.stringify(exported));
    assertion(equal(ctx.state(),before),"导出再导入后状态不一致");
  });

  await runCase(suite,"旧版本和缺失字段数据可安全迁移",()=>{
    ctx.reset();const legacy={version:1,gameIndex:0,teams:{blueName:"旧蓝"},games:[{stepIndex:0,blue:{bans:[],picks:[]},red:{bans:[],picks:[]}}]};
    ctx.modalImport(JSON.stringify(legacy));const state=ctx.state();
    assertion(state.version===ctx.defs().stateVersion&&state.games.length===7,"旧数据未迁移为当前结构");
    assertion(state.teams.A.name==="旧蓝"&&state.teams.B.name==="红方","缺失队伍字段未补默认值");
    assertion(state.games.every(g=>g.sides.blue==="A"&&g.sides.red==="B"&&g.winner===null),"旧存档没有迁成 A 执蓝、B 执红");
  });

  await runCase(suite,"越界步骤与非法分路不会破坏页面",()=>{
    ctx.reset();ctx.runActions(2);const before=ctx.state();
    const malformed=ctx.state();malformed.games[0].stepIndex=999;malformed.games[0].complete=false;malformed.games[0].blue.picks[0]={hero:"小乔",lane:"unknown"};malformed.games[0].red.picks[0]={hero:"不存在的英雄",lane:"mid"};
    ctx.modalImport(JSON.stringify(malformed));
    assertion(equal(ctx.state(),before),"越界步骤被接受并改写了原状态");
    assertion(ctx.win().document.querySelector("#toast").textContent.includes("超出范围"),"越界步骤没有说明原因");
    const cleanable=ctx.state();cleanable.games[0].stepIndex=6;cleanable.games[0].blue.picks[0]={hero:"赵云",lane:"unknown"};cleanable.games[0].red.picks[0]={hero:"不存在的英雄",lane:"mid"};
    ctx.modalImport(JSON.stringify(cleanable));const state=ctx.state();
    assertion(state.games[0].blue.picks[0].hero==="赵云"&&state.games[0].blue.picks[0].lane===null,"非法分路未被清理");
    assertion(state.games[0].red.picks[0].hero===null,"未知英雄未被清理");
    assertion(ctx.api().errors().length===0,"非法导入引发页面错误",JSON.stringify(ctx.api().errors()));
  });

  await runCase(suite,"小数步骤、空阵容走完、禁选重叠和同分路都会整份拒绝",()=>{
    ctx.reset();ctx.runActions(3);const before=ctx.state();
    const fraction=ctx.state();fraction.games[0].stepIndex=0.5;
    ctx.modalImport(JSON.stringify(fraction));
    assertion(equal(ctx.state(),before),"小数步骤被导入");
    assertion(ctx.win().document.querySelector("#toast").textContent.includes("不是整数"),"小数步骤没有说明原因");
    const emptyDone=ctx.state();emptyDone.games[0].stepIndex=20;emptyDone.games[0].complete=true;
    ctx.modalImport(JSON.stringify(emptyDone));
    assertion(equal(ctx.state(),before),"空阵容走完被当成已完成并导入");
    assertion(ctx.win().document.querySelector("#toast").textContent.includes("还有英雄没选"),"空阵容没有说明原因");
    const overlap=ctx.state();
    const names=["廉颇","小乔","赵云","墨子","妲己","嬴政","孙尚香","鲁班七号","庄周","刘禅"];
    overlap.games[0].stepIndex=20;overlap.games[0].complete=true;
    for(let i=0;i<5;i++){
      overlap.games[0].blue.picks[i]={hero:names[i],lane:i<2?"top":null};
      overlap.games[0].red.picks[i]={hero:names[i+5],lane:null};
    }
    overlap.games[0].blue.bans[0]="廉颇";
    ctx.modalImport(JSON.stringify(overlap));
    assertion(equal(ctx.state(),before),"禁选重叠或同分路被导入");
    const toast=ctx.win().document.querySelector("#toast").textContent;
    assertion(toast.includes("同时被禁用和选用")&&toast.includes("同一分路"),"没有同时说明禁选重叠和同分路",toast);
    assertion(ctx.api().errors().length===0,"拒绝非法存档时页面报错",JSON.stringify(ctx.api().errors()));
  });

  await runCase(suite,"导入的队伍名按纯文本渲染",()=>{
    ctx.reset();const malicious='<img id="xss-marker" src="x" onerror="window.__xss=1">';const payload=ctx.state();payload.teams.A.name=malicious;
    ctx.modalImport(JSON.stringify(payload));
    assertion(!ctx.win().document.querySelector("#xss-marker"),"队伍名被当成 HTML 注入页面");
    assertion(ctx.win().document.querySelector("#blueTeam .teamTitle").textContent===malicious,"队伍名没有按原始纯文本显示");
    assertion(!ctx.win().__xss,"队伍名触发了脚本事件");
  });

  await runCase(suite,"非法 JSON 导入失败且原状态不变",()=>{
    ctx.reset();ctx.runActions(3);const before=ctx.state();ctx.modalImport("{not-json");
    assertion(equal(ctx.state(),before),"非法 JSON 破坏了原比赛状态");
    assertion(ctx.win().document.querySelector("#toast").textContent.includes("导入失败"),"非法 JSON 没有错误提示");
  });

  await runCase(suite,"v3 存档迁成队伍 A/B 且默认 A 执蓝",()=>{
    ctx.reset();
    ctx.modalImport(JSON.stringify({version:3,gameIndex:0,teams:{blueName:"旧蓝",redName:"旧红"},games:[{stepIndex:0,blue:{bans:[],picks:[]},red:{bans:[],picks:[]}}]}));
    const state=ctx.state();
    assertion(state.version===4&&state.teams.A.name==="旧蓝"&&state.teams.B.name==="旧红","v3 队名没有迁到 A/B");
    assertion(state.games.every(g=>g.sides.blue==="A"&&g.sides.red==="B"&&g.winner===null),"v3 边和胜负没有按默认迁移");
  });

  await runCase(suite,"缺少 games 的对象导入失败且原状态不变",()=>{
    ctx.reset();ctx.runActions(2);const before=ctx.state();ctx.modalImport(JSON.stringify({version:3,teams:{}}));
    assertion(equal(ctx.state(),before),"结构错误的导入破坏原状态");
  });
}

async function bugBashSuite(ctx,suite){
  await runCase(suite,"重复点击确认只提交一次",()=>{
    ctx.reset();const name=ctx.available();ctx.win().selectHero(ctx.hero(name));ctx.win().confirmHeroSelection();ctx.win().confirmHeroSelection();
    assertion(ctx.state().games[0].stepIndex===1,"重复确认导致步骤多次推进");
  });

  await runCase(suite,"选择后立即撤销完整恢复",()=>{
    ctx.reset();const name=ctx.available();ctx.selectAndConfirm(name);ctx.win().undo();
    assertion(ctx.state().games[0].stepIndex===0&&!ctx.status(name).disabled,"立即撤销未恢复英雄和步骤");
  });

  await runCase(suite,"搜索状态下切换多分路筛选",()=>{
    ctx.reset();const doc=ctx.win().document,input=doc.querySelector("#searchInput");
    input.value="梦奇";input.dispatchEvent(new Event("input",{bubbles:true}));
    for(const label of ["打野","对抗路"]){
      [...doc.querySelectorAll("#filters button")].find(b=>b.textContent===label).click();
      assertion(doc.querySelector('[data-hero="梦奇"]'),`梦奇未出现在${label}搜索结果`);
    }
  });

  await runCase(suite,"预选英雄被筛选隐藏后仍可确认且只推进一次",()=>{
    ctx.reset();ctx.runActions(4);const name=ctx.defs().heroes.find(h=>!h.lanes.includes("jungle")&&!ctx.status(h.name).disabled).name,before=ctx.state().games[0].stepIndex;ctx.win().selectHero(ctx.hero(name));
    [...ctx.win().document.querySelectorAll("#filters button")].find(b=>b.textContent==="打野").click();
    assertion(!ctx.win().document.querySelector(`[data-hero="${name}"]`),`测试前提：${name}仍显示在打野筛选`);
    ctx.win().confirmHeroSelection();
    assertion(ctx.state().games[0].stepIndex===before+1&&ctx.state().games[0].blue.picks[0].hero===name,"隐藏预选确认失败或多推进");
  });

  await runCase(suite,"页面刷新后恢复当前 BP 状态",async()=>{
    ctx.reset();ctx.runActions(7);const before=ctx.state();
    await new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(new Error("刷新超时")),8000);
      ctx.frame.onload=()=>{clearTimeout(timeout);resolve();};
      ctx.frame.contentWindow.location.reload();
    });
    const readyAt=performance.now();
    while(!ctx.frame.contentWindow?.__KPL_TEST_API__){
      if(performance.now()-readyAt>8000) throw new Error("刷新后测试接口未就绪");
      await wait(50);
    }
    assertion(equal(ctx.state(),before),"刷新后 localStorage 状态不一致");
  });

  await runCase(suite,"多位置英雄分路交换与撤销",()=>{
    ctx.reset();ctx.completeCurrentGame();
    const game=ctx.state().games[0],blue=game.blue.picks;
    assertion(ctx.win().setPickLane("blue",0,"top"),"首次分路失败");
    assertion(ctx.win().setPickLane("blue",1,"jungle"),"第二次分路失败");
    assertion(ctx.win().setPickLane("blue",0,"jungle"),"位置交换失败");
    let picks=ctx.state().games[0].blue.picks;
    assertion(picks[0].lane==="jungle"&&picks[1].lane==="top","位置没有互换");
    ctx.win().undo();picks=ctx.state().games[0].blue.picks;
    assertion(picks[0].lane==="top"&&picks[1].lane==="jungle","撤销没有恢复分路交换");
    assertion(blue.every(p=>p.hero),"分路操作破坏英雄选择");
  });

  await runCase(suite,"空搜索结果和最后一个可见英雄均可处理",()=>{
    ctx.reset();const doc=ctx.win().document,input=doc.querySelector("#searchInput");
    input.value="绝对不存在的英雄";input.dispatchEvent(new Event("input",{bubbles:true}));
    assertion(doc.querySelectorAll("#heroGrid .heroCard").length===0,"空搜索仍显示英雄");
    input.value="梦奇";input.dispatchEvent(new Event("input",{bubbles:true}));
    const cards=doc.querySelectorAll("#heroGrid .heroCard");
    assertion(cards.length===1&&cards[0].dataset.hero==="梦奇","唯一搜索结果不正确");
    cards[0].click();ctx.win().confirmHeroSelection();
    assertion(ctx.state().games[0].stepIndex===1&&ctx.state().games[0].blue.bans[0]==="梦奇","最后一个可见英雄无法正常提交");
  });

  await runCase(suite,"手机与 iPad 尺寸无页面级横向溢出",async()=>{
    for(const [width,height,label] of [[390,844,"手机"],[1194,834,"iPad Pro 11"]]){
      ctx.frame.style.width=`${width}px`;ctx.frame.style.height=`${height}px`;await wait(80);
      const doc=ctx.win().document.documentElement;
      assertion(doc.scrollWidth<=doc.clientWidth+1,`${label} 出现横向溢出：${doc.scrollWidth}/${doc.clientWidth}`);
    }
    ctx.frame.style.width="1440px";ctx.frame.style.height="900px";
  });

  await runCase(suite,"本地保存失败时提示一次且 BP 继续推进",()=>{
    ctx.reset();
    const win=ctx.win(),proto=Object.getPrototypeOf(win.localStorage),originalSet=proto.setItem,originalToast=win.toast,notices=[];
    win.toast=msg=>{ notices.push(msg); originalToast(msg); };
    proto.setItem=function(){ throw new Error("quota"); };
    try{
      assertion(win.save()===false,"保存失败时没有返回 false");
      ctx.choose("廉颇");
      assertion(ctx.state().games[0].stepIndex===1&&ctx.state().games[0].blue.bans[0]==="廉颇","保存失败后 Ban 没有推进");
      ctx.choose("小乔");
      assertion(ctx.state().games[0].stepIndex===2,"第二次操作没有推进");
      const warnings=notices.filter(msg=>msg.includes("本地保存失败，刷新后可能丢失进度，建议先导出"));
      assertion(warnings.length===1,"保存失败没有提示，或同一会话提示了多次",warnings.join("|"));
      assertion(ctx.api().errors().length===0,"保存失败导致页面报错",JSON.stringify(ctx.api().errors()));
    }finally{
      proto.setItem=originalSet;
      win.toast=originalToast;
    }
  });

  await runCase(suite,"损坏的本地存档会另存并重新开始",async()=>{
    const raw='{"version":3,"gameIndex":0,"games":[{"stepIndex":0.5}]}';
    ctx.win().localStorage.setItem("wzry-kpl-bp-simulator-v1",raw);
    ctx.frame.src="../index.html?test=1&broken=1";
    await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(new Error("刷新超时")),8000);ctx.frame.onload=()=>{clearTimeout(timeout);resolve();};});
    await wait(50);
    assertion(ctx.state().games[0].stepIndex===0&&!ctx.state().games[0].complete,"损坏存档没有回到新局");
    assertion(ctx.win().localStorage.getItem("wzry-kpl-bp-simulator-v1-broken")===raw,"没有另存损坏原文");
    assertion(ctx.win().localStorage.getItem("wzry-kpl-bp-simulator-v1")===null,"损坏存档仍留在原键");
    assertion(ctx.win().document.querySelector("#toast").textContent.includes("本地存档损坏，已另存并重新开始"),"没有提示存档损坏");
    assertion(ctx.api().errors().length===0,"损坏存档导致白屏或脚本错误",JSON.stringify(ctx.api().errors()));
  });

  await runCase(suite,"控制台和窗口没有 JavaScript 错误",()=>{
    assertion(ctx.api().errors().length===0,"捕获到页面错误",JSON.stringify(ctx.api().errors()));
  });
}

function evaluationDraft(top,jungle,mid,farm,roam){
  return [{hero:top,lane:"top"},{hero:jungle,lane:"jungle"},{hero:mid,lane:"mid"},{hero:farm,lane:"farm"},{hero:roam,lane:"roam"}];
}

function finiteTree(value,path="root"){
  if(typeof value==="number") assertion(Number.isFinite(value),`${path} 出现非有限数值`,String(value));
  else if(Array.isArray(value)) value.forEach((item,index)=>finiteTree(item,`${path}[${index}]`));
  else if(value&&typeof value==="object") Object.entries(value).forEach(([key,item])=>finiteTree(item,`${path}.${key}`));
}

async function evaluationSuite(ctx,suite){
  const defs=()=>ctx.defs();
  const syntheticSide=(value=5,overrides={})=>{
    const keys=defs().threatMetricKeys;
    return {profiles:[],audit:{duties:Object.fromEntries(keys.map(key=>[key,key in overrides?overrides[key]:value])),resourceConflict:5,levelConflict:5,executionDifficulty:5},interaction:{metrics:{}}};
  };
  const relationSignature=team=>(team.threatResponse?.diagnostics||[]).map(item=>`${item.group}:${item.id}:${item.status}:${Number(item.penalty).toFixed(6)}`).sort();

  await runCase(suite,"评审读取用户改过的分路而不是重新自动分配",()=>{
    ctx.reset();
    ctx.completeCurrentGame();
    const game=ctx.state().games[0];
    const first=game.blue.picks[0],second=game.blue.picks[1];
    const from=first.lane,to=second.lane;
    assertion(from&&to&&from!==to,"完整 BP 后缺少可互换的分路",JSON.stringify(game.blue.picks));
    assertion(ctx.win().setPickLane("blue",0,to),"互换分路失败");
    const swapped=ctx.state().games[0].blue.picks;
    assertion(swapped[0].lane===to&&swapped[1].lane===from,"互换后状态不正确",JSON.stringify(swapped.slice(0,2)));
    const analysis=ctx.api().evaluate(swapped,ctx.state().games[0].red.picks);
    const profileA=analysis.blue.profiles.find(profile=>profile.hero===swapped[0].hero);
    const profileB=analysis.blue.profiles.find(profile=>profile.hero===swapped[1].hero);
    assertion(profileA?.lane===to&&profileB?.lane===from,"评审没有使用用户改过的分路",JSON.stringify({profileA,profileB}));
    ctx.win().showDraftEvaluation();
    const report=ctx.win().document.querySelector("#modal")?.textContent||"";
    assertion(report.includes(`${swapped[0].hero}·${ctx.defs().lanes.find(lane=>lane.key===to).short}`),"赛训报告没有展示改过的分路",report.slice(0,400));
    ctx.win().closeModal();
  });

await runCase(suite,"禁用进入结构化复盘且不改写无禁用兼容结果",()=>{
    const blue=evaluationDraft("廉颇","赵云","王昭君","后羿","张飞"),red=evaluationDraft("吕布","镜","弈星","公孙离","牛魔"),plain=ctx.api().evaluate(blue,red),withBans=ctx.api().evaluate(blue,red,{blueBans:["不知火舞"],redBans:["张飞"]});
    assertion(!plain.banAnalysis.present&&withBans.banAnalysis.present,"禁用输入没有进入评审输出");
    assertion(withBans.banAnalysis.blue.removed[0].hero==="不知火舞"&&withBans.banAnalysis.red.removed[0].hero==="张飞","禁用英雄没有保留到结构化字段");
    assertion(plain.rawScoreDiff===withBans.rawScoreDiff,"禁用复盘被错误包装为结构倾向/胜率加分");
  });

  await runCase(suite,"AI 赛后评审默认走服务器且关闭时零网络请求",async()=>{
    let called=0,lastInit=null;
    const fetchImpl=(url,init)=>{called++;lastInit={url,init};throw new Error("network");};
    const a=ctx.api().evaluate(evaluationDraft("廉颇","赵云","王昭君","后羿","张飞"),evaluationDraft("吕布","镜","弈星","公孙离","牛魔")),before=ctx.api().aiReview.networkRequests();
    const cfg=ctx.api().aiReview.config();
    assertion(cfg.enabled===true&&cfg.provider==="worker-deepseek"&&cfg.endpoint==="/api/ai-review"&&cfg.hasApiKey===false&&!Object.prototype.hasOwnProperty.call(cfg,"apiKey"),"AI 评审默认不是服务器通道，或公开配置泄漏了密钥");
    const disabled=await ctx.api().aiReview.request(a,{},{enabled:false,provider:"worker-deepseek",networkAllowed:true,endpoint:"/api/ai-review"},{fetch:fetchImpl});
    const prompt=ctx.api().aiReview.prompt(a,{bluePicks:a.blue.profiles,redPicks:a.red.profiles});
    assertion(disabled.status==="disabled","关闭后仍然发起了评审");
    assertion(called===0&&ctx.api().aiReview.networkRequests()===before,"关闭 AI 时发生了网络请求");
    assertion(prompt.messages?.length>=2&&prompt.boundary.includes("不是胜率"),"评审请求没有包含提示词和边界");
    assertion(!JSON.stringify(prompt).includes("runtime-secret")&&!JSON.stringify(ctx.api().aiReview.config()).includes("apiKey"),"提示词或公开配置泄漏了密钥");
    const local=await ctx.api().aiReview.request(a,{},{enabled:true,provider:"local-mock",networkAllowed:false},{fetch:fetchImpl});
    assertion(local.status==="completed"&&local.result.offline===true&&called===0&&ctx.api().aiReview.networkRequests()===before,"本地模拟评审访问了网络");
    const blocked=await ctx.api().aiReview.request(a,{},{enabled:true,provider:"openai-compatible",networkAllowed:false,endpoint:"https://example.invalid",apiKey:"runtime-secret"},{fetch:fetchImpl});
    assertion(blocked.status==="blocked"&&called===0,"未放行的外部评审仍然发出了请求");
    const worker=await ctx.api().aiReview.request(a,{},{enabled:true,provider:"worker-deepseek",networkAllowed:true,endpoint:"/api/ai-review"},{fetch:async(url,init)=>({ok:true,json:async()=>({text:"服务器复盘",citations:[{url:"https://pvp.qq.com/news",title:"公告"}],remaining:19,provider:"deepseek-flash"})})});
    assertion(worker.status==="completed"&&worker.result.text==="服务器复盘"&&worker.result.citations[0].url==="https://pvp.qq.com/news"&&worker.remaining===19&&ctx.api().aiReview.networkRequests()===before+1,"服务器通道没有被调用一次");
    const completed=await ctx.api().aiReview.request(a,{},{enabled:true,provider:"openai-compatible",networkAllowed:true,endpoint:"https://example.invalid/v1/chat",model:"test",apiKey:"runtime-only"},{fetch:async(url,init)=>{lastInit={url,init};return {ok:true,json:async()=>({choices:[{message:{content:"复盘"}}]})}}});
    assertion(completed.status==="completed"&&completed.result.text==="复盘"&&ctx.api().aiReview.networkRequests()===before+2,"注入的 fetch 没有被调用一次");
    assertion(!JSON.stringify(ctx.api().aiReview.config()).includes("runtime-only"),"测试密钥被写回页面配置");
  });

  await runCase(suite,"AI 评审开关默认打开且点击后可关闭",()=>{
    const button=ctx.win().document.querySelector("#aiReviewBtn");
    assertion(button&&button.textContent.includes("开")&&ctx.api().aiReview.config().enabled===true,"页面开关默认不是打开");
    button.click();
    try{
      assertion(ctx.api().aiReview.config().enabled===false&&button.textContent.includes("关"),"开关没有改变实际配置");
    }finally{
      if(!ctx.api().aiReview.config().enabled)button.click();
    }
    assertion(ctx.api().aiReview.config().enabled===true,"开关无法开回");
  });

  await runCase(suite,"测试模式打开报告不会自动请求 AI",async()=>{
    let called=0;
    const original=ctx.win().fetch;
    ctx.win().fetch=()=>{called++;throw new Error("network");};
    const fixture=ctx.reset(),game=fixture.games[0];
    game.blue.picks=evaluationDraft("廉颇","赵云","王昭君","后羿","张飞");
    game.red.picks=evaluationDraft("吕布","镜","弈星","公孙离","牛魔");
    game.stepIndex=20;game.complete=true;
    const before=ctx.api().aiReview.networkRequests();
    try{
      ctx.api().replaceState(fixture);
      await Promise.resolve(ctx.win().showDraftEvaluation());
      const card=ctx.win().document.querySelector("#aiReviewCard");
      assertion(card&&card.textContent.includes("测试模式"),"测试模式报告没有说明不会自动请求模型",card?.textContent||"");
      assertion(called===0&&ctx.api().aiReview.networkRequests()===before,"测试模式打开报告时自动请求了 AI");
    }finally{
      ctx.win().fetch=original;
      ctx.win().closeModal();
    }
  });

  await runCase(suite,"真实职业阵容可通过可行性且别名归一",()=>{
    const games=[
      {blue:[["钟馗","roam"],["小乔","mid"],["哪吒","jungle"],["关羽","top"],["元流之子(射手)","farm"]],red:[["不知火舞","mid"],["孙策","jungle"],["大乔","roam"],["戈娅","farm"],["苏烈","top"]]},
      {blue:[["百里守约","farm"],["嫦娥","mid"],["镜","jungle"],["白起","top"],["刘邦","roam"]],red:[["影","top"],["戈娅","farm"],["裴擒虎","jungle"],["苏烈","roam"],["阿古朵","mid"]]},
      {blue:[["盾山","roam"],["艾琳","farm"],["夏侯惇","jungle"],["司空震","top"],["海诺","mid"]],red:[["空空儿","roam"],["达摩","top"],["阿古朵","jungle"],["孙权","farm"],["海月","mid"]]},
      {blue:[["敖隐","farm"],["司空震","mid"],["元流之子(坦克)","top"],["阿古朵","jungle"],["太乙真人","roam"]],red:[["狂铁","top"],["杨戬","jungle"],["武则天","mid"],["墨子","roam"],["苍","farm"]]},
      {blue:[["海月","mid"],["太乙真人","roam"],["铠","jungle"],["夏洛特","top"],["莱西奥","farm"]],red:[["嬴政","mid"],["卢雅娜","farm"],["项羽","top"],["少司缘","roam"],["夏侯惇","jungle"]]},
      {blue:[["韩信","jungle"],["狂铁","top"],["蚩姹","farm"],["甄姬","mid"],["梦奇","roam"]],red:[["曹操","top"],["狄仁杰","farm"],["张飞","roam"],["赵云","jungle"],["金蝉","mid"]]}
    ].map(game=>({blue:game.blue.map(([hero,lane])=>({hero,lane})),red:game.red.map(([hero,lane])=>({hero,lane}))}));
    const results=games.map(game=>ctx.api().evaluate(game.blue,game.red));
    const failed=results.flatMap((result,index)=>["blue","red"].filter(side=>!result[side].positionViability.professionalReady).map(side=>`G${index+1}${side==="blue"?"蓝":"红"}:${result[side].profiles.filter(profile=>!profile.fit.hardGatePassed||profile.fit.category==="unsupported"||profile.fit.category==="experimental").map(profile=>`${profile.hero}·${profile.lane}:${profile.fit.category}:${(profile.fit.failedHardGates||[]).join("/")}`).join(",")}`));
    assertion(failed.length===0,"真实职业阵容仍被判为不可行",failed.join(" | "));
    assertion(results[4].red.profiles.some(profile=>profile.hero==="卢雅那"&&profile.lane==="farm"),"卢雅娜没有归一到卢雅那的发育路");
    assertion(results[5].blue.profiles.some(profile=>profile.hero==="蚩奼"),"蚩姹没有归一到蚩奼");
    const geya=results[0].red.profiles.find(profile=>profile.hero==="戈娅"),sunce=results[0].red.profiles.find(profile=>profile.hero==="孙策");
    assertion(geya.meta.tier!=="低样本"&&geya.meta.tier!=="证据不足","足量样本的戈娅仍被标成低样本",geya.meta.tier);
    assertion(sunce.meta.tier==="低样本","小样本的孙策没有标成低样本",sunce.meta.tier);
    const invadeHigh=ctx.api().evaluate(evaluationDraft("廉颇","裴擒虎","王昭君","后羿","张飞"),evaluationDraft("吕布","镜","弈星","公孙离","牛魔"));
    const invadeLow=ctx.api().evaluate(evaluationDraft("廉颇","梦奇","王昭君","后羿","张飞"),evaluationDraft("吕布","镜","弈星","公孙离","牛魔"));
    assertion(invadeHigh.blue.audit.duties.invade>invadeLow.blue.audit.duties.invade+.8,"野区入侵没有拉开打野差异",`${invadeHigh.blue.audit.duties.invade} / ${invadeLow.blue.audit.duties.invade}`);
    const separated=results.filter(result=>["blue","red"].some(side=>Math.abs(result[side].scoreBreakdown.dutyConcurrency)>.001||Math.abs(result[side].scoreBreakdown.phaseWindows)>.001)).length;
    assertion(separated>=4,"六场真实对局里职责或时间窗仍然几乎全是零",String(separated));
    const invadeValues=results.flatMap(result=>[result.blue.audit.duties.invade,result.red.audit.duties.invade]);
    assertion(Math.max(...invadeValues)-Math.min(...invadeValues)>2,"野区入侵在真实对局里没有拉开",invadeValues.map(value=>value.toFixed(2)).join(","));
    const defs=ctx.defs(),lu=defs.heroes.find(hero=>hero.name==="卢雅那"),wang=defs.heroes.find(hero=>hero.name==="王维");
    assertion(lu.roles.includes("射手")&&lu.lanes.includes("farm")&&!lu.lanes.includes("roam"),"卢雅那不是射手发育路");
    assertion(wang&&wang.roles.includes("法师")&&wang.lanes.includes("mid"),"王维不是已收录的中路法师");
    assertion(ctx.api().coverage().mechanicCalibration["赵云"].status==="verified","赵云机制画像仍是未导入");
    assertion(ctx.api().coverage().professional["莱西奥"].status==="notImported"&&ctx.api().coverage().professional["莱西奥"].note.includes("不估算"),"莱西奥职业样本被写成了精确或估算");
    assertion(!ctx.api().evaluate(evaluationDraft("阿轲","镜","王昭君","后羿","张飞"),evaluationDraft("吕布","镜","弈星","公孙离","牛魔")).blue.positionViability.professionalReady,"阿轲对抗路被放行");
    assertion(!ctx.api().evaluate(evaluationDraft("廉颇","镜","达摩","后羿","张飞"),evaluationDraft("吕布","镜","弈星","公孙离","牛魔")).blue.positionViability.professionalReady,"达摩中路被放行");
  });

  await runCase(suite,"取胜条件点名本阵容英雄且双方不同",()=>{
    const fixture=ctx.reset(),game=fixture.games[0];
    game.blue.picks=evaluationDraft("廉颇","裴擒虎","王昭君","后羿","张飞");
    game.red.picks=evaluationDraft("曹操","镜","海诺","戈娅","庄周");
    game.stepIndex=20;game.complete=true;
    ctx.api().replaceState(fixture);ctx.win().showDraftEvaluation();
    try{
      const cards=[...ctx.win().document.querySelectorAll(".reportCard")];
      const blue=cards.find(card=>card.querySelector("h3")?.textContent.includes("蓝方的取胜条件")),red=cards.find(card=>card.querySelector("h3")?.textContent.includes("红方的取胜条件"));
      const blueText=blue?.textContent||"",redText=red?.textContent||"";
      assertion(blueText.includes("裴擒虎")&&blueText.includes("后羿"),"蓝方取胜条件没有点名本阵容",blueText);
      assertion(redText.includes("镜")&&redText.includes("戈娅"),"红方取胜条件没有点名本阵容",redText);
      assertion(blueText!==redText,"双方取胜条件仍然是同一套模板");
      assertion(!blueText.includes("undefined")&&!blueText.includes("NaN")&&!redText.includes("undefined")&&!redText.includes("NaN"),"取胜条件出现非法文本");
    }finally{ctx.win().closeModal();}
  });

  await runCase(suite,"通用规则 Schema 完整且不依赖英雄名",()=>{
    const rules=defs().threatResponseRules,audit=ctx.api().auditThreatRules(),conditionalAudit=ctx.api().auditConditionalRules();
    assertion(rules.length>=5,"通用威胁规则不足五类");
    assertion(new Set(rules.map(rule=>rule.id)).size===rules.length,"通用威胁规则 ID 重复");
    assertion(rules.every(rule=>rule.id&&rule.label&&rule.group),"规则缺少 ID、名称或分组");
    assertion(rules.every(rule=>!("hero" in rule)&&!("heroesAny" in rule)&&!("heroesAll" in rule)),"通用规则包含英雄名条件");
    assertion(audit.passed&&audit.errors.length===0,"规则 Schema 审计失败",JSON.stringify(audit.errors));
    assertion(conditionalAudit.passed&&conditionalAudit.errors.length===0,"旧条件规则 Schema 审计失败",JSON.stringify(conditionalAudit.errors));
    const broken=clone(rules);broken[0].threat.weights.unknownMetric=.1;
    const rejected=ctx.api().auditThreatRules(broken);
    assertion(!rejected.passed&&rejected.errors.some(error=>error.includes("unknownMetric")),"拼错的指标没有被 Schema 审计拒绝");
  });

  await runCase(suite,"无对应威胁时不会因高应对能力额外加分",()=>{
    const result=ctx.api().threatResponse(syntheticSide(9),syntheticSide(4));
    assertion(result.total===0,"无威胁时产生了关系加分或扣分",JSON.stringify(result));
    assertion(result.entries.length===0,"无威胁时输出了有效扣分关系");
  });

  await runCase(suite,"剩余压力对威胁和应对保持单调",()=>{
    const enemyHigh=syntheticSide(9),low=ctx.api().threatResponse(syntheticSide(3),enemyHigh),mid=ctx.api().threatResponse(syntheticSide(5.5),enemyHigh),high=ctx.api().threatResponse(syntheticSide(8.5),enemyHigh);
    assertion(low.total<=mid.total&&mid.total<=high.total,"提高应对能力反而增加处罚",`${low.total},${mid.total},${high.total}`);
    assertion(high.total<=0,"充分应对产生了正向奖励");
    const allyLow=syntheticSide(3),enemyLow=ctx.api().threatResponse(allyLow,syntheticSide(5)),enemyMid=ctx.api().threatResponse(allyLow,syntheticSide(7)),enemyMax=ctx.api().threatResponse(allyLow,syntheticSide(10));
    assertion(Math.abs(enemyLow.total)<=Math.abs(enemyMid.total)&&Math.abs(enemyMid.total)<=Math.abs(enemyMax.total),"提高威胁强度反而减轻处罚");
  });

  await runCase(suite,"规则分组去重且合并 Counter 后不越界",()=>{
    const cap=defs().scoringCaps.counter,result=ctx.api().threatResponse(syntheticSide(0),syntheticSide(10),-2.7),groups=result.entries.map(item=>item.group);
    assertion(new Set(groups).size===groups.length,"同一威胁组被重复结算",groups.join(","));
    assertion(-2.7+result.total>=-cap-1e-9,"通用关系使 Counter 低于总下限",String(result.total));
    assertion(result.total<=0,"未解决威胁产生了正分");
    finiteTree(result,"threatResponse");
  });

  await runCase(suite,"真实阵容中保护与反开能够降低切后处罚",()=>{
    const enemy=evaluationDraft("关羽","镜","不知火舞","公孙离","鬼谷子");
    const exposed=ctx.api().evaluate(evaluationDraft("芈月","韩信","嬴政","后羿","瑶"),enemy).blue;
    const protectedTeam=ctx.api().evaluate(evaluationDraft("白起","赵云","王昭君","后羿","张飞"),enemy).blue;
    const exposedEntry=exposed.threatResponse.diagnostics.find(item=>item.group==="entry-pressure"),protectedEntry=protectedTeam.threatResponse.diagnostics.find(item=>item.group==="entry-pressure");
    assertion(exposedEntry&&exposedEntry.penalty<0,"高切后阵容未触发通用切后压力");
    assertion(protectedEntry&&protectedEntry.penalty>=exposedEntry.penalty,"补足保护后切后处罚没有下降",`${exposedEntry.penalty} -> ${protectedEntry?.penalty}`);
    assertion(Math.abs(exposed.scoreBreakdown.counter-(exposed.rules.channels.counter+exposed.threatResponse.total))<1e-8,"通用关系未正确进入 Counter 账本");
  });

  await runCase(suite,"评分账本闭合且裁剪规则没有幽灵效果",()=>{
    const result=ctx.api().evaluate(evaluationDraft("廉颇","镜","王昭君","后羿","张飞"),evaluationDraft("关羽","澜","不知火舞","公孙离","鬼谷子")),weights=defs().dimensionWeights,cap=defs().scoringCaps.counter;
    for(const team of [result.blue,result.red]){
      const base=Object.entries(weights).reduce((sum,[key,weight])=>sum+team.baseDims[key]*weight,0);
      const adjustments=Object.entries(team.scoreBreakdown).filter(([key])=>key!=="baseStructure").reduce((sum,[,value])=>sum+value,0);
      assertion(Math.abs(team.scoreBreakdown.baseStructure-base)<1e-8,"条件维度被重复计入基础分");
      assertion(Math.abs(team.powerAdjust-adjustments)<1e-8&&Math.abs(team.finalScore-(base+adjustments))<1e-8,"评分账本无法闭合");
      assertion(team.rules.triggered.every(rule=>Number.isFinite(rule.scoreAdjust)&&Math.abs(rule.scoreAdjust)>.000001&&rule.effectScale>0&&rule.effectScale<=1),"存在零分规则或未按裁剪比例缩放的效果");
      for(const channel of ["synergy","counter"]){const sum=team.rules.triggered.filter(rule=>rule.channel===channel).reduce((total,rule)=>total+rule.scoreAdjust,0);assertion(Math.abs(sum-team.rules.channels[channel])<1e-8,`${channel} 频道与有效规则之和不一致`);}
      assertion(team.scoreBreakdown.counter>=-cap-1e-8&&team.scoreBreakdown.counter<=cap+1e-8,"Counter 总账越界");
    }
  });

  await runCase(suite,"蓝红互换与 Pick 数组换序不改变评价",()=>{
    const a=evaluationDraft("廉颇","镜","王昭君","后羿","张飞"),b=evaluationDraft("吕布","赵云","弈星","公孙离","牛魔");
    const ab=ctx.api().evaluate(a,b),ba=ctx.api().evaluate(b,a),permuted=ctx.api().evaluate([a[3],a[0],a[4],a[1],a[2]],[b[2],b[4],b[0],b[3],b[1]]);
    assertion(Math.abs(ab.rawScoreDiff+ba.rawScoreDiff)<1e-8,"蓝红互换后原始分差不对称");
    assertion(equal(ab.blue.scoreBreakdown,ba.red.scoreBreakdown)&&equal(ab.red.scoreBreakdown,ba.blue.scoreBreakdown),"蓝红互换后评分账本不对称");
    assertion(Math.abs(ab.blue.finalScore-permuted.blue.finalScore)<1e-8&&Math.abs(ab.red.finalScore-permuted.red.finalScore)<1e-8,"Pick 数组顺序改变最终分数");
    assertion(equal(relationSignature(ab.blue),relationSignature(permuted.blue))&&equal(relationSignature(ab.red),relationSignature(permuted.red)),"Pick 数组顺序改变关系解析结果");
  });

  await runCase(suite,"评审是纯函数且所有数值保持有限",()=>{
    const blue=evaluationDraft("廉颇","镜","王昭君","后羿","张飞"),red=evaluationDraft("关羽","澜","不知火舞","公孙离","鬼谷子"),before=clone({blue,red});
    const first=ctx.api().evaluate(blue,red),signature=JSON.stringify(first);
    for(let i=0;i<10;i++) assertion(JSON.stringify(ctx.api().evaluate(blue,red))===signature,"连续评审出现累积状态");
    assertion(equal({blue,red},before),"评审修改了输入 Pick 数据");
    finiteTree(first,"evaluation");
  });

  await runCase(suite,"未导入英雄的机制数值保持中性，替换同类英雄不改变评审分数",()=>{
    const api=ctx.api(),heroes=api.definitions().heroes,neutral=api.definitions().mechanicNeutral,evidence=api.coverage().mechanics;
    const pending=heroes.filter(hero=>evidence[hero.name]?.status==="notImported");
    assertion(pending.length>=4,"未导入英雄不足 4 名");
    const lanes=["top","jungle","mid","farm","roam"];
    const sameLane=(hero,lane)=>hero.primaryLane===lane||(hero.lanes||[]).includes(lane);
    const picks=[];
    for(const lane of lanes){
      const hero=pending.find(item=>sameLane(item,lane)&&!picks.some(pick=>pick.hero===item.name));
      assertion(hero,`${lane} 没有可放的未导入英雄`);
      picks.push({hero:hero.name,lane});
    }
    const reviewed=ctx.api().evaluate(picks,picks.map(pick=>({...pick})));
    for(const profile of reviewed.blue.profiles){
      assertion(profile.mechanics.evidence.status==="notImported",`${profile.hero} 不是未导入`);
      for(const [group,numbers] of Object.entries(neutral)){
        for(const [key,value] of Object.entries(numbers)) assertion(profile.mechanics[group][key]===value,`${profile.hero} 的 ${group}.${key} 不是中性值`);
      }
    }
    const replacements=pending.filter(hero=>hero.name!==picks[0].hero&&sameLane(hero,picks[0].lane)).slice(0,8);
    assertion(replacements.length>=3,"可替换的未导入英雄不足 3 名");
    for(const replacement of replacements){
      const swapped=picks.map((pick,index)=>index===0?{hero:replacement.name,lane:pick.lane}:pick);
      const again=ctx.api().evaluate(swapped,picks);
      assertion(again.blue.finalScore===reviewed.blue.finalScore&&again.rawScoreDiff===reviewed.rawScoreDiff,`把${picks[0].hero}换成${replacement.name}改变了评审分数`,JSON.stringify({before:reviewed.blue.finalScore,after:again.blue.finalScore,rawBefore:reviewed.rawScoreDiff,rawAfter:again.rawScoreDiff}));
    }
    const template=Object.entries(evidence).find(([,record])=>record.source==="template");
    assertion(template&&String(template[1].method).includes("模板先验"),"模板展开的画像没有标明模板先验");
    const handReviewed=evidence["公孙离"];
    assertion(handReviewed&&handReviewed.source==="reviewed"&&!String(handReviewed.method).includes("模板先验"),"逐项校准被标成模板先验",JSON.stringify(handReviewed));
  });

  await runCase(suite,"同一胜率下越近的赛事权重越大，版本生效前再乘旧版本权重",()=>{
    const api=ctx.api(),patch=api.patchContext();
    assertion(patch.evaluatedAt==="2026-07-21"&&patch.evaluatedAt===api.definitions().professionalDataCoverage.dataWindow.end,"评估日没有使用最近一年窗口的结束日期");
    const near=api.eventWeight({dataEnd:"2026-07-11",picks:20,wins:12}),far=api.eventWeight({dataEnd:"2026-04-11",picks:20,wins:12});
    assertion(near>far,"结束日期更近的赛事权重没有更大");
    const before="2026-06-24",onPatch="2026-06-25";
    assertion(Math.abs(api.eventWeight({dataEnd:before})/api.recencyWeight(before)-patch.previousPatchWeight)<1e-12,"生效前的赛事没有按旧版本权重降低");
    assertion(Math.abs(api.eventWeight({dataEnd:onPatch})/api.recencyWeight(onPatch)-patch.currentPatchWeight)<1e-12,"生效当日没有使用当前版本权重");
    const high=end=>({picks:20,wins:16,dataEnd:end}),low=end=>({picks:20,wins:8,dataEnd:end});
    const nearHigh=api.aggregateEvents([high("2026-07-11"),low("2026-01-11")]),nearLow=api.aggregateEvents([low("2026-07-11"),high("2026-01-11")]);
    assertion(nearHigh.rawPicks===nearLow.rawPicks&&nearHigh.rate>nearLow.rate,"同样的总胜率，把高胜率放在更近的赛事时汇总胜率没有更高");
  });

  await runCase(suite,"固定种子多阵容压力测试保持对称和有限",()=>{
    const lanes=["top","jungle","mid","farm","roam"],heroes=defs().heroes,cap=defs().scoringCaps.counter,dutyCap=defs().scoringCaps.dutyConcurrency,ownershipCoverage={resolvedByBackup:0,naturallyResolved:0,absoluteGap:0};
    const makeDraft=(seed,used)=>lanes.map((lane,laneIndex)=>{
      const pool=heroes.filter(hero=>hero.lanes.includes(lane));
      for(let offset=0;offset<pool.length;offset++){
        const hero=pool[(seed*17+laneIndex*23+offset*7)%pool.length];
        if(!used.has(hero.name)){used.add(hero.name);return {hero:hero.name,lane};}
      }
      throw new Error(`${lane} 没有可用于压力测试的唯一英雄`);
    });
    for(let seed=1;seed<=36;seed++){
      const used=new Set(),blue=makeDraft(seed,used),red=makeDraft(seed+41,used),ab=ctx.api().evaluate(blue,red),ba=ctx.api().evaluate(red,blue);
      finiteTree(ab,`seed-${seed}`);
      assertion(Math.abs(ab.rawScoreDiff+ba.rawScoreDiff)<1e-8,`种子 ${seed} 蓝红互换不对称`);
      for(const team of [ab.blue,ab.red]){
        const groups=team.threatResponse.entries.map(item=>item.group);
        assertion(new Set(groups).size===groups.length,`种子 ${seed} 存在重复关系组`);
        assertion(team.scoreBreakdown.counter>=-cap-1e-8&&team.scoreBreakdown.counter<=cap+1e-8,`种子 ${seed} Counter 越界`);
        assertion(team.scoreBreakdown.dutyConcurrency<=1e-8&&team.scoreBreakdown.dutyConcurrency>=-dutyCap-1e-8,`种子 ${seed} 职责并发越界`);
        assertion(Math.abs(team.dutyOwnership.relations.reduce((sum,item)=>sum+item.penalty,0)-team.scoreBreakdown.dutyConcurrency)<1e-8,`种子 ${seed} 职责关系与账本不闭合`);
        const activeGroups=team.dutyOwnership.relations.filter(item=>item.penalty<-.000001).map(item=>item.stackGroup);
        assertion(new Set(activeGroups).size===activeGroups.length,`种子 ${seed} 同组职责冲突重复计分`);
        for(const relation of team.dutyOwnership.relations){
          if(relation.status==="resolved-by-backup")ownershipCoverage.resolvedByBackup++;
          else if(relation.status==="naturally-resolved")ownershipCoverage.naturallyResolved++;
          else if(relation.status==="absolute-gap")ownershipCoverage.absoluteGap++;
          const aggregateGap=relation.soloAssignments.some(owner=>team.audit.duties[owner.duty]<owner.threshold);
          /* 2026-11-16 产品规则：绝对职责缺口必须进入职责账本一次；同组去重已由 activeGroups 断言覆盖。 */
          if(aggregateGap)assertion(["absolute-gap","overlap-suppressed"].includes(relation.status)&&relation.penalty<=0,`种子 ${seed} 的绝对职责缺口没有被职责层正确归类`);
        }
      }
    }
    assertion(ownershipCoverage.resolvedByBackup>0&&ownershipCoverage.naturallyResolved>0&&ownershipCoverage.absoluteGap>0,"真实阵容压力样本没有覆盖替补、自然分工与绝对缺口路径",JSON.stringify(ownershipCoverage));
  });

  await runCase(suite,"通用关系不能恢复不受支持的位置",()=>{
    const result=ctx.api().evaluate(evaluationDraft("阿轲","镜","达摩","后羿","张飞"),evaluationDraft("吕布","赵云","王昭君","公孙离","牛魔"));
    const ake=result.blue.profiles.find(profile=>profile.hero==="阿轲"),damo=result.blue.profiles.find(profile=>profile.hero==="达摩");
    assertion(ake.fit.category==="unsupported"&&!ake.fit.hardGatePassed,"阿轲对抗路没有被矩阵与硬门槛共同否决");
    assertion(damo.fit.category==="unsupported"&&!damo.fit.hardGatePassed,"达摩中路没有被矩阵与硬门槛共同否决");
    assertion(!result.blue.positionViability.professionalReady,"通用关系错误恢复了绝对位置可用性");
  });

  await runCase(suite,"报告显示通用关系且没有幽灵规则或非法数值",()=>{
    const fixture=ctx.reset(),game=fixture.games[0];
    game.blue.picks=evaluationDraft("芈月","韩信","嬴政","后羿","瑶");game.red.picks=evaluationDraft("关羽","镜","不知火舞","公孙离","鬼谷子");game.stepIndex=20;game.complete=true;
    ctx.api().replaceState(fixture);ctx.win().showDraftEvaluation();
    const text=ctx.win().document.querySelector("#modal").textContent;
    assertion(text.includes("未解决威胁"),"报告没有展示通用威胁—应对关系");
    assertion(!text.includes("undefined")&&!text.includes("NaN")&&!text.includes("+0.00"),"报告出现非法数值或幽灵规则");
    ctx.win().closeModal();
  });
}

async function phaseSuite(ctx,suite){
  const defs=()=>ctx.defs(),heroes=["A","B","C","D","E"];
  const curveMatrix=(curve={early:6,mid:6,late:6},patches={})=>Object.fromEntries(heroes.map(hero=>[hero,{...curve,...(patches[hero]||{})}]));
  const aggregateSignals=(value=6,patches={})=>Object.fromEntries(defs().phaseSignalKeys.map(key=>[key,key in patches?patches[key]:value]));
  const analyze=(matrix,signalValue=6,signalPatches={},rules)=>ctx.api().phaseWindows(matrix,rules,{aggregateSignals:aggregateSignals(signalValue,signalPatches)});
  const penaltySum=result=>Object.values(result.phases||{}).reduce((sum,item)=>sum+Number(item.penalty||0),0)+(result.transitions||[]).reduce((sum,item)=>sum+Number(item.penalty||0),0);
  const numericSignature=result=>({
    phases:Object.fromEntries(Object.entries(result.phases||{}).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,["potential","activation","conversion","realized","rawPenalty","penalty"].map(field=>Number(item[field]||0).toFixed(8))])),
    transitions:(result.transitions||[]).map(item=>`${item.id}:${item.status}:${Number(item.rawPenalty||0).toFixed(8)}:${Number(item.penalty||0).toFixed(8)}`).sort(),
    rawTotal:Number(result.rawTotal||0).toFixed(8),scoreAdjust:Number(result.scoreAdjust||0).toFixed(8)
  });
  const hasHeroSelector=value=>{
    if(!value||typeof value!=="object")return false;
    return Object.entries(value).some(([key,child])=>key.toLowerCase().includes("hero")||hasHeroSelector(child));
  };

  await runCase(suite,"时间窗规则 Schema 完整且不包含英雄名",()=>{
    const phases=defs().phaseKeys,signals=defs().phaseSignalKeys,rules=defs().phaseWindowRules,audit=ctx.api().auditPhaseRules();
    assertion(equal(phases,["early","mid","late"]),"时间窗必须完整覆盖前中后期",JSON.stringify(phases));
    assertion(Array.isArray(signals)&&signals.length>=10,"时间窗通用信号不足",JSON.stringify(signals));
    for(const key of ["lanePriority","midPriority","invade","waveClear","objectiveControl","engage","visionPressure","sustainedDamage","protection","frontLine","mobility","followUp"])assertion(signals.includes(key),`时间窗缺少通用信号 ${key}`);
    assertion(rules.length===3&&new Set(rules.map(rule=>rule.id)).size===3,"时间窗规则必须是三个唯一阶段");
    assertion(new Set(rules.map(rule=>rule.phase)).size===3&&phases.every(phase=>rules.some(rule=>rule.phase===phase)),"时间窗规则阶段缺失或重复");
    assertion(rules.every(rule=>rule.label&&rule.activation?.weights&&rule.conversion?.weights&&!hasHeroSelector(rule)),"时间窗规则缺少结构或包含英雄名条件");
    assertion(audit.passed&&audit.errors.length===0,"时间窗规则 Schema 审计失败",JSON.stringify(audit.errors));

    const unknown=clone(rules),firstKey=Object.keys(unknown[0].activation.weights)[0],weight=unknown[0].activation.weights[firstKey];delete unknown[0].activation.weights[firstKey];unknown[0].activation.weights.unknownMetric=weight;
    const unknownAudit=ctx.api().auditPhaseRules(unknown);
    assertion(!unknownAudit.passed&&unknownAudit.errors.some(error=>error.includes("unknownMetric")),"未知时间窗信号没有被拒绝",JSON.stringify(unknownAudit.errors));
    const heroSpecific=clone(rules);heroSpecific[0].conditions={selector:{heroName:"测试英雄"}};const heroAudit=ctx.api().auditPhaseRules(heroSpecific);
    assertion(!heroAudit.passed&&heroAudit.errors.some(error=>error.includes("heroName")),"嵌套英雄名条件没有被拒绝",JSON.stringify(heroAudit.errors));
    const duplicate=clone(rules);duplicate.push({...clone(rules[0]),id:"duplicate-phase"});const duplicateAudit=ctx.api().auditPhaseRules(duplicate);
    assertion(!duplicateAudit.passed&&duplicateAudit.errors.some(error=>error.includes("重复")),"重复阶段没有被 Schema 审计拒绝",JSON.stringify(duplicateAudit.errors));
    const unknownLane=clone(defs().phasePositionWeights);unknownLane.unknownLane=clone(unknownLane.top);const laneAudit=ctx.api().auditPhaseRules(undefined,unknownLane);
    assertion(!laneAudit.passed&&laneAudit.errors.some(error=>error.includes("unknownLane")),"未知位置权重没有被 Schema 审计拒绝",JSON.stringify(laneAudit.errors));
    const unknownPhase=clone(defs().phasePositionWeights);unknownPhase.top.overtime=clone(unknownPhase.top.early);const phaseAudit=ctx.api().auditPhaseRules(undefined,unknownPhase);
    assertion(!phaseAudit.passed&&phaseAudit.errors.some(error=>error.includes("overtime")),"未知位置阶段没有被 Schema 审计拒绝",JSON.stringify(phaseAudit.errors));
    const invalidPath=clone(defs().phasePositionWeights);invalidPath.top.early[0][0]=42;const pathAudit=ctx.api().auditPhaseRules(undefined,invalidPath);
    assertion(!pathAudit.passed&&pathAudit.errors.some(error=>error.includes("无效机制路径")),"非字符串机制路径没有被安全拒绝",JSON.stringify(pathAudit.errors));
  });

  await runCase(suite,"阶段潜力对自身时间窗保持单调且相互隔离",()=>{
    const base=analyze(curveMatrix({early:6,mid:6,late:6}),8),earlyRaised=analyze(curveMatrix({early:8,mid:6,late:6}),8);
    assertion(earlyRaised.phases.early.potential>base.phases.early.potential,"提高前期曲线没有提高前期潜力");
    assertion(earlyRaised.phases.early.realized>=base.phases.early.realized,"提高前期曲线反而降低兑现强度");
    for(const phase of ["mid","late"]){
      assertion(Math.abs(earlyRaised.phases[phase].potential-base.phases[phase].potential)<1e-9,`提高前期曲线污染 ${phase} 潜力`);
      assertion(Math.abs(earlyRaised.phases[phase].realized-base.phases[phase].realized)<1e-9,`提高前期曲线污染 ${phase} 兑现值`);
    }
    assertion(earlyRaised.scoreAdjust<=0&&base.scoreAdjust<=0,"时间窗模型产生了正向奖励");
  });

  await runCase(suite,"强势期缺少兑现会受罚且补足信号只能减罚",()=>{
    const matrix=curveMatrix({early:9,mid:5,late:5}),blocked=analyze(matrix,2),enabled=analyze(matrix,9);
    assertion(blocked.phases.early.penalty<0&&blocked.scoreAdjust<0,"高前期潜力但低兑现没有产生处罚",JSON.stringify(blocked.phases.early));
    assertion(enabled.phases.early.realized>blocked.phases.early.realized,"补足通用信号没有提高前期兑现值");
    assertion(enabled.scoreAdjust>blocked.scoreAdjust&&enabled.scoreAdjust<=0,"补足兑现能力没有减罚或错误转成正分",`${blocked.scoreAdjust} -> ${enabled.scoreAdjust}`);
  });

  await runCase(suite,"绝对强弱不在时间窗账本重复计分",()=>{
    const weak=analyze(curveMatrix({early:2,mid:2,late:2}),2),strong=analyze(curveMatrix({early:9,mid:9,late:9}),9);
    assertion(weak.scoreAdjust===0,"全面弱势被时间窗模型重复处罚",JSON.stringify(weak));
    assertion(strong.scoreAdjust===0,"全面强势被时间窗模型重复奖励或处罚",JSON.stringify(strong));
    assertion(Object.values(weak.phases).every(item=>item.penalty===0)&&Object.values(strong.phases).every(item=>item.penalty===0),"没有错配的阶段仍进入处罚账本");
  });

  await runCase(suite,"前后强而中期断层会被识别",()=>{
    const broken=analyze(curveMatrix({early:8,mid:3,late:8}),8),filled=analyze(curveMatrix({early:8,mid:8,late:8}),8);
    const gap=broken.transitions.find(item=>item.status==="dead-window");
    assertion(gap&&gap.penalty<0&&broken.scoreAdjust<0,"中期断层没有形成可解释处罚",JSON.stringify(broken.transitions));
    assertion(filled.scoreAdjust>broken.scoreAdjust&&filled.scoreAdjust===0,"补齐中期曲线没有消除断层处罚",`${broken.scoreAdjust} -> ${filled.scoreAdjust}`);
    assertion(!(filled.transitions||[]).some(item=>item.status==="dead-window"&&item.penalty<0),"平滑曲线仍被识别为中期断层");
  });

  await runCase(suite,"结构覆盖按有效权重部分去重且不制造二次断层",()=>{
    const signals=aggregateSignals(2),matrix=curveMatrix({early:9,mid:5,late:5}),base=ctx.api().phaseWindows(matrix,undefined,{aggregateSignals:signals}),partial=ctx.api().phaseWindows(matrix,undefined,{aggregateSignals:signals,coveredSignals:["visionPressure"]});
    assertion(partial.phases.early.coverageRatio>0&&partial.phases.early.coverageRatio<1,"单个低权重覆盖被错误视为整段覆盖",JSON.stringify(partial.phases.early));
    assertion(partial.phases.early.penalty<0&&partial.phases.early.penalty>base.phases.early.penalty,"部分同源覆盖没有按比例减罚",`${base.phases.early.penalty} -> ${partial.phases.early.penalty}`);
    assertion(partial.phases.early.status==="partly-covered","部分覆盖状态未被准确记录",partial.phases.early.status);
    const flat=ctx.api().phaseWindows(curveMatrix({early:8,mid:8,late:8}),undefined,{aggregateSignals:aggregateSignals(0)});
    assertion(!flat.transitions.some(item=>item.status==="dead-window"&&item.penalty<0),"同一 readiness 缺口被阶段错配与中期断层重复计分",JSON.stringify(flat.transitions));
  });

  await runCase(suite,"主动方经过均势后反转仍能被识别",()=>{
    const side=values=>({phases:Object.fromEntries(defs().phaseKeys.map(phase=>[phase,{realized:values[phase]}]))}),comparison=ctx.api().comparePhaseWindows(side({early:6,mid:5,late:4}),side({early:5,mid:5,late:6}));
    assertion(comparison.crossovers.length===1,"跨均势窗口的主动方反转没有被识别",JSON.stringify(comparison));
    assertion(comparison.crossovers[0].from==="early"&&comparison.crossovers[0].to==="late"&&comparison.crossovers[0].throughContested,"跨均势反转的阶段或标记错误",JSON.stringify(comparison.crossovers[0]));
  });

  await runCase(suite,"英雄标识、矩阵顺序和规则顺序不改变时间窗结果",()=>{
    const source=curveMatrix({early:6,mid:6,late:6},{A:{early:9},B:{mid:8},C:{late:9}}),snapshot=clone(source),forward=analyze(source,7),reverse=analyze(Object.fromEntries(Object.entries(source).reverse()),7),ruleReverse=analyze(source,7,{},[...defs().phaseWindowRules].reverse());
    const renamed=Object.fromEntries(Object.entries(source).map(([hero,curve],index)=>[`测试槽位${index+1}`,curve])),renameResult=analyze(renamed,7);
    assertion(equal(numericSignature(forward),numericSignature(reverse)),"英雄矩阵顺序改变时间窗结果");
    assertion(equal(numericSignature(forward),numericSignature(ruleReverse)),"规则顺序改变时间窗结果");
    assertion(equal(numericSignature(forward),numericSignature(renameResult)),"只更改英雄标识就改变时间窗数值");
    assertion(equal(source,snapshot),"时间窗分析修改了输入矩阵");
  });

  await runCase(suite,"时间窗处罚封顶后诊断与总账仍闭合",()=>{
    const cap=defs().scoringCaps.phaseWindows,rules=clone(defs().phaseWindowRules);
    rules.forEach(rule=>{rule.maxPenalty=cap;rule.evidence.confidence=1;});
    const result=analyze(curveMatrix({early:10,mid:10,late:10}),0,{},rules);
    assertion(result.rawTotal<-cap&&result.scale>0&&result.scale<1,"封顶探针没有触发按比例裁剪",JSON.stringify({rawTotal:result.rawTotal,scale:result.scale}));
    assertion(Math.abs(result.scoreAdjust+cap)<1e-9,"时间窗总处罚没有正确封顶",String(result.scoreAdjust));
    assertion(Math.abs(penaltySum(result)-result.scoreAdjust)<1e-9,"裁剪后阶段诊断与总账不闭合",`${penaltySum(result)} / ${result.scoreAdjust}`);
  });

  await runCase(suite,"非法时间窗矩阵和团队信号会快速失败",()=>{
    const missing=curveMatrix();delete missing.A.mid;let missingError="";try{analyze(missing,6);}catch(error){missingError=String(error.message||error);}
    assertion(missingError.includes("mid")&&(/有限数值|0.?10/.test(missingError)),"缺失阶段值没有快速失败",missingError);
    const outOfRange=curveMatrix();outOfRange.A.late=11;let rangeError="";try{analyze(outOfRange,6);}catch(error){rangeError=String(error.message||error);}
    assertion(rangeError.includes("late")&&(/0.?10|范围/.test(rangeError)),"越界阶段值没有快速失败",rangeError);
    const unknownSignals=aggregateSignals(6);unknownSignals.unknownMetric=5;let signalError="";try{ctx.api().phaseWindows(curveMatrix(),undefined,{aggregateSignals:unknownSignals});}catch(error){signalError=String(error.message||error);}
    assertion(signalError.includes("unknownMetric"),"未知团队信号没有快速失败",signalError);
  });

  await runCase(suite,"真实前期阵容与后期阵容形成阶段交叉且蓝红对称",()=>{
    // 2026-07-21 手工机制校准后，旧样本（狂铁/裴擒虎/周瑜/公孙离/东皇太一 对 吕布/露娜/嬴政/后羿/孙膑）的后期兑现被反转：
    // 狂铁、公孙离的后期曲线升到 7.2 以上，孙膑仍是前期更高。下面改用当前校准曲线仍分属前后期的已核实英雄，比较符仍是严格大于。
    const early=evaluationDraft("蚩奼","裴擒虎","不知火舞","公孙离","钟馗"),late=evaluationDraft("曹操","阿古朵","海诺","后羿","庄周"),forward=ctx.api().evaluate(early,late),swapped=ctx.api().evaluate(late,early),permuted=ctx.api().evaluate([early[3],early[0],early[4],early[1],early[2]],[late[2],late[4],late[0],late[3],late[1]]);
    assertion(forward.blue.phaseWindows.phases.early.realized>forward.red.phaseWindows.phases.early.realized,"前期阵容没有取得前期兑现优势");
    assertion(forward.red.phaseWindows.phases.late.realized>forward.blue.phaseWindows.phases.late.realized,"后期阵容没有取得后期兑现优势");
    assertion(Math.abs(forward.rawScoreDiff+swapped.rawScoreDiff)<1e-8,"蓝红互换后总分差不对称");
    assertion(equal(forward.blue.phaseWindows,swapped.red.phaseWindows)&&equal(forward.red.phaseWindows,swapped.blue.phaseWindows),"蓝红互换后时间窗模型不对称");
    assertion(equal(forward.blue.phaseWindows,permuted.blue.phaseWindows)&&equal(forward.red.phaseWindows,permuted.red.phaseWindows),"Pick 数组换序改变时间窗结果");
  });

  await runCase(suite,"时间窗接入独立负向账本且不恢复非法分路",()=>{
    const result=ctx.api().evaluate(evaluationDraft("阿轲","镜","达摩","后羿","张飞"),evaluationDraft("吕布","赵云","王昭君","公孙离","牛魔")),team=result.blue,cap=defs().scoringCaps.phaseWindows;
    const ake=team.profiles.find(profile=>profile.hero==="阿轲"),damo=team.profiles.find(profile=>profile.hero==="达摩");
    assertion(ake.fit.category==="unsupported"&&!ake.fit.hardGatePassed,"时间窗模型错误放行阿轲对抗路");
    assertion(damo.fit.category==="unsupported"&&!damo.fit.hardGatePassed,"时间窗模型错误放行达摩中路");
    assertion(!team.positionViability.professionalReady,"时间窗模型恢复了非法分路的职业可用性");
    assertion(team.phaseWindows&&Number.isFinite(team.scoreBreakdown.phaseWindows)&&team.scoreBreakdown.phaseWindows<=0&&team.scoreBreakdown.phaseWindows>=-cap,"时间窗独立账本无效或越界");
    assertion(Math.abs(team.phaseWindows.scoreAdjust-team.scoreBreakdown.phaseWindows)<1e-9,"时间窗结果与独立账本不一致");
    const adjustments=Object.entries(team.scoreBreakdown).filter(([key])=>key!=="baseStructure").reduce((sum,[,value])=>sum+value,0);
    assertion(Math.abs(team.finalScore-(team.scoreBreakdown.baseStructure+adjustments))<1e-8,"接入时间窗后评分账本不闭合");
  });

  await runCase(suite,"时间窗报告无重复、undefined、NaN 或负零",()=>{
    const fixture=ctx.reset(),game=fixture.games[0];game.blue.picks=evaluationDraft("狂铁","裴擒虎","周瑜","公孙离","东皇太一");game.red.picks=evaluationDraft("吕布","露娜","嬴政","后羿","孙膑");game.stepIndex=20;game.complete=true;
    ctx.api().replaceState(fixture);ctx.win().showDraftEvaluation();
    try{
      const modal=ctx.win().document.querySelector("#modal"),text=modal.textContent,card=[...modal.querySelectorAll(".reportCard")].find(item=>item.querySelector("h3")?.textContent.trim()==="强势窗口与节奏兑现"),lines=card?[...card.querySelectorAll("li")].map(item=>item.textContent.trim()):[],negativeZero=[...modal.querySelectorAll("td,li,.timeBox span,.timeBox strong")].map(item=>item.textContent.trim()).filter(value=>/(^|\s)-0(?:\.0+)?(?:\s|$)/.test(value));
      assertion(Boolean(card)&&lines.length>=3,"报告没有强势窗口与节奏兑现模块或三阶段内容");
      assertion(new Set(lines).size===lines.length,"时间窗报告出现重复结论",JSON.stringify(lines));
      assertion(!text.includes("undefined")&&!text.includes("NaN")&&negativeZero.length===0,"时间窗报告出现非法数值或负零",JSON.stringify(negativeZero));
      for(const label of ["前期","中期","后期"])assertion(lines.some(line=>line.includes(label)),`时间窗报告缺少${label}结论`);
    }finally{ctx.win().closeModal();}
  });
}

async function probabilitySuite(ctx,suite){
  const defs=()=>ctx.defs();
  const width=tendency=>tendency.range.blue.upper-tendency.range.blue.lower;
  const close=(actual,expected,tolerance=1e-8)=>Math.abs(actual-expected)<=tolerance;
  const numericTendencySignature=tendency=>({
    kind:tendency.kind,
    calibrationStatus:tendency.calibrationStatus,
    isOutcomeProbability:tendency.isOutcomeProbability,
    point:clone(tendency.point),
    range:clone(tendency.range),
    uncertainty:{
      data:{risk:tendency.uncertainty?.data?.risk,blueRisk:tendency.uncertainty?.data?.blueRisk,redRisk:tendency.uncertainty?.data?.redRisk},
      model:{risk:tendency.uncertainty?.model?.risk,blueRisk:tendency.uncertainty?.model?.blueRisk,redRisk:tendency.uncertainty?.model?.redRisk},
      position:{risk:tendency.uncertainty?.position?.risk,blueRisk:tendency.uncertainty?.position?.blueRisk,redRisk:tendency.uncertainty?.position?.redRisk},
      jointRisk:tendency.uncertainty?.jointRisk,
      evidenceCompleteness:tendency.uncertainty?.evidenceCompleteness,
      professionalComparable:tendency.uncertainty?.professionalComparable
    },
    presentation:clone(tendency.presentation),
    leader:tendency.leader,
    directionRobust:tendency.directionRobust,
    diagnostics:clone(tendency.diagnostics),
    validity:clone(tendency.validity),
    calibration:clone(tendency.calibration)
  });
  const assertRange=(tendency,label="结构倾向")=>{
    assertion(tendency&&typeof tendency==="object",`${label}缺少结构化结果`);
    assertion(typeof tendency.kind==="string"&&tendency.kind.length>0,`${label}缺少 kind`);
    assertion(typeof tendency.calibrationStatus==="string"&&tendency.calibrationStatus.length>0,`${label}缺少 calibrationStatus`);
    assertion(tendency.isOutcomeProbability===false,`${label}被错误标记为赛果概率`);
    assertion(tendency.range?.isStatistical===false&&tendency.range?.confidenceLevel===null,`${label}被错误标记为统计置信区间`);
    const {point,range}=tendency;
    for(const [key,value] of Object.entries({bluePoint:point?.blue,redPoint:point?.red,rawBlue:point?.rawBlue,rawRed:point?.rawRed,blueLower:range?.blue?.lower,blueUpper:range?.blue?.upper,redLower:range?.red?.lower,redUpper:range?.red?.upper}))assertion(Number.isFinite(value),`${label}.${key} 不是有限数值`,String(value));
    assertion(close(point.blue+point.red,100),`${label}蓝红点估计不互补`,JSON.stringify(point));
    assertion(close(point.rawBlue+point.rawRed,100),`${label}蓝红原始点估计不互补`,JSON.stringify(point));
    assertion(range.blue.lower<=point.blue&&point.blue<=range.blue.upper,`${label}蓝方点估计不在区间内`,JSON.stringify({point:point.blue,range:range.blue}));
    assertion(range.red.lower<=point.red&&point.red<=range.red.upper,`${label}红方点估计不在区间内`,JSON.stringify({point:point.red,range:range.red}));
    assertion(close(range.blue.lower+range.red.upper,100)&&close(range.blue.upper+range.red.lower,100),`${label}蓝红区间不镜像`,JSON.stringify(range));
    assertion(width(tendency)>=-1e-9,`${label}区间宽度为负`,String(width(tendency)));
    for(const [key,value] of Object.entries({dataRisk:tendency.uncertainty?.data?.risk,modelRisk:tendency.uncertainty?.model?.risk,positionRisk:tendency.uncertainty?.position?.risk,jointRisk:tendency.uncertainty?.jointRisk,evidenceCompleteness:tendency.uncertainty?.evidenceCompleteness,shrinkFactor:tendency.diagnostics?.shrinkFactor,effectiveDiff:tendency.diagnostics?.effectiveDiff,scoreRadius:tendency.diagnostics?.scoreRadius}))assertion(Number.isFinite(value),`${label}.${key} 缺失或不是有限数值`,String(value));
    assertion(typeof tendency.directionRobust==="boolean"&&(tendency.leader===null||["blue","red"].includes(tendency.leader)),`${label}方向字段无效`,JSON.stringify({leader:tendency.leader,directionRobust:tendency.directionRobust}));
    const shown=tendency.presentation;assertion(shown&&Number.isFinite(shown.point?.blue)&&shown.point.blue+shown.point.red===100,`${label}展示点估计无效`,JSON.stringify(shown));assertion(shown.range.blue.lower+shown.range.red.upper===100&&shown.range.blue.upper+shown.range.red.lower===100,`${label}展示区间不互补`,JSON.stringify(shown.range));
    finiteTree(tendency,label);
  };
  const syntheticTeam=(coverage=.7,options={})=>{
    const exactCount=options.exactCount??Math.round(clampForTest(coverage,0,1)*5),professionalReady=options.professionalReady??true;
    const profiles=Array.from({length:5},(_,index)=>{
      const exact=index<exactCount,unsupported=!professionalReady&&index===0;
      return {
        hero:`测试英雄${index+1}`,
        lane:ALLOWED_LANES[index],
        coverage,
        mechanics:{evidence:{confidence:coverage}},
        fit:{category:unsupported?"unsupported":"standard",matrixCategory:unsupported?"unsupported":"standard",dynamicCategory:unsupported?"unsupported":"standard",evidenceScore:coverage*100,hardGatePassed:!unsupported,confidenceAdjust:unsupported?-3:0,failedHardGates:unsupported?["测试硬门槛"]:[]},
        meta:{professional:{status:exact?"exact":"notImported",confidence:exact?coverage:0,sampleSize:exact?40:null},ladder:{status:coverage>=.8?"proxy":"unavailable",confidence:coverage>=.8?coverage*.4:0},note:exact?"测试职业样本":"测试缺少职业样本"}
      };
    });
    return {
      profiles,
      confidence:options.confidence??Math.round(38+coverage*52),
      coverage,
      audit:{executionDifficulty:options.executionDifficulty??5,duties:{}},
      rules:{triggered:[],confidenceAdjust:0},
      threatResponse:{entries:[],diagnostics:[],total:0},
      dutyOwnership:{relations:[],scoreAdjust:0},
      phaseWindows:{phases:{early:{realized:6,penalty:0},mid:{realized:6,penalty:0},late:{realized:6,penalty:0}},transitions:[],scoreAdjust:0},
      positionViability:{professionalReady,unsupportedCount:professionalReady?0:1,experimentalCount:0,conditionalCount:0,hardGateFailureCount:professionalReady?0:1,unsupportedHeroes:professionalReady?[]:["测试英雄1·对抗路"],absoluteWarning:professionalReady?"测试阵容通过位置审查":"测试阵容存在不受支持的位置"}
    };
  };
  const riskFor=(coverage=.7,options={})=>ctx.api().teamUncertainty(syntheticTeam(coverage,options));
  const combinedRisk=(coverage=.7,options={})=>ctx.api().combineUncertainty(riskFor(coverage,options),riskFor(coverage,options));
  const map=(diff,coverage=.7,options={})=>ctx.api().mapStructuralTendency(diff,combinedRisk(coverage,options));

  await runCase(suite,"结构倾向配置与 Schema 明确标注未校准边界",()=>{
    const calibration=defs().probabilityCalibration,config=defs().structuralTendencyConfig,tendency=ctx.api().structuralTendency(0,syntheticTeam(.8),syntheticTeam(.8)),audit=ctx.api().auditStructuralTendencyConfig(),calibrationAudit=ctx.api().auditProbabilityCalibration();
    assertion(calibration&&Number.isFinite(calibration.min)&&Number.isFinite(calibration.max)&&calibration.min<50&&calibration.max>50,"概率映射边界无效",JSON.stringify(calibration));
    assertion(close(calibration.min+calibration.max,100),"概率映射边界不以 50 对称",JSON.stringify(calibration));
    assertion(config&&typeof config==="object"&&Object.keys(config).length>0,"缺少结构倾向不确定性配置");
    assertion(audit.passed&&audit.errors.length===0,"正式结构倾向配置没有通过 Schema 审计",JSON.stringify(audit.errors));
    assertion(calibrationAudit.passed&&calibrationAudit.errors.length===0,"正式校准元数据没有通过契约审计",JSON.stringify(calibrationAudit.errors));
    const brokenWeights=clone(config);brokenWeights.riskWeights.data=.9;const weightAudit=ctx.api().auditStructuralTendencyConfig(brokenWeights);assertion(!weightAudit.passed&&weightAudit.errors.some(error=>error.includes("权重和")),"错误风险权重没有被配置审计拒绝",JSON.stringify(weightAudit.errors));
    const brokenMapping=clone(config);brokenMapping.mapping.scale=0;const mappingAudit=ctx.api().auditStructuralTendencyConfig(brokenMapping);assertion(!mappingAudit.passed&&mappingAudit.errors.some(error=>error.includes("scale")),"无效映射尺度没有被配置审计拒绝",JSON.stringify(mappingAudit.errors));
    const reversedRange=clone(config);reversedRange.range.baseScoreRadius=9;reversedRange.range.maxScoreRadius=3;const rangeAudit=ctx.api().auditStructuralTendencyConfig(reversedRange);assertion(!rangeAudit.passed&&rangeAudit.errors.some(error=>error.includes("半径")),"反转的敏感区间半径没有被拒绝",JSON.stringify(rangeAudit.errors));
    const drifted=clone(config);drifted.mapping.amplitude-=1;const driftAudit=ctx.api().auditProbabilityCalibration(calibration,drifted);assertion(!driftAudit.passed&&driftAudit.errors.some(error=>error.includes("不一致")),"公开映射与正式配置漂移没有被拒绝",JSON.stringify(driftAudit.errors));
    const fakeValidated=clone(calibration);fakeValidated.status="validated";const validatedAudit=ctx.api().auditProbabilityCalibration(fakeValidated,config);assertion(!validatedAudit.passed&&validatedAudit.errors.some(error=>/数据集|留出|指标|赛果概率/.test(error)),"空数据模型可被误标为 validated",JSON.stringify(validatedAudit.errors));
    for(const key of ["scale","amplitude","min","max"])assertion(calibration[key]===config.mapping[key],`公开 ${key} 与正式映射不一致`);
    assertRange(tendency);
    assertion(tendency.calibrationStatus===calibration.status,"结果与校准状态不一致",`${tendency.calibrationStatus} / ${calibration.status}`);
    assertion(calibration.status!=="validated"&&!tendency.isOutcomeProbability,"未使用独立赛果校准的数据被标记为已校准概率");
    assertion(calibration.datasetId===null&&calibration.heldOutGames===0&&Object.values(calibration.validationMetrics||{}).every(value=>value===null),"缺少留出赛果却写入了校准指标",JSON.stringify(calibration));
    assertion(tendency.range.kind==="deterministic-model-sensitivity","区间类型没有明确标记为确定性模型敏感区间",String(tendency.range.kind));
    const custom=clone(config);custom.range.baseScoreRadius+=.5;const customMapped=ctx.api().mapStructuralTendency(4,combinedRisk(.8),custom);assertion(customMapped.diagnostics.scoreRadius>map(4,.8).diagnostics.scoreRadius,"合法自定义敏感区间配置没有被 mapper 采用");
  });

  await runCase(suite,"相同真实阵容的结构倾向精确为 50",()=>{
    const draft=evaluationDraft("廉颇","赵云","王昭君","后羿","张飞"),analysis=ctx.api().evaluate(draft,draft),tendency=analysis.structuralTendency;
    assertRange(tendency,"相同阵容");
    assertion(close(analysis.rawScoreDiff,0),"相同阵容原始分差不为 0",String(analysis.rawScoreDiff));
    assertion(close(tendency.point.blue,50)&&close(tendency.point.red,50),"相同阵容点估计不为 50",JSON.stringify(tendency.point));
    assertion(close(tendency.range.blue.lower+tendency.range.blue.upper,100),"相同阵容区间没有以 50 对称",JSON.stringify(tendency.range.blue));
    assertion(analysis.blueProb===50&&analysis.redProb===50,"旧概率字段没有保持相同阵容 50/50 兼容");
  });

  await runCase(suite,"蓝红互换后点估计、区间和不确定性完全镜像",()=>{
    const blue=evaluationDraft("廉颇","镜","王昭君","后羿","张飞"),red=evaluationDraft("吕布","赵云","弈星","公孙离","牛魔"),ab=ctx.api().evaluate(blue,red),ba=ctx.api().evaluate(red,blue),a=ab.structuralTendency,b=ba.structuralTendency;
    assertRange(a,"AB");assertRange(b,"BA");
    assertion(close(a.point.blue+b.point.blue,100),"蓝红互换后点估计不对称",`${a.point.blue} / ${b.point.blue}`);
    assertion(close(a.range.blue.lower+b.range.blue.upper,100)&&close(a.range.blue.upper+b.range.blue.lower,100),"蓝红互换后区间不镜像",JSON.stringify({ab:a.range.blue,ba:b.range.blue}));
    assertion(close(width(a),width(b)),"蓝红互换后区间宽度变化",`${width(a)} / ${width(b)}`);
    for(const key of ["jointRisk","evidenceCompleteness","professionalComparable"])assertion(a.uncertainty[key]===b.uncertainty[key],`蓝红互换后 ${key} 变化`,`${a.uncertainty[key]} / ${b.uncertainty[key]}`);
    for(const key of ["data","model","position"]){
      assertion(close(a.uncertainty[key].risk,b.uncertainty[key].risk),`蓝红互换后 ${key} 总风险变化`);
      assertion(close(a.uncertainty[key].blueRisk,b.uncertainty[key].redRisk)&&close(a.uncertainty[key].redRisk,b.uncertainty[key].blueRisk),`蓝红互换后 ${key} 分队风险没有互换`);
    }
  });

  await runCase(suite,"所有点估计都落在有限且互补的不确定性区间内",()=>{
    const probes=[map(-18,.3),map(-4,.6),map(0,.5),map(7,.8),map(21,1)];
    probes.forEach((tendency,index)=>assertRange(tendency,`区间探针${index+1}`));
    const {min,max}=defs().probabilityCalibration;
    for(const tendency of probes)assertion(tendency.range.blue.lower>=min-1e-9&&tendency.range.blue.upper<=max+1e-9,"不确定性区间越过模型公开边界",JSON.stringify(tendency.range.blue));
  });

  await runCase(suite,"低证据覆盖产生更宽区间且更高联合风险",()=>{
    const lowRisk=combinedRisk(.2),highRisk=combinedRisk(.9),low=ctx.api().mapStructuralTendency(6,lowRisk),high=ctx.api().mapStructuralTendency(6,highRisk);
    assertRange(low,"低覆盖");assertRange(high,"高覆盖");
    assertion(lowRisk.evidenceCompleteness<highRisk.evidenceCompleteness,"低覆盖被计算为更高证据完整度",JSON.stringify({lowRisk,highRisk}));
    assertion(lowRisk.jointRisk>highRisk.jointRisk,"低覆盖没有产生更高联合风险",JSON.stringify({lowRisk,highRisk}));
    assertion(width(low)>width(high)+1e-9,"低覆盖区间没有严格宽于高覆盖区间",`${width(low)} / ${width(high)}`);
    assertion(Math.abs(low.point.blue-50)<=Math.abs(high.point.blue-50)+1e-9,"低证据没有让点估计进一步向 50 收缩",`${low.point.blue} / ${high.point.blue}`);
  });

  await runCase(suite,"位置风险遵循统一分类梯度且不靠英雄名特判",()=>{
    const categories=["standard","establishedFlex","conditionalFlex","experimental","unsupported"],results=categories.map(category=>{
      const team=syntheticTeam(.8,{professionalReady:!["experimental","unsupported"].includes(category)}),fit=team.profiles[0].fit;fit.category=category;fit.matrixCategory=category;fit.dynamicCategory=category;fit.hardGatePassed=category!=="unsupported";fit.failedHardGates=category==="unsupported"?["测试硬门槛"]:[];
      return {category,risk:ctx.api().teamUncertainty(team).position.risk};
    });
    for(let index=1;index<results.length;index++)assertion(results[index].risk>results[index-1].risk,`位置分类 ${results[index-1].category} → ${results[index].category} 没有严格增加风险`,JSON.stringify(results));
  });

  await runCase(suite,"数据、模型与位置三条风险通道保持单因素隔离",()=>{
    const base=syntheticTeam(.8),dataWeak=clone(base);dataWeak.profiles.forEach(profile=>{profile.mechanics.evidence.confidence=.2;profile.meta.professional={status:"notImported",confidence:0,sampleSize:0};});
    const baseRisk=ctx.api().teamUncertainty(base),dataRisk=ctx.api().teamUncertainty(dataWeak);assertion(dataRisk.data.risk>baseRisk.data.risk&&close(dataRisk.model.risk,baseRisk.model.risk)&&close(dataRisk.position.risk,baseRisk.position.risk),"只降低数据证据没有只提高 data risk",JSON.stringify({baseRisk,dataRisk}));
    const modelHeavy=clone(base);modelHeavy.audit.executionDifficulty=9;modelHeavy.scoreBreakdown={structuralGaps:-10,resourceConflict:-4,synergy:0,counter:0,dutyConcurrency:0,phaseWindows:0};const modelRisk=ctx.api().teamUncertainty(modelHeavy);assertion(modelRisk.model.risk>baseRisk.model.risk&&close(modelRisk.data.risk,baseRisk.data.risk)&&close(modelRisk.position.risk,baseRisk.position.risk),"只提高启发式杠杆没有只提高 model risk",JSON.stringify({baseRisk,modelRisk}));
    const combinedBase=ctx.api().combineUncertainty(baseRisk,baseRisk),combinedData=ctx.api().combineUncertainty(dataRisk,dataRisk),combinedModel=ctx.api().combineUncertainty(modelRisk,modelRisk);assertion(width(ctx.api().mapStructuralTendency(5,combinedData))>=width(ctx.api().mapStructuralTendency(5,combinedBase))&&width(ctx.api().mapStructuralTendency(5,combinedModel))>=width(ctx.api().mapStructuralTendency(5,combinedBase)),"单通道风险提高后区间反而变窄");
  });

  await runCase(suite,"规则正负号不会改变同等证据下的模型风险",()=>{
    const make=sign=>{const team=syntheticTeam(.8);team.rules.triggered=[{id:`sign-${sign}`,scoreAdjust:sign,evidence:{confidence:.55}}];team.scoreBreakdown={synergy:sign,counter:0,dutyConcurrency:0,phaseWindows:0};return ctx.api().teamUncertainty(team).model;},positive=make(1),negative=make(-1);
    assertion(close(positive.risk,negative.risk)&&close(positive.components.heuristicExposure,negative.components.heuristicExposure)&&close(positive.components.ruleEvidence,negative.components.ruleEvidence),"规则正负号错误改变模型可靠性",JSON.stringify({positive,negative}));
  });

  await runCase(suite,"提高证据覆盖不会扩大不确定性区间",()=>{
    const levels=[0,.2,.4,.6,.8,1],results=levels.map(coverage=>({coverage,risk:combinedRisk(coverage),tendency:map(5,coverage)}));
    for(let index=1;index<results.length;index++){
      const previous=results[index-1],current=results[index];
      assertion(current.risk.evidenceCompleteness>=previous.risk.evidenceCompleteness-1e-9,"提高原始覆盖反而降低证据完整度",JSON.stringify({previous,current}));
      assertion(current.risk.jointRisk<=previous.risk.jointRisk+1e-9,"提高原始覆盖反而增加联合风险",JSON.stringify({previous,current}));
      assertion(width(current.tendency)<=width(previous.tendency)+1e-9,"提高证据覆盖反而扩大区间",`${previous.coverage}:${width(previous.tendency)} -> ${current.coverage}:${width(current.tendency)}`);
    }
  });

  await runCase(suite,"分差映射在边界内保持单调和蓝红对称",()=>{
    const diffs=[-1e6,-100,-30,-12,-4,0,4,12,30,100,1e6],risk=combinedRisk(.8),mapped=diffs.map(diff=>ctx.api().mapStructuralTendency(diff,risk));
    for(let index=0;index<mapped.length;index++){
      assertRange(mapped[index],`分差 ${diffs[index]}`);
      if(index)assertion(mapped[index].point.blue>=mapped[index-1].point.blue-1e-9,"分差增加但结构倾向下降",`${diffs[index-1]}:${mapped[index-1].point.blue} -> ${diffs[index]}:${mapped[index].point.blue}`);
    }
    const zero=mapped[5];assertion(close(zero.point.blue,50),"零分差没有映射为 50",String(zero.point.blue));
    for(const diff of [-100,-12,-4,0,4,12,100]){
      const positive=ctx.api().mapStructuralTendency(diff,risk),negative=ctx.api().mapStructuralTendency(-diff,risk);
      assertion(close(positive.point.blue+negative.point.blue,100),`分差 ${diff} 的点估计不对称`);
      assertion(close(positive.range.blue.lower+negative.range.blue.upper,100)&&close(positive.range.blue.upper+negative.range.blue.lower,100),`分差 ${diff} 的区间不对称`);
    }
  });

  await runCase(suite,"非法概率与不确定性输入会快速失败",()=>{
    /* iframe 抛出的 Error 属于另一个 JS realm，不能用当前窗口的 instanceof 判断。 */
    const expectThrow=(label,fn)=>{let error=null;try{fn();}catch(caught){error=caught;}assertion(error instanceof ctx.win().TypeError||error instanceof ctx.win().RangeError,`${label}没有抛出真实的 TypeError/RangeError`,String(error));};
    const validTeam=syntheticTeam(.7),validRisk=riskFor(.7),joint=combinedRisk(.7);
    for(const value of [NaN,Infinity,-Infinity,"5",null,undefined])expectThrow(`非法分差 ${String(value)}`,()=>ctx.api().mapStructuralTendency(value,joint));
    const badTeam=clone(validTeam);badTeam.profiles[0].mechanics.evidence.confidence=2;expectThrow("越界英雄证据",()=>ctx.api().teamUncertainty(badTeam));
    for(const count of [0,4,6]){const wrongCount=clone(validTeam);wrongCount.profiles=wrongCount.profiles.slice(0,count);while(wrongCount.profiles.length<count)wrongCount.profiles.push(clone(validTeam.profiles[0]));expectThrow(`错误英雄人数 ${count}`,()=>ctx.api().teamUncertainty(wrongCount));}
    const missingGate=clone(validTeam);delete missingGate.profiles[0].fit.hardGatePassed;expectThrow("缺失硬门槛状态",()=>ctx.api().teamUncertainty(missingGate));
    const badRule=clone(validTeam);badRule.rules.triggered=[{id:"bad-rule",scoreAdjust:1,evidence:{confidence:2}}];expectThrow("越界规则证据",()=>ctx.api().teamUncertainty(badRule));
    const badLedger=clone(validTeam);badLedger.scoreBreakdown={structuralGaps:Infinity};expectThrow("非有限评分账本",()=>ctx.api().teamUncertainty(badLedger));
    const unknownSource=clone(validTeam);unknownSource.profiles[0].mechanics.evidence.sources=["unknown-source"];expectThrow("未知证据源",()=>ctx.api().teamUncertainty(unknownSource));
    const badRisk=clone(validRisk);badRisk.data=NaN;expectThrow("非法队伍风险",()=>ctx.api().combineUncertainty(badRisk,validRisk));
    const badJoint=clone(joint);badJoint.jointRisk=Infinity;expectThrow("非法联合风险",()=>ctx.api().mapStructuralTendency(0,badJoint));
    const snapshot=clone(validTeam);ctx.api().teamUncertainty(validTeam);assertion(equal(validTeam,snapshot),"不确定性分析修改了输入团队");
  });

  await runCase(suite,"未校准报告只称结构倾向而不冒充胜率或统计区间",()=>{
    const fixture=ctx.reset(),game=fixture.games[0];game.blue.picks=evaluationDraft("廉颇","镜","王昭君","后羿","张飞");game.red.picks=evaluationDraft("吕布","赵云","弈星","公孙离","牛魔");game.stepIndex=20;game.complete=true;
    ctx.api().replaceState(fixture);const analysis=ctx.api().evaluate(game.blue.picks,game.red.picks);ctx.win().showDraftEvaluation();
    try{
      const modal=ctx.win().document.querySelector("#modal"),hero=modal.querySelector(".reportHero"),heroText=hero?.textContent||"",text=modal.textContent,intervalCards=[...modal.querySelectorAll(".reportCard")].filter(card=>card.querySelector("h3")?.textContent.trim()==="结构敏感区间"),intervalLines=intervalCards[0]?[...intervalCards[0].querySelectorAll("li")].map(li=>li.textContent.trim()):[];
      assertion(heroText.includes("结构倾向"),"未校准报告头部没有使用“结构倾向”",heroText);
      assertion(!/胜率|已校准|95%|置信区间/.test(heroText),"未校准报告头部冒充胜率或统计置信区间",heroText);
      assertion(intervalCards.length===1,"结构敏感区间没有且仅展示一次",String(intervalCards.length));
      const tendency=analysis.structuralTendency,blueToken=`${tendency.presentation.range.blue.lower}–${tendency.presentation.range.blue.upper}`,redToken=`${tendency.presentation.range.red.lower}–${tendency.presentation.range.red.upper}`,blueLine=intervalLines.find(line=>line.startsWith("蓝方："))||"",redLine=intervalLines.find(line=>line.startsWith("红方："))||"",shownPoints=[...hero.querySelectorAll(".reportSide strong")].map(node=>Number(node.textContent.trim()));
      assertion(blueLine.includes(blueToken)&&redLine.includes(redToken),"报告没有在各自阵营行展示四个互补区间端点",`${blueToken} / ${redToken} / ${JSON.stringify(intervalLines)}`);
      assertion(equal(shownPoints,[tendency.presentation.point.blue,tendency.presentation.point.red]),"报告头部点估计与展示 Schema 不一致",JSON.stringify({shownPoints,presentation:tendency.presentation.point}));
      if(!tendency.directionRobust)assertion(!text.includes("弱势主要来自")&&text.includes("暂不判定稳定弱势方"),"方向不稳健时仍暗中指定弱势方");
    }finally{ctx.win().closeModal();}
  });

  await runCase(suite,"不受支持的位置不会被结构倾向区间掩盖",()=>{
    const blue=evaluationDraft("阿轲","赵云","王昭君","后羿","张飞"),red=evaluationDraft("吕布","镜","弈星","公孙离","牛魔"),analysis=ctx.api().evaluate(blue,red),tendency=analysis.structuralTendency;
    assertRange(tendency,"unsupported 阵容");
    assertion(!analysis.blue.positionViability.professionalReady,"结构倾向模型错误恢复了阿轲对抗路");
    assertion(tendency.validity?.blueProfessionalComparable===false&&tendency.validity?.redProfessionalComparable===true&&tendency.validity?.professionalComparable===false&&tendency.validity?.relativeOnly===true,"结构倾向结果没有携带绝对可用性失败",JSON.stringify(tendency.validity));
    assertion(analysis.absoluteWarnings.some(line=>line.includes("蓝方")),"unsupported 阵容没有绝对警告");
    const fixture=ctx.reset(),game=fixture.games[0];game.blue.picks=blue;game.red.picks=red;game.stepIndex=20;game.complete=true;ctx.api().replaceState(fixture);ctx.win().showDraftEvaluation();
    try{
      const modal=ctx.win().document.querySelector("#modal"),card=[...modal.querySelectorAll(".reportCard")].find(item=>item.querySelector("h3")?.textContent.trim()==="绝对位置可用性"),lines=card?[...card.querySelectorAll("li")].map(item=>item.textContent.trim()):[],text=modal.textContent;
      assertion(Boolean(card)&&lines.some(line=>line.includes("蓝方")&&line.includes("不等于绝对可用性")),"报告没有显式保留蓝方绝对可用性失败",JSON.stringify(lines));
      assertion(new Set(lines).size===lines.length,"绝对可用性警告出现重复",JSON.stringify(lines));
      assertion(text.includes("阿轲·对抗路"),"报告没有指出具体 unsupported 英雄与位置");
      assertion(!/职业\s*BP\s*胜率/.test(modal.querySelector(".reportHero")?.textContent||""),"unsupported 阵容被包装为职业 BP 胜率");
    }finally{ctx.win().closeModal();}
  });

  await runCase(suite,"概率与不确定性报告没有重复、NaN、undefined 或负零",()=>{
    const fixture=ctx.reset(),game=fixture.games[0];game.blue.picks=evaluationDraft("芈月","韩信","嬴政","后羿","瑶");game.red.picks=evaluationDraft("关羽","镜","不知火舞","公孙离","鬼谷子");game.stepIndex=20;game.complete=true;ctx.api().replaceState(fixture);ctx.win().showDraftEvaluation();
    try{
      const modal=ctx.win().document.querySelector("#modal"),text=modal.textContent,cards=[...modal.querySelectorAll(".reportCard")].filter(card=>/不确定性|绝对位置可用性/.test(card.querySelector("h3")?.textContent||"")),negativeZero=[...modal.querySelectorAll("strong,span,li,td")].map(node=>node.textContent.trim()).filter(value=>/(^|\s)-0(?:\.0+)?%?(?:\s|$)/.test(value));
      assertion(cards.length>=2,"报告缺少不确定性或绝对位置模块");
      for(const card of cards){const lines=[...card.querySelectorAll("li")].map(item=>item.textContent.trim());assertion(new Set(lines).size===lines.length,`${card.querySelector("h3")?.textContent}出现重复结论`,JSON.stringify(lines));}
      assertion(!text.includes("undefined")&&!text.includes("NaN")&&negativeZero.length===0,"概率报告出现非法数值或负零",JSON.stringify(negativeZero));
    }finally{ctx.win().closeModal();}
  });

  await runCase(suite,"固定种子阵容保持确定、对称、有限且不改写评分层",()=>{
    const heroes=defs().heroes,makeDraft=(seed,used)=>ALLOWED_LANES.map((lane,laneIndex)=>{
      const pool=heroes.filter(hero=>hero.lanes.includes(lane));
      for(let offset=0;offset<pool.length;offset++){
        const hero=pool[(seed*19+laneIndex*29+offset*11)%pool.length];
        if(!used.has(hero.name)){used.add(hero.name);return {hero:hero.name,lane};}
      }
      throw new Error(`${lane} 没有唯一英雄`);
    });
    for(let seed=1;seed<=32;seed++){
      const used=new Set(),blue=makeDraft(seed,used),red=makeDraft(seed+53,used),ab=ctx.api().evaluate(blue,red),ba=ctx.api().evaluate(red,blue),again=ctx.api().evaluate(blue,red),permuted=ctx.api().evaluate([...blue].reverse(),[...red].reverse()),a=ab.structuralTendency,b=ba.structuralTendency;
      assertRange(a,`seed-${seed}`);assertRange(b,`seed-${seed}-swap`);
      assertion(equal(numericTendencySignature(a),numericTendencySignature(again.structuralTendency)),`种子 ${seed} 连续评审不确定性不确定`);
      assertion(equal(numericTendencySignature(a),numericTendencySignature(permuted.structuralTendency)),`种子 ${seed} Pick 换序改变结构倾向数值`,JSON.stringify({original:numericTendencySignature(a),permuted:numericTendencySignature(permuted.structuralTendency)}));
      assertion(close(a.point.blue+b.point.blue,100)&&close(a.range.blue.lower+b.range.blue.upper,100)&&close(a.range.blue.upper+b.range.blue.lower,100),`种子 ${seed} 蓝红互换不对称`);
      assertion(ab.blueProb===a.presentation.point.blue&&ab.redProb===100-ab.blueProb,`种子 ${seed} 旧概率字段与结构倾向展示值不兼容`);
      assertion(close(ab.rawScoreDiff,ab.blue.finalScore-ab.red.finalScore),`种子 ${seed} 概率层改写评分差`);
      assertion(equal(ab.blue.scoreBreakdown,again.blue.scoreBreakdown)&&equal(ab.red.scoreBreakdown,again.red.scoreBreakdown),`种子 ${seed} 概率层污染评分账本`);
      finiteTree(ab,`seed-${seed}-evaluation`);
    }
  });
}

function clampForTest(value,min,max){return Math.max(min,Math.min(max,value));}

async function ownershipSuite(ctx,suite){
  const defs=()=>ctx.defs(),heroes=["A","B","C","D","E"];
  const matrix=(value=3,patches={})=>Object.fromEntries(heroes.map(hero=>[hero,Object.fromEntries(defs().dutyOwnershipKeys.map(key=>[key,patches[hero]?.[key]??value]))]));
  const signature=result=>(result.relations||[]).map(item=>`${item.id}:${item.status}:${item.assignments.map(owner=>`${owner.duty}=${owner.hero}`).join(",")}:${Number(item.penalty).toFixed(6)}`).sort();
  const normalizedPair=duties=>[...duties].sort().join("::"),requiredPairs=["engage::protection","backlineThreat::protection","sustainedDamage::visionPressure","objectiveControl::sideLane"].map(pair=>pair.split("::").sort().join("::"));
  const penaltySum=result=>(result.relations||[]).reduce((sum,item)=>sum+Number(item.penalty||0),0);

  await runCase(suite,"职责并发规则 Schema 完整且不包含英雄名",()=>{
    const rules=defs().dutyConcurrencyRules,audit=ctx.api().auditDutyRules();
    assertion(rules.length>=4,"职责并发规则不足四类");
    assertion(new Set(rules.map(rule=>rule.id)).size===rules.length,"职责并发规则 ID 重复");
    const pairs=new Set(rules.map(rule=>normalizedPair(rule.duties)));
    assertion(requiredPairs.every(pair=>pairs.has(pair)),"缺少约定的职责并发组合",JSON.stringify([...pairs]));
    assertion(rules.every(rule=>!("hero" in rule)&&!("heroesAny" in rule)&&!("heroesAll" in rule)),"职责并发规则包含英雄名条件");
    assertion(audit.passed&&audit.errors.length===0,"职责并发 Schema 审计失败",JSON.stringify(audit.errors));
    const broken=clone(rules);broken[0].duties[0]="unknownDuty";const rejected=ctx.api().auditDutyRules(broken);
    assertion(!rejected.passed&&rejected.errors.some(error=>error.includes("unknownDuty")),"未知职责没有被 Schema 审计拒绝");
    const nested=clone(rules);nested[0].conditions={selector:{heroName:"测试英雄"}};const nestedRejected=ctx.api().auditDutyRules(nested);
    assertion(!nestedRejected.passed&&nestedRejected.errors.some(error=>error.includes("heroName")),"嵌套英雄名条件没有被 Schema 审计拒绝");
    const duplicate=clone(rules);duplicate.push({...clone(rules[0]),id:"reverse-duplicate",duties:[...rules[0].duties].reverse()});const duplicateRejected=ctx.api().auditDutyRules(duplicate);
    assertion(!duplicateRejected.passed&&duplicateRejected.errors.some(error=>error.includes("重复声明职责组合")),"反向重复职责组合没有被拒绝");
  });

  await runCase(suite,"单一英雄包办互斥职责会产生并发处罚",()=>{
    const overloaded=matrix(2,{A:Object.fromEntries(defs().dutyOwnershipKeys.map(key=>[key,9]))}),result=ctx.api().dutyOwnership(overloaded);
    assertion(result.scoreAdjust<0,"职责过载没有产生处罚");
    assertion(result.relations.length===defs().dutyConcurrencyRules.length,"并发关系没有覆盖全部规则");
    assertion(result.relations.some(item=>item.status==="unresolved"&&item.penalty<0),"没有输出未解决的职责冲突");
    assertion(result.relations.every(item=>item.assignments.length===2&&item.assignments.every(owner=>heroes.includes(owner.hero))),"职责所有者归因无效");
    assertion(defs().dutyOwnershipKeys.every(key=>result.ownership[key]?.primary?.hero==="A"&&result.ownership[key].backups.length===2),"主责或替补所有者没有完整输出");
    assertion(Math.abs(penaltySum(result)-result.scoreAdjust)<1e-9,"关系处罚与职责账本不闭合");
    assertion(result.scoreAdjust>=-defs().scoringCaps.dutyConcurrency,"职责并发处罚超过总上限");
  });

  await runCase(suite,"互补职责所有者不会被机械处罚",()=>{
    const complementary=matrix(3,{A:{frontLine:9,engage:9,sideLane:9},B:{protection:9,counterEngage:9,objectiveControl:9},C:{backlineThreat:9,tankDamage:9},D:{visionPressure:9,waveClear:9},E:{sustainedDamage:9,control:9}}),result=ctx.api().dutyOwnership(complementary);
    assertion(result.scoreAdjust===0,"职责已由不同英雄承担却仍被处罚",JSON.stringify(result.relations));
    assertion(result.relations.length===defs().dutyConcurrencyRules.length,"互补阵容没有生成完整关系");
    assertion(result.relations.every(item=>item.status!=="unresolved"),"互补阵容仍存在未解决冲突");
    assertion(result.ownership.engage.primary.hero==="A"&&result.ownership.protection.primary.hero==="B"&&result.ownership.backlineThreat.primary.hero==="C"&&result.ownership.visionPressure.primary.hero==="D"&&result.ownership.sustainedDamage.primary.hero==="E","互补阵容主责识别错误");
  });

  await runCase(suite,"可靠替补只能降低而不能增加并发处罚",()=>{
    const overloaded=matrix(2,{A:Object.fromEntries(defs().dutyOwnershipKeys.map(key=>[key,9]))});
    const backups=clone(overloaded);Object.assign(backups.B,{protection:8.5});Object.assign(backups.C,{sustainedDamage:8.5});Object.assign(backups.D,{objectiveControl:8.5});
    const before=ctx.api().dutyOwnership(overloaded),after=ctx.api().dutyOwnership(backups);
    assertion(after.scoreAdjust>before.scoreAdjust&&after.scoreAdjust===0,"可靠替补没有严格消除并发处罚",`${before.scoreAdjust} -> ${after.scoreAdjust}`);
    assertion(after.unresolvedCount===0&&before.unresolvedCount>0,"可靠替补没有清除入账冲突");
    assertion(after.relations.some(item=>item.status==="resolved-by-backup"),"可靠替补没有形成可解释分工");
  });

  await runCase(suite,"绝对职责缺口不在并发账本重复扣分",()=>{
    const result=ctx.api().dutyOwnership(matrix(2));
    assertion(result.scoreAdjust===0&&result.unresolvedCount===0,"绝对缺口被重复计入并发处罚");
    assertion(result.relations.length===defs().dutyConcurrencyRules.length&&result.relations.every(item=>item.status==="absolute-gap"&&item.penalty===0),"绝对缺口状态或罚分错误",JSON.stringify(result.relations));
    const concentrated=matrix(0,{A:Object.fromEntries(defs().dutyOwnershipKeys.map(key=>[key,9]))}),aggregateDuties=Object.fromEntries(defs().dutyOwnershipKeys.map(key=>[key,4]));
    const aggregateGap=ctx.api().dutyOwnership(concentrated,undefined,{aggregateDuties});
    assertion(aggregateGap.scoreAdjust===0&&aggregateGap.relations.every(item=>item.status==="absolute-gap"&&item.penalty===0),"团队聚合缺口仍被个人高值重复处罚");
  });

  await runCase(suite,"能力矩阵顺序不影响职责分配",()=>{
    const source=matrix(2,{A:Object.fromEntries(defs().dutyOwnershipKeys.map(key=>[key,9])),B:{protection:8},C:{sustainedDamage:8},D:{objectiveControl:8}}),snapshot=clone(source),forward=ctx.api().dutyOwnership(source),reverse=ctx.api().dutyOwnership(Object.fromEntries(Object.entries(source).reverse())),ruleReverse=ctx.api().dutyOwnership(source,[...defs().dutyConcurrencyRules].reverse());
    assertion(Math.abs(forward.scoreAdjust-reverse.scoreAdjust)<1e-9,"英雄顺序改变职责处罚");
    assertion(equal(signature(forward),signature(reverse)),"英雄顺序改变职责所有者或关系状态");
    assertion(Math.abs(forward.scoreAdjust-ruleReverse.scoreAdjust)<1e-9&&equal(signature(forward),signature(ruleReverse)),"规则顺序改变职责结果");
    assertion(equal(source,snapshot),"职责分析修改了输入矩阵");
  });

  await runCase(suite,"职责处罚封顶后关系与总账仍闭合",()=>{
    const cap=defs().scoringCaps.dutyConcurrency,rules=clone(defs().dutyConcurrencyRules);
    rules.forEach((rule,index)=>{rule.maxPenalty=cap;rule.stackGroup=`cap-probe-${index}`;rule.evidence.confidence=1;});
    const result=ctx.api().dutyOwnership(matrix(0,{A:Object.fromEntries(defs().dutyOwnershipKeys.map(key=>[key,10]))}),rules);
    assertion(result.rawTotal<-cap&&result.scale>0&&result.scale<1,"封顶探针没有触发按比例裁剪",JSON.stringify({rawTotal:result.rawTotal,scale:result.scale}));
    assertion(Math.abs(result.scoreAdjust+cap)<1e-9,"职责并发总处罚没有正确封顶",String(result.scoreAdjust));
    assertion(Math.abs(penaltySum(result)-result.scoreAdjust)<1e-9,"裁剪后关系处罚与总账不闭合");
  });

  await runCase(suite,"非法职责矩阵会快速失败",()=>{
    const missing=matrix();delete missing.A.engage;let missingError="";try{ctx.api().dutyOwnership(missing);}catch(error){missingError=String(error.message||error);}
    assertion(missingError.includes("engage")&&missingError.includes("有限数值"),"缺失职责没有失败",missingError);
    const unknown=matrix();unknown.A.unknownDuty=5;let unknownError="";try{ctx.api().dutyOwnership(unknown);}catch(error){unknownError=String(error.message||error);}
    assertion(unknownError.includes("unknownDuty"),"未知职责没有失败",unknownError);
    const emptyName=matrix();emptyName[""]=clone(emptyName.A);let emptyNameError="";try{ctx.api().dutyOwnership(emptyName);}catch(error){emptyNameError=String(error.message||error);}
    assertion(emptyNameError.includes("空英雄名称"),"空英雄名称没有失败",emptyNameError);
  });

  await runCase(suite,"真实阵容的边线与资源职责在校准后由不同英雄承担且账本闭合",()=>{
    const lineup=evaluationDraft("姬小满","暃","司空震","百里守约","大禹"),enemy=evaluationDraft("吕布","镜","王昭君","公孙离","牛魔"),team=ctx.api().evaluate(lineup,enemy).blue;
    const relation=team.dutyOwnership.relations.find(item=>item.id==="side-objective-presence");
    const side=relation?.assignments?.find(owner=>owner.duty==="sideLane"),objective=relation?.assignments?.find(owner=>owner.duty==="objectiveControl");
    assertion(relation?.status==="naturally-resolved"&&relation.penalty===0&&team.scoreBreakdown.dutyConcurrency===0,"校准后的真实阵容仍被记成职责并发缺口",JSON.stringify(relation));
    assertion(side?.hero==="姬小满"&&objective?.hero==="司空震"&&side.hero!==objective.hero,"边线与资源正面没有落到校准后的两名主责英雄",JSON.stringify(relation?.assignments));
    assertion(side.value>=side.threshold&&objective.value>=objective.threshold,"分工后的职责点低于规则阈值",JSON.stringify(relation?.assignments));
    assertion(relation.soloAssignments.every(owner=>team.audit.duties[owner.duty]>=owner.threshold),"真实样本其实属于绝对职责缺口");
    assertion(Math.abs(penaltySum(team.dutyOwnership)-team.scoreBreakdown.dutyConcurrency)<1e-9,"真实并发关系与独立账本不闭合");
  });

  await runCase(suite,"真实阵容接入独立职责账本且不恢复非法分路",()=>{
    const result=ctx.api().evaluate(evaluationDraft("阿轲","镜","达摩","后羿","张飞"),evaluationDraft("吕布","赵云","王昭君","公孙离","牛魔")),team=result.blue,cap=defs().scoringCaps.dutyConcurrency;
    assertion(team.dutyOwnership&&Array.isArray(team.dutyOwnership.relations),"真实评审没有职责所有者结果");
    assertion(Number.isFinite(team.scoreBreakdown.dutyConcurrency)&&team.scoreBreakdown.dutyConcurrency<=0&&team.scoreBreakdown.dutyConcurrency>=-cap,"职责并发账本无效或越界");
    assertion(!team.positionViability.professionalReady,"职责模型错误恢复了非法分路");
    const adjustments=Object.entries(team.scoreBreakdown).filter(([key])=>key!=="baseStructure").reduce((sum,[,value])=>sum+value,0);
    assertion(Math.abs(team.finalScore-(team.scoreBreakdown.baseStructure+adjustments))<1e-8,"接入职责并发后账本不闭合");
  });

  await runCase(suite,"职责报告无重复、undefined或NaN",()=>{
    const fixture=ctx.reset(),game=fixture.games[0];game.blue.picks=evaluationDraft("廉颇","镜","王昭君","后羿","张飞");game.red.picks=evaluationDraft("关羽","澜","不知火舞","公孙离","鬼谷子");game.stepIndex=20;game.complete=true;
    ctx.api().replaceState(fixture);ctx.win().showDraftEvaluation();
    try{
      const modal=ctx.win().document.querySelector("#modal"),text=modal.textContent,card=[...modal.querySelectorAll(".reportCard")].find(item=>item.querySelector("h3")?.textContent.trim()==="职责所有者与并发冲突"),lines=card?[...card.querySelectorAll("li")].map(item=>item.textContent.trim()):[],negativeZeroCells=[...modal.querySelectorAll(".scoreTable td")].map(item=>item.textContent.trim()).filter(value=>/^-0(?:\.0+)?$/.test(value));
      assertion(Boolean(card)&&lines.length>=2,"报告没有职责所有者模块或内容");
      assertion(new Set(lines).size===lines.length,"职责报告出现重复结论",JSON.stringify(lines));
      assertion(!text.includes("undefined")&&!text.includes("NaN")&&negativeZeroCells.length===0,"职责报告出现非法内容或负零",JSON.stringify(negativeZeroCells));
      assertion(!text.includes("绝对缺口｜")&&!text.includes("同类合并｜"),"内部诊断重复污染简洁报告");
    }finally{ctx.win().closeModal();}
  });
}

async function legacySuite(ctx,suite){
  const checks=[
    ["原赛训评审测试",()=>ctx.win().runDraftEvaluationTests()],
    ["原全局 BP 测试",()=>ctx.win().runGlobalBpRuleTests()],
    ["原位置矩阵测试",()=>ctx.win().runPositionMatrixTests()],
    ["原 BP 与分路测试",()=>ctx.win().runBpRuleAndLaneTests()],
    ["原结构倾向兼容入口",()=>ctx.win().runProbabilityCalibrationTests()]
  ];
  for(const [name,run] of checks){
    await runCase(suite,name,()=>{
      const result=run();
      assertion(result.failed.length===0&&result.passed===result.total,`${name} 存在失败`,JSON.stringify(result.failed));
    });
  }
}


async function paritySuite(ctx,suite){
  const R=window.KPL_BP_RULES;
  const strip=state=>({gameIndex:state.gameIndex,games:state.games.map(g=>({stepIndex:g.stepIndex,complete:g.complete,blue:g.blue,red:g.red,history:g.history}))});
  await runCase(suite,"共享规则的英雄名单与步骤和页面一致",async()=>{
    assertion(R,"shared/bp-rules.js 未加载");
    const defs=ctx.defs();
    const pageHeroes=defs.heroes.map(h=>{
      const item={name:h.name,lanes:[...h.lanes]};
      if(h.family) item.family=h.family;
      return item;
    });
    assertion(equal(pageHeroes,R.heroList()),"英雄名单不一致，请运行 npm run sync:heroes");
    const steps=list=>list.map(({type,team,slot,label})=>({type,team,slot,label}));
    assertion(equal(steps(defs.normalSteps),steps(R.NORMAL_STEPS)),"普通局步骤不一致");
    assertion(equal(steps(defs.peakSteps),steps(R.PEAK_STEPS)),"巅峰对决步骤不一致");
  });
  await runCase(suite,"随机完整 BO7：每一步的英雄可用性与提交结果与页面一致",async()=>{
    ctx.reset();
    let seed=20261116;
    const rand=()=>{seed=(seed*1103515245+12345)%2147483648;return seed/2147483648;};
    const names=ctx.defs().heroes.map(h=>h.name);
    const yuanliu=names.filter(n=>n.startsWith("元流之子"));
    for(let game=0;game<7;game++){
      let guard=0;
      while(!ctx.state().games[ctx.state().gameIndex].complete&&guard++<40){
        const before=ctx.state();
        for(const name of names){
          const page=ctx.status(name),shared=R.heroStatus(before,name);
          assertion(page.disabled===shared.disabled&&page.reason===shared.reason,`G${game+1} 第 ${before.games[before.gameIndex].stepIndex+1} 步 ${name} 不一致`,JSON.stringify({page,shared}));
        }
        const legal=names.filter(n=>!R.heroStatus(before,n).disabled);
        // 优先尝试元流形态，覆盖家族互斥分支。
        const pool=rand()<.35?legal.filter(n=>yuanliu.includes(n)):[];
        const name=(pool.length?pool:legal)[Math.floor(rand()*(pool.length||legal.length))];
        const expected=R.applyHero(before,name);
        assertion(expected.ok,`共享规则拒绝了合法英雄 ${name}`,expected.message);
        ctx.choose(name);
        assertion(equal(strip(ctx.state()),strip(expected.state)),`提交 ${name} 后状态不一致`);
      }
      const done=ctx.state();
      for(const team of ["blue","red"]){
        for(let i=0;i<5;i++){
          const lane=R.LANE_KEYS[Math.floor(rand()*5)];
          const expected=R.setLane(ctx.state(),team,i,lane);
          assertion(expected.ok,`共享规则拒绝分路 ${team} ${i} ${lane}`,expected.message);
          ctx.win().setPickLane(team,i,lane);
          assertion(equal(strip(ctx.state()),strip(expected.state)),`分路 ${team} P${i+1}→${lane} 后状态不一致`);
        }
      }
      if(game<6){
        ctx.win().setSeriesWinner(game%2===0?"A":"B");
        const expected=R.nextGame(ctx.state());
        assertion(expected.ok,"共享规则拒绝进入下一局",expected.message);
        ctx.win().nextGame();
        ctx.win().document.querySelector("#confirmAction").click();
        assertion(ctx.state().gameIndex===expected.state.gameIndex,"进入下一局后局数不一致");
      }
      assertion(done.games[done.gameIndex].complete,"本局未完成");
    }
  });
  await runCase(suite,"共享规则拒绝越权、重复与未完成进入下一局",async()=>{
    const s=R.createFreshState();
    assertion(R.applyHero(s,"廉颇","red").code==="not-your-turn","红方可以在蓝方回合行动");
    const a=R.applyHero(s,"廉颇","blue");
    assertion(a.ok,"蓝方首 Ban 被拒绝");
    assertion(R.applyHero(a.state,"廉颇").code==="hero-unavailable","同一英雄被重复 Ban");
    assertion(R.applyHero(a.state,"不存在的英雄").code==="hero-unavailable","未知英雄被接受");
    assertion(R.nextGame(a.state).code==="game-not-complete","未完成对局可以进入下一局");
    // 产品规则变更（2026-11-16）：选人后立即给出默认分路，未选满也可以改路；空槽仍不能分路。不再使用 picks-not-locked。
    assertion(R.setLane(a.state,"blue",0,"top").code==="no-hero","空槽可以被分路");
    let cursor=R.createFreshState();
    for(const name of ["小乔","赵云","墨子","妲己"]){
      const banned=R.applyHero(cursor,name);
      assertion(banned.ok,`预备禁用 ${name} 失败`,banned.message);
      cursor=banned.state;
    }
    const firstPick=R.applyHero(cursor,"廉颇");
    assertion(firstPick.ok&&firstPick.state.games[0].blue.picks[0].lane==="top","选人后没有按主位置给出默认分路");
    const earlyLane=R.setLane(firstPick.state,"blue",0,"roam");
    assertion(earlyLane.ok&&earlyLane.state.games[0].blue.picks[0].lane==="roam","未选满时不能修改已选英雄的分路");
    const t=R.applyTimeout(s,()=>0);
    assertion(t.ok&&t.state.games[0].blue.bans[0]===null&&t.state.games[0].stepIndex===1,"Ban 超时没有记为空 Ban 并推进");
  });
  await runCase(suite,"页面和共享规则对合法与非法存档给出相同结论",()=>{
    const codes=verdict=>(verdict.errors||[]).map(item=>item.code);
    const same=(raw,label)=>{
      const page=ctx.win().validateState(JSON.parse(JSON.stringify(raw)));
      const shared=R.validateState(JSON.parse(JSON.stringify(raw)));
      assertion(page.ok===shared.ok&&equal(codes(page),codes(shared)),label,JSON.stringify({page,shared}));
      return shared;
    };
    const play=(count,seedStart=1)=>{
      let cursor=R.createFreshState(),seed=seedStart;
      const rand=()=>{seed=(seed*1103515245+12345)%2147483648;return seed/2147483648;};
      for(let n=0;n<count;n++){
        const legal=R.heroList().map(hero=>hero.name).filter(name=>!R.heroStatus(cursor,name).disabled);
        if(!legal.length||!R.currentStep(cursor)) break;
        const applied=R.applyHero(cursor,legal[Math.floor(rand()*legal.length)]);
        if(!applied.ok) break;
        cursor=applied.state;
      }
      return cursor;
    };
    const fresh=R.createFreshState();
    assertion(same(fresh,"新局").ok,"新局被拒绝");
    const finished=play(20,7);
    assertion(same(finished,"完整一局").ok,"完整一局被拒绝");
    assertion(same(play(7,11),"进行中").ok,"进行中的合法存档被拒绝");
    assertion(same(play(13,19),"另一段随机过程").ok,"随机合法存档被拒绝");
    const forced=R.createFreshState();
    forced.games[0].complete=true;forced.games[0].stepIndex=4;forced.games[0].blue.bans[0]="廉颇";forced.games[0].red.bans[0]="小乔";forced.gameIndex=1;
    assertion(same(forced,"强制完成").ok,"强制完成的对局被拒绝");
    assertion(same({version:1,gameIndex:0,teams:{blueName:"旧蓝"},games:[{stepIndex:0,blue:{bans:[],picks:[]},red:{bans:[],picks:[]}}]},"旧版本").ok,"旧版本存档被拒绝");
    const fraction=JSON.parse(JSON.stringify(fresh));fraction.games[0].stepIndex=0.5;
    assertion(!same(fraction,"小数步骤").ok&&codes(R.validateState(fraction)).includes("step-not-integer"),"小数步骤没有被拒绝");
    const emptyDone=JSON.parse(JSON.stringify(fresh));emptyDone.games[0].stepIndex=20;emptyDone.games[0].complete=true;
    assertion(codes(same(emptyDone,"空阵容走完")).includes("cursor-empty-picks"),"空阵容走完没有被拒绝");
    const overlap=JSON.parse(JSON.stringify(finished));overlap.games[0].blue.bans[0]=overlap.games[0].blue.picks[0].hero;
    assertion(codes(same(overlap,"禁选重叠")).includes("ban-pick-overlap"),"禁选重叠没有被拒绝");
    const lanes=JSON.parse(JSON.stringify(finished));lanes.games[0].blue.picks[0].lane="top";lanes.games[0].blue.picks[1].lane="top";
    assertion(codes(same(lanes,"同分路")).includes("duplicate-lane"),"同分路没有被拒绝");
    const yuan=JSON.parse(JSON.stringify(finished));yuan.games[0].blue.picks[0].hero="元流之子(坦克)";yuan.games[0].blue.picks[1].hero="元流之子(法师)";
    assertion(codes(same(yuan,"元流")).includes("yuanliu-family"),"多个元流形态没有被拒绝");
    const duplicated=JSON.parse(JSON.stringify(finished));duplicated.games[0].red.picks[0].hero=duplicated.games[0].blue.picks[0].hero;
    assertion(codes(same(duplicated,"重复选用")).includes("duplicate-pick"),"同一英雄被选两次没有被拒绝");
    const series=R.createFreshState();
    series.gameIndex=2;
    for(const index of [0,1]){
      series.games[index].complete=true;series.games[index].stepIndex=5;
      series.games[index].blue.bans[0]=index?"墨子":"小乔";series.games[index].red.bans[0]=index?"妲己":"赵云";
      series.games[index].blue.picks[0]={hero:"廉颇",lane:null};
    }
    assertion(codes(same(series,"跨局重复")).includes("series-conflict"),"跨局重复没有被拒绝");
    const hole=R.createFreshState();hole.gameIndex=2;hole.games[0].complete=true;
    assertion(codes(same(hole,"前序未完成")).includes("previous-incomplete"),"前序未完成没有被拒绝");
    const out=JSON.parse(JSON.stringify(fresh));out.games[0].stepIndex=999;
    assertion(codes(same(out,"越界步骤")).includes("step-out-of-range"),"越界步骤没有被拒绝");
  });
}

async function uiSuite(ctx,suite){
  const key=(el,k,extra={})=>el.dispatchEvent(new (ctx.win().KeyboardEvent)("keydown",{key:k,bubbles:true,cancelable:true,...extra}));
  await runCase(suite,"BP 进程条与当前步骤同步",async()=>{
    ctx.reset();
    const doc=ctx.win().document;
    let chips=[...doc.querySelectorAll("#bpTimeline .tl")];
    assertion(chips.length===20,"普通局进程条应有 20 格",String(chips.length));
    assertion(chips[0].classList.contains("now"),"第一格未标记为当前");
    ctx.choose("廉颇");
    chips=[...doc.querySelectorAll("#bpTimeline .tl")];
    assertion(chips[0].classList.contains("done")&&chips[0].textContent==="廉颇","已完成格未显示英雄");
    assertion(chips[1].classList.contains("now"),"当前格未前进");
  });
  await runCase(suite,"键盘：Enter 预选、再按 Enter 确认，焦点保留在英雄卡上",async()=>{
    ctx.reset();
    const doc=ctx.win().document;
    const card=doc.querySelector('#heroGrid .heroCard[data-hero="小乔"]');
    assertion(card.tabIndex===0,"可选英雄卡不可聚焦");
    card.focus();
    key(card,"Enter");
    assertion(ctx.api().uiState().pendingHero==="小乔","Enter 未预选");
    const again=doc.querySelector('#heroGrid .heroCard[data-hero="小乔"]');
    assertion(doc.activeElement===again,"重新渲染后焦点丢失");
    key(again,"Enter");
    assertion(ctx.state().games[0].blue.bans[0]==="小乔","再次 Enter 未确认 Ban");
    const used=doc.querySelector('#heroGrid .heroCard[data-hero="小乔"]');
    assertion(used.tabIndex===-1&&used.getAttribute("aria-disabled")==="true","已禁用英雄仍可聚焦");
  });
  await runCase(suite,"在输入框里按 Ctrl+Z 不会撤销 BP",async()=>{
    ctx.reset();
    ctx.choose("廉颇");
    const input=ctx.win().document.querySelector("#searchInput");
    key(input,"z",{ctrlKey:true});
    assertion(ctx.state().games[0].blue.bans[0]==="廉颇","输入框中的 Ctrl+Z 撤销了 BP");
    key(ctx.win().document.body,"z",{ctrlKey:true});
    assertion(ctx.state().games[0].blue.bans[0]===null,"页面上的 Ctrl+Z 没有撤销");
  });
  await runCase(suite,"更多菜单：打开、点击外部关闭、菜单项仍可用",async()=>{
    const doc=ctx.win().document,menu=doc.querySelector("#moreMenu");
    doc.querySelector("#moreBtn").click();
    assertion(!menu.hidden,"菜单未打开");
    doc.body.click();
    assertion(menu.hidden,"点击外部未关闭");
    doc.querySelector("#moreBtn").click();
    doc.querySelector("#exportBtn").click();
    assertion(menu.hidden,"点菜单项后未关闭");
    assertion(doc.querySelector("#exportText"),"导出未打开");
    ctx.win().closeModal();
  });
}

async function onlineSuite(ctx,suite){
  // 假 WebSocket：记录发出的消息，测试手动推送服务器消息。
  function harness(){
    const sent=[];let socket=null;
    const factory=url=>{
      socket={url,readyState:1,sent,send(text){sent.push(JSON.parse(text));},close(){this.readyState=3;}};
      setTimeout(()=>socket.onopen&&socket.onopen(),0);
      return socket;
    };
    const push=msg=>socket.onmessage({data:JSON.stringify(msg)});
    return {sent,factory,push,get socket(){return socket;}};
  }
  const R=window.KPL_BP_RULES;
  const room=(state,extra={})=>({code:"ABC234",version:extra.version??1,settings:{turnSeconds:0},seats:{A:{name:"星辰",online:true},B:{name:"夜雨",online:true}},spectators:0,state,canUndo:true,pendingUndo:null,deadline:null,serverNow:Date.now(),...extra});
  async function enter(seat="A",roomState=R.createFreshState({blueName:"星辰",redName:"夜雨"}),extra={}){
    const h=harness();
    ctx.api().online.connect("ABC234",seat,seat==="A"?"星辰":"夜雨",h.factory);
    await wait(5);
    h.push({type:"welcome",seat});
    h.push({type:"state",room:room(roomState,extra)});
    return h;
  }
  await runCase(suite,"进入房间：发送 join，状态以服务器为准，离开后恢复单机进度且不写本地存档",async()=>{
    ctx.reset();ctx.choose("廉颇");
    const localBefore=ctx.state(),storedBefore=ctx.win().localStorage.getItem("wzry-kpl-bp-simulator-v1");
    const h=await enter("A");
    const join=h.sent[0];
    assertion(join.type==="join"&&join.seat==="A"&&/^[A-Za-z0-9_-]{8,64}$/.test(join.clientId),"join 消息不正确",JSON.stringify(join));
    assertion(ctx.state().games[0].blue.bans[0]===null,"联机状态没有覆盖本地状态");
    assertion(ctx.state().teams.A.name==="星辰","队名未同步");
    ctx.choose("小乔");
    ctx.win().save();
    assertion(ctx.win().localStorage.getItem("wzry-kpl-bp-simulator-v1")===storedBefore,"联机期间写入了单机存档");
    ctx.api().online.leave();
    assertion(equal(ctx.state(),localBefore),"离开房间后单机进度没有恢复");
  });
  await runCase(suite,"回合：不是自己的回合不能预选也不发送；轮到自己时发送带版本号的 act 且不本地改状态",async()=>{
    ctx.reset();
    const h=await enter("B");
    ctx.selectAndConfirm("小乔");
    assertion(!h.sent.some(m=>m.type==="act"),"非本方回合发送了操作");
    ctx.api().online.leave();
    const h2=await enter("A");
    ctx.selectAndConfirm("小乔");
    const act=h2.sent.find(m=>m.type==="act");
    assertion(act&&act.hero==="小乔"&&act.version===1&&act.actionId,"act 消息不正确",JSON.stringify(act));
    assertion(ctx.state().games[0].blue.bans[0]===null,"未等服务器确认就改了本地状态");
    const next=R.applyHero(ctx.state(),"小乔","blue").state;
    h2.push({type:"state",room:room(next,{version:2}),event:"星辰 禁用 小乔"});
    assertion(ctx.state().games[0].blue.bans[0]==="小乔","服务器推送的状态没有生效");
    ctx.api().online.leave();
  });
  await runCase(suite,"联机限制：观战不能操作，不能改 Ban、跳局、导入、重置，未完成不能下一局",async()=>{
    ctx.reset();
    const h=await enter("spectator");
    ctx.selectAndConfirm("小乔");ctx.win().undo();ctx.win().nextGame();
    assertion(h.sent.length===1,"观战者发出了操作",JSON.stringify(h.sent));
    ctx.api().online.leave();
    const h2=await enter("A");
    ctx.win().setGameIndex(3);
    assertion(ctx.state().gameIndex===0,"联机时可以跳局");
    ctx.win().nextGame();
    assertion(!h2.sent.some(m=>m.type==="next-game"),"未完成对局发送了下一局");
    ctx.win().importState();
    assertion(!ctx.win().document.querySelector("#importText"),"联机时打开了导入");
    ctx.win().closeModal();
    ctx.api().online.leave();
  });
  await runCase(suite,"撤销：发送申请；对方申请时弹出确认，拒绝发送 accept=false",async()=>{
    ctx.reset();
    const h=await enter("A");
    ctx.win().undo();
    assertion(h.sent.some(m=>m.type==="undo-request"),"没有发送撤销申请");
    h.push({type:"state",room:room(R.createFreshState({blueName:"星辰",redName:"夜雨"}),{version:3,pendingUndo:{by:"B"}})});
    const doc=ctx.win().document;
    assertion(doc.querySelector("#modal h2")?.textContent.includes("对方申请撤销"),"没有弹出撤销确认");
    doc.querySelector("#closeModal").click();
    const reply=h.sent.find(m=>m.type==="undo-respond");
    assertion(reply&&reply.accept===false,"拒绝没有发送 accept=false",JSON.stringify(reply));
    ctx.api().online.leave();
  });
  await runCase(suite,"分路：只能给本队分配，发送 lane 消息",async()=>{
    ctx.reset();
    let s=R.createFreshState({blueName:"星辰",redName:"夜雨"});
    while(R.currentStep(s)){const name=R.heroList().map(h=>h.name).find(n=>!R.heroStatus(s,n).disabled);s=R.applyHero(s,name).state;}
    s.games[0].winner="B";
    const h=await enter("B",s);
    assertion(ctx.win().setPickLane("blue",0,"top")===false,"可以给对方分路");
    ctx.win().setPickLane("red",0,"top");
    const lane=h.sent.find(m=>m.type==="lane");
    assertion(lane&&lane.team==="red"&&lane.pickIndex===0&&lane.lane==="top","lane 消息不正确",JSON.stringify(lane));
    ctx.win().nextGame();
    assertion(h.sent.some(m=>m.type==="next-game"&&m.version===1),"完成后没有发送下一局");
    ctx.api().online.leave();
  });
  await runCase(suite,"回看已完成的局不发送操作，返回当前局后可以操作",async()=>{
    ctx.reset();
    const s=R.createFreshState({blueName:"星辰",redName:"夜雨"});
    s.gameIndex=1;
    s.games[0].stepIndex=20;
    s.games[0].complete=true;
    s.games[0].winner="A";
    s.games[0].blue.picks[0]={hero:"廉颇",lane:"top"};
    const h=await enter("A",s);
    const before=h.sent.length;
    ctx.win().document.querySelectorAll("#gameTabs .tab")[0].click();
    assertion(ctx.win().document.querySelector("#nowStep").textContent.includes("正在回看第 1 局 · 返回当前局"),"没有回看提示");
    assertion(ctx.win().document.querySelector("#blueTeam").textContent.includes("廉颇"),"回看没有显示已完成的局");
    ctx.selectAndConfirm("小乔");
    ctx.win().undo();
    ctx.win().nextGame();
    assertion(h.sent.length===before,"回看时发送了操作",JSON.stringify(h.sent.slice(before)));
    const pushed=JSON.parse(JSON.stringify(s));
    pushed.games[0].history.push({text:"服务器同步了一条记录"});
    h.push({type:"state",room:room(pushed,{version:2}),event:"星辰 禁用 小乔"});
    assertion(ctx.win().document.querySelector("#nowStep").textContent.includes("正在回看第 1 局"),"新推送打断了回看");
    assertion(ctx.win().document.querySelector("#blueTeam").textContent.includes("廉颇"),"新推送后回看内容丢了");
    ctx.win().document.querySelector("#returnLive").click();
    assertion(!ctx.win().document.querySelector("#nowStep").textContent.includes("正在回看"),"没有回到当前局");
    ctx.selectAndConfirm("小乔");
    assertion(h.sent.some(m=>m.type==="act"&&m.hero==="小乔"),"返回当前局后没有发送 act");
    ctx.api().online.leave();
  });
  await runCase(suite,"观战标识和对手上下线提示",async()=>{
    ctx.reset();
    const h=await enter("spectator",R.createFreshState({blueName:"星辰",redName:"夜雨"}),{spectators:2});
    assertion(ctx.win().document.querySelector("#heroHallPrompt").textContent==="观战中","英雄池没有显示观战中");
    assertion(ctx.win().document.querySelector("#roomBadge").textContent.includes("观战 2"),"徽标没有观战人数");
    ctx.api().online.leave();
    const player=await enter("A");
    const base=R.createFreshState({blueName:"星辰",redName:"夜雨"});
    player.push({type:"state",room:room(base,{seats:{A:{name:"星辰",online:true},B:{name:"夜雨",online:false}}})});
    assertion(ctx.win().document.querySelector("#toast").textContent.includes("对手已离线，房间保留 24 小时"),"没有提示对手离线");
    player.push({type:"state",room:room(base,{seats:{A:{name:"星辰",online:true},B:{name:"夜雨",online:true}}})});
    assertion(ctx.win().document.querySelector("#toast").textContent.includes("对手已回到房间"),"没有提示对手回来");
    ctx.api().online.leave();
  });
}

const SUITES={parity:paritySuite,ui:uiSuite,online:onlineSuite,bp:bpSuite,undo:undoSuite,yuanliu:yuanliuSuite,lanes:laneSuite,data:dataSuite,coverage:dataCoverageSuite,modes:modeSuite,import:importSuite,bugbash:bugBashSuite,evaluation:evaluationSuite,ownership:ownershipSuite,phase:phaseSuite,probability:probabilitySuite,legacy:legacySuite};

async function run(frame,selected="all"){
  const ctx=createContext(frame),names=selected==="all"?Object.keys(SUITES):selected.split(",").filter(name=>SUITES[name]);
  const report={ok:true,selected,suites:[],startedAt:new Date().toISOString()};
  for(const name of names){
    const suite={name,cases:[]};report.suites.push(suite);
    try{await SUITES[name](ctx,suite);}catch(error){suite.cases.push({name:"套件执行异常",passed:false,error:String(error?.stack||error)});}
    suite.passed=suite.cases.filter(item=>item.passed).length;suite.failed=suite.cases.length-suite.passed;suite.total=suite.cases.length;
  }
  report.total=report.suites.reduce((sum,suite)=>sum+suite.total,0);
  report.passed=report.suites.reduce((sum,suite)=>sum+suite.passed,0);
  report.failed=report.total-report.passed;
  report.ok=report.failed===0;
  report.finishedAt=new Date().toISOString();
  return report;
}

window.KPL_REGRESSION={run};
})();
