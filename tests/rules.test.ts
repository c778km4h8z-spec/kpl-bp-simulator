// BP 规则：单机与联机共用的那一份。node --test tests/rules.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../shared/rules.ts";
import { HEROES } from "../shared/heroes.ts";
import { finishGame, must, playAndAdvance } from "./helpers.ts";

test("常规局：KPL 顺序 5 Ban 5 Pick，第二轮 Ban 红方先手", () => {
  const order = R.NORMAL_STEPS.map((s) => `${s.team[0]}${s.type[0]}${s.slot + 1}`).join(" ");
  assert.equal(order, "bb1 rb1 bb2 rb2 bp1 rp1 rp2 bp2 bp3 rp3 rb3 bb3 rb4 bb4 rb5 bb5 rp4 bp4 bp5 rp5");
  const s = finishGame(R.createSeries());
  const g = R.currentGame(s);
  assert.ok(g.complete);
  assert.ok(g.blue.bans.every(Boolean) && g.red.bans.every(Boolean));
  assert.ok(g.blue.picks.every((p) => p.hero && p.lane) && g.red.picks.every((p) => p.hero && p.lane));
});

test("同局里禁用和已选的英雄不能再用；不认识的英雄拒绝", () => {
  let s = R.createSeries();
  s = must(R.applyHero(s, "廉颇"));
  assert.equal(R.heroStatus(s, "廉颇").reason, "已禁用");
  assert.equal(R.applyHero(s, "廉颇").ok, false);
  assert.equal(R.applyHero(s, "不存在的人").ok, false);
  for (let i = 0; i < 3; i++) s = must(R.applyHero(s, R.legalHeroes(s).at(-1)!));
  s = must(R.applyHero(s, "小乔")); // 蓝 Pick 1
  assert.equal(R.heroStatus(s, "小乔").reason, "本局已选");
});

test("别名会被认成正式英雄名", () => {
  const s = must(R.applyHero(R.createSeries(), "成吉思汗"));
  assert.equal(R.currentGame(s).blue.bans[0], "苍");
});

test("元流之子：同一队同一局只能选一种形态，对手不受影响", () => {
  let s = R.createSeries();
  for (const ban of ["孙膑", "大乔", "瑶", "蔡文姬"]) s = must(R.applyHero(s, ban));
  s = must(R.applyHero(s, "元流之子(坦克)")); // 蓝 P1
  assert.equal(R.heroStatus(s, "元流之子(法师)").ok, true, "红方可以选别的形态");
  s = must(R.applyHero(s, "元流之子(法师)")); // 红 P1
  s = must(R.applyHero(s, "廉颇")); // 红 P2
  assert.equal(R.heroStatus(s, "元流之子(射手)").reason, "已选其他元流形态");
});

test("全局 BP：跨局限制跟着队伍走，不跟颜色走（联机 G2 换边 bug 回归）", () => {
  // G1：A 执红、B 执蓝。A 输了以后选执蓝。
  let s = R.createSeries({}, "B");
  s = finishGame(s);
  const g1 = s.games[0]!;
  const aHeroes = g1.red.picks.map((p) => p.hero!);
  const bHeroes = g1.blue.picks.map((p) => p.hero!);
  s = must(R.setWinner(s, "B"));
  s = must(R.chooseSide(s, "A", "blue"));
  assert.deepEqual(R.currentGame(s).sides, { blue: "A", red: "B" });
  // 走到红方（B）第一次选人。
  const fresh = (n: string) => !aHeroes.includes(n) && !bHeroes.includes(n);
  while (!(R.currentStep(s)!.type === "pick" && R.currentStep(s)!.team === "red")) s = must(R.applyHero(s, R.legalHeroes(s).find(fresh)!));
  for (const h of aHeroes) assert.equal(R.heroStatus(s, h).ok, true, `B 应该能选 A 上局用过的 ${h}`);
  for (const h of bHeroes) assert.equal(R.heroStatus(s, h).reason, "己方已用", `B 不能再选自己用过的 ${h}`);
});

