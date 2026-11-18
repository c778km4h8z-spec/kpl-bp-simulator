// 从仓库状态推出界面要用的东西：现在显示哪一局、我是谁、能不能操作、在等什么。
import * as R from "../shared/rules.ts";
import type { Color, Game, Series, TeamId } from "../shared/types.ts";
import type { AppState } from "./store.ts";
import type { RoomFeatures } from "../shared/protocol.ts";

export function seriesOf(s: AppState): Series {
  if (s.online) return s.online.optimistic?.state ?? s.online.room?.state ?? s.local;
  return s.local;
}

/** 正在显示的局：回看时是那一局，否则是当前局。 */
export function shownIndex(s: AppState): number {
  const series = seriesOf(s);
  if (s.viewIndex !== null && s.viewIndex !== series.gameIndex && series.games[s.viewIndex]?.complete) return s.viewIndex;
  return series.gameIndex;
}
export function shownGame(s: AppState): Game {
  return seriesOf(s).games[shownIndex(s)]!;
}
export function reviewing(s: AppState): boolean {
  return shownIndex(s) !== seriesOf(s).gameIndex;
}

/** 联机时我是哪支队；单机或观战返回 null。 */
export function myTeam(s: AppState): TeamId | null {
  const seat = s.online?.seat;
  return seat === "A" || seat === "B" ? seat : null;
}
export function myColor(s: AppState): Color | null {
  const team = myTeam(s);
  return team ? R.colorOf(R.currentGame(seriesOf(s)), team) : null;
}
export function isSpectator(s: AppState): boolean {
  return Boolean(s.online) && s.online!.seat === "spectator";
}

/** 联机能不能发起操作（不看轮次）。单机永远可以。 */
export function canControl(s: AppState): boolean {
  if (!s.online) return true;
  const o = s.online;
  return Boolean(o.connected && o.room && myTeam(s) && o.room.seats.A && o.room.seats.B);
}

/** 现在轮不轮到我选英雄。 */
export function canPick(s: AppState): boolean {
  if (reviewing(s)) return false;
  const series = seriesOf(s);
  const step = R.currentStep(series);
  if (!step) return false;
  if (!s.online) return true;
  return canControl(s) && !s.online.room!.pendingUndo && step.team === myColor(s);
}

/** 不能操作时显示的原因，能操作时为空串。 */
export function waitReason(s: AppState): string {
  const series = seriesOf(s);
  if (reviewing(s)) return `正在回看第 ${shownIndex(s) + 1} 局`;
  const o = s.online;
  if (!o) return "";
  if (!o.connected) return "正在连接房间…";
  if (!o.room) return "正在进入房间…";
  if (o.seat === "spectator") return "观战中";
  if (!o.room.seats.A || !o.room.seats.B) return "等对手进入房间";
  if (o.room.pendingUndo) return o.room.pendingUndo.by === myTeam(s) ? "等对方同意撤销" : "对方申请撤销";
  const step = R.currentStep(series);
  if (step && step.team !== myColor(s)) return `等 ${R.colorName(series, step.team)} ${step.type === "ban" ? "禁用" : "选人"}`;
  return "";
}

/** 逐手复盘、英雄池版本数据是否显示：单机看自己的设置，联机看房间设置。 */
export function featureOn(s: AppState, key: keyof RoomFeatures): boolean {
  if (s.online) return Boolean(s.online.room?.settings.features?.[key]);
  return s.prefs[key];
}

/** 联机时 BP 是否已经开始（开始后功能只能关不能开）。 */
export function draftStarted(s: AppState): boolean {
  const series = seriesOf(s);
  return series.gameIndex > 0 || R.currentGame(series).stepIndex > 0;
}

export function aiKey(series: Series, index: number): string {
  const g = series.games[index]!;
  return `${index}:${[...g.blue.bans, ...g.red.bans, ...g.blue.picks.map((p) => p.hero), ...g.red.picks.map((p) => p.hero)].join(",")}`;
}
