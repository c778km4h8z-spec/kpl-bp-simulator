// KPL 全局 BP 规则。单机和联机服务器跑的是同一份代码，不再有两套实现。
// 所有函数都不修改传入的状态：成功时返回一份新状态，失败时返回原因。

import { heroByName, HEROES, canonicalName } from "./heroes.ts";
import {
  type Color, type Game, type Lane, type Pick, type Series, type Step, type TeamId,
  COLOR_NAMES, LANES, LANE_NAMES, otherColor, otherTeam,
} from "./types.ts";

export const GAME_COUNT = 7;
export const WINS_NEEDED = 4;

function S(type: Step["type"], team: Color, slot: number, label: string): Step {
  return { type, team, slot, label };
}

/** KPL 常规局：5 Ban 5 Pick，第二轮 Ban 由红方先手。 */
export const NORMAL_STEPS: readonly Step[] = Object.freeze([
  S("ban", "blue", 0, "蓝方 Ban 1"), S("ban", "red", 0, "红方 Ban 1"),
  S("ban", "blue", 1, "蓝方 Ban 2"), S("ban", "red", 1, "红方 Ban 2"),
  S("pick", "blue", 0, "蓝方 Pick 1"),
  S("pick", "red", 0, "红方 Pick 1"), S("pick", "red", 1, "红方 Pick 2"),
  S("pick", "blue", 1, "蓝方 Pick 2"), S("pick", "blue", 2, "蓝方 Pick 3"),
  S("pick", "red", 2, "红方 Pick 3"),
  S("ban", "red", 2, "红方 Ban 3"), S("ban", "blue", 2, "蓝方 Ban 3"),
  S("ban", "red", 3, "红方 Ban 4"), S("ban", "blue", 3, "蓝方 Ban 4"),
  S("ban", "red", 4, "红方 Ban 5"), S("ban", "blue", 4, "蓝方 Ban 5"),
  S("pick", "red", 3, "红方 Pick 4"),
  S("pick", "blue", 3, "蓝方 Pick 4"), S("pick", "blue", 4, "蓝方 Pick 5"),
  S("pick", "red", 4, "红方 Pick 5"),
]);

/** G7 巅峰对决：没有 Ban，全英雄可选，双方可以选同一个英雄。 */
export const PEAK_STEPS: readonly Step[] = Object.freeze([
  ...[0, 1, 2, 3, 4].map((i) => S("pick", "blue", i, `巅峰对决：蓝方 ${i + 1}`)),
  ...[0, 1, 2, 3, 4].map((i) => S("pick", "red", i, `巅峰对决：红方 ${i + 1}`)),
]);

export type Result<T> = { ok: true; state: T } | { ok: false; code: string; message: string };
function fail(code: string, message: string): { ok: false; code: string; message: string } {
  return { ok: false, code, message };
}
function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/* ---------- 创建与读取 ---------- */

export function createGame(index: number): Game {
  return {
    mode: index === GAME_COUNT - 1 ? "peak" : "normal",
    stepIndex: 0,
    complete: false,
    winner: null,
    sides: { blue: "A", red: "B" },
    sideChosen: false,
    blue: { bans: Array(5).fill(null), picks: Array.from({ length: 5 }, () => ({ hero: null, lane: null })) },
    red: { bans: Array(5).fill(null), picks: Array.from({ length: 5 }, () => ({ hero: null, lane: null })) },
    history: [],
  };
}

export function createSeries(names: { A?: string; B?: string } = {}, firstBlue: TeamId = "A"): Series {
  const series: Series = {
    version: 4,
    gameIndex: 0,
    teams: { A: { name: names.A || "A 队" }, B: { name: names.B || "B 队" } },
    games: Array.from({ length: GAME_COUNT }, (_, i) => createGame(i)),
  };
  series.games[0]!.sides = { blue: firstBlue, red: otherTeam(firstBlue) };
  return series;
}

export function currentGame(series: Series): Game {
  return series.games[series.gameIndex]!;
}
export function stepsFor(game: Game): readonly Step[] {
  return game.mode === "peak" ? PEAK_STEPS : NORMAL_STEPS;
}
export function currentStep(series: Series): Step | null {
  const game = currentGame(series);
  if (game.complete) return null;
  return stepsFor(game)[game.stepIndex] ?? null;
}
export function teamOn(game: Game, color: Color): TeamId {
  return game.sides[color];
}
export function colorOf(game: Game, team: TeamId): Color {
  return game.sides.blue === team ? "blue" : "red";
}
export function teamName(series: Series, team: TeamId): string {
  return series.teams[team]?.name || `${team} 队`;
}
export function colorName(series: Series, color: Color, game = currentGame(series)): string {
  return teamName(series, teamOn(game, color));
}

