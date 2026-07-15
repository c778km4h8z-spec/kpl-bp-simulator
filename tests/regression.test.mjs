import test from "node:test";
import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {existsSync} from "node:fs";
import {mkdtemp,rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";

const execFileAsync=promisify(execFile);
const here=path.dirname(fileURLToPath(import.meta.url));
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

async function runBrowser(){
  const profile=await mkdtemp(path.join(os.tmpdir(),"kpl-bp-regression-"));
  const url=new URL(pathToFileURL(path.join(here,"browser-runner.html")));
  url.searchParams.set("suite",selected);
  let stdout="";
  try{
    ({stdout}=await execFileAsync(chromePath(),[
      "--headless=new",
      "--disable-gpu",
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-sync",
      "--no-first-run",
      "--no-default-browser-check",
      "--allow-file-access-from-files",
      `--user-data-dir=${profile}`,
      "--virtual-time-budget=6000",
      "--dump-dom",
      url.href
    ],{maxBuffer:64*1024*1024,timeout:15000}));
  }catch(error){
    stdout=error.stdout||stdout;
    if(!stdout.includes("data-test-result=")) throw error;
  }finally{
    await rm(profile,{recursive:true,force:true});
  }
  const match=stdout.match(/data-test-result="([^"]+)"/);
  if(!match) throw new Error(`浏览器没有返回测试报告。DOM 尾部：${stdout.slice(-1200)}`);
  return JSON.parse(decodeURIComponent(match[1].replaceAll("&amp;","&")));
}

test(`KPL BP 浏览器回归测试（${selected}）`,async t=>{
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
