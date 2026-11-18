// 联机客户端：一个 WebSocket 连到房间，服务器说什么就显示什么。
// 自己的操作先在本地按同一套规则预演一遍（optimistic），服务器回话后以服务器为准。
import * as R from "../shared/rules.ts";
import { PROTOCOL_VERSION, type ClientMessage, type PublicRoom, type RoomFeatures, type Seat, type ServerMessage } from "../shared/protocol.ts";
import { getState, setState, toast, type OnlineView } from "./store.ts";
import { load, save } from "./lib/storage.ts";

const CLIENT_KEY = "wzry-bp-online-client";
const RELOAD_KEY = "wzry-bp-outdated-reload";

let socket: WebSocket | null = null;
let retry = 0;
let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
let pingTimer: ReturnType<typeof setInterval> | undefined;
let closedByUser = false;
let wantSeat: Seat | "auto" = "auto";
let lastOpponentOnline: boolean | null = null;

/** 测试时注入假的 WebSocket。 */
export const testHooks: { socketFactory: ((url: string) => WebSocket) | null } = { socketFactory: null };

export function onlineAvailable(): boolean {
  return location.protocol === "http:" || location.protocol === "https:";
}

function clientId(): string {
  let id = load(CLIENT_KEY);
  if (!id || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    id = [...bytes].map((b) => b.toString(36).padStart(2, "0")).join("").slice(0, 24);
    save(CLIENT_KEY, id);
  }
  return id;
}

export function inviteUrl(code: string): string {
  const url = new URL(location.href);
  url.search = "";
  url.hash = "";
  url.searchParams.set("room", code);
  return url.href;
}

function patchOnline(patch: Partial<OnlineView>): void {
  setState((s) => (s.online ? { online: { ...s.online, ...patch } } : {}));
}

function actionId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function applyRoom(room: PublicRoom, event: string | null): void {
  const s = getState();
  if (!s.online) return;
  const me = s.online.seat;
  const other = me === "A" ? "B" : me === "B" ? "A" : null;
  const opponentOnline = other && room.seats[other] ? room.seats[other]!.online : null;
  const previousIndex = s.online.room?.state.gameIndex;
  setState({
    online: { ...s.online, room, optimistic: null, clockSkew: room.serverNow - Date.now() },
    // 进入新的一局时回到当前局，并清掉预选。
    ...(previousIndex !== undefined && previousIndex !== room.state.gameIndex ? { viewIndex: null, pending: null } : {}),
  });
  if (lastOpponentOnline === true && opponentOnline === false) toast("对手掉线了，房间会保留 24 小时", "warn");
  if (lastOpponentOnline === false && opponentOnline === true) toast("对手回来了");
  lastOpponentOnline = opponentOnline;
  // 禁用和选人在界面上已经看得见，不再弹提示；其余事件（进房、撤销、超时、选边）才提示。
  if (event && !/(禁用了|选择了) /.test(event)) toast(event);
}

function handle(msg: ServerMessage): void {
  switch (msg.type) {
    case "welcome":
      save(RELOAD_KEY, "");
      patchOnline({ seat: msg.seat, connected: true });
      if (msg.seat === "spectator") toast("房间已满，你在观战");
      return;
    case "state":
      applyRoom(msg.room, msg.event);
      return;
    case "error": {
      if (msg.code === "outdated") return reloadForUpdate();
      if (msg.room) applyRoom(msg.room, null);
      else patchOnline({ optimistic: null });
      if (msg.code === "replaced" || msg.code === "room-gone") closedByUser = true;
      if (msg.code === "seat-taken" && !getState().online?.seat) {
        // 想坐的位置被占了，改成自动入座。
        wantSeat = "auto";
        sendRaw({ type: "join", clientId: clientId(), seat: "auto", name: getState().prefs.name, protocol: PROTOCOL_VERSION });
        return;
      }
      toast(msg.message || "操作失败", "warn");
      return;
    }
    case "pong":
      patchOnline({ clockSkew: msg.serverNow - Date.now() });
  }
}

/** 页面比服务器旧：带上时间戳强制刷新一次，绕开微信等浏览器的缓存。 */
function reloadForUpdate(): void {
  closedByUser = true;
  const tried = load(RELOAD_KEY);
  if (tried && Date.now() - Number(tried) < 60_000) {
    toast("页面还是旧版本，请手动刷新（微信里点右上角「…」→「刷新」）", "warn");
    return;
  }
  save(RELOAD_KEY, String(Date.now()));
  const url = new URL(location.href);
  url.searchParams.set("v", Date.now().toString(36));
  location.replace(url.href);
}

