// 把职业赛事的逐局 BP 记录汇总成版本数据，生成 shared/meta-data.ts。
//
// 数据来源：
//   1. Fire-Phoenixs/kpl-bp-dataset（GitHub）：腾讯官方赛事数据接口整理的逐局 BP，采集到 2026-10-24。
//      用法：git clone https://github.com/Fire-Phoenixs/kpl-bp-dataset 到任意目录，把路径传进来。
//   2. data/kpl-2026-finals-knockout.txt：2026 年总淘汰赛和总决赛里数据集没收录的对局，
//      从同一套官方接口（prod.comp.smoba.qq.com/leaguesite/battle/open）逐局读取后手工整理。
//
//   node scripts/import-kpl-data.ts /path/to/kpl-bp-dataset
//
// 只统计"完整 BP"的常规局（双方各 5 Ban 5 Pick），巅峰对决不计入。

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HEROES } from "../shared/heroes.ts";
import type { Lane } from "../shared/types.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const datasetDir = process.argv[2] ?? "";
if (!datasetDir) {
  console.error("用法：node scripts/import-kpl-data.ts <kpl-bp-dataset 目录>");
  process.exit(1);
}

/** 统计窗口。current 是当前版本，权重最高；previous 是上个版本，只作参考。 */
const WINDOWS = [
  { id: "current", label: "2026 KPL 年度总决赛", patch: "S45 版本，2026-09-23 起", leagues: ["20260004"], extra: true },
  { id: "previous", label: "2026 KPL 夏季赛", patch: "S44 版本前后", leagues: ["20260003"], extra: false },
] as const;
type WindowId = (typeof WINDOWS)[number]["id"];

interface Game {
  id: string;
  league: string;
  winner: "B" | "R";
  /** 按实际顺序：[方, 动作, 英雄]。 */
  draft: ["B" | "R", "ban" | "pick", string][];
  lanes: Record<string, Lane>;
}

const LANE_TEXT: Record<string, Lane> = { 对抗路: "top", 打野: "jungle", 中路: "mid", 发育路: "farm", 游走: "roam", 抗: "top", 野: "jungle", 中: "mid", 发: "farm", 辅: "roam" };
const known = new Set(HEROES.map((h) => h.name));

async function loadDataset(): Promise<Game[]> {
  const lanesById = new Map<string, Record<string, Lane>>();
  for (const line of (await readFile(path.join(datasetDir, "data/players.jsonl"), "utf8")).split("\n")) {
    if (!line.trim()) continue;
    const row = JSON.parse(line);
    const lanes: Record<string, Lane> = {};
    for (const [, hero, , pos] of row.players) if (LANE_TEXT[pos]) lanes[hero] = LANE_TEXT[pos];
    lanesById.set(row.battle_id, lanes);
  }
  const wanted = new Set<string>(WINDOWS.flatMap((w) => [...w.leagues]));
  const games: Game[] = [];
  for (const line of (await readFile(path.join(datasetDir, "data/battles.jsonl"), "utf8")).split("\n")) {
    if (!line.trim()) continue;
    const b = JSON.parse(line);
    if (!wanted.has(b.league_id) || !b.complete || b.bans !== 10 || b.picks !== 10) continue;
    games.push({
      id: b.battle_id,
      league: b.league_id,
      winner: b.winner_side === "blue" ? "B" : "R",
      draft: b.draft.map((d: any) => [d.camp === 1 ? "B" : "R", d.action, d.hero]),
      lanes: lanesById.get(b.battle_id) ?? {},
    });
  }
  return games;
}

async function loadKnockout(): Promise<Game[]> {
  const text = await readFile(path.join(root, "data/kpl-2026-finals-knockout.txt"), "utf8");
  return text.split("\n").filter((l) => l.trim() && !l.startsWith("#")).map((line) => {
    const [, id, winner, , , bp, lanes] = line.trim().split("|");
    return {
      id: id!,
      league: "20260004",
      winner: winner as "B" | "R",
      draft: bp!.split(",").map((x) => [x[0] as "B" | "R", x[1] === "b" ? "ban" : "pick", x.slice(2)] as ["B" | "R", "ban" | "pick", string]),
      lanes: Object.fromEntries(lanes!.split(",").map((x) => { const [h, l] = x.split("="); return [h!, LANE_TEXT[l!]!]; })),
    };
  });
}

