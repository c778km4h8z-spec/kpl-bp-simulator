// 版本数据与逐手评估。node --test tests/draft-eval.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as R from "../shared/rules.ts";
import { reviewDraft } from "../shared/draft-eval.ts";
import { heroMeta, duelRecord, pairRecord } from "../shared/meta.ts";
import { HERO_META, META_WINDOWS } from "../shared/meta-data.ts";
import { HEROES } from "../shared/heroes.ts";
import type { Lane, Series, TeamId } from "../shared/types.ts";
import { must } from "./helpers.ts";

const LANE: Record<string, Lane> = { 抗: "top", 野: "jungle", 中: "mid", 发: "farm", 辅: "roam" };

/** 把 2026 年总决赛（WB 4:3 JDG）前六局按真实顺序装成一个系列赛。 */
function finalSeries(): Series {
  const lines = readFileSync(new URL("../data/kpl-2026-finals-knockout.txt", import.meta.url), "utf8")
    .split("\n").filter((l) => l.startsWith("2026111401|"))
    .sort((a, b) => Number(a.split("|")[1]!.split("_")[1]) - Number(b.split("|")[1]!.split("_")[1]));
  let s = R.createSeries({ A: "北京WB", B: "北京JDG" });
  lines.forEach((line, gi) => {
    const [, , winner, blueTeam, , bp, lanes] = line.split("|");
    s = JSON.parse(JSON.stringify(s));
    s.gameIndex = gi;
    const blue: TeamId = blueTeam === "北京WB" ? "A" : "B";
    s.games[gi]!.sides = { blue, red: blue === "A" ? "B" : "A" };
    for (const x of bp!.split(",")) s = must(R.applyHero(s, x.slice(2), x[0] === "B" ? "blue" : "red"));
    const laneOf = Object.fromEntries(lanes!.split(",").map((x) => x.split("=")));
    for (const c of ["blue", "red"] as const) for (const p of s.games[gi]![c].picks) p.lane = LANE[laneOf[p.hero!]!]!;
    s.games[gi]!.winner = winner === "B" ? blue : blue === "A" ? "B" : "A";
  });
  return s;
}

test("版本数据：每个英雄都有记录，计数自洽", () => {
  const games = META_WINDOWS.find((w) => w.id === "current")!.games;
  assert.ok(games >= 150, "当前版本样本太少");
  for (const h of HEROES) {
    const row = HERO_META[h.name];
    assert.ok(row, `${h.name} 缺少版本数据`);
    for (const w of [row.current, row.previous]) {
      assert.ok(w.wins <= w.picks && w.earlyBans <= w.bans && w.earlyPicks <= w.picks);
      assert.ok(w.lanes.reduce((a, b) => a + b, 0) <= w.picks);
    }
  }
  const totalPicks = HEROES.reduce((n, h) => n + HERO_META[h.name]!.current.picks, 0);
  assert.equal(totalPicks, games * 10, "每局应该正好 10 个选人");
});

test("版本强度：热门英雄排在前面，胜率向 50% 收缩", () => {
  assert.equal(heroMeta("鲁班大师").tier, "S");
  assert.ok(heroMeta("鲁班大师").value > heroMeta("廉颇").value);
  for (const h of HEROES) {
    const m = heroMeta(h.name);
    assert.ok(m.value >= 0 && m.value <= 1);
    assert.ok(m.winRate > 0.2 && m.winRate < 0.8, `${h.name} 胜率没有收缩`);
  }
  assert.equal(heroMeta("不存在").tier, "-");
});

test("组合与对位查询两个方向都能查到", () => {
  const anyDuel = duelRecord("关羽", "夏洛特") ?? duelRecord("曹操", "夏洛特");
  if (anyDuel) {
    const back = duelRecord("夏洛特", "关羽") ?? duelRecord("夏洛特", "曹操");
    assert.equal(anyDuel.games, back!.games);
    assert.equal(anyDuel.wins + back!.wins, anyDuel.games);
  }
  const pair = pairRecord("鲁班大师", "沈梦溪");
  if (pair) assert.deepEqual(pairRecord("沈梦溪", "鲁班大师"), pair);
});

test("真实年总决赛：六局都符合我们的全局 BP 规则，每一手都有点评", () => {
  const s = finalSeries();
  assert.equal(s.games.slice(0, 6).filter((g) => g.complete).length, 6);
  assert.equal(R.score(s).A, 3);
  for (let gi = 0; gi < 6; gi++) {
    const review = reviewDraft(s, gi);
    assert.equal(review.steps.length, 20);
    assert.ok(review.steps.every((st) => st.notes.length >= 1 && st.notes.every((n) => n.length < 80)));
    assert.ok(review.key.length <= 3);
    assert.deepEqual(review.teams.blue.wastedBans, [], "职业队不会禁对方用过的英雄");
    assert.deepEqual(review.teams.red.wastedBans, []);
    assert.doesNotMatch(JSON.stringify(review), /胜率\s*\d|指数/);
  }
});

test("禁了对方前几局用过的英雄，会被指出是浪费的 Ban", () => {
  let s = R.createSeries();
  for (const h of ["孙膑", "大乔", "瑶", "蔡文姬", "鲁班大师", "盾山", "海月", "关羽", "赵云", "敖隐", "镜", "裴擒虎", "杨戬", "哪吒", "大司命", "铠", "张飞", "沈梦溪", "苏烈", "戈娅"]) s = must(R.applyHero(s, h));
  const bluePicked = s.games[0]!.blue.picks.map((p) => p.hero!); // A 队 G1 用过
  s = must(R.setWinner(s, "A"));
  s = must(R.chooseSide(s, "B", "red")); // G2：A 仍执蓝
  s = must(R.applyHero(s, "孙膑")); // 蓝禁
  s = must(R.applyHero(s, bluePicked[0]!)); // 红方（B）禁了 A 上局用过的英雄
  const review = reviewDraft(s, 1);
  assert.equal(review.steps[1]!.verdict, "bad");
  assert.match(review.steps[1]!.notes[0]!, /浪费/);
  assert.deepEqual(review.teams.red.wastedBans, [bluePicked[0]]);
});

test("放出版本必争英雄、被对方拿走，会被指出", () => {
  let s = R.createSeries();
  // 蓝方第一手 Ban 了冷门英雄，留下鲁班大师，红方随后拿走。
  s = must(R.applyHero(s, "廉颇"));
  for (const h of ["孙膑", "大乔", "瑶", "海月", "鲁班大师"]) s = must(R.applyHero(s, h));
  const review = reviewDraft(s, 0);
  assert.equal(review.steps[0]!.verdict, "bad");
  assert.match(review.steps[0]!.notes[0]!, /放出了 鲁班大师/);
  assert.ok(review.steps[0]!.better.includes("鲁班大师"));
});

test("评估不修改传入的系列赛", () => {
  const s = finalSeries();
  const snap = JSON.stringify(s);
  reviewDraft(s, 2);
  assert.equal(JSON.stringify(s), snap);
});
