// 联机房间的纯逻辑：不碰网络与存储，便于在 Node 里直接测试。
// Durable Object（server/worker.ts）负责连接、持久化和广播。
// 服务器是唯一裁判：所有规则判断都走 shared/rules.ts，不信任客户端发来的状态。

import * as R from "../shared/rules.ts";
import { canonicalName } from "../shared/heroes.ts";
import { DEFAULT_FEATURES, FEATURE_NAMES, PROTOCOL_VERSION, TURN_SECONDS_OPTIONS, type ClientMessage, type PublicRoom, type RoomFeatures, type Seat } from "../shared/protocol.ts";
import type { Color, Series, TeamId } from "../shared/types.ts";

export const ROOM_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_UNDO = 40;
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const TEAMS: TeamId[] = ["A", "B"];

export interface SeatInfo {
  clientId: string;
  name: string;
}
export interface Room {
  code: string;
  createdAt: number;
  updatedAt: number;
  version: number;
  settings: { turnSeconds: number; firstSide: Color; features: RoomFeatures };
  seats: { A: SeatInfo | null; B: SeatInfo | null };
  state: Series;
  /** 只保存当前局的历史状态；进入下一局就清空，不能撤回上一局。 */
  undo: Series[];
  pendingUndo: { by: TeamId; at: number } | null;
  deadline: number | null;
  recentActions: string[];
}
export interface Conn {
  clientId: string | null;
  seat: Seat | null;
}
export interface Outcome {
  changed: boolean;
  event?: string | null;
  seat?: Seat;
  clientId?: string;
  duplicate?: boolean;
  error?: { code: string; message: string };
}

const err = (code: string, message: string): Outcome => ({ changed: false, error: { code, message } });

export function generateRoomCode(random: () => number = Math.random): string {
  let code = "";
  for (let i = 0; i < 6; i++) code += CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length)];
  return code;
}
export function isRoomCode(code: unknown): code is string {
  return typeof code === "string" && /^[A-HJ-NP-Z2-9]{6}$/.test(code);
}

/** 同一地址一分钟内最多建 10 个房间。 */
export function allowRoomCreate(hits: unknown, now: number, limit = 10, windowMs = 60_000): { ok: boolean; hits: number[] } {
  const recent = (Array.isArray(hits) ? hits : []).filter((t): t is number => Number.isFinite(t) && now - t < windowMs);
  if (recent.length >= limit) return { ok: false, hits: recent };
  recent.push(now);
  return { ok: true, hits: recent };
}

/** 只认 true/false，其他值用默认。 */
export function cleanFeatures(input: unknown, base: RoomFeatures = DEFAULT_FEATURES): RoomFeatures {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  return {
    review: typeof raw.review === "boolean" ? raw.review : base.review,
    pool: typeof raw.pool === "boolean" ? raw.pool : base.pool,
  };
}

/** 第一手 Ban/Pick 之前都算"还没开始"。 */
export function draftStarted(room: Room): boolean {
  return room.state.gameIndex > 0 || R.currentGame(room.state).stepIndex > 0;
}

export function createRoom({ code, now, turnSeconds = 0, firstSide = "blue", features }: { code: string; now: number; turnSeconds?: number; firstSide?: Color; features?: unknown }): Room {
  const seconds = (TURN_SECONDS_OPTIONS as readonly number[]).includes(Number(turnSeconds)) ? Number(turnSeconds) : 0;
  const side: Color = firstSide === "red" ? "red" : "blue";
  // 房主固定是 A 队；G1 执红就让 B 执蓝。
  return {
    code, createdAt: now, updatedAt: now, version: 0,
    settings: { turnSeconds: seconds, firstSide: side, features: cleanFeatures(features) },
    seats: { A: null, B: null },
    state: R.createSeries({}, side === "blue" ? "A" : "B"),
    undo: [], pendingUndo: null, deadline: null, recentActions: [],
  };
}

