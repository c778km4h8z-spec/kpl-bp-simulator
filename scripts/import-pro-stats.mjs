#!/usr/bin/env node
/*
 * 职业赛事数据导入器（零第三方依赖）。
 *
 * 数据文件保存原始分赛事行，index.html 只保留生成后的常量，
 * 因此正式页面仍可直接打开，不依赖运行时 fetch 或服务器。
 *
 * 用法：
 *   node scripts/import-pro-stats.mjs --check
 *   node scripts/import-pro-stats.mjs --sync
 *   node scripts/import-pro-stats.mjs --export-current
 */
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const DATA_FILE=path.join(ROOT,"data","pro-stats-summer-2026.json");
const HTML_FILE=path.join(ROOT,"index.html");
const args=new Set(process.argv.slice(2));

function readJson(file=DATA_FILE){
  return JSON.parse(fs.readFileSync(file,"utf8"));
}

function extractHtmlData(html){
  const mapSource=html.match(/const KPL_HERO_NAME_MAP=\{([\s\S]*?)\};/);
  const rowsSource=html.match(/const KPL_RECENT_EVENT_ROWS=([\s\S]*?)\];/);
  const windowSource=html.match(/const KPL_RECENT_WINDOW=(\{[\s\S]*?\});/);
  if(!mapSource||!rowsSource||!windowSource)throw new Error("index.html 缺少 KPL 数据常量，无法导出");
  const nameMap=Function(`"use strict";return ({${mapSource[1]}})`)();
  const eventRows=Function(`"use strict";return ${rowsSource[1]}]`)();
  const window=Function(`"use strict";return (${windowSource[1]})`)();
  return {nameMap,eventRows,window};
}

function validate(data){
  const errors=[];
  if(data?.schemaVersion!==1)errors.push("schemaVersion 必须为 1");
  if(!data?.datasetId)errors.push("缺少 datasetId");
  if(!data?.window?.start||!data?.window?.end)errors.push("缺少数据窗口 start/end");
  if(!Array.isArray(data?.sources)||!data.sources.length)errors.push("缺少 sources");
  if(!data?.nameMap||typeof data.nameMap!=="object")errors.push("缺少 nameMap");
  if(!Array.isArray(data?.eventRows)||!data.eventRows.length)errors.push("缺少 eventRows");
  const sourceIds=new Set((data.sources||[]).map(source=>source.id));
  const allowedDuplicates=new Set((data.duplicateRows||[]).map(row=>`${row.sourceId}::${row.canonical||row.name}`));
  const seen=new Set();
  for(const [index,row] of (data.eventRows||[]).entries()){
    if(!Array.isArray(row)||row.length!==5){errors.push(`eventRows[${index}] 必须是 [sourceId,label,picks,wins,bans]`);continue;}
    const [sourceId,label,picks,wins,bans]=row;
    if(!sourceIds.has(sourceId))errors.push(`eventRows[${index}] 引用未知 sourceId ${sourceId}`);
    if(typeof label!=="string"||!label.trim())errors.push(`eventRows[${index}] 缺少英文英雄标签`);
    if(![picks,wins,bans].every(value=>Number.isInteger(value)&&value>=0))errors.push(`eventRows[${index}] Pick/Win/Ban 必须是非负整数`);
    if(wins>picks)errors.push(`eventRows[${index}] Win 不能大于 Pick`);
    const canonical=data.nameMap?.[label];
    if(!canonical)errors.push(`eventRows[${index}] 标签没有显式映射：${label}`);
    const key=`${sourceId}::${canonical||label}`;
    if(seen.has(key)){
      if(!allowedDuplicates.has(key))errors.push(`eventRows 存在未登记的重复归因：${key}`);
    }else seen.add(key);
  }
  return errors;
}

function syncHtml(data){
  const errors=validate(data);if(errors.length)throw new Error(errors.join("\n"));
  let html=fs.readFileSync(HTML_FILE,"utf8");
  const mapLiteral=`const KPL_HERO_NAME_MAP=${JSON.stringify(data.nameMap)};`;
  const rowsLiteral=`const KPL_RECENT_EVENT_ROWS=${JSON.stringify(data.eventRows)};`;
  const windowLiteral=`const KPL_RECENT_WINDOW=${JSON.stringify({...data.window,sourceIds:data.window.sourceIds||data.sources.map(source=>source.id)})};`;
  html=html.replace(/const KPL_RECENT_WINDOW=\{[\s\S]*?\};/,windowLiteral);
  html=html.replace(/const KPL_HERO_NAME_MAP=\{[\s\S]*?\};/,mapLiteral);
  html=html.replace(/const KPL_RECENT_EVENT_ROWS=[\s\S]*?\];/,rowsLiteral);
  if(!html.includes(mapLiteral)||!html.includes(rowsLiteral))throw new Error("index.html 数据常量替换失败");
  fs.writeFileSync(HTML_FILE,html);
}

function exportCurrent(){
  const html=fs.readFileSync(HTML_FILE,"utf8"),current=extractHtmlData(html);
  const data={schemaVersion:1,datasetId:"kpl-recent-window",title:"KPL 最近一年职业赛事统计快照",window:current.window,sources:current.window.sourceIds.map(id=>({id})),nameMap:current.nameMap,eventRows:current.eventRows};
  fs.mkdirSync(path.dirname(DATA_FILE),{recursive:true});
  fs.writeFileSync(DATA_FILE,`${JSON.stringify(data,null,2)}\n`);
  console.log(`已导出 ${current.eventRows.length} 条分赛事记录到 ${path.relative(ROOT,DATA_FILE)}`);
}

if(args.has("--export-current"))exportCurrent();
else{
  const data=readJson();
  const errors=validate(data);
  if(errors.length){console.error(errors.join("\n"));process.exitCode=1;}
  else if(args.has("--sync")){syncHtml(data);console.log(`已同步 ${data.eventRows.length} 条分赛事记录到 index.html`);}
  else if(args.has("--check")||args.size===0){
    const unique=new Set(data.eventRows.map(row=>`${row[0]}::${data.nameMap[row[1]]}`));
    console.log(JSON.stringify({datasetId:data.datasetId,window:data.window,eventRows:data.eventRows.length,uniqueHeroCount:unique.size,sourceCount:data.sources.length,errors:[]},null,2));
  }else{console.error("用法：--check | --sync | --export-current");process.exitCode=1;}
}