function bansOf(game: Game): string[] {
  return [...game.blue.bans, ...game.red.bans].filter((x): x is string => Boolean(x));
}
function picksOf(game: Game): string[] {
  return [...game.blue.picks, ...game.red.picks].map((p) => p.hero).filter((x): x is string => Boolean(x));
}

/** 某支队伍在第 upto 局之前已经用过的英雄（全局 BP）。巅峰对决不计入。 */
export function usedByTeam(series: Series, team: TeamId, upto = series.gameIndex): Set<string> {
  const used = new Set<string>();
  for (let i = 0; i < upto && i < series.games.length; i++) {
    const game = series.games[i]!;
    if (game.mode === "peak") continue;
    for (const pick of game[colorOf(game, team)].picks) if (pick.hero) used.add(pick.hero);
  }
  return used;
}

/* ---------- 英雄能不能选 ---------- */

export interface HeroStatus {
  ok: boolean;
  /** 不能选时给用户看的短原因。 */
  reason: string;
}
const OK: HeroStatus = { ok: true, reason: "" };
const no = (reason: string): HeroStatus => ({ ok: false, reason });

export function heroStatus(series: Series, name: string): HeroStatus {
  const hero = heroByName(name);
  if (!hero || hero.name !== name) return no("未知英雄");
  const game = currentGame(series);
  const step = currentStep(series);
  if (!step) return no("本局已结束");
  if (game.mode === "peak") return OK;
  if (bansOf(game).includes(name)) return no("已禁用");
  if (picksOf(game).includes(name)) return no(step.type === "ban" ? "已选用" : "本局已选");
  if (step.type === "ban") return OK;
  if (hero.family && game[step.team].picks.some((p) => heroByName(p.hero)?.family === hero.family)) {
    return no("已选其他元流形态");
  }
  if (usedByTeam(series, teamOn(game, step.team)).has(name)) return no("己方已用");
  return OK;
}

/** 当前这一步所有能选的英雄。联机服务器超时随机选人也用它。 */
export function legalHeroes(series: Series): string[] {
  return HEROES.map((h) => h.name).filter((name) => heroStatus(series, name).ok);
}

/* ---------- 分路 ---------- */

/** 先按英雄自己的位置顺序，再按官方分路顺序，取第一个空着的路。 */
export function defaultLane(heroName: string | null, occupied: Iterable<Lane | null>): Lane | null {
  const taken = new Set(occupied);
  const preferred = [...(heroByName(heroName)?.lanes ?? []), ...LANES];
  return preferred.find((lane) => !taken.has(lane)) ?? null;
}

/** 只给缺分路的英雄补默认值，已经定好的位置不动。 */
export function withLanes(picks: Pick[]): Pick[] {
  const next = picks.map((p) => ({ hero: p.hero, lane: p.hero ? p.lane : null }));
  const occupied = new Set(next.map((p) => p.lane).filter(Boolean));
  for (const pick of next) {
    if (pick.hero && !pick.lane) {
      pick.lane = defaultLane(pick.hero, occupied);
      occupied.add(pick.lane);
    }
  }
  return next;
}

/** 改分路；同队已有人在那条路就互换。 */
export function setLane(series: Series, color: Color, pickIndex: number, lane: Lane): Result<Series> {
  if (!LANES.includes(lane)) return fail("bad-lane", "位置无效。");
  if (!Number.isInteger(pickIndex) || pickIndex < 0 || pickIndex > 4) return fail("bad-pick", "选手位置无效。");
  const game = currentGame(series);
  if (!game[color].picks[pickIndex]?.hero) return fail("no-hero", "这个位置还没有英雄。");
  const next = clone(series);
  const picks = currentGame(next)[color].picks;
  const pick = picks[pickIndex]!;
  if (pick.lane === lane) return { ok: true, state: next };
  const other = picks.find((p, i) => i !== pickIndex && p.lane === lane);
  if (other) other.lane = pick.lane;
  pick.lane = lane;
  currentGame(next).history.push({ text: `${colorName(next, color)} 把 ${pick.hero} 放到${LANE_NAMES[lane]}` });
  return { ok: true, state: next };
}

/* ---------- Ban / Pick ---------- */

function advance(game: Game): void {
  game.stepIndex++;
  if (game.stepIndex >= stepsFor(game).length) game.complete = true;
}

/**
 * 提交当前这一步。color 传了就会核对是不是轮到这一方（联机用）。
 */