/** 读旧房间：席位曾经按颜色存，状态可能是旧版本。 */
export function migrateRoom(raw: any): Room {
  const room = raw as Room & { seats: any };
  if (room.seats && ("blue" in room.seats || "red" in room.seats) && !room.seats.A) {
    room.seats = { A: room.seats.blue ?? null, B: room.seats.red ?? null };
  }
  room.seats ??= { A: null, B: null };
  room.state = R.normalize(room.state);
  room.undo = Array.isArray(room.undo) ? room.undo.map((s) => R.normalize(s)) : [];
  room.recentActions = Array.isArray(room.recentActions) ? room.recentActions : [];
  room.settings ??= { turnSeconds: 0, firstSide: "blue", features: DEFAULT_FEATURES };
  room.settings.firstSide ??= "blue";
  room.settings.features = cleanFeatures(room.settings.features);
  return room;
}

function bothSeated(room: Room): boolean {
  return Boolean(room.seats.A && room.seats.B);
}
function seatOf(room: Room, clientId: string): TeamId | null {
  return TEAMS.find((t) => room.seats[t]?.clientId === clientId) ?? null;
}
function playerName(room: Room, team: TeamId): string {
  return room.seats[team]?.name || `${team} 队`;
}
function syncTeamNames(room: Room): void {
  room.state.teams.A.name = room.seats.A?.name || "A 队";
  room.state.teams.B.name = room.seats.B?.name || "B 队";
}
function refreshDeadline(room: Room, now: number): void {
  const step = R.currentStep(room.state);
  room.deadline = room.settings.turnSeconds > 0 && bothSeated(room) && step && !room.pendingUndo
    ? now + room.settings.turnSeconds * 1000
    : null;
}
function touch(room: Room, now: number): void {
  room.version++;
  room.updatedAt = now;
}
function remember(room: Room, actionId: unknown): void {
  if (!actionId) return;
  room.recentActions.push(String(actionId).slice(0, 64));
  if (room.recentActions.length > 64) room.recentActions.shift();
}

/** 写回一次合法的状态变化。最后再校验一遍，任何不合法的结果都不会落盘。 */
function commit(room: Room, next: Series, now: number, opts: { undoable?: boolean; clearUndo?: boolean; event?: string | null; actionId?: unknown } = {}): Outcome {
  const verdict = R.validate(next);
  if (!verdict.ok) return err("invalid-state", verdict.problems[0]?.message || "状态不合法。");
  remember(room, opts.actionId);
  if (opts.clearUndo) room.undo = [];
  else if (opts.undoable) {
    room.undo.push(room.state);
    if (room.undo.length > MAX_UNDO) room.undo.shift();
  }
  room.state = next;
  syncTeamNames(room);
  room.pendingUndo = null;
  touch(room, now);
  refreshDeadline(room, now);
  return { changed: true, event: opts.event ?? null };
}

/**
 * 处理一条客户端消息。conn 是这条连接的身份（还没加入时 seat 为 null）。
 * changed 为 true 时，调用方负责持久化并广播。
 */
