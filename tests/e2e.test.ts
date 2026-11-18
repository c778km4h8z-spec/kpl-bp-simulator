// 浏览器端到端测试：两个真实浏览器窗口通过本地服务器联机打一局，再单机走完一局。
// 需要 Playwright（npm i -D playwright 或全局安装）；没有就跳过。先 npm run build。
//   node --test tests/e2e.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { startDevServer } from "../scripts/dev-server.ts";

const require = createRequire(import.meta.url);
function loadPlaywright(): any {
  for (const id of ["playwright", "/opt/npm-tools/node_modules/playwright"]) {
    try { return require(id); } catch { /* 下一个 */ }
  }
  return null;
}
const pw = loadPlaywright();

type Page = any;

async function newPage(browser: any, url: string): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  await ctx.route(/^https:\/\//, (r: any) => r.abort()); // 头像走外网，测试里不需要
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e: Error) => errors.push(e.message));
  page.errors = errors;
  await page.goto(url);
  return page;
}

/** 轮到谁就让谁点：先预选第一个能选的英雄，再点一次确认。 */
async function playStep(pages: Page[], avoid: string[] = []): Promise<string> {
  for (let tries = 0; tries < 50; tries++) {
    for (const page of pages) {
      if (await page.locator(".pool.my-turn").count()) {
        const cards = page.locator('.hero[aria-disabled="false"]');
        const names: string[] = await cards.locator(".hero-name").allTextContents();
        const pick = names.find((n) => !avoid.includes(n))!;
        const card = page.getByRole("option", { name: pick, exact: true });
        const before = await version(page);
        await card.click();
        await card.click();
        await page.waitForFunction((v: number) => (window as any).__KPL__.getState().online?.room?.version > v, before);
        return pick;
      }
    }
    await pages[0].waitForTimeout(50);
  }
  throw new Error("没有任何一方轮到操作");
}
const version = (page: Page) => page.evaluate(() => (window as any).__KPL__.getState().online?.room?.version ?? -1);
const gameState = (page: Page) => page.evaluate(() => {
  const s = (window as any).__KPL__.getState();
  return s.online?.room?.state ?? s.local;
});