function sendRaw(msg: ClientMessage): boolean {
  if (!socket || socket.readyState !== 1) {
    toast("和房间的连接断了，正在重连…", "warn");
    return false;
  }
  socket.send(JSON.stringify(msg));
  return true;
}

export function connect(code: string, seat: Seat | "auto"): void {
  if (!testHooks.socketFactory && !onlineAvailable()) {
    toast("联机要通过网站打开，双击本地文件只能单机。", "warn");
    return;
  }
  const current = getState().online;
  if (!current || current.code !== code) {
    lastOpponentOnline = null;
    setState({ online: { code, seat: null, connected: false, room: null, optimistic: null, clockSkew: 0 }, viewIndex: null, pending: null, localUndo: [] });
  }
  wantSeat = seat;
  closedByUser = false;
  clearTimeout(reconnectTimer);
  try { socket?.close(); } catch { /* 忽略 */ }
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  const url = `${proto}//${location.host}/api/rooms/${encodeURIComponent(code)}/ws`;
  const ws = testHooks.socketFactory ? testHooks.socketFactory(url) : new WebSocket(url);
  socket = ws;
  ws.onopen = () => {
    if (socket !== ws) return;
    retry = 0;
    const known = getState().online?.seat;
    sendRaw({ type: "join", clientId: clientId(), seat: known ?? wantSeat, name: getState().prefs.name, protocol: PROTOCOL_VERSION });
  };
  ws.onmessage = (event) => {
    if (socket !== ws) return;
    try { handle(JSON.parse(String(event.data))); } catch { /* 坏消息直接丢弃 */ }
  };
  ws.onclose = (event) => {
    if (socket !== ws) return;
    patchOnline({ connected: false, optimistic: null });
    if (closedByUser || event.code === 4001 || event.code === 4426) return;
    if (event.code === 4404) {
      toast("房间不存在或已过期", "warn");
      leave(false);
      return;
    }
    const delay = Math.min(10_000, 800 * 2 ** retry++);
    reconnectTimer = setTimeout(() => { if (!closedByUser && getState().online?.code === code) connect(code, wantSeat); }, delay);
  };
  clearInterval(pingTimer);
  pingTimer = setInterval(() => { if (socket?.readyState === 1) socket.send('{"type":"ping"}'); }, 25_000);
  if (!testHooks.socketFactory) history.replaceState(null, "", inviteUrl(code));
}

export function leave(notify = true): void {
  closedByUser = true;
  clearTimeout(reconnectTimer);
  clearInterval(pingTimer);
  try { socket?.close(1000, "leave"); } catch { /* 忽略 */ }
  socket = null;
  setState({ online: null, viewIndex: null, pending: null });
  if (!testHooks.socketFactory) {
    const url = new URL(location.href);
    url.searchParams.delete("room");
    url.searchParams.delete("v");
    history.replaceState(null, "", url.href);
  }
  if (notify) toast("已离开房间，回到单机进度");
}

export async function createRoom(turnSeconds: number, firstSide: "blue" | "red", features: RoomFeatures): Promise<boolean> {
  try {
    const res = await fetch("/api/rooms", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ turnSeconds, firstSide, features }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.code) {
      toast(data.error || `创建房间失败（${res.status}）`, "warn");
      return false;
    }
    connect(data.code, "A");
    return true;
  } catch {
    toast("创建房间失败：连不上服务器", "warn");
    return false;
  }
}

/** 发一条会改变对局的消息；act 会先在本地预演。 */
export function sendAction(msg: ClientMessage): void {
  const o = getState().online;
  if (!o?.room) return;
  const id = actionId();
  const withId = { ...msg, actionId: id } as ClientMessage;
  if (!sendRaw(withId)) return;
  if (msg.type === "act" && o.seat && o.seat !== "spectator") {
    const color = R.colorOf(R.currentGame(o.room.state), o.seat);
    const result = R.applyHero(o.room.state, msg.hero, color);
    if (result.ok) patchOnline({ optimistic: { state: result.state, actionId: id } });
  }
}

export function sendPlain(msg: ClientMessage): void {
  sendRaw(msg);
}

export function rename(name: string): void {
  if (getState().online?.connected) sendRaw({ type: "rename", name });
}