export function handleMessage(room: Room, conn: Conn, msg: ClientMessage | any, now: number): Outcome {
  if (!msg || typeof msg !== "object" || typeof msg.type !== "string") return err("bad-message", "消息格式不正确。");

  if (msg.type === "join") {
    if (Number(msg.protocol) !== PROTOCOL_VERSION) return err("outdated", "页面版本太旧，正在刷新到最新版…");
    const clientId = String(msg.clientId ?? "");
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(clientId)) return err("bad-client", "客户端标识无效。");
    const held = seatOf(room, clientId);
    if (held) {
      const name = R.cleanName(msg.name, room.seats[held]!.name);
      const renamed = name !== room.seats[held]!.name;
      room.seats[held]!.name = name;
      if (renamed) { syncTeamNames(room); touch(room, now); }
      return { changed: renamed, seat: held, clientId };
    }
    let seat: Seat | "auto" = msg.seat;
    if (seat === "auto") seat = TEAMS.find((t) => !room.seats[t]) ?? "spectator";
    if (seat === "spectator") return { changed: false, seat, clientId };
    if (seat !== "A" && seat !== "B") return err("bad-seat", "席位无效。");
    if (room.seats[seat]) return err("seat-taken", `${seat} 队已经有人了。`);
    room.seats[seat] = { clientId, name: R.cleanName(msg.name, `${seat} 队`) };
    syncTeamNames(room);
    touch(room, now);
    refreshDeadline(room, now);
    return { changed: true, seat, clientId, event: `${room.seats[seat]!.name} 进入了房间` };
  }

  if (msg.type === "ping") return { changed: false };

  const seat = conn?.seat;
  if (seat !== "A" && seat !== "B") return err("not-player", "观战者不能操作。");
  if (room.seats[seat]?.clientId !== conn.clientId) return err("not-player", "你已不在这个席位上。");
  const me = playerName(room, seat);

  if (msg.type === "rename") {
    const name = R.cleanName(msg.name, room.seats[seat]!.name);
    if (name === room.seats[seat]!.name) return { changed: false };
    room.seats[seat]!.name = name;
    syncTeamNames(room);
    touch(room, now);
    return { changed: true };
  }

  // 功能开关：只有房主能改；开局前随便改，开局后只能关。不需要对手在场。
  if (msg.type === "set-features") {
    if (seat !== "A") return err("not-host", "只有房主能改房间设置。");
    const current = room.settings.features;
    const next = cleanFeatures(msg.features, current);
    if (draftStarted(room)) {
      const reopened = (Object.keys(next) as (keyof RoomFeatures)[]).find((k) => next[k] && !current[k]);
      if (reopened) return err("feature-locked", `BP 已经开始，${FEATURE_NAMES[reopened]}关了就不能再开。`);
    }
    if (next.review === current.review && next.pool === current.pool) return { changed: false };
    room.settings.features = next;
    remember(room, msg.actionId);
    touch(room, now);
    const changes = (Object.keys(next) as (keyof RoomFeatures)[]).filter((k) => next[k] !== current[k]).map((k) => `${next[k] ? "打开" : "关闭"}了${FEATURE_NAMES[k]}`);
    return { changed: true, event: `${me} ${changes.join("，")}` };
  }

  if (!bothSeated(room)) return err("waiting-opponent", "等对手进来才能开始。");
  if (msg.actionId && room.recentActions.includes(String(msg.actionId))) return { changed: false, duplicate: true };
  const stale = () => Number(msg.version) !== room.version;
  const game = R.currentGame(room.state);
  const myColor = R.colorOf(game, seat);

  switch (msg.type) {
    case "act": {
      if (room.pendingUndo) return err("undo-pending", "正在等撤销申请的回复。");
      if (stale()) return err("stale", "对局已更新，请以最新状态为准。");
      const result = R.applyHero(room.state, String(msg.hero ?? ""), myColor);
      if (!result.ok) return err(result.code, result.message);
      const verb = result.step!.type === "ban" ? "禁用" : "选择";
      return commit(room, result.state, now, { undoable: true, actionId: msg.actionId, event: `${me} ${verb}了 ${canonicalName(String(msg.hero))}` });
    }
    case "lane": {
      const result = R.setLane(room.state, myColor, Number(msg.pickIndex), msg.lane);
      if (!result.ok) return err(result.code, result.message);
      return commit(room, result.state, now, { actionId: msg.actionId });
    }
    case "set-winner": {
      if (stale()) return err("stale", "对局已更新，请以最新状态为准。");
      const result = R.setWinner(room.state, msg.winner);
      if (!result.ok) return err(result.code, result.message);
      if (R.currentGame(room.state).winner === msg.winner) return { changed: false };
      return commit(room, result.state, now, { actionId: msg.actionId, event: `${me} 记录：第 ${room.state.gameIndex + 1} 局 ${playerName(room, msg.winner)} 获胜` });
    }
    case "choose-side": {
      if (stale()) return err("stale", "对局已更新，请以最新状态为准。");
      const result = R.chooseSide(room.state, seat, msg.side);
      if (!result.ok) return err(result.code, result.message);
      return commit(room, result.state, now, { clearUndo: true, actionId: msg.actionId, event: `${me} 选择执${msg.side === "blue" ? "蓝" : "红"}，进入第 ${result.state.gameIndex + 1} 局` });
    }
    case "new-series": {
      if (stale()) return err("stale", "对局已更新，请以最新状态为准。");
      if (R.phaseOf(room.state).kind !== "over") return err("series-running", "系列赛还没结束。");
      const fresh = R.createSeries({}, room.settings.firstSide === "blue" ? "A" : "B");
      return commit(room, fresh, now, { clearUndo: true, actionId: msg.actionId, event: `${me} 开了新的一轮 BO7` });
    }
    case "undo-request": {
      if (!room.undo.length) return err("nothing-to-undo", "没有可以撤销的操作。");
      if (room.pendingUndo) return err("undo-pending", "已经有撤销申请在等回复。");
      room.pendingUndo = { by: seat, at: now };
      touch(room, now);
      refreshDeadline(room, now);
      return { changed: true, event: `${me} 申请撤销上一步` };
    }
    case "undo-respond": {
      const pending = room.pendingUndo;
      if (!pending) return err("no-undo-request", "没有待回复的撤销申请。");
      if (pending.by === seat) {
        if (msg.accept) return err("self-approve", "不能自己同意自己的撤销。");
        room.pendingUndo = null;
        touch(room, now);
        refreshDeadline(room, now);
        return { changed: true, event: `${me} 收回了撤销申请` };
      }
      room.pendingUndo = null;
      if (!msg.accept) {
        touch(room, now);
        refreshDeadline(room, now);
        return { changed: true, event: `${me} 拒绝了撤销` };
      }
      const previous = room.undo.pop()!;
      room.state = previous;
      syncTeamNames(room);
      touch(room, now);
      refreshDeadline(room, now);
      return { changed: true, event: "已撤销上一步" };
    }
  }
  return err("unknown-type", "未知操作。");
}