export function applyHero(series: Series, rawName: string, color?: Color): Result<Series> & { step?: Step } {
  const step = currentStep(series);
  if (!step) return fail("game-complete", "本局 BP 已经结束。");
  if (color && color !== step.team) return fail("not-your-turn", "还没轮到你。");
  const name = canonicalName(rawName);
  const status = heroStatus(series, name);
  if (!status.ok) return fail("hero-unavailable", `${name} 不能选：${status.reason}`);
  const next = clone(series);
  const game = currentGame(next);
  const who = colorName(next, step.team);
  if (step.type === "ban") {
    game[step.team].bans[step.slot] = name;
    game.history.push({ text: `${who} 禁用 ${name}` });
  } else {
    const picks = game[step.team].picks;
    // 自己的位置都被占了时，看看能不能让队友挪到他另一个常规位置，把路让出来。
    const own = heroByName(name)?.lanes ?? [];
    const taken = new Set(picks.map((p) => p.lane));
    if (own.length && own.every((l) => taken.has(l))) {
      for (const lane of own) {
        const mate = picks.find((p) => p.lane === lane);
        const spare = heroByName(mate?.hero)?.lanes.find((l) => !taken.has(l));
        if (mate && spare) {
          mate.lane = spare;
          break;
        }
      }
    }
    const lane = defaultLane(name, picks.map((p) => p.lane));
    picks[step.slot] = { hero: name, lane };
    game.history.push({ text: `${who} 选择 ${name}` });
  }
  advance(game);
  return { ok: true, state: next, step };
}

/** 超时：Ban 记为空 Ban；Pick 随机选一个合法英雄。 */
export function applyTimeout(series: Series, random: () => number = Math.random): Result<Series> & { hero?: string | null; step?: Step } {
  const step = currentStep(series);
  if (!step) return fail("game-complete", "本局 BP 已经结束。");
  if (step.type === "ban") {
    const next = clone(series);
    const game = currentGame(next);
    game.history.push({ text: `${colorName(next, step.team)} 超时，空 Ban` });
    advance(game);
    return { ok: true, state: next, hero: null, step };
  }
  const legal = legalHeroes(series);
  if (!legal.length) return fail("no-legal-hero", "没有可选英雄。");
  const name = legal[Math.min(legal.length - 1, Math.floor(random() * legal.length))]!;
  const result = applyHero(series, name);
  if (result.ok) currentGame(result.state).history.push({ text: `${colorName(result.state, step.team)} 超时，系统随机选择 ${name}` });
  return { ...result, hero: name, step };
}

/* ---------- 系列赛进程 ---------- */

export function score(series: Series, upto = GAME_COUNT): Record<TeamId, number> {
  const result: Record<TeamId, number> = { A: 0, B: 0 };
  for (let i = 0; i < upto && i < series.games.length; i++) {
    const winner = series.games[i]!.winner;
    if (winner) result[winner]++;
  }
  return result;
}

export type Phase =
  /** 正在 BP。 */
  | { kind: "bp" }
  /** BP 完成，等待录入这一局谁赢。 */
  | { kind: "result" }
  /** 胜负已定，败方选下一局的边。 */
  | { kind: "side"; loser: TeamId; nextIndex: number }
  /** 系列赛结束。 */
  | { kind: "over"; champion: TeamId };

export function phaseOf(series: Series): Phase {
  const game = currentGame(series);
  if (!game.complete) return { kind: "bp" };
  if (!game.winner) return { kind: "result" };
  const s = score(series, series.gameIndex + 1);
  if (s.A >= WINS_NEEDED) return { kind: "over", champion: "A" };
  if (s.B >= WINS_NEEDED) return { kind: "over", champion: "B" };
  if (series.gameIndex >= GAME_COUNT - 1) return { kind: "over", champion: game.winner };
  return { kind: "side", loser: otherTeam(game.winner), nextIndex: series.gameIndex + 1 };
}

/** 录入当前局胜负。败方选边之前都可以改。 */
export function setWinner(series: Series, winner: TeamId): Result<Series> {
  if (winner !== "A" && winner !== "B") return fail("bad-winner", "胜者只能是 A 或 B。");
  const game = currentGame(series);
  if (!game.complete) return fail("game-not-complete", "本局 BP 还没完成。");
  const next = clone(series);
  currentGame(next).winner = winner;
  return { ok: true, state: next };
}

/**
 * 败方选边并直接进入下一局。这是进入下一局的唯一入口：胜方不能替败方决定。
 * @param by 发起操作的队伍；单机传败方即可。
 */
