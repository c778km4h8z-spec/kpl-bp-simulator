// DeepSeek 赛后评审。密钥只放在 Worker 的环境变量 DEEPSEEK_API_KEY 里，页面拿不到。
// 浏览器只发对局状态，提示词由服务器自己拼，所以这个接口不能被拿去当通用聊天代理。

import { AI_SYSTEM_PROMPT, buildReviewPrompt } from "../shared/ai-prompt.ts";
import * as R from "../shared/rules.ts";
import type { Series } from "../shared/types.ts";

export const AI_REVIEW_DAILY_LIMIT = 20;
export const AI_REVIEW_WINDOW_MS = 24 * 60 * 60 * 1000;
export const AI_REVIEW_MAX_BODY_BYTES = 80_000;
export const AI_REVIEW_MODEL = "deepseek-flash";
export const AI_REVIEW_ENDPOINT = "https://api.deepseek.com/chat/completions";
export const AI_REVIEW_TIMEOUT_MS = 55_000;

export interface ReviewResult {
  provider: string;
  text: string;
  citations: { url: string; title: string }[];
  searches: number;
  finishReason: string;
}

export class ReviewError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 502) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export function allowAiReview(hits: unknown, now: number, limit = AI_REVIEW_DAILY_LIMIT, windowMs = AI_REVIEW_WINDOW_MS) {
  const recent = (Array.isArray(hits) ? hits : []).filter((t): t is number => Number.isFinite(t) && now - t < windowMs);
  if (recent.length >= limit) return { ok: false, hits: recent, remaining: 0 };
  recent.push(now);
  return { ok: true, hits: recent, remaining: limit - recent.length };
}

/** 解析浏览器发来的 {state, gameIndex, question}；不合法就给出能直接显示的原因。 */
export function parseReviewRequest(raw: string): { series: Series; gameIndex: number; question: string } | { error: string; status: number } {
  if (typeof raw !== "string" || !raw) return { error: "评审请求不完整。", status: 400 };
  if (raw.length > AI_REVIEW_MAX_BODY_BYTES) return { error: "评审请求过大。", status: 413 };
  let data: any;
  try { data = JSON.parse(raw); } catch { return { error: "评审请求格式不正确。", status: 400 }; }
  if (!data || typeof data !== "object" || !data.state) return { error: "评审请求不完整。", status: 400 };
  const series = R.normalize(data.state);
  const gameIndex = Number(data.gameIndex);
  if (!Number.isInteger(gameIndex) || gameIndex < 0 || gameIndex >= R.GAME_COUNT) return { error: "对局序号不对。", status: 400 };
  const game = series.games[gameIndex]!;
  if (!game.complete) return { error: "这一局 BP 还没完成。", status: 400 };
  const question = String(data.question ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 200);
  return { series, gameIndex, question };
}

export function buildMessages(series: Series, gameIndex: number, question: string, now = Date.now()) {
  const date = new Date(now).toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" });
  return [
    { role: "system", content: `今天是 ${date}（北京时间）。\n${AI_SYSTEM_PROMPT}` },
    { role: "user", content: buildReviewPrompt(series, gameIndex, question) },
  ];
}

export function buildDeepSeekBody(messages: { role: string; content: string }[]) {
  return {
    model: AI_REVIEW_MODEL,
    thinking: { type: "enabled" },
    tools: [{ type: "deepseek_web_search" }],
    safety_check: { level: "high" },
    messages,
  };
}

export function extractReviewResult(body: any): ReviewResult {
  if (!body || typeof body !== "object") throw new ReviewError("empty", "AI 评审没有返回可用结果。");
  if (body.error) throw new ReviewError("provider", typeof body.error === "string" ? body.error : body.error.message || "AI 评审失败。");
  const choice = body.choices?.[0];
  const message = choice?.message ?? {};
  const text = typeof message.content === "string" ? message.content.trim() : "";
  if (choice?.finish_reason === "content_filter") throw new ReviewError("content_filter", "内容审核没通过，换一局再试。");
  if (!text) throw new ReviewError("empty", "AI 评审没有生成内容。");
  const citations: ReviewResult["citations"] = [];
  const seen = new Set<string>();
  const addSource = (url: unknown, title: unknown) => {
    if (typeof url !== "string" || !url.startsWith("https://") || seen.has(url)) return;
    seen.add(url);
    citations.push({ url, title: typeof title === "string" && title ? title : url });
  };
  for (const item of message.annotations ?? []) addSource(item?.url_citation?.url ?? item?.url, item?.url_citation?.title);
  for (const step of message.server_tool_calls ?? []) for (const call of step.calls ?? []) for (const s of call.sources ?? []) addSource(s.url, s.title);
  return {
    provider: AI_REVIEW_MODEL,
    text,
    citations,
    searches: Number(body.usage?.server_tool_use?.tool_search ?? 0),
    finishReason: choice?.finish_reason || "stop",
  };
}

export async function reviewWithDeepSeek(opts: {
  apiKey: string | undefined;
  messages: { role: string; content: string }[];
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<ReviewResult> {
  const { apiKey, messages, fetchImpl = globalThis.fetch, timeoutMs = AI_REVIEW_TIMEOUT_MS } = opts;
  if (!apiKey) throw new ReviewError("unconfigured", "还没有配置 DeepSeek 密钥。", 503);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetchImpl(AI_REVIEW_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(buildDeepSeekBody(messages)),
      signal: controller.signal,
    });
  } catch (caught: any) {
    const aborted = caught?.name === "AbortError" || /aborted|timeout/i.test(String(caught?.message ?? caught));
    throw new ReviewError(aborted ? "timeout" : "network", aborted ? "AI 评审超时，请稍后再试。" : "暂时连不上 DeepSeek，请稍后再试。", 504);
  } finally {
    clearTimeout(timer);
  }
  const raw = await response.text();
  let body: any = null;
  try { body = raw ? JSON.parse(raw) : null; } catch { body = null; }
  if (!response.ok) throw new ReviewError("provider", `AI 评审请求失败（${response.status}）。`);
  return extractReviewResult(body ?? {});
}

/** 只把能给用户看的错误原因传出去，绝不带出密钥。 */
export function publicErrorMessage(error: any): string {
  const message = typeof error?.message === "string" ? error.message : "";
  if (!message || /Bearer|sk-|api[_-]?key/i.test(message)) return "AI 评审失败，请稍后再试。";
  return message;
}
