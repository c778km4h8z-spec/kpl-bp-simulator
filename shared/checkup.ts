// 赛后体检：一屏就能看完的阵容检查。
// 只回答"这套阵容缺不缺东西、靠什么赢、双方哪里互相克"，不打分、不给胜率。
// 规则全部写成一眼能看懂的计数判断，想改就直接改阈值。

import { heroByName } from "./heroes.ts";
import { TAG_LABELS, traitsOf, type Tag } from "./traits.ts";
import { type Color, type Game, type Lane, type Pick, LANE_NAMES } from "./types.ts";
import { withLanes } from "./rules.ts";

export interface Check {
  ok: boolean;
  label: string;
  /** 不通过时的一句解释；通过时是简短说明。 */
  detail: string;
}

export interface LineupEntry {
  hero: string;
  lane: Lane | null;
  /** 这个英雄平时走不走这条路。 */
  laneOk: boolean;
}

export interface TeamCheckup {
  color: Color;
  name: string;
  lineup: LineupEntry[];
  /** 阵容风格，例如"开团阵容"。 */
  style: string;
  /** 强势期。 */
  curve: "前期" | "后期" | "均衡";
  damage: { ap: number; ad: number; mix: number };
  checks: Check[];
}

export interface Checkup {
  complete: boolean;
  teams: Record<Color, TeamCheckup>;
  /** 双方对比的关键点，最多 3 条。 */
  points: string[];
}

type Counts = Record<Tag, number>;

function countTags(heroes: string[]): Counts {
  const counts = Object.fromEntries(Object.keys(TAG_LABELS).map((t) => [t, 0])) as Counts;
  for (const name of heroes) for (const tag of traitsOf(name).tags) counts[tag]++;
  return counts;
}

/** 纯坦克/辅助不算输出位，伤害构成只看其余英雄。 */
function isDamageDealer(name: string): boolean {
  const roles = heroByName(name)?.roles ?? [];
  return roles.some((r) => r !== "坦克" && r !== "辅助");
}

const STYLES: { tag: Tag; min: number; label: string }[] = [
  { tag: "engage", min: 2, label: "开团阵容" },
  { tag: "poke", min: 2, label: "消耗阵容" },
  { tag: "reach", min: 2, label: "切后阵容" },
  { tag: "split", min: 2, label: "分带阵容" },
  { tag: "protect", min: 2, label: "保核阵容" },
];

