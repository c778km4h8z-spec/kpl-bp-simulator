// 从 index.html 的 HEROES 定义生成联机服务端使用的英雄名单（名称、分路、元流家族）。
// 用法：node scripts/sync-heroes.mjs [--check]
import {readFile,writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import path from "node:path";

const root=fileURLToPath(new URL("../",import.meta.url));
const target=path.join(root,"shared/heroes.js");

export async function extractHeroes(){
  const html=await readFile(path.join(root,"index.html"),"utf8");
  const start=html.indexOf("const HEROES = [");
  const end=html.indexOf("].map((h,i)=>",start);
  if(start<0||end<0) throw new Error("index.html 中找不到 HEROES 定义");
  const body=html.slice(start,end);
  const heroes=[];
  // H(name, roles, lanes, id, icon="", family="")
  const re=/H\("([^"]+)",\[([^\]]*)\],\[([^\]]*)\],(\d+)(?:,"([^"]*)")?(?:,"([^"]*)")?\)/g;
  let m;
  while((m=re.exec(body))){
    const lanes=m[3].split(",").map(s=>s.replace(/"/g,"").trim()).filter(Boolean);
    const hero={name:m[1],lanes};
    if(m[6]) hero.family=m[6];
    heroes.push(hero);
  }
  const declared=(body.match(/\bH\(/g)||[]).length;
  if(declared!==heroes.length) throw new Error(`解析英雄数量不一致：声明 ${declared}，解析 ${heroes.length}`);
  return heroes;
}

export function renderHeroesFile(heroes){
  return `// 由 scripts/sync-heroes.mjs 从 index.html 生成，请勿手改。\n(function(root){\n  root.KPL_HERO_LIST=${JSON.stringify(heroes)};\n})(typeof globalThis!=="undefined"?globalThis:this);\n`;
}

if(import.meta.url===`file://${process.argv[1]}`){
  const text=renderHeroesFile(await extractHeroes());
  if(process.argv.includes("--check")){
    const current=await readFile(target,"utf8").catch(()=>"");
    if(current!==text){console.error("shared/heroes.js 与 index.html 不一致，请运行 npm run sync:heroes");process.exit(1);}
    console.log("shared/heroes.js 与 index.html 一致");
  }else{
    await writeFile(target,text);
    console.log(`已写入 ${target}`);
  }
}