export function chooseSide(series: Series, by: TeamId, color: Color): Result<Series> {
  const phase = phaseOf(series);
  if (phase.kind === "bp") return fail("game-not-complete", "本局 BP 还没完成。");
  if (phase.kind === "result") return fail("winner-missing", "请先录入本局胜负。");
  if (phase.kind === "over") return fail("series-over", "系列赛已经结束。");
  if (by !== phase.loser) return fail("not-loser", "只有上一局的败方可以选边。");
  if (color !== "blue" && color !== "red") return fail("bad-side", "边只能是蓝或红。");
  const next = clone(series);
  const upcoming = next.games[phase.nextIndex]!;
  upcoming.sides = color === "blue" ? { blue: by, red: otherTeam(by) } : { blue: otherTeam(by), red: by };
  upcoming.sideChosen = true;
  next.gameIndex = phase.nextIndex;
  upcoming.history.push({ text: `${teamName(next, by)} 选择执${color === "blue" ? "蓝" : "红"}` });
  return { ok: true, state: next };
}

export function renameTeam(series: Series, team: TeamId, name: string): Series {
  const next = clone(series);
  next.teams[team].name = cleanName(name, `${team} 队`);
  return next;
}
export function cleanName(name: unknown, fallback: string): string {
  const text = String(name ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 18);
  return text || fallback;
}

/* ---------- 读旧存档：修形状，再校验语义 ---------- */

function knownHero(name: unknown): string | null {
  if (typeof name !== "string") return null;
  return heroByName(name)?.name ?? null;
}
function isTeam(x: unknown): x is TeamId {
  return x === "A" || x === "B";
}

/** 把任何来源的存档整理成合法形状（不保证语义合法，语义交给 validate）。 */
export function normalize(raw: unknown): Series {
  const src = (raw && typeof raw === "object" ? clone(raw) : {}) as Record<string, any>;
  const oldVersion = Number(src.version) || 1;
  const teams = src.teams && typeof src.teams === "object" ? src.teams : {};
  const series: Series = {
    version: 4,
    gameIndex: Math.max(0, Math.min(GAME_COUNT - 1, Math.trunc(Number(src.gameIndex)) || 0)),
    teams: {
      A: { name: cleanName(teams.A?.name ?? teams.blueName, "A 队") },
      B: { name: cleanName(teams.B?.name ?? teams.redName, "B 队") },
    },
    games: [],
  };
  const oldGames: any[] = Array.isArray(src.games) ? src.games : [];
  for (let i = 0; i < GAME_COUNT; i++) {
    const old = oldGames[i] && typeof oldGames[i] === "object" ? oldGames[i] : {};
    const game = createGame(i);
    if (oldVersion >= 4 && old.sides && isTeam(old.sides.blue) && isTeam(old.sides.red) && old.sides.blue !== old.sides.red) {
      game.sides = { blue: old.sides.blue, red: old.sides.red };
    }
    game.winner = oldVersion >= 4 && isTeam(old.winner) ? old.winner : null;
    game.sideChosen = Boolean(old.sideChosen);
    game.complete = Boolean(old.complete);
    let stepIndex = Math.max(0, Math.trunc(Number(old.stepIndex)) || 0);
    // v1 只有 4 个 Ban，第二轮 Ban 少两步。
    if (oldVersion < 2 && game.mode === "normal" && stepIndex >= 14 && !game.complete) stepIndex += 2;
    for (const color of ["blue", "red"] as const) {
      const side = old[color] && typeof old[color] === "object" ? old[color] : {};
      const bans: unknown[] = Array.isArray(side.bans) ? side.bans : [];
      const picks: any[] = Array.isArray(side.picks) ? side.picks : [];
      game[color].bans = Array.from({ length: 5 }, (_, s) => (game.mode === "peak" ? null : knownHero(bans[s])));
      game[color].picks = Array.from({ length: 5 }, (_, s) => {
        const hero = knownHero(picks[s]?.hero);
        const lane = LANES.includes(picks[s]?.lane) ? (picks[s].lane as Lane) : null;
        return { hero, lane: hero ? lane : null };
      });
    }
    // v2 的第二轮 Ban 顺序不同：退回到第一个空着的第二轮 Ban。
    if (oldVersion < 3 && game.mode === "normal" && !game.complete && stepIndex >= 10 && stepIndex <= 16) {
      const missing = NORMAL_STEPS.slice(10, 16).findIndex((st) => !game[st.team].bans[st.slot]);
      stepIndex = missing === -1 ? 16 : 10 + missing;
    }
    const limit = stepsFor(game).length;
    game.stepIndex = Math.min(limit, stepIndex);
    if (game.stepIndex >= limit) game.complete = true;
    game.history = (Array.isArray(old.history) ? old.history : [])
      .map((item: any) => ({ text: String(item?.text ?? "") }))
      .filter((item: { text: string }) => item.text)
      .slice(-60);
    series.games.push(game);
  }
  return series;
}