interface Tally {
  picks: number; wins: number; bans: number;
  /** 第一轮 Ban（前 4 手）里被禁的次数。 */
  earlyBans: number;
  /** 第一轮选人（前 6 个 Pick）里被选的次数。 */
  earlyPicks: number;
  lanes: Partial<Record<Lane, number>>;
}
const blank = (): Tally => ({ picks: 0, wins: 0, bans: 0, earlyBans: 0, earlyPicks: 0, lanes: {} });

function tally(games: Game[]) {
  const heroes = new Map<string, Tally>();
  const pairs = new Map<string, { n: number; w: number }>();
  const duels = new Map<string, { n: number; w: number }>();
  const get = (h: string) => heroes.get(h) ?? (heroes.set(h, blank()), heroes.get(h)!);
  let blueWins = 0;
  for (const g of games) {
    if (g.winner === "B") blueWins++;
    let banIndex = 0, pickIndex = 0;
    const team: Record<"B" | "R", string[]> = { B: [], R: [] };
    for (const [side, action, hero] of g.draft) {
      if (!known.has(hero)) throw new Error(`不认识的英雄：${hero}（${g.id}）`);
      const t = get(hero);
      if (action === "ban") {
        t.bans++;
        if (banIndex++ < 4) t.earlyBans++;
      } else {
        t.picks++;
        if (side === g.winner) t.wins++;
        if (pickIndex++ < 6) t.earlyPicks++;
        const lane = g.lanes[hero];
        if (lane) t.lanes[lane] = (t.lanes[lane] ?? 0) + 1;
        team[side].push(hero);
      }
    }
    // 同队组合，键按名字排序；对位只看同一条路的两个人。
    for (const side of ["B", "R"] as const) {
      const won = side === g.winner ? 1 : 0;
      const list = [...team[side]].sort();
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const key = `${list[i]}+${list[j]}`;
        const p = pairs.get(key) ?? { n: 0, w: 0 };
        p.n++; p.w += won; pairs.set(key, p);
      }
    }
    for (const a of team.B) for (const b of team.R) {
      if (!g.lanes[a] || g.lanes[a] !== g.lanes[b]) continue;
      // 键的第一个英雄是 a，记录 a 的胜场。
      for (const [x, y, xWon] of [[a, b, g.winner === "B"], [b, a, g.winner === "R"]] as const) {
        const key = `${x}>${y}`;
        const d = duels.get(key) ?? { n: 0, w: 0 };
        d.n++; d.w += xWon ? 1 : 0; duels.set(key, d);
      }
    }
  }
  return { heroes, pairs, duels, games: games.length, blueWins };
}

const dataset = await loadDataset();
const knockout = await loadKnockout();
const result: Record<WindowId, ReturnType<typeof tally>> = {} as any;
const sources: string[] = [];
for (const w of WINDOWS) {
  const games = [...dataset.filter((g) => (w.leagues as readonly string[]).includes(g.league)), ...(w.extra ? knockout : [])];
  result[w.id] = tally(games);
  sources.push(`${w.id}: ${games.length} 局`);
}

const LANE_ORDER: Lane[] = ["top", "jungle", "mid", "farm", "roam"];
const laneArr = (t: Tally) => LANE_ORDER.map((l) => t.lanes[l] ?? 0);
const heroRows = HEROES.map((h) => {
  const c = result.current.heroes.get(h.name) ?? blank();
  const p = result.previous.heroes.get(h.name) ?? blank();
  return `  ${JSON.stringify(h.name)}: r([${c.picks}, ${c.wins}, ${c.bans}, ${c.earlyBans}, ${c.earlyPicks}], [${laneArr(c)}], [${p.picks}, ${p.wins}, ${p.bans}, ${p.earlyBans}, ${p.earlyPicks}], [${laneArr(p)}]),`;
});

