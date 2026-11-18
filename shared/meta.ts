// 版本强度：把职业赛数据换算成 BP 时能直接用的几个数。
// 原始计数在 meta-data.ts（脚本生成），这里只做换算，规则都写成能一眼看懂的公式。

import { HERO_META, META_WINDOWS, PAIR_STATS, DUEL_STATS, type HeroWindowStats } from "./meta-data.ts";
import { LANES, type Lane } from "./types.ts";

const CURRENT = META_WINDOWS.find((w) => w.id === "current")!;
const PREVIOUS = META_WINDOWS.find((w) => w.id === "previous")!;

/** 当前版本权重。上个版本的数据只占一小部分，用来给当前样本少的英雄兜底。 */
const CURRENT_WEIGHT = 0.8;

export type Tier = "S" | "A" | "B" | "C" | "-";
export const TIER_LABELS: Record<Tier, string> = {
  S: "版本必争",
  A: "版本强势",
  B: "常规选择",
  C: "偶尔出场",
  "-": "职业赛少见",
};

export interface HeroMeta {
  /** 当前版本 BP 率：(选用 + 禁用) / 局数。 */
  presence: number;
  /** 当前版本第一轮禁用率。 */
  earlyBanRate: number;
  /** 两个窗口加权后的 BP 强度，0–1，用来排序。 */
  value: number;
  tier: Tier;
  /** 当前版本胜率，已经向 50% 收缩，样本越少越靠近 50%。 */
  winRate: number;
  picks: number;
  wins: number;
  bans: number;
  games: number;
  /** 职业赛里实际走过的分路和占比，按次数排序。 */
  lanes: { lane: Lane; share: number }[];
  /** 是否摇摆位：至少两条路各占 20% 以上。 */
  flex: boolean;
}

const presenceOf = (s: HeroWindowStats, games: number) => (games ? (s.picks + s.bans) / games : 0);

const cache = new Map<string, HeroMeta>();

export function heroMeta(name: string | null | undefined): HeroMeta {
  const key = name ?? "";
  const hit = cache.get(key);
  if (hit) return hit;
  const row = name ? HERO_META[name] : undefined;
  const cur = row?.current;
  const prev = row?.previous;
  const presence = cur ? presenceOf(cur, CURRENT.games) : 0;
  const value = Math.min(1, CURRENT_WEIGHT * presence + (1 - CURRENT_WEIGHT) * (prev ? presenceOf(prev, PREVIOUS.games) : 0));
  const tier: Tier = value >= 0.6 ? "S" : value >= 0.38 ? "A" : value >= 0.18 ? "B" : value >= 0.04 ? "C" : "-";
  const picks = cur?.picks ?? 0;
  const wins = cur?.wins ?? 0;
  const laneCounts = (cur?.lanes ?? [0, 0, 0, 0, 0]).map((n, i) => n + (prev?.lanes[i] ?? 0) * 0.3);
  const laneTotal = laneCounts.reduce((a, b) => a + b, 0);
  const lanes = LANES.map((lane, i) => ({ lane, share: laneTotal ? laneCounts[i]! / laneTotal : 0 }))
    .filter((x) => x.share > 0)
    .sort((a, b) => b.share - a.share);
  const meta: HeroMeta = {
    presence,
    earlyBanRate: cur ? cur.earlyBans / CURRENT.games : 0,
    value,
    tier,
    // 加 20 局 50% 的"虚拟样本"，避免 3 局 3 胜就显示 100%。
    winRate: (wins + 10) / (picks + 20),
    picks,
    wins,
    bans: cur?.bans ?? 0,
    games: CURRENT.games,
    lanes,
    flex: lanes.filter((x) => x.share >= 0.2).length >= 2,
  };
  cache.set(key, meta);
  return meta;
}

export function pct(x: number): string {
  return `${Math.round(x * 100)}%`;
}

/** 两个人在职业赛里同队出场的记录，没有就是 null。 */
export function pairRecord(a: string, b: string): { games: number; wins: number } | null {
  const key = [a, b].sort().join("+");
  const row = PAIR_STATS.find(([k]) => k === key);
  return row ? { games: row[1], wins: row[2] } : null;
}

/** a 对位 b（同一条路）的职业赛记录，wins 是 a 的胜场。 */
export function duelRecord(a: string, b: string): { games: number; wins: number } | null {
  const direct = DUEL_STATS.find(([k]) => k === `${a}>${b}`);
  if (direct) return { games: direct[1], wins: direct[2] };
  const reverse = DUEL_STATS.find(([k]) => k === `${b}>${a}`);
  return reverse ? { games: reverse[1], wins: reverse[1] - reverse[2] } : null;
}

export const META_SUMMARY = {
  current: CURRENT,
  previous: PREVIOUS,
};
