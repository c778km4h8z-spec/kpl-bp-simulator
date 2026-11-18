// 赛后体检与 AI 评审的提示词。node --test tests/checkup.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../shared/rules.ts";
import { checkupGame } from "../shared/checkup.ts";
import { buildReviewPrompt, AI_SYSTEM_PROMPT } from "../shared/ai-prompt.ts";
import { finishGame, must } from "./helpers.ts";
import type { Game, Lane } from "../shared/types.ts";

function gameWith(blue: [string, Lane][], red: [string, Lane][]): Game {
  const g = R.createGame(0);
  g.blue.picks = blue.map(([hero, lane]) => ({ hero, lane }));
  g.red.picks = red.map(([hero, lane]) => ({ hero, lane }));
  g.complete = true;
  g.stepIndex = 20;
  return g;
}
const STANDARD: [string, Lane][] = [["夏侯惇", "top"], ["赵云", "jungle"], ["王昭君", "mid"], ["后羿", "farm"], ["张飞", "roam"]];
const GLASS: [string, Lane][] = [["韩信", "top"], ["李白", "jungle"], ["貂蝉", "mid"], ["百里守约", "farm"], ["兰陵王", "roam"]];

test("正常阵容：分路、前排、控制都通过", () => {
  const c = checkupGame(gameWith(STANDARD, GLASS), { blue: "甲", red: "乙" });
  const ok = Object.fromEntries(c.teams.blue.checks.map((k) => [k.label, k.ok]));
  assert.equal(ok["分路"], true);
  assert.equal(ok["前排"], true);
  assert.equal(ok["开团/控制"], true);
  assert.equal(c.teams.blue.lineup.length, 5);
});

test("脆皮阵容：没前排、乱分路都被指出来，并出现在对比要点里", () => {
  const c = checkupGame(gameWith(STANDARD, GLASS), { blue: "甲", red: "乙" });
  const red = Object.fromEntries(c.teams.red.checks.map((k) => [k.label, k]));
  assert.equal(red["前排"]!.ok, false);
  assert.equal(red["分路"]!.ok, false);
  assert.match(red["分路"]!.detail, /韩信/);
  assert.ok(c.points.length >= 1 && c.points.length <= 3);
  assert.ok(c.points.some((p) => p.includes("乙")));
});

test("蓝红对调后结论跟着对调（对称性）", () => {
  const a = checkupGame(gameWith(STANDARD, GLASS), { blue: "甲", red: "乙" });
  const b = checkupGame(gameWith(GLASS, STANDARD), { blue: "乙", red: "甲" });
  assert.deepEqual(a.teams.blue.checks, b.teams.red.checks);
  assert.deepEqual(a.teams.red.checks, b.teams.blue.checks);
  assert.deepEqual([...a.points].sort(), [...b.points].sort());
});

test("体检不输出任何胜率或分数", () => {
  const c = checkupGame(gameWith(STANDARD, GLASS), { blue: "甲", red: "乙" });
  assert.doesNotMatch(JSON.stringify(c), /胜率|%|分数|指数/);
});

test("没打完的局也能安全生成，不报错", () => {
  const c = checkupGame(R.createGame(0), { blue: "甲", red: "乙" });
  assert.equal(c.complete, false);
  assert.equal(c.teams.blue.lineup.length, 0);
});

test("AI 提示词：包含双方阵容、BP 顺序、全局已用英雄，格式要求禁止公式", () => {
  let s = finishGame(R.createSeries({ A: "星辰", B: "夜雨" }));
  s = must(R.setWinner(s, "A"));
  s = must(R.chooseSide(s, "B", "blue"));
  s = finishGame(s);
  const prompt = buildReviewPrompt(s, 1, "第三手该不该抢射手？");
  const g = s.games[1]!;
  for (const p of [...g.blue.picks, ...g.red.picks]) assert.ok(prompt.includes(p.hero!), `提示词缺少 ${p.hero}`);
  assert.match(prompt, /BP 顺序/);
  assert.match(prompt, /前面几局已用/);
  assert.match(prompt, /蓝方「夜雨」/);
  assert.match(prompt, /用户追问：第三手该不该抢射手？/);
  assert.match(prompt, /版本数据（2026 KPL 年度总决赛 \d+ 局/);
  assert.match(prompt, /逐手复盘/);
  assert.match(prompt, /BP 率 \d+%/);
  assert.ok(prompt.length < 12_000, `提示词太长：${prompt.length}`);
  assert.match(AI_SYSTEM_PROMPT, /禁止使用 LaTeX/);
  assert.match(AI_SYSTEM_PROMPT, /不要给胜率/);
});