function teamCheckup(color: Color, name: string, picks: Pick[]): TeamCheckup {
  const filled = withLanes(picks).filter((p): p is { hero: string; lane: Lane | null } => Boolean(p.hero));
  const heroes = filled.map((p) => p.hero);
  const c = countTags(heroes);
  const has = (...tags: Tag[]) => tags.reduce((n, t) => n + c[t], 0);
  const frontline = heroes.filter((h) => traitsOf(h).tags.includes("front") || heroByName(h)?.roles.includes("坦克")).length;

  const damage = { ap: 0, ad: 0, mix: 0 };
  for (const h of heroes.filter(isDamageDealer)) damage[traitsOf(h).damage]++;
  const dealers = damage.ap + damage.ad + damage.mix;

  const checks: Check[] = [];
  const offLane = filled.filter((p) => p.lane && !heroByName(p.hero)?.lanes.includes(p.lane));
  checks.push(
    offLane.length
      ? { ok: false, label: "分路", detail: offLane.map((p) => `${p.hero}很少走${LANE_NAMES[p.lane!]}`).join("；") }
      : { ok: true, label: "分路", detail: "每个人都在自己的常规位置" },
  );
  checks.push(
    frontline
      ? { ok: true, label: "前排", detail: `${frontline} 个能扛伤害的人` }
      : { ok: false, label: "前排", detail: "没有前排，正面团战容易被直接打穿" },
  );
  checks.push(
    has("engage", "control")
      ? { ok: true, label: "开团/控制", detail: c.engage ? "有主动开团手段" : "有控制，但缺主动开团" }
      : { ok: false, label: "开团/控制", detail: "缺控制，很难主动打出团战" },
  );
  checks.push(
    has("dps", "burst", "poke")
      ? { ok: true, label: "输出", detail: c.dps ? "有持续输出核心" : "以爆发/消耗为主，打坦克会吃力" }
      : { ok: false, label: "输出", detail: "缺少稳定输出，团战伤害不够" },
  );
  const mono = dealers >= 3 && (damage.ap === 0 || damage.ad === 0) && damage.mix === 0;
  checks.push(
    mono
      ? { ok: false, label: "伤害构成", detail: `输出全是${damage.ap ? "法术" : "物理"}伤害，对面堆一种防御就够了` }
      : { ok: true, label: "伤害构成", detail: "物理和法术伤害都有" },
  );
  const needsPeel = c.dps > 0 || c.late > 0;
  checks.push(
    !needsPeel || has("protect", "counter")
      ? { ok: true, label: "保护", detail: has("protect", "counter") ? "后排有人照顾" : "阵容不依赖后排核心" }
      : { ok: false, label: "保护", detail: "有后排核心但没人保护，容易被切" },
  );
  checks.push(
    c.wave
      ? { ok: true, label: "清线", detail: "清线够快，守得住塔" }
      : { ok: false, label: "清线", detail: "清线慢，被推线时守塔吃力" },
  );

  const style =
    STYLES.filter((s) => c[s.tag] >= s.min).sort((a, b) => c[b.tag] - c[a.tag])[0]?.label ??
    (c.dps >= 1 && frontline >= 2 ? "正面阵容" : "均衡阵容");
  const curve = c.early - c.late >= 2 ? "前期" : c.late - c.early >= 2 ? "后期" : "均衡";

  return {
    color, name,
    lineup: filled.map((p) => ({ hero: p.hero, lane: p.lane, laneOk: !p.lane || Boolean(heroByName(p.hero)?.lanes.includes(p.lane)) })),
    style, curve, damage, checks,
  };
}

/** 双方对比：只挑最值得说的 3 条。两边用同一套判断，蓝红对调后结论跟着对调。 */
function matchupPoints(a: TeamCheckup, b: TeamCheckup, ca: Counts, cb: Counts): string[] {
  const out: string[] = [];
  const pair = (x: TeamCheckup, y: TeamCheckup, cx: Counts, cy: Counts) => {
    if (cx.reach >= 2 && cy.protect + cy.counter === 0) out.push(`${x.name}有 ${cx.reach} 个切后手段，${y.name}后排没人保护，团战要防被一波带走`);
    if (cx.engage >= 2 && cy.poke >= 2) out.push(`${x.name}可以强开打断${y.name}的消耗，${y.name}要拉开距离慢慢磨`);
    if (cx.engage >= 1 && y.checks.find((k) => k.label === "前排")?.ok === false) out.push(`${y.name}没有前排，${x.name}开团时很难扛住`);
    if (cx.split >= 1 && cy.wave === 0) out.push(`${x.name}可以带线牵制，${y.name}清线慢，边路会很难受`);
  };
  pair(a, b, ca, cb);
  pair(b, a, cb, ca);
  if (a.curve !== b.curve && a.curve !== "均衡" && b.curve !== "均衡") {
    const early = a.curve === "前期" ? a : b;
    const late = early === a ? b : a;
    out.unshift(`${early.name}前期更强，要在前 10 分钟打出优势；${late.name}拖到后期更稳`);
  } else if (a.curve !== b.curve) {
    const strong = a.curve !== "均衡" ? a : b;
    out.push(`${strong.name}是${strong.curve}阵容，节奏要围绕${strong.curve === "前期" ? "早期团战和入侵" : "发育和守塔"}来打`);
  }
  return out.slice(0, 3);
}

export function checkupGame(game: Game, names: Record<Color, string>): Checkup {
  const picks = { blue: game.blue.picks, red: game.red.picks };
  const blue = teamCheckup("blue", names.blue, picks.blue);
  const red = teamCheckup("red", names.red, picks.red);
  const heroes = (p: Pick[]) => p.map((x) => x.hero).filter((x): x is string => Boolean(x));
  return {
    complete: game.complete,
    teams: { blue, red },
    points: matchupPoints(blue, red, countTags(heroes(picks.blue)), countTags(heroes(picks.red))),
  };
}