/** 计时到期：由 Durable Object 的 alarm 调用。 */
export function handleDeadline(room: Room, now: number, random: () => number = Math.random): Outcome {
  if (!room.deadline || now < room.deadline) return { changed: false };
  const step = R.currentStep(room.state);
  if (!step) { room.deadline = null; return { changed: false }; }
  const result = R.applyTimeout(room.state, random);
  if (!result.ok) { room.deadline = null; return { changed: false }; }
  const name = playerName(room, R.currentGame(room.state).sides[step.team]);
  const event = result.hero ? `${name} 超时，系统随机选了 ${result.hero}` : `${name} 超时，这个 Ban 作废`;
  return commit(room, result.state, now, { undoable: true, event });
}

export function isExpired(room: Room, now: number): boolean {
  return now - room.updatedAt > ROOM_TTL_MS;
}
export function nextAlarmAt(room: Room): number {
  const expiry = room.updatedAt + ROOM_TTL_MS + 1000;
  return room.deadline ? Math.min(room.deadline, expiry) : expiry;
}

/** 发给浏览器的公开视图：不含 clientId。 */
export function publicView(room: Room, now: number, presence: { A?: boolean; B?: boolean; spectators?: number } = {}): PublicRoom {
  const seat = (t: TeamId) => (room.seats[t] ? { name: room.seats[t]!.name, online: Boolean(presence[t]) } : null);
  return {
    code: room.code,
    protocol: PROTOCOL_VERSION,
    version: room.version,
    settings: room.settings,
    seats: { A: seat("A"), B: seat("B") },
    spectators: presence.spectators ?? 0,
    state: room.state,
    canUndo: room.undo.length > 0,
    pendingUndo: room.pendingUndo ? { by: room.pendingUndo.by } : null,
    deadline: room.deadline,
    serverNow: now,
  };
}
