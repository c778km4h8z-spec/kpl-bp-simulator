// 逐手 BP 评估：把一局按实际顺序重放，在每一手当时还能选的英雄里，看这一手选得怎么样。
// 依据只有三样：版本数据（meta.ts）、全局 BP 规则（谁还能用谁）、双方最后的分路。
// 不打总分、不算胜率；每条结论都能对回一个具体数字。

import { heroByName } from "./heroes.ts";
import * as R from "./rules.ts";
import { duelRecord, heroMeta, pairRecord, pct, TIER_LABELS, type HeroMeta } from "./meta.ts";
import { type Color, type Lane, type Series, type Step, type TeamId, LANE_NAMES, LANES, otherColor } from "./types.ts";

export type Verdict = "good" | "ok" | "bad";

export interface StepReview {
  /** 第几手，从 1 开始。 */
  n: number;
  color: Color;
  team: TeamId;
  type: "ban" | "pick";
  hero: string | null;
  tier: HeroMeta["tier"];
  verdict: Verdict;
  /** 一两句话的点评，第一句最重要。 */
  notes: string[];
  /** 当时更好的选择（最多 3 个），没有就是空。 */
  better: string[];
  /** 用来给"关键手"排序：越大越值得说。 */
  weight: number;
}

export interface TeamDraft {
  color: Color;
  name: string;
  /** 选到的 S/A 级英雄。 */
  strongPicks: string[];
  /** 浪费的 Ban（空 Ban 或禁了对方本来就不能选的英雄）。 */
  wastedBans: string[];
  good: number;
  bad: number;
}

export interface DraftReview {
  steps: StepReview[];
  /** 最值得讲的 2–3 手。 */
  key: StepReview[];
  teams: Record<Color, TeamDraft>;
}

/** 某支队伍的空路：去掉已经选的人最后走的路。 */
function openLanes(picks: { hero: string | null; lane: Lane | null }[], before: number): Set<Lane> {
  const taken = new Set(picks.slice(0, before).map((p) => p.lane).filter(Boolean));
  return new Set(LANES.filter((l) => !taken.has(l)));
}

/** 英雄能走的路：英雄资料 + 职业赛里占比 20% 以上的路。 */
function heroLanes(name: string): Set<Lane> {
  const set = new Set<Lane>(heroByName(name)?.lanes ?? []);
  for (const x of heroMeta(name).lanes) if (x.share >= 0.2) set.add(x.lane);
  return set;
}

function fits(name: string, open: Set<Lane>): boolean {
  for (const l of heroLanes(name)) if (open.has(l)) return true;
  return false;
}

const byValue = (a: string, b: string) => heroMeta(b).value - heroMeta(a).value;
const fmt = (name: string) => `${name}（${TIER_LABELS[heroMeta(name).tier]}，BP 率 ${pct(heroMeta(name).presence)}）`;

/** 把一局重放成"每一手之前"的状态。 */
function replay(series: Series, gameIndex: number): { before: Series; step: Step; value: string | null }[] {
  const game = series.games[gameIndex]!;
  const steps = R.stepsFor(game).slice(0, game.stepIndex);
  let state: Series = JSON.parse(JSON.stringify(series));
  state.gameIndex = gameIndex;
  const fresh = R.createGame(gameIndex);
  fresh.sides = { ...game.sides };
  state.games[gameIndex] = fresh;
  const out: { before: Series; step: Step; value: string | null }[] = [];
  for (const step of steps) {
    const value = step.type === "ban" ? game[step.team].bans[step.slot] ?? null : game[step.team].picks[step.slot]?.hero ?? null;
    out.push({ before: state, step, value });
    const next = value ? R.applyHero(state, value) : R.applyTimeout(state);
    if (!next.ok) break; // 旧存档里可能有今天规则不允许的数据，后面的就不评了
    state = next.state;
  }
  return out;
}