export interface Problem {
  code: string;
  message: string;
}

/** 语义检查：越过游标的数据、重复选用、跨局重复、前一局没打完等。 */
export function validate(raw: unknown): { ok: boolean; problems: Problem[] } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || !Array.isArray((raw as any).games)) {
    return { ok: false, problems: [{ code: "shape", message: "数据结构不正确" }] };
  }
  const problems: Problem[] = [];
  const add = (code: string, message: string) => problems.push({ code, message });
  const rawAny = raw as any;
  if (rawAny.gameIndex !== undefined && (!Number.isInteger(rawAny.gameIndex) || rawAny.gameIndex < 0 || rawAny.gameIndex >= GAME_COUNT)) {
    add("game-index", "对局序号必须是 0 到 6 的整数");
  }
  rawAny.games.slice(0, GAME_COUNT).forEach((g: any, i: number) => {
    if (!g || typeof g !== "object" || g.stepIndex === undefined) return;
    const limit = i === GAME_COUNT - 1 ? PEAK_STEPS.length : NORMAL_STEPS.length;
    if (!Number.isInteger(g.stepIndex) || g.stepIndex < 0 || g.stepIndex > limit) add("step", `第 ${i + 1} 局的步骤数不对`);
  });
  let series: Series;
  try {
    series = normalize(raw);
  } catch {
    return { ok: false, problems: [{ code: "shape", message: "数据结构不正确" }] };
  }
  series.games.forEach((game, i) => {
    const steps = stepsFor(game);
    let ahead = false;
    let hole = false;
    steps.forEach((step, index) => {
      const value = step.type === "ban" ? game[step.team].bans[step.slot] : game[step.team].picks[step.slot]!.hero;
      if (index >= game.stepIndex && value) ahead = true;
      if (game.complete && step.type === "pick" && !value) hole = true;
    });
    if (ahead) add("slot-ahead", `第 ${i + 1} 局有还没轮到的 Ban/Pick 已经填了`);
    if (hole) add("empty-pick", `第 ${i + 1} 局已结束但还有空的选人位`);
    if (game.mode === "normal") {
      const picks = picksOf(game);
      const bans = new Set(bansOf(game));
      if (picks.some((p) => bans.has(p))) add("ban-pick-overlap", `第 ${i + 1} 局有英雄同时被禁用和选用`);
      if (new Set(picks).size !== picks.length) add("duplicate-pick", `第 ${i + 1} 局有英雄被选了两次`);
      for (const color of ["blue", "red"] as const) {
        const families = game[color].picks.map((p) => heroByName(p.hero)?.family).filter(Boolean);
        if (new Set(families).size !== families.length) add("family", `第 ${i + 1} 局${COLOR_NAMES[color]}选了多个元流形态`);
      }
    }
    for (const color of ["blue", "red"] as const) {
      const lanes = game[color].picks.map((p) => p.lane).filter(Boolean);
      if (new Set(lanes).size !== lanes.length) add("duplicate-lane", `第 ${i + 1} 局${COLOR_NAMES[color]}有两人在同一条路`);
    }
    if (i < series.gameIndex && !game.complete) add("previous-incomplete", `第 ${i + 1} 局还没打完，不能进入后面的局`);
  });
  for (const team of ["A", "B"] as const) {
    const first = new Map<string, number>();
    series.games.forEach((game, i) => {
      if (game.mode === "peak") return;
      for (const pick of game[colorOf(game, team)].picks) {
        if (!pick.hero) continue;
        const seen = first.get(pick.hero);
        if (seen === undefined) first.set(pick.hero, i);
        else add("series-conflict", `${team} 队在第 ${seen + 1} 局和第 ${i + 1} 局重复选了 ${pick.hero}`);
      }
    });
  }
  // 能走到当前局，说明前面的比分允许：没人先拿到 4 胜，G7 只在 3:3 时打。
  const before = score(series, series.gameIndex);
  if (before.A >= WINS_NEEDED || before.B >= WINS_NEEDED) add("series-over", "系列赛已经结束，不能再开新局");
  else if (series.gameIndex === GAME_COUNT - 1 && (before.A !== 3 || before.B !== 3)) add("peak-not-tied", "巅峰对决只在 3:3 时进行");
  return { ok: problems.length === 0, problems };
}

/** 一局里两队的阵容（含默认分路），给评审和展示用。 */
export function lineups(game: Game): Record<Color, Pick[]> {
  return { blue: withLanes(game.blue.picks), red: withLanes(game.red.picks) };
}

export { otherColor };