test("完整 BO7：普通局同队不重复，G7 巅峰对决全英雄可选、双方可撞车", () => {
  let s = R.createSeries();
  const winners = ["A", "B", "A", "B", "A", "B"] as const;
  winners.forEach((w, i) => (s = playAndAdvance(s, w, i % 2 ? "red" : "blue")));
  assert.equal(s.gameIndex, 6);
  for (const team of ["A", "B"] as const) {
    const used = s.games.slice(0, 6).flatMap((g) => g[R.colorOf(g, team)].picks.map((p) => p.hero));
    assert.equal(new Set(used).size, 30, `${team} 队六局 30 个英雄应全不相同`);
  }
  assert.equal(R.legalHeroes(s).length, HEROES.length);
  for (let i = 0; i < 5; i++) s = must(R.applyHero(s, HEROES[i]!.name));
  for (let i = 0; i < 5; i++) s = must(R.applyHero(s, HEROES[i]!.name));
  const g7 = R.currentGame(s);
  assert.ok(g7.complete);
  assert.ok(g7.blue.bans.every((b) => b === null) && g7.red.bans.every((b) => b === null));
  assert.deepEqual(g7.blue.picks.map((p) => p.hero), g7.red.picks.map((p) => p.hero));
  s = must(R.setWinner(s, "B"));
  assert.deepEqual(R.phaseOf(s), { kind: "over", champion: "B" });
});

test("进入下一局只能由败方选边；胜方不能替败方决定（败方选边 bug 回归）", () => {
  let s = finishGame(R.createSeries());
  assert.equal(R.chooseSide(s, "B", "blue").ok, false, "没录胜负不能进下一局");
  assert.equal(R.phaseOf(s).kind, "result");
  s = must(R.setWinner(s, "A"));
  assert.deepEqual(R.phaseOf(s), { kind: "side", loser: "B", nextIndex: 1 });
  const byWinner = R.chooseSide(s, "A", "red");
  assert.equal(byWinner.ok, false);
  assert.equal(!byWinner.ok && byWinner.code, "not-loser");
  // 胜负在选边前可以改。
  s = must(R.setWinner(s, "B"));
  assert.deepEqual(R.phaseOf(s), { kind: "side", loser: "A", nextIndex: 1 });
  s = must(R.chooseSide(s, "A", "red"));
  assert.equal(s.gameIndex, 1);
  assert.deepEqual(R.currentGame(s).sides, { blue: "B", red: "A" });
});

test("4 胜结束系列赛；3:3 才打 G7", () => {
  let s = R.createSeries();
  for (let i = 0; i < 3; i++) s = playAndAdvance(s, "A");
  s = must(R.setWinner(finishGame(s), "A"));
  assert.deepEqual(R.phaseOf(s), { kind: "over", champion: "A" });
  assert.equal(R.chooseSide(s, "B", "blue").ok, false);
});

test("分路：选人时给默认分路，之后可以改，同队撞路会互换", () => {
  let s = R.createSeries();
  for (const ban of ["孙膑", "大乔", "瑶", "蔡文姬"]) s = must(R.applyHero(s, ban));
  s = must(R.applyHero(s, "后羿")); // 蓝 P1
  assert.equal(R.currentGame(s).blue.picks[0]!.lane, "farm");
  s = finishGame(s);
  const before = R.currentGame(s).blue.picks.map((p) => p.lane);
  assert.equal(new Set(before).size, 5, "五个人默认占满五条路");
  s = must(R.setLane(s, "blue", 0, before[1]!));
  const after = R.currentGame(s).blue.picks.map((p) => p.lane);
  assert.equal(after[0], before[1]);
  assert.equal(after[1], before[0]);
  assert.equal(R.setLane(s, "blue", 9, "top").ok, false);
});

