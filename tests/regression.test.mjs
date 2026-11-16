import test from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createReadStream,existsSync} from "node:fs";
import {mkdtemp,rm,stat} from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import {createRequire} from "node:module";
import path from "node:path";
import {fileURLToPath} from "node:url";

const here=path.dirname(fileURLToPath(import.meta.url));
const root=path.resolve(here,"..");
const selected=process.env.KPL_TEST_SUITE||"all";

function chromePath(){
  const candidates=[
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser"
  ].filter(Boolean);
  const found=candidates.find(candidate=>existsSync(candidate));
  if(!found) throw new Error("未找到 Chrome/Chromium。请通过 CHROME_PATH 指定浏览器可执行文件。");
  return found;
}

// 可选驱动：环境里已有 Playwright（如云端容器）时优先用它；没有时退回系统 Chrome 的 --dump-dom。
// Playwright 不是项目依赖，保持零第三方依赖。
function loadPlaywright(){
  if(process.env.KPL_TEST_DRIVER==="chrome") return null;
  try{ return createRequire(import.meta.url)("playwright"); }catch{ return null; }
}

function startStaticServer(){
  // file:// 下 Chrome 不保留 localStorage，刷新恢复测试会读到空存档。本地回环 HTTP 与正式打开页面的存储行为一致。
  const types={".html":"text/html;charset=utf-8",".js":"text/javascript;charset=utf-8",".mjs":"text/javascript;charset=utf-8",".css":"text/css;charset=utf-8",".json":"application/json",".svg":"image/svg+xml",".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".webp":"image/webp",".gif":"image/gif",".mp3":"audio/mpeg",".wav":"audio/wav",".woff2":"font/woff2"};
  const server=http.createServer(async(request,response)=>{
    try{
      const url=new URL(request.url,"http://127.0.0.1");
      const pathname=decodeURIComponent(url.pathname).endsWith("/")?`${decodeURIComponent(url.pathname)}index.html`:decodeURIComponent(url.pathname);
      const file=path.resolve(root,`.${pathname}`);
      if(file!==root&&!file.startsWith(root+path.sep)){response.writeHead(403);response.end();return;}
      const info=await stat(file);
      if(!info.isFile()){response.writeHead(404);response.end();return;}
      response.writeHead(200,{"content-type":types[path.extname(file)]||"application/octet-stream","cache-control":"no-store"});
      createReadStream(file).pipe(response);
    }catch{response.writeHead(404);response.end();}
  });
  return new Promise((resolve,reject)=>{
    server.once("error",reject);
    server.listen(0,"127.0.0.1",()=>resolve({server,port:server.address().port}));
  });
}

function runnerUrl(port){
  const url=new URL(`http://127.0.0.1:${port}/tests/browser-runner.html`);
  url.searchParams.set("suite",selected);
  return url.href;
}

async function runWithPlaywright(playwright,port){
  const browser=await playwright.chromium.launch();
  try{
    const page=await browser.newPage();
    await page.goto(runnerUrl(port));
    await page.waitForFunction(()=>document.documentElement.dataset.testStatus==="done",null,{timeout:Number(process.env.KPL_TEST_TIMEOUT_MS)||240000});
    const raw=await page.evaluate(()=>document.documentElement.dataset.testResult);
    return JSON.parse(decodeURIComponent(raw));
  }finally{
    await browser.close();
  }
}

function freePort(){
  return new Promise((resolve,reject)=>{
    const server=net.createServer();
    server.once("error",reject);
    server.listen(0,"127.0.0.1",()=>{
      const {port}=server.address();
      server.close(()=>resolve(port));
    });
  });
}

async function waitForDebugPage(port,timeoutMs){
  const deadline=Date.now()+timeoutMs;
  let lastError;
  while(Date.now()<deadline){
    try{
      const response=await fetch(`http://127.0.0.1:${port}/json/list`);
      if(response.ok){
        const targets=await response.json();
        const page=targets.find(target=>target.type==="page"&&target.webSocketDebuggerUrl);
        if(page) return page;
      }
    }catch(error){ lastError=error; }
    await new Promise(resolve=>setTimeout(resolve,150));
  }
  throw new Error(`Chrome 调试端口没有在时限内就绪：${lastError?.message||"无页面目标"}`);
}

function readTestReport(wsUrl,timeoutMs){
  return new Promise((resolve,reject)=>{
    const ws=new WebSocket(wsUrl);
    let nextId=0;
    const pending=new Map();
    const timer=setTimeout(()=>{ws.close();reject(new Error("浏览器测试超时，没有产生报告"));},timeoutMs);
    const send=(method,params={})=>new Promise((res,rej)=>{
      const id=++nextId;
      pending.set(id,{res,rej});
      ws.send(JSON.stringify({id,method,params}));
    });
    ws.addEventListener("message",event=>{
      const message=JSON.parse(event.data);
      if(!message.id||!pending.has(message.id)) return;
      const {res,rej}=pending.get(message.id);
      pending.delete(message.id);
      if(message.error) rej(new Error(message.error.message||"CDP 调用失败"));
      else res(message.result);
    });
    ws.addEventListener("error",()=>{clearTimeout(timer);reject(new Error("无法连接 Chrome 调试端口"));});
    ws.addEventListener("open",async()=>{
      try{
        const deadline=Date.now()+timeoutMs;
        while(Date.now()<deadline){
          const status=await send("Runtime.evaluate",{expression:"document.documentElement.dataset.testStatus||''",returnByValue:true});
          if(status.result?.value==="done"){
            const raw=await send("Runtime.evaluate",{expression:"document.documentElement.dataset.testResult||''",returnByValue:true});
            clearTimeout(timer);
            ws.close();
            resolve(JSON.parse(decodeURIComponent(raw.result.value)));
            return;
          }
          await new Promise(resolve=>setTimeout(resolve,200));
        }
        throw new Error("浏览器测试超时，没有产生报告");
      }catch(error){
        clearTimeout(timer);
        ws.close();
        reject(error);
      }
    });
  });
}

async function runWithChromeDevtools(httpPort){
  // --dump-dom 配合 virtual-time-budget 会在 iframe 完成前截走 DOM，报告字段为空。
  // 这里改用调试端口，等到页面自己写下 testStatus=done。
  const profile=await mkdtemp(path.join(os.tmpdir(),"kpl-bp-regression-"));
  const port=await freePort();
  const url=runnerUrl(httpPort);
  const timeoutMs=Number(process.env.KPL_TEST_TIMEOUT_MS)||200000;
  const chrome=spawn(chromePath(),[
    "--headless=new",
    ...(process.getuid?.()===0?["--no-sandbox"]:[]),
    "--disable-gpu",
    "--disable-dev-shm-usage",
    "--disable-background-networking",
    "--no-first-run",
    "--no-default-browser-check",
    "--allow-file-access-from-files",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    url
  ],{stdio:["ignore","pipe","pipe"]});
  let stderr="";
  chrome.stderr.on("data",chunk=>{stderr+=chunk.toString();});
  try{
    const page=await waitForDebugPage(port,20000);
    return await readTestReport(page.webSocketDebuggerUrl,timeoutMs);
  }catch(error){
    throw new Error(`${error.message}${stderr?`\nChrome: ${stderr.slice(-800)}`:""}`);
  }finally{
    chrome.kill("SIGKILL");
    await new Promise(resolve=>{
      if(chrome.exitCode!==null||chrome.signalCode!==null) return resolve();
      chrome.once("exit",resolve);
      setTimeout(resolve,1500);
    });
    let removed=false,lastError;
    for(let attempt=0;attempt<6&&!removed;attempt++){
      try{ await rm(profile,{recursive:true,force:true}); removed=true; }
      catch(error){ lastError=error; await new Promise(resolve=>setTimeout(resolve,150)); }
    }
    if(!removed) console.error(`临时目录清理失败：${lastError?.message||lastError}`);
  }
}

async function runBrowser(){
  const {server,port}=await startStaticServer();
  try{
    const playwright=loadPlaywright();
    if(playwright) return await runWithPlaywright(playwright,port);
    return await runWithChromeDevtools(port);
  }finally{
    await new Promise(resolve=>server.close(resolve));
  }
}

test(`KPL BP 浏览器回归测试（${selected}）`,{timeout:240000},async t=>{
  const report=await runBrowser();
  assert.equal(report.runnerError,undefined,report.runnerError);
  for(const suite of report.suites||[]){
    for(const item of suite.cases||[]){
      await t.test(`${suite.name}｜${item.name}`,()=>{
        assert.equal(item.passed,true,item.error||"浏览器断言失败");
      });
    }
  }
  console.log(`\n浏览器断言：${report.passed}/${report.total} 通过，${report.failed} 失败。`);
  assert.equal(report.failed,0,JSON.stringify(report.suites?.flatMap(s=>s.cases.filter(c=>!c.passed)),null,2));
});
