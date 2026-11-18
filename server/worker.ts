// Cloudflare Worker：静态页面 + 联机房间（每个房间一个 Durable Object）+ AI 评审。
import { DurableObject } from "cloudflare:workers";
import {
  createRoom, cleanFeatures, generateRoomCode, isRoomCode, handleMessage, handleDeadline,
  isExpired, nextAlarmAt, publicView, migrateRoom, allowRoomCreate, type Room, type Conn,
} from "./room-core.ts";
import { allowAiReview, buildMessages, parseReviewRequest, publicErrorMessage, reviewWithDeepSeek } from "./ai-review.ts";
import { TURN_SECONDS_OPTIONS } from "../shared/protocol.ts";

interface Env {
  ROOMS: DurableObjectNamespace<BpRoom>;
  ASSETS: Fetcher;
  DEEPSEEK_API_KEY?: string;
}

const MAX_MESSAGE_BYTES = 2048;
const MAX_CONNECTIONS = 64;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

async function createRoomRequest(request: Request, env: Env): Promise<Response> {
  const body: any = await request.json().catch(() => ({}));
  const turnSeconds = (TURN_SECONDS_OPTIONS as readonly number[]).includes(Number(body.turnSeconds)) ? Number(body.turnSeconds) : 0;
  const firstSide = body.firstSide === "red" ? "red" : "blue";
  const features = cleanFeatures(body.features);
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  const limiter = env.ROOMS.get(env.ROOMS.idFromName("create-rate-limit"));
  const gate = await limiter.fetch("https://room/rate-limit", { method: "POST", headers: { "CF-Connecting-IP": ip } });
  if (gate.status === 429) return json({ error: "创建房间太频繁了，稍等一分钟再试。" }, 429);
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateRoomCode(() => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32);
    const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
    const res = await stub.fetch("https://room/init", { method: "POST", body: JSON.stringify({ code, turnSeconds, firstSide, features }) });
    if (res.status === 201) return json({ code }, 201);
  }
  return json({ error: "无法分配房间号，请重试。" }, 503);
}

