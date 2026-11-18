// 用户操作的统一入口。单机直接改本地状态，联机发给服务器。
import * as R from "../shared/rules.ts";
import { PROTOCOL_VERSION } from "../shared/protocol.ts";
import type { Color, Lane, Series, TeamId } from "../shared/types.ts";
import { canControl, canPick, myColor, myTeam, reviewing, seriesOf, waitReason, aiKey } from "./derive.ts";
import { getState, setState, toast } from "./store.ts";
import { sendAction, sendPlain } from "./online.ts";

const MAX_LOCAL_UNDO = 60;

function commitLocal(next: Series, undoable = true): void {
  setState((s) => ({
    local: next,
    localUndo: undoable ? [...s.localUndo.slice(-MAX_LOCAL_UNDO + 1), s.local] : s.localUndo,
  }));
}

function report(result: { ok: false; message: string }): void {
  toast(result.message, "warn");
}

/** 点英雄卡：第一次是预选，再点同一个就是确认。 */
export function tapHero(name: string): void {
  const s = getState();
  if (!canPick(s)) {
    const why = waitReason(s);
    if (why) toast(why);
    return;
  }
  const status = R.heroStatus(seriesOf(s), name);
  if (!status.ok) return toast(`${name}：${status.reason}`);
  if (s.pending === name) return confirmPick();
  setState({ pending: name });
}

export function confirmPick(): void {
  const s = getState();
  const name = s.pending;
  if (!name || !canPick(s)) return;
  const series = seriesOf(s);
  setState({ pending: null });
  if (s.online) {
    sendAction({ type: "act", hero: name, version: s.online.room!.version });
    return;
  }
  const result = R.applyHero(series, name);
  if (!result.ok) return report(result);
  commitLocal(result.state);
}

export function cancelPending(): void {
  setState({ pending: null });
}

export function setLane(color: Color, index: number, lane: Lane): void {
  const s = getState();
  if (reviewing(s)) return;
  if (s.online) {
    if (!canControl(s) || myColor(s) !== color) return toast("只能调整自己队伍的分路");
    sendAction({ type: "lane", pickIndex: index, lane });
    return;
  }
  const result = R.setLane(s.local, color, index, lane);
  if (!result.ok) return report(result);
  commitLocal(result.state, false);
}

export function setWinner(team: TeamId): void {
  const s = getState();
  if (s.online) {
    if (!canControl(s)) return toast(waitReason(s) || "观战者不能录入胜负");
    sendAction({ type: "set-winner", winner: team, version: s.online.room!.version });
    return;
  }
  const result = R.setWinner(s.local, team);
  if (!result.ok) return report(result);
  commitLocal(result.state, false);
}

/** 败方选边，并直接进入下一局。 */
export function chooseSide(color: Color): void {
  const s = getState();
  const phase = R.phaseOf(seriesOf(s));
  if (phase.kind !== "side") return;
  if (s.online) {
    if (myTeam(s) !== phase.loser) return toast("由败方选边");
    sendAction({ type: "choose-side", side: color, version: s.online.room!.version });
    return;
  }
  const result = R.chooseSide(s.local, phase.loser, color);
  if (!result.ok) return report(result);
  // 进了新局就不能再撤回上一局。
  setState({ local: result.state, localUndo: [], viewIndex: null, pending: null });
}

export function undo(): void {
  const s = getState();
  if (s.online) {
    const room = s.online.room;
    if (!room || !canControl(s)) return toast(waitReason(s) || "观战者不能撤销");
    if (room.pendingUndo?.by === myTeam(s)) return sendPlain({ type: "undo-respond", accept: false });
    if (room.pendingUndo) return toast("对方正在申请撤销，请先回复");
    if (!room.canUndo) return toast("这一局没有可以撤销的操作");
    sendPlain({ type: "undo-request" });
    return;
  }
  const previous = s.localUndo.at(-1);
  if (!previous) return toast("这一局没有可以撤销的操作");
  setState({ local: previous, localUndo: s.localUndo.slice(0, -1), pending: null, viewIndex: null });
}

/** 房主改房间功能开关；服务器负责"开局后只能关"的校验。 */
export function setRoomFeature(key: "review" | "pool", value: boolean): void {
  const s = getState();
  if (!s.online?.room) return;
  if (myTeam(s) !== "A") return toast("只有房主能改房间设置");
  sendAction({ type: "set-features", features: { [key]: value } });
}

export function answerUndo(accept: boolean): void {
  sendPlain({ type: "undo-respond", accept });
}

export function newSeries(): void {
  const s = getState();
  if (s.online) {
    sendAction({ type: "new-series", version: s.online.room!.version });
    return;
  }
  setState({ local: R.createSeries({ A: s.local.teams.A.name, B: s.local.teams.B.name }), localUndo: [], viewIndex: null, pending: null, ai: {} });
}

export function renameTeam(team: TeamId, name: string): void {
  const s = getState();
  if (s.online) {
    if (myTeam(s) !== team) return toast("只能改自己的队名");
    setState({ prefs: { ...s.prefs, name: R.cleanName(name, "") } });
    sendPlain({ type: "rename", name });
    return;
  }
  commitLocal(R.renameTeam(s.local, team, name), false);
}

export function viewGame(index: number): void {
  const s = getState();
  const series = seriesOf(s);
  if (index === series.gameIndex) return setState({ viewIndex: null, pending: null });
  if (!series.games[index]?.complete) return toast(index > series.gameIndex ? "这一局还没开始" : "这一局还没打完");
  setState({ viewIndex: index, pending: null });
}

/* ---------- 导入导出 ---------- */

export function exportJson(): void {
  const s = getState();
  const blob = new Blob([JSON.stringify(seriesOf(s), null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `KPL-BP-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function importJson(text: string): boolean {
  if (getState().online) {
    toast("联机时不能导入，先离开房间", "warn");
    return false;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    toast("文件不是有效的 JSON", "warn");
    return false;
  }
  const verdict = R.validate(parsed);
  if (!verdict.ok) {
    toast(`导入失败：${verdict.problems[0]?.message}`, "warn");
    return false;
  }
  setState({ local: R.normalize(parsed), localUndo: [], viewIndex: null, pending: null, ai: {} });
  toast("已导入");
  return true;
}

export function resetLocal(): void {
  setState({ local: R.createSeries(), localUndo: [], viewIndex: null, pending: null, ai: {} });
  toast("已清空，重新开始 BO7");
}

/* ---------- AI 评审：只在用户点按钮时请求 ---------- */

export async function requestAiReview(index: number, question = ""): Promise<void> {
  const s = getState();
  const series = seriesOf(s);
  const key = aiKey(series, index);
  if (s.ai[key]?.status === "loading") return;
  setState((st) => ({ ai: { ...st.ai, [key]: { status: "loading" } } }));
  try {
    const res = await fetch("/api/ai-review", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ state: series, gameIndex: index, question, protocol: PROTOCOL_VERSION }),
    });
    const data = await res.json().catch(() => ({}));
    const view = res.ok
      ? { status: "done" as const, text: String(data.text ?? ""), citations: data.citations ?? [], remaining: data.remaining ?? null }
      : { status: "error" as const, error: data.error || `AI 评审失败（${res.status}）`, remaining: data.remaining ?? null };
    setState((st) => ({ ai: { ...st.ai, [key]: view } }));
  } catch {
    setState((st) => ({ ai: { ...st.ai, [key]: { status: "error", error: "连不上评审服务，检查网络后再试" } } }));
  }
}
