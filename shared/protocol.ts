// 联机协议。页面和服务器必须是同一版；版本不一致时服务器拒绝加入，页面自动刷新。
// 改了消息格式或规则语义，就把这个数字加一。
import type { Color, Lane, Series, TeamId } from "./types.ts";

export const PROTOCOL_VERSION = 2;

export type Seat = TeamId | "spectator";
export const TURN_SECONDS_OPTIONS = [0, 30, 45, 60] as const;

export type ClientMessage =
  | { type: "join"; clientId: string; seat: Seat | "auto"; name?: string; protocol?: number }
  | { type: "ping" }
  | { type: "rename"; name: string }
  | { type: "act"; hero: string; version: number; actionId?: string }
  | { type: "lane"; pickIndex: number; lane: Lane; actionId?: string }
  | { type: "set-winner"; winner: TeamId; version: number; actionId?: string }
  | { type: "choose-side"; side: Color; version: number; actionId?: string }
  | { type: "undo-request" }
  | { type: "undo-respond"; accept: boolean }
  | { type: "new-series"; version: number; actionId?: string };

export interface PublicSeat {
  name: string;
  online: boolean;
}

export interface PublicRoom {
  code: string;
  protocol: number;
  version: number;
  settings: { turnSeconds: number; firstSide: Color };
  seats: { A: PublicSeat | null; B: PublicSeat | null };
  spectators: number;
  state: Series;
  canUndo: boolean;
  pendingUndo: { by: TeamId } | null;
  /** 当前一步的截止时间（服务器时钟毫秒），不限时为 null。 */
  deadline: number | null;
  serverNow: number;
}

export type ServerMessage =
  | { type: "welcome"; seat: Seat }
  | { type: "state"; room: PublicRoom; event: string | null }
  | { type: "error"; code: string; message: string; room?: PublicRoom; actionId?: string | null }
  | { type: "pong"; serverNow: number };