test("联机：开房、邀请、轮流 BP、胜方不能替败方选边、换边后对手能选我用过的英雄", { skip: !pw && "没有安装 Playwright" }, async () => {
  const server = await startDevServer(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const browser = await pw.chromium.launch();
  try {
    // A 开房，第一局执红。
    const a = await newPage(browser, `${base}/?test=1`);
    await a.getByRole("button", { name: "联机对战" }).click();
    await a.getByPlaceholder("比如：AG超玩会").fill("星辰");
    await a.getByRole("radio", { name: "执红" }).click();
    await a.getByRole("radio", { name: "不限" }).click();
    // 房主建房时关掉英雄池版本数据。
    await a.getByRole("checkbox", { name: /英雄池版本数据/ }).uncheck();
    await a.getByRole("button", { name: "创建房间" }).click();
    const invite = await a.locator(".invite input").inputValue();
    assert.match(invite, /\?room=[A-Z0-9]{6}$/);
    await a.keyboard.press("Escape");
    await a.getByRole("dialog").waitFor({ state: "hidden", timeout: 2000 });

    // B 打开邀请链接，填名字进房。
    const b = await newPage(browser, `${invite}&test=1`);
    await b.getByPlaceholder("比如：AG超玩会").fill("夜雨");
    await b.getByRole("button", { name: "进入房间" }).click();
    await a.waitForFunction(() => (window as any).__KPL__.getState().online?.room?.seats?.B?.online);
    await b.waitForFunction(() => (window as any).__KPL__.getState().online?.seat === "B");

    assert.equal(await b.locator(".hero .tier").count(), 0, "房间关了英雄池数据，对手也看不到");
    // 开局后房主不能再把它打开。
    await playStep([a, b]);
    await a.getByRole("button", { name: /^房间/ }).click();
    assert.equal(await a.getByRole("checkbox", { name: /英雄池版本数据/ }).isDisabled(), true);
    assert.equal(await a.getByRole("checkbox", { name: /逐手复盘/ }).isDisabled(), false, "开着的还能关");
    await a.keyboard.press("Escape");
    await a.getByRole("dialog").waitFor({ state: "hidden", timeout: 2000 }); // 刚打开就按 Esc 也要能关上

    // G1：B 执蓝先手。打完剩下的 19 步。
    for (let i = 0; i < 19; i++) await playStep([a, b]);
    const g1 = (await gameState(a)).games[0];
    assert.ok(g1.complete);
    const aHeroes = g1.red.picks.map((p: any) => p.hero);

    // 撤销需要对方同意：B 申请撤销，A 拒绝。
    await b.getByRole("button", { name: "申请撤销" }).click();
    await a.getByText("对方想撤销上一步").waitFor();
    await a.getByRole("button", { name: "拒绝" }).click();
    await b.getByText("拒绝了撤销").waitFor();

    // B 赢了第一局。
    await b.getByRole("button", { name: "夜雨 胜" }).click();
    await a.getByText("星辰 输了，由 星辰 选下一局的边").waitFor();
    assert.equal(await b.getByRole("button", { name: /执蓝进入/ }).count(), 0, "胜方不应该看到选边按钮");
    await b.getByText("等 星辰 选边…").waitFor();
    // A（败方）选执蓝，直接进入第 2 局。
    await a.getByRole("button", { name: "执蓝进入第 2 局" }).click();
    await b.waitForFunction(() => (window as any).__KPL__.getState().online?.room?.state.gameIndex === 1);
    const g2 = (await gameState(b)).games[1];
    assert.deepEqual(g2.sides, { blue: "A", red: "B" });

    // 走到 B（红方）第一次选人，确认 A 上局用过的英雄在 B 的页面上都能选。
    for (;;) {
      const s = await gameState(b);
      const step = s.games[1].stepIndex;
      if (step === 5) break; // 红方 Pick 1
      await playStep([a, b], aHeroes);
    }
    for (const hero of aHeroes) {
      const disabled = await b.getByRole("option", { name: hero, exact: true }).getAttribute("aria-disabled");
      assert.equal(disabled, "false", `B 应该能选 A 在 G1 用过的 ${hero}`);
    }
    const bUsed = g1.blue.picks.map((p: any) => p.hero);
    assert.equal(await b.getByRole("option", { name: bUsed[0], exact: true }).getAttribute("aria-disabled"), "true");

    assert.deepEqual([...a.errors, ...b.errors], [], "页面不应该有脚本错误");
  } finally {
    await browser.close();
    server.close();
  }
});

test("单机：完整一局 → 录胜负 → 败方选边 → AI 评审只在点按钮时请求且没有公式", { skip: !pw && "没有安装 Playwright" }, async () => {
  const server = await startDevServer(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const browser = await pw.chromium.launch();
  try {
    const page = await newPage(browser, `${base}/?test=1`);
    let aiCalls = 0;
    page.on("request", (r: any) => { if (r.url().endsWith("/api/ai-review")) aiCalls++; });
    for (let i = 0; i < 20; i++) {
      const name = (await page.locator('.hero[aria-disabled="false"] .hero-name').first().textContent())!;
      await page.getByRole("option", { name, exact: true }).click();
      await page.keyboard.press("Enter");
    }
    await page.getByText("第 1 局阵容体检").waitFor();
    assert.equal(aiCalls, 0, "BP 结束不应该自动请求 AI");
    await page.getByText("逐手复盘").first().waitFor();
    // 单机可以自由开关逐手复盘。
    await page.getByRole("button", { name: "更多" }).click();
    await page.getByRole("menuitem", { name: "设置" }).click();
    await page.getByRole("checkbox", { name: /逐手复盘/ }).uncheck();
    await page.getByRole("button", { name: "完成" }).click();
    assert.equal(await page.locator(".draft-review").count(), 0);
    await page.getByRole("button", { name: "更多" }).click();
    await page.getByRole("menuitem", { name: "设置" }).click();
    await page.getByRole("checkbox", { name: /逐手复盘/ }).check();
    await page.getByRole("button", { name: "完成" }).click();
    await page.locator(".draft-review").waitFor();
    // 撤销回到 BP，再重新选完。
    await page.keyboard.press("Control+z");
    await page.locator(".pool").waitFor();
    const last = (await page.locator('.hero[aria-disabled="false"] .hero-name').first().textContent())!;
    await page.getByRole("option", { name: last, exact: true }).click();
    await page.getByRole("button", { name: "确认选择" }).click();

    await page.getByRole("button", { name: "A 队 胜" }).click();
    await page.getByRole("button", { name: "执红进入第 2 局" }).click();
    await page.getByRole("button", { name: "G1" }).click();
    await page.getByText("第 1 局回看").waitFor();
    await page.getByRole("button", { name: "让 AI 评审这一局" }).click();
    await page.locator(".ai-body h4").first().waitFor();
    assert.equal(aiCalls, 1);
    const body = await page.locator(".ai-body").textContent();
    assert.doesNotMatch(body!, /\$|\\times|\|---/);
    // 刷新后进度还在。
    await page.reload();
    const s = await gameState(page);
    assert.equal(s.gameIndex, 1);
    assert.deepEqual(s.games[1].sides, { blue: "A", red: "B" });
    assert.deepEqual(page.errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});