// 组合与对位：两个窗口合并，样本太少的不要。
const merge = (key: "pairs" | "duels") => {
  const all = new Map<string, { n: number; w: number }>();
  for (const w of WINDOWS) for (const [k, v] of result[w.id][key]) {
    const m = all.get(k) ?? { n: 0, w: 0 };
    m.n += v.n; m.w += v.w; all.set(k, m);
  }
  return all;
};
const pairRows = [...merge("pairs")].filter(([, v]) => v.n >= 10).sort((a, b) => b[1].n - a[1].n).map(([k, v]) => `[${JSON.stringify(k)}, ${v.n}, ${v.w}]`);
const duelRows = [...merge("duels")].filter(([k, v]) => v.n >= 6 && k < k.split(">").reverse().join(">")).sort((a, b) => b[1].n - a[1].n).map(([k, v]) => `[${JSON.stringify(k)}, ${v.n}, ${v.w}]`);

const out = `// 由 scripts/import-kpl-data.ts 生成，请勿手改。
// 数据来源：腾讯官方赛事数据接口（prod.comp.smoba.qq.com），经 GitHub 仓库 Fire-Phoenixs/kpl-bp-dataset 整理（CC BY-NC 4.0，数据权利归腾讯）；
// 2026 年总决赛的淘汰赛部分对局由本项目从同一接口补录。只统计完整 BP 的常规局，不含巅峰对决。
// 生成于 ${new Date().toISOString().slice(0, 10)}。${sources.join("，")}。

export interface WindowInfo {
  id: "current" | "previous";
  label: string;
  patch: string;
  games: number;
  blueWins: number;
  note: string;
}

export const META_WINDOWS: readonly WindowInfo[] = [
  { id: "current", label: ${JSON.stringify(WINDOWS[0].label)}, patch: ${JSON.stringify(WINDOWS[0].patch)}, games: ${result.current.games}, blueWins: ${result.current.blueWins}, note: "擂台赛、突围赛全部对局，加淘汰赛与总决赛的 ${knockout.length} 局（常规局已全部收录，巅峰对决不计）。" },
  { id: "previous", label: ${JSON.stringify(WINDOWS[1].label)}, patch: ${JSON.stringify(WINDOWS[1].patch)}, games: ${result.previous.games}, blueWins: ${result.previous.blueWins}, note: "完整赛季，版本较旧，只作参考。" },
];

export const META_SOURCES = [
  { name: "腾讯官方赛事数据接口", url: "https://pvp.qq.com/matchdata/" },
  { name: "Fire-Phoenixs/kpl-bp-dataset（数据采集至 2026-10-24）", url: "https://github.com/Fire-Phoenixs/kpl-bp-dataset" },
] as const;

/** 一个窗口里的统计：选用、胜场、禁用、第一轮禁用、第一轮选用，以及按 对抗/打野/中/发育/游走 分的实际出场次数。 */
export interface HeroWindowStats {
  picks: number;
  wins: number;
  bans: number;
  earlyBans: number;
  earlyPicks: number;
  lanes: [number, number, number, number, number];
}
export interface HeroMetaRow {
  current: HeroWindowStats;
  previous: HeroWindowStats;
}

type N5 = [number, number, number, number, number];
function w(s: N5, lanes: N5): HeroWindowStats {
  return { picks: s[0], wins: s[1], bans: s[2], earlyBans: s[3], earlyPicks: s[4], lanes };
}
function r(c: N5, cl: N5, p: N5, pl: N5): HeroMetaRow {
  return { current: w(c, cl), previous: w(p, pl) };
}

export const HERO_META: Readonly<Record<string, HeroMetaRow>> = {
${heroRows.join("\n")}
};

/** 同队组合（两个窗口合计，至少 10 局）：[英雄A+英雄B, 局数, 胜场]。 */
export const PAIR_STATS: readonly [string, number, number][] = [
  ${pairRows.join(",\n  ")}
];

/** 同一条路的对位（两个窗口合计，至少 6 局）：[A>B, 局数, A 的胜场]。 */
export const DUEL_STATS: readonly [string, number, number][] = [
  ${duelRows.join(",\n  ")}
];
`;
await writeFile(path.join(root, "shared/meta-data.ts"), out);
console.log(`写入 shared/meta-data.ts：${sources.join("，")}；组合 ${pairRows.length} 条，对位 ${duelRows.length} 条。`);