test("默认分路：新英雄的位置被占时，让能换路的队友挪开", () => {
  let s = R.createSeries();
  for (const ban of ["孙膑", "大乔", "瑶", "蔡文姬"]) s = must(R.applyHero(s, ban));
  s = must(R.applyHero(s, "赵云")); // 蓝 P1：打野（也能走对抗路）
  s = must(R.applyHero(s, "廉颇"));
  s = must(R.applyHero(s, "小乔"));
  s = must(R.applyHero(s, "李白")); // 蓝 P2：只会打野
  const lanes = Object.fromEntries(R.currentGame(s).blue.picks.filter((p) => p.hero).map((p) => [p.hero, p.lane]));
  assert.deepEqual(lanes, { 赵云: "top", 李白: "jungle" });
});

test("超时：Ban 作废，Pick 随机选一个合法英雄", () => {
  let s = must(R.applyTimeout(R.createSeries()));
  assert.equal(R.currentGame(s).blue.bans[0], null);
  assert.equal(R.currentGame(s).stepIndex, 1);
  for (let i = 0; i < 3; i++) s = must(R.applyHero(s, R.legalHeroes(s)[0]!));
  const t = R.applyTimeout(s, () => 0.5);
  assert.ok(t.ok && t.hero && R.currentGame(t.state).blue.picks[0]!.hero === t.hero);
});

test("读旧存档：v1 只有 4 Ban、v3 没有队伍，都能迁移；坏数据被识别", () => {
  const v1 = { version: 1, gameIndex: 0, teams: { blueName: "星辰", redName: "夜雨" }, games: [{ stepIndex: 14, blue: { bans: ["廉颇"], picks: [] }, red: { bans: [], picks: [] } }] };
  const m1 = R.normalize(v1);
  // v1 少两步 Ban，补齐后再退回到第一个空着的第二轮 Ban。
  assert.equal(m1.games[0]!.stepIndex, 10);
  assert.equal(m1.teams.A.name, "星辰");
  assert.deepEqual(m1.games[0]!.sides, { blue: "A", red: "B" });
  const v3 = { version: 3, gameIndex: 0, teams: { A: { name: "甲" }, B: { name: "乙" } }, games: [{ stepIndex: 1, winner: "A", blue: { bans: ["成吉思汗"], picks: [] } }] };
  const m3 = R.normalize(v3);
  assert.equal(m3.games[0]!.blue.bans[0], "苍");
  assert.equal(m3.games[0]!.winner, null, "v3 的胜负字段含义不同，不迁移");
  assert.ok(R.validate(v3).ok);

  const ahead = R.createSeries();
  ahead.games[0]!.blue.bans[3] = "廉颇";
  assert.equal(R.validate(ahead).problems[0]!.code, "slot-ahead");
  const dup = finishGame(R.createSeries());
  dup.games[0]!.red.picks[0]!.hero = dup.games[0]!.blue.picks[0]!.hero;
  assert.ok(R.validate(dup).problems.some((p) => p.code === "duplicate-pick"));
  const skip = R.createSeries();
  skip.gameIndex = 2;
  assert.ok(R.validate(skip).problems.some((p) => p.code === "previous-incomplete"));
  assert.equal(R.validate(null).ok, false);
  assert.equal(R.validate({ games: "x" }).ok, false);
});

test("跨局重复选用会被校验出来", () => {
  let s = playAndAdvance(R.createSeries(), "A", "blue");
  const g1Hero = s.games[0]!.blue.picks[0]!.hero; // A 在 G1 执蓝
  s = finishGame(s);
  const side = R.colorOf(s.games[1]!, "A");
  s.games[1]![side].picks[0]!.hero = g1Hero;
  assert.ok(R.validate(s).problems.some((p) => p.code === "series-conflict"));
});

test("规则函数不修改传入的状态", () => {
  const s = R.createSeries();
  const snapshot = JSON.stringify(s);
  R.applyHero(s, "廉颇");
  R.applyTimeout(s);
  R.setWinner(finishGame(s), "A");
  assert.equal(JSON.stringify(s), snapshot);
});
