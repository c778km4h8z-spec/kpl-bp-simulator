// 用真实职业比赛检验规则和逐手评估：
//   1. 每个系列赛按真实顺序重放，看我们的全局 BP 规则会不会拒绝职业队真实做过的选择；
//   2. 对每一局跑逐手评估，统计各种结论出现的频率，以及"评估更好的一方"实际赢了多少。
//   node scripts/validate-draft-eval.ts /path/to/kpl-bp-dataset [league_id...]
import { readFile } from "node:fs/promises";
import path from "node:path";
import * as R from "../shared/rules.ts";
import { reviewDraft } from "../shared/draft-eval.ts";
import type { Series, TeamId } from "../shared/types.ts";

const dir = process.argv[2];
const leagues = process.argv.slice(3).length ? process.argv.slice(3) : ["20260004", "20260003"];
if (!dir) throw new Error("用法：node scripts/validate-draft-eval.ts <kpl-bp-dataset 目录> [league_id...]");

const battles: any[] = (await readFile(path.join(dir, "data/battles.jsonl"), "utf8"))
  .split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((b) => leagues.includes(b.league_id));
// 数据集里每局的 blue/red 队名是按大场写死的，并不跟着换边；用选手名单判断这一局谁在蓝方。
const players = new Map<string, string[][]>();
for (const line of (await readFile(path.join(dir, "data/players.jsonl"), "utf8")).split("\n")) {
  if (!line) continue;
  const row = JSON.parse(line);
  players.set(row.battle_id, row.players);
}
const roster = (id: string, side: string) => new Set((players.get(id) ?? []).filter((p) => p[0] === side && p[2]).map((p) => p[2]!));
const byMatch = new Map<string, any[]>();
for (const b of battles) byMatch.set(b.match_id, [...(byMatch.get(b.match_id) ?? []), b]);

let illegal = 0, replayed = 0, skipped = 0;
const flags = new Map<string, number>();
/** 每种结论：被点评的那一方最后赢了几局。 */
const flagWins = new Map<string, { n: number; w: number }>();
let decided = 0, betterWon = 0;
const examples: string[] = [];

for (const games of byMatch.values()) {
  games.sort((a, b) => a.game_no - b.game_no);
  const rosterA = roster(games[0].battle_id, "blue");
  let s: Series = R.createSeries({ A: "A", B: "B" });
  for (const [gi, b] of games.entries()) {
    if (gi >= 6 || !b.complete || b.bans !== 10) { skipped++; break; }
    s = JSON.parse(JSON.stringify(s));
    s.gameIndex = gi;
    const overlap = (side: string) => [...roster(b.battle_id, side)].filter((x) => rosterA.has(x)).length;
    const blue: TeamId = overlap("blue") >= overlap("red") ? "A" : "B";
    s.games[gi]!.sides = { blue, red: blue === "A" ? "B" : "A" };
    let ok = true;
    for (const d of b.draft) {
      const r = R.applyHero(s, d.hero, d.camp === 1 ? "blue" : "red");
      if (!r.ok) {
        illegal++;
        if (examples.length < 5) examples.push(`${b.battle_id} 第 ${d.n} 手 ${d.hero}：${r.message}`);
        ok = false;
        break;
      }
      s = r.state;
    }
    if (!ok) break;
    // 用真实分路替换选人时的默认分路，分路相关的点评才有意义。
    const LANE: Record<string, any> = { 对抗路: "top", 打野: "jungle", 中路: "mid", 发育路: "farm", 游走: "roam" };
    for (const [side, hero, , pos] of players.get(b.battle_id) ?? []) {
      const pick = s.games[gi]![side as "blue" | "red"].picks.find((p) => p.hero === hero);
      if (pick && LANE[pos!]) pick.lane = LANE[pos!];
    }
    replayed++;
    const winner: TeamId = b.winner_side === "blue" ? blue : (blue === "A" ? "B" : "A");
    s = { ...s, games: s.games.map((g, i) => (i === gi ? { ...g, winner } : g)) };
    const review = reviewDraft(s, gi);
    for (const st of review.steps) for (const note of st.notes.slice(0, 1)) {
      const kind = note.replace(/[^一-龥（）]+/g, "").match(/放出了|浪费了|空 ?Ban|抢不走|放走了|基本不走|针对不到|针对对方|抢到|拿到|摇摆位|对位|常见组合|全局/)?.[0] ?? "其他";
      flags.set(kind, (flags.get(kind) ?? 0) + 1);
      const tag = `${kind}·${st.verdict}`;
      const fw = flagWins.get(tag) ?? { n: 0, w: 0 };
      fw.n++;
      if ((st.color === "blue") === (b.winner_side === "blue")) fw.w++;
      flagWins.set(tag, fw);
    }
    const score = (c: "blue" | "red") => review.teams[c].good - review.teams[c].bad * 1.5;
    const diff = score("blue") - score("red");
    if (Math.abs(diff) >= 2) {
      decided++;
      if ((diff > 0) === (b.winner_side === "blue")) betterWon++;
    }
  }
}

console.log(`赛事 ${leagues.join(",")}：重放 ${replayed} 局，跳过 ${skipped} 局，被规则拒绝 ${illegal} 次`);
for (const e of examples) console.log("  拒绝示例：", e);
console.log("结论出现次数：", Object.fromEntries([...flags].sort((a, b) => b[1] - a[1])));
console.log("各结论对应一方的胜率：");
for (const [tag, v] of [...flagWins].sort((a, b) => b[1].n - a[1].n)) if (v.n >= 20) console.log(`  ${tag.padEnd(12)} ${v.n} 次，胜率 ${Math.round((v.w / v.n) * 100)}%`);
console.log(`评估差距明显的 ${decided} 局里，评估更好的一方赢了 ${betterWon} 局（${decided ? Math.round((betterWon / decided) * 100) : 0}%）`);
