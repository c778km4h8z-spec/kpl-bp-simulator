// 全站共用的数据形状。浏览器、联机服务器、测试都用这一份。

export type Lane = "top" | "jungle" | "mid" | "farm" | "roam";
export type Color = "blue" | "red";
export type TeamId = "A" | "B";
export type GameMode = "normal" | "peak";

export interface Pick {
  hero: string | null;
  lane: Lane | null;
}

export interface Board {
  /** 5 个 Ban 位；空 Ban（超时放弃）是 null。 */
  bans: (string | null)[];
  picks: Pick[];
}

export interface Game {
  mode: GameMode;
  /** 已经走完的步数，也就是下一步的下标。 */
  stepIndex: number;
  complete: boolean;
  winner: TeamId | null;
  /** 这一局谁执蓝、谁执红。英雄跨局限制跟着队伍（A/B）走，不跟颜色走。 */
  sides: { blue: TeamId; red: TeamId };
  /** 旧存档字段，新流程里换边与进入下一局是同一个动作，保留只为读旧档。 */
  sideChosen: boolean;
  blue: Board;
  red: Board;
  history: { text: string }[];
}

export interface Series {
  version: 4;
  gameIndex: number;
  teams: { A: { name: string }; B: { name: string } };
  games: Game[];
}

export interface Step {
  type: "ban" | "pick";
  team: Color;
  slot: number;
  label: string;
}

export const LANES: readonly Lane[] = ["top", "jungle", "mid", "farm", "roam"];
export const LANE_NAMES: Readonly<Record<Lane, string>> = {
  top: "对抗路",
  jungle: "打野",
  mid: "中路",
  farm: "发育路",
  roam: "游走",
};
export const LANE_SHORT: Readonly<Record<Lane, string>> = {
  top: "抗",
  jungle: "野",
  mid: "中",
  farm: "发",
  roam: "辅",
};
export const COLORS: readonly Color[] = ["blue", "red"];
export const COLOR_NAMES: Readonly<Record<Color, string>> = { blue: "蓝方", red: "红方" };

export function otherColor(color: Color): Color {
  return color === "blue" ? "red" : "blue";
}
export function otherTeam(team: TeamId): TeamId {
  return team === "A" ? "B" : "A";
}