async function aiReviewRequest(request: Request, env: Env): Promise<Response> {
  const parsed = parseReviewRequest(await request.text());
  if ("error" in parsed) return json({ error: parsed.error }, parsed.status);
  // 先校验请求再计次，格式不对的请求不占用每日次数。
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  const limiter = env.ROOMS.get(env.ROOMS.idFromName("ai-review-rate-limit"));
  const gate = await limiter.fetch("https://room/ai-rate-limit", { method: "POST", headers: { "CF-Connecting-IP": ip } });
  const gateBody: any = await gate.json().catch(() => ({}));
  if (gate.status === 429) return json({ error: "今天的 AI 评审次数用完了（每个网络每天 20 次）。", remaining: 0 }, 429);
  try {
    const result = await reviewWithDeepSeek({ apiKey: env.DEEPSEEK_API_KEY, messages: buildMessages(parsed.series, parsed.gameIndex, parsed.question) });
    return json({ ...result, remaining: gateBody.remaining ?? null });
  } catch (error: any) {
    return json({ error: publicErrorMessage(error), remaining: gateBody.remaining ?? null }, error?.status || 502);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/rooms" && request.method === "POST") return createRoomRequest(request, env);
    if (url.pathname === "/api/ai-review" && request.method === "POST") return aiReviewRequest(request, env);
    const match = url.pathname.match(/^\/api\/rooms\/([^/]+)\/(ws|info)$/);
    if (match) {
      const code = match[1]!.toUpperCase();
      if (!isRoomCode(code)) return json({ error: "房间号格式不正确。" }, 400);
      const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
      return stub.fetch(new Request(`https://room/${match[2]}`, request));
    }
    if (url.pathname.startsWith("/api/")) return json({ error: "not found" }, 404);
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;

export class BpRoom extends DurableObject<Env> {
  room: Room | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      const stored = await ctx.storage.get("room");
      if (!stored) return;
      const raw = JSON.stringify(stored);
      this.room = migrateRoom(stored);
      if (JSON.stringify(this.room) !== raw) await ctx.storage.put("room", this.room);
    });
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const now = Date.now();
    if (url.pathname === "/rate-limit" || url.pathname === "/ai-rate-limit") {
      const ai = url.pathname === "/ai-rate-limit";
      const key = ai ? "aiHits" : "createHits";
      const ip = request.headers.get("CF-Connecting-IP") || "unknown";
      const stored = ((await this.ctx.storage.get(key)) as Record<string, number[]>) || {};
      const verdict = ai ? allowAiReview(stored[ip], now) : { ...allowRoomCreate(stored[ip], now), remaining: null };
      stored[ip] = verdict.hits;
      // 清掉一天前就不再活跃的地址，避免存储越积越大。
      for (const [k, hits] of Object.entries(stored)) if (!hits.some((t) => now - t < 86_400_000)) delete stored[k];
      await this.ctx.storage.put(key, stored);
      return json({ ok: verdict.ok, remaining: verdict.remaining }, verdict.ok ? 200 : 429);
    }
    if (url.pathname === "/init") {
      if (this.room && !isExpired(this.room, now)) return json({ error: "exists" }, 409);
      const { code, turnSeconds, firstSide, features } = (await request.json()) as any;
      this.room = createRoom({ code, now, turnSeconds, firstSide, features });
      await this.persist();
      return json({ code }, 201);
    }
    if (!this.room || isExpired(this.room, now)) return json({ error: "房间不存在或已过期。" }, 404);
    if (url.pathname === "/info") return json(publicView(this.room, now, this.presence()));
    if (url.pathname === "/ws") {
      if (request.headers.get("Upgrade") !== "websocket") return json({ error: "需要 WebSocket" }, 426);
      if (this.ctx.getWebSockets().length >= MAX_CONNECTIONS) return json({ error: "房间人数已满。" }, 429);
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1]);
      pair[1].serializeAttachment({ clientId: null, seat: null } satisfies Conn);
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    return json({ error: "not found" }, 404);
  }

  presence() {
    const result = { A: false, B: false, spectators: 0 };
    for (const ws of this.ctx.getWebSockets()) {
      const att = (ws.deserializeAttachment() || {}) as Conn;
      if (att.seat === "A" || att.seat === "B") result[att.seat] = true;
      else if (att.seat === "spectator") result.spectators++;
    }
    return result;
  }

  async persist() {
    await this.ctx.storage.put("room", this.room);
    await this.ctx.storage.setAlarm(nextAlarmAt(this.room!));
  }

  send(ws: WebSocket, payload: unknown) {
    try { ws.send(JSON.stringify(payload)); } catch { /* 连接已断 */ }
  }

  broadcast(event: string | null | undefined) {
    const view = publicView(this.room!, Date.now(), this.presence());
    for (const ws of this.ctx.getWebSockets()) {
      const att = (ws.deserializeAttachment() || {}) as Conn;
      if (att.seat) this.send(ws, { type: "state", room: view, event: event || null });
    }
  }

  override async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    if (typeof data !== "string" || data.length > MAX_MESSAGE_BYTES) return this.send(ws, { type: "error", code: "too-large", message: "消息过大。" });
    let msg: any;
    try { msg = JSON.parse(data); } catch { return this.send(ws, { type: "error", code: "bad-json", message: "消息格式不正确。" }); }
    const now = Date.now();
    if (!this.room || isExpired(this.room, now)) {
      this.send(ws, { type: "error", code: "room-gone", message: "房间不存在或已过期。" });
      return ws.close(4404, "room gone");
    }
    const att = (ws.deserializeAttachment() || {}) as Conn;
    if (msg?.type !== "join" && !att.seat) return this.send(ws, { type: "error", code: "not-joined", message: "请先加入房间。" });
    const result = handleMessage(this.room, att, msg, now);
    if (result.error) {
      this.send(ws, { type: "error", ...result.error, actionId: msg?.actionId ?? null, room: publicView(this.room, now, this.presence()) });
      if (result.error.code === "outdated") ws.close(4426, "outdated");
      return;
    }
    if (msg.type === "join") {
      // 同一个人在别的页面重新进入时，旧页面让位，避免两个标签页同时操作一个席位。
      for (const other of this.ctx.getWebSockets()) {
        if (other === ws) continue;
        const o = (other.deserializeAttachment() || {}) as Conn;
        if (o.clientId === result.clientId && o.seat !== "spectator" && result.seat !== "spectator") {
          other.serializeAttachment({ clientId: null, seat: null });
          this.send(other, { type: "error", code: "replaced", message: "你在另一个页面重新进入了房间。" });
          try { other.close(4001, "replaced"); } catch { /* 已断 */ }
        }
      }
      ws.serializeAttachment({ clientId: result.clientId ?? null, seat: result.seat ?? null } satisfies Conn);
      this.send(ws, { type: "welcome", seat: result.seat });
    }
    if (result.changed) await this.persist();
    if (msg.type === "ping") return this.send(ws, { type: "pong", serverNow: now });
    if (result.duplicate) return this.send(ws, { type: "state", room: publicView(this.room, now, this.presence()), event: null });
    if (result.changed || msg.type === "join") this.broadcast(result.event);
  }

  override async webSocketClose(ws: WebSocket) {
    ws.serializeAttachment({ clientId: null, seat: null });
    if (this.room) this.broadcast(null);
  }

  override async webSocketError(ws: WebSocket) {
    return this.webSocketClose(ws);
  }

  override async alarm() {
    if (!this.room) return;
    const now = Date.now();
    if (isExpired(this.room, now)) {
      for (const ws of this.ctx.getWebSockets()) try { ws.close(4404, "room expired"); } catch { /* 已断 */ }
      this.room = null;
      await this.ctx.storage.deleteAll();
      return;
    }
    const result = handleDeadline(this.room, now);
    await this.persist();
    if (result.changed) this.broadcast(result.event);
  }
}