export function reviewDraft(series: Series, gameIndex: number): DraftReview {
  const game = series.games[gameIndex]!;
  const peak = game.mode === "peak";
  const finalPicks = { blue: game.blue.picks, red: game.red.picks };
  const pickedLater = (color: Color, from: number) => {
    // 对方在这一手之后选到的英雄。
    const steps = R.stepsFor(game);
    const set = new Set<string>();
    steps.forEach((st, i) => {
      if (i > from && st.type === "pick" && st.team === color) {
        const h = game[color].picks[st.slot]?.hero;
        if (h) set.add(h);
      }
    });
    return set;
  };

  const reviews: StepReview[] = replay(series, gameIndex).map(({ before, step, value }, i) => {
    const color = step.team;
    const foe = otherColor(color);
    const team = R.teamOn(game, color);
    const foeTeam = R.teamOn(game, foe);
    const foeUsed = peak ? new Set<string>() : R.usedByTeam(series, foeTeam, gameIndex);
    const legal = R.legalHeroes(before);
    const meta = heroMeta(value);
    const notes: string[] = [];
    let verdict: Verdict = "ok";
    let better: string[] = [];
    let weight = 0;

    if (step.type === "ban") {
      // 有威胁的英雄：现在还能禁、并且对方之后还能选的。
      const threats = legal.filter((h) => !foeUsed.has(h) && h !== value).sort(byValue);
      const foeLater = pickedLater(foe, i);
      if (!value) {
        verdict = "bad";
        weight = 2;
        notes.push("空 Ban（超时），白白少禁一个英雄");
      } else if (foeUsed.has(value)) {
        verdict = "bad";
        weight = 2.5;
        notes.push(`${value} 对方前几局已经用过，本来就不能选，这个 Ban 浪费了`);
        better = threats.slice(0, 3);
      } else {
        const top = threats[0];
        const gap = top ? heroMeta(top).value - meta.value : 0;
        if (meta.tier === "S" || meta.tier === "A") {
          verdict = "good";
          notes.push(`禁掉 ${fmt(value)}`);
          weight = 0.5;
        }
        if (top && gap >= 0.3 && foeLater.has(top)) {
          verdict = "bad";
          weight = 1.5 + gap;
          notes.unshift(`放出了 ${fmt(top)}，对方后面把它拿走了`);
          better = threats.slice(0, 3);
        }
        // 热门英雄留在池子里、最后谁也没拿，不算失误：常见的是"让对面去禁"，省下自己的 Ban 位。
        // 试过"第二轮 Ban 是否针对对方空位"的判断：拿 1200 多局职业赛检验，被判"没针对到"的一方反而赢得更多，
        // 说明职业队的二轮 Ban 有别的考虑（防反制、保自己的位置），所以不做这条判断。
        if (!notes.length) notes.push(`禁 ${value}（BP 率 ${pct(meta.presence)}）`);
      }
    } else if (value) {
      const myPicksBefore = R.stepsFor(game).slice(0, i).filter((s) => s.type === "pick" && s.team === color).length;
      const round = myPicksBefore + 1; // 本队第几个选人
      const open = openLanes(finalPicks[color], 5);
      const lanesBefore = openLanes(
        R.stepsFor(game).slice(0, i).filter((s) => s.type === "pick" && s.team === color).map((s) => finalPicks[color][s.slot]!),
        5,
      );
      const options = legal.filter((h) => h !== value && fits(h, lanesBefore.size ? lanesBefore : open)).sort(byValue);
      const top = options[0];
      const gap = top ? heroMeta(top).value - meta.value : 0;
      const lane = finalPicks[color].find((p) => p.hero === value)?.lane ?? null;

      if (meta.tier === "S") {
        verdict = "good";
        weight = 0.8;
        notes.push(`抢到 ${fmt(value)}`);
      } else if (meta.tier === "A") {
        verdict = "good";
        weight = 0.4;
        notes.push(`拿到 ${fmt(value)}`);
      }
      if (!peak && round <= 3 && foeUsed.has(value)) {
        const contested = options.filter((h) => !foeUsed.has(h) && heroMeta(h).value >= meta.value - 0.05 && (heroMeta(h).tier === "S" || heroMeta(h).tier === "A"));
        if (contested.length) {
          verdict = "ok";
          weight = Math.max(weight, 1.2);
          notes.unshift(`${value} 对方前几局用过，抢不走；这一手可以先拿对方也能用的 ${contested[0]}，${value} 留到后面`);
          better = contested.slice(0, 3);
        }
      }
      if (top && round <= 3 && gap >= 0.25 && (heroMeta(top).tier === "S" || heroMeta(top).tier === "A")) {
        // 只有对方真的拿走了，才算失误；否则只是提醒还有更热门的选择（职业队常因体系需要放掉热门英雄）。
        if (pickedLater(foe, i).has(top)) {
          verdict = "bad";
          weight = Math.max(weight, 1.4 + gap);
          notes.unshift(`放走了 ${fmt(top)}，对方随后拿走`);
          better = options.slice(0, 3);
        }
        // 对方也没拿的热门英雄不提：职业队经常因为体系需要放掉它。
      }
      if (meta.flex && round <= 3) {
        // 只作说明，不加分：职业赛数据里摇摆位先手并没有带来更高胜率。
        notes.push(`摇摆位：职业赛走过${meta.lanes.filter((x) => x.share >= 0.2).map((x) => LANE_NAMES[x.lane]).join("和")}，对方猜不准分路`);
      }
      if (lane && !heroLanes(value).has(lane)) {
        verdict = "bad";
        weight = Math.max(weight, 1.5);
        notes.unshift(`${value} 职业赛基本不走${LANE_NAMES[lane]}`);
      }
      // 对位：同一条路的对手，看职业赛记录。
      const foeLane = finalPicks[foe].find((p) => p.lane && p.lane === lane)?.hero;
      const duel = foeLane ? duelRecord(value, foeLane) : null;
      if (foeLane && duel && duel.games >= 6) {
        const wr = duel.wins / duel.games;
        notes.push(`对位 ${foeLane}：职业赛 ${duel.games} 局 ${duel.wins} 胜`);
        if (round >= 4 && wr >= 0.62) { if (verdict !== "bad") verdict = "good"; weight = Math.max(weight, 0.9); }
        if (round >= 4 && wr <= 0.38) { verdict = "bad"; weight = Math.max(weight, 1.1); }
      }
      // 配合：和已经选的队友在职业赛里一起出场的记录。
      const mates = R.stepsFor(game).slice(0, i).filter((s) => s.type === "pick" && s.team === color).map((s) => game[color].picks[s.slot]?.hero).filter((h): h is string => Boolean(h));
      const combo = mates.map((m) => ({ m, rec: pairRecord(value, m) })).filter((x) => x.rec && x.rec.games >= 10).sort((a, b) => b.rec!.games - a.rec!.games)[0];
      if (combo) notes.push(`和 ${combo.m} 是职业赛常见组合（${combo.rec!.games} 局 ${combo.rec!.wins} 胜）`);
      if (!peak && gameIndex <= 3 && (meta.tier === "S" || meta.tier === "A")) notes.push(`全局 BP：本队之后几局都不能再用 ${value}`);
      if (!notes.length) notes.push(meta.presence < 0.05 ? `冷门选择 ${value}（BP 率 ${pct(meta.presence)}），对方可能没准备` : `选 ${value}（BP 率 ${pct(meta.presence)}）`);
    }

    return { n: i + 1, color, team, type: step.type, hero: value, tier: meta.tier, verdict, notes, better, weight };
  });

  const teams = {} as Record<Color, TeamDraft>;
  for (const color of ["blue", "red"] as const) {
    const mine = reviews.filter((r) => r.color === color);
    teams[color] = {
      color,
      name: R.colorName(series, color, game),
      strongPicks: mine.filter((r) => r.type === "pick" && r.hero && (r.tier === "S" || r.tier === "A")).map((r) => r.hero!),
      wastedBans: mine.filter((r) => r.type === "ban" && r.verdict === "bad" && (!r.hero || r.notes[0]!.includes("浪费"))).map((r) => r.hero ?? "空 Ban"),
      good: mine.filter((r) => r.verdict === "good").length,
      bad: mine.filter((r) => r.verdict === "bad").length,
    };
  }
  const key = [...reviews].filter((r) => r.weight >= 0.8).sort((a, b) => b.weight - a.weight).slice(0, 3).sort((a, b) => a.n - b.n);
  return { steps: reviews, key, teams };
}
