// 本地联机调试服务器：用 Node 模拟 Cloudflare Worker 的接口（房间 + AI 评审），
// 不需要登录 Cloudflare，也不用装 workerd。浏览器测试也用它。
//   node scripts/dev-server.ts [端口]
// 没有设置 DEEPSEEK_API_KEY 时，AI 评审返回一段固定的示例文字。
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import {
  createRoom, generateRoomCode, handleMessage, handleDeadline, publicView, isRoomCode, nextAlarmAt,
  type Conn, type Room,
} from "../server/room-core.ts";
import { buildMessages, parseReviewRequest, publicErrorMessage, reviewWithDeepSeek } from "../server/ai-review.ts";

const root = fileURLToPath(new URL("../dist/", import.meta.url));
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".json": "application/json", ".m4a": "audio/mp4", ".png": "image/png", ".jpg": "image/jpeg" };

export const MOCK_REVIEW = `## 结论
**蓝方的 BP 更完整**：前排、开团和后排输出都齐了。

## 蓝方怎么赢
- 围绕射手打正面，前排先手开团。
- 中期抱团推塔，伤害约为 $1.2 \\times$ 对面。

## 红方怎么赢
- 用切后英雄找机会单抓射手。

## 关键的 Ban/Pick
1. 第三手抢下前排，让对面没有好的开团点。

## 对局提醒
- 对线：发育路注意二级抓。
| 时间 | 重点 |
|---|---|
| 4 分钟 | 第一条龙 |`;

interface Live { room: Room; sockets: Map<WebSocket, Conn>; timer?: ReturnType<typeof setTimeout> }

export function startDevServer(port = 8787): Promise<http.Server> {
  const rooms = new Map<string, Live>();

  const presence = (live: Live) => {
    const p = { A: false, B: false, spectators: 0 };
    for (const c of live.sockets.values()) {
      if (c.seat === "A" || c.seat === "B") p[c.seat] = true;
      else if (c.seat === "spectator") p.spectators++;
    }
    return p;
  };
  const broadcast = (live: Live, event: string | null | undefined) => {
    const view = publicView(live.room, Date.now(), presence(live));
    for (const [ws, c] of live.sockets) if (c.seat) ws.send(JSON.stringify({ type: "state", room: view, event: event || null }));
  };
  const schedule = (live: Live) => {
    clearTimeout(live.timer);
    if (!live.room.deadline) return;
    live.timer = setTimeout(() => {
      const result = handleDeadline(live.room, Date.now());
      if (result.changed) broadcast(live, result.event);
      schedule(live);
    }, Math.max(0, Math.min(nextAlarmAt(live.room), live.room.deadline) - Date.now()));
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const send = (status: number, data: unknown) => {
      res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(JSON.stringify(data));
    };
    const body = async () => {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      return raw;
    };
    if (url.pathname === "/api/rooms" && req.method === "POST") {
      const data = JSON.parse((await body()) || "{}");
      let code = generateRoomCode();
      while (rooms.has(code)) code = generateRoomCode();
      rooms.set(code, { room: createRoom({ code, now: Date.now(), turnSeconds: data.turnSeconds, firstSide: data.firstSide, features: data.features }), sockets: new Map() });
      return send(201, { code });
    }
    if (url.pathname === "/api/ai-review" && req.method === "POST") {
      const parsed = parseReviewRequest(await body());
      if ("error" in parsed) return send(parsed.status, { error: parsed.error });
      if (!process.env.DEEPSEEK_API_KEY) return setTimeout(() => send(200, { provider: "mock", text: MOCK_REVIEW, citations: [{ url: "https://pvp.qq.com/", title: "王者荣耀官网" }], searches: 0, remaining: 19 }), 300);
      try {
        return send(200, { ...(await reviewWithDeepSeek({ apiKey: process.env.DEEPSEEK_API_KEY, messages: buildMessages(parsed.series, parsed.gameIndex, parsed.question) })), remaining: null });
      } catch (error) {
        return send(502, { error: publicErrorMessage(error) });
      }
    }
    const info = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{6})\/info$/);
    if (info) {
      const live = rooms.get(info[1]!);
      return live ? send(200, publicView(live.room, Date.now(), presence(live))) : send(404, { error: "房间不存在或已过期。" });
    }
    if (url.pathname.startsWith("/api/")) return send(404, { error: "not found" });
    const file = path.join(root, decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname));
    if (!file.startsWith(root)) return send(403, {});
    try {
      if (!(await stat(file)).isFile()) throw new Error();
      res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-cache" });
      res.end(await readFile(file));
    } catch {
      send(404, { error: "not found" });
    }
  });

  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (req, socket, head) => {
    const m = (req.url ?? "").match(/^\/api\/rooms\/([^/]+)\/ws$/);
    const code = m?.[1]?.toUpperCase() ?? "";
    const live = isRoomCode(code) ? rooms.get(code) : undefined;
    if (!live) return socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => {
      live.sockets.set(ws, { clientId: null, seat: null });
      ws.on("message", (data) => {
        let msg: any;
        try { msg = JSON.parse(String(data)); } catch { return; }
        const conn = live.sockets.get(ws)!;
        if (msg.type !== "join" && !conn.seat) return ws.send(JSON.stringify({ type: "error", code: "not-joined", message: "请先加入房间。" }));
        const result = handleMessage(live.room, conn, msg, Date.now());
        if (result.error) {
          ws.send(JSON.stringify({ type: "error", ...result.error, actionId: msg.actionId ?? null, room: publicView(live.room, Date.now(), presence(live)) }));
          if (result.error.code === "outdated") ws.close(4426, "outdated");
          return;
        }
        if (msg.type === "join") {
          for (const [other, c] of live.sockets) {
            if (other !== ws && c.clientId === result.clientId && c.seat !== "spectator" && result.seat !== "spectator") {
              live.sockets.set(other, { clientId: null, seat: null });
              other.send(JSON.stringify({ type: "error", code: "replaced", message: "你在另一个页面重新进入了房间。" }));
              other.close(4001, "replaced");
            }
          }
          live.sockets.set(ws, { clientId: result.clientId ?? null, seat: result.seat ?? null });
          ws.send(JSON.stringify({ type: "welcome", seat: result.seat }));
        }
        if (msg.type === "ping") return ws.send(JSON.stringify({ type: "pong", serverNow: Date.now() }));
        if (result.duplicate) return ws.send(JSON.stringify({ type: "state", room: publicView(live.room, Date.now(), presence(live)), event: null }));
        if (result.changed || msg.type === "join") broadcast(live, result.event);
        schedule(live);
      });
      ws.on("close", () => {
        live.sockets.delete(ws);
        broadcast(live, null);
      });
    });
  });

  // 关服务器时顺手断掉所有联机连接，测试结束后进程能正常退出。
  server.on("close", () => {
    for (const ws of wss.clients) ws.terminate();
    for (const live of rooms.values()) clearTimeout(live.timer);
  });
  const close = server.close.bind(server);
  server.close = ((cb?: (err?: Error) => void) => {
    for (const ws of wss.clients) ws.terminate();
    server.closeAllConnections();
    return close(cb);
  }) as typeof server.close;
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.argv[2]) || 8787;
  await startDevServer(port);
  console.log(`本地联机服务器：http://127.0.0.1:${port}  （先运行 npm run build）`);
}
