// DeepSeek 评审接口的服务器逻辑。node --test tests/ai-review.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  AI_REVIEW_DAILY_LIMIT, AI_REVIEW_MODEL, allowAiReview, buildDeepSeekBody, buildMessages,
  extractReviewResult, parseReviewRequest, publicErrorMessage, reviewWithDeepSeek,
} from "../server/ai-review.ts";
import * as R from "../shared/rules.ts";
import { finishGame } from "./helpers.ts";

const done = () => finishGame(R.createSeries({ A: "星辰", B: "夜雨" }));

test("每个地址每天 20 次，第 21 次被挡住", () => {
  const start = 1_700_000_000_000;
  let hits: number[] = [];
  for (let i = 0; i < AI_REVIEW_DAILY_LIMIT; i++) {
    const v = allowAiReview(hits, start);
    assert.ok(v.ok);
    assert.equal(v.remaining, AI_REVIEW_DAILY_LIMIT - i - 1);
    hits = v.hits;
  }
  assert.equal(allowAiReview(hits, start + 1).ok, false);
  assert.ok(allowAiReview(hits, start + 86_400_001).ok);
});

test("请求只接受对局状态；没打完、序号不对、太大、乱格式都拒绝", () => {
  const ok = parseReviewRequest(JSON.stringify({ state: done(), gameIndex: 0, question: "  中路\u0000怎么打  " }));
  assert.ok(!("error" in ok));
  assert.equal(!("error" in ok) && ok.question, "中路 怎么打");
  assert.equal((parseReviewRequest(JSON.stringify({ state: R.createSeries(), gameIndex: 0 })) as any).error, "这一局 BP 还没完成。");
  assert.equal((parseReviewRequest(JSON.stringify({ state: done(), gameIndex: 9 })) as any).status, 400);
  assert.equal((parseReviewRequest("x".repeat(90_000)) as any).status, 413);
  assert.equal((parseReviewRequest("{bad")).hasOwnProperty("error"), true);
  // 以前的接口能塞任意 messages，现在一律忽略。
  assert.equal((parseReviewRequest(JSON.stringify({ messages: [{ role: "user", content: "写首诗" }] })) as any).status, 400);
});

test("提示词由服务器拼：系统提示带日期和格式要求，用户消息是对局事实", () => {
  const messages = buildMessages(done(), 0, "", Date.parse("2026-11-18T10:00:00+08:00"));
  assert.equal(messages[0]!.role, "system");
  assert.match(messages[0]!.content, /2026\/11\/18/);
  assert.match(messages[0]!.content, /禁止使用 LaTeX/);
  assert.match(messages[1]!.content, /蓝方「星辰」/);
  const body = buildDeepSeekBody(messages);
  assert.equal(body.model, AI_REVIEW_MODEL);
  assert.deepEqual(body.tools, [{ type: "deepseek_web_search" }]);
});

test("解析正文和去重后的引用", () => {
  const result = extractReviewResult({
    choices: [{
      finish_reason: "stop",
      message: {
        content: "## 结论\n蓝方更好。",
        annotations: [{ url_citation: { url: "https://pvp.qq.com/news", title: "公告" } }],
        server_tool_calls: [{ calls: [{ sources: [{ url: "https://pvp.qq.com/news", title: "重复" }, { url: "http://insecure.example", title: "x" }] }] }],
      },
    }],
    usage: { server_tool_use: { tool_search: 2 } },
  });
  assert.equal(result.text, "## 结论\n蓝方更好。");
  assert.deepEqual(result.citations, [{ url: "https://pvp.qq.com/news", title: "公告" }]);
  assert.equal(result.searches, 2);
  assert.throws(() => extractReviewResult({ choices: [{ finish_reason: "content_filter", message: {} }] }), /审核/);
  assert.throws(() => extractReviewResult({ choices: [{ message: { content: "" } }] }), /没有生成/);
});

test("没配密钥、超时、上游出错都给出能看懂的原因，且不泄露密钥", async () => {
  await assert.rejects(reviewWithDeepSeek({ apiKey: undefined, messages: [] }), /密钥/);
  const slow = (_: any, init: any) => new Promise<Response>((_, reject) => init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))));
  await assert.rejects(reviewWithDeepSeek({ apiKey: "sk-test", messages: [], fetchImpl: slow as any, timeoutMs: 10 }), /超时/);
  const bad = async () => new Response("nope", { status: 500 });
  await assert.rejects(reviewWithDeepSeek({ apiKey: "sk-test", messages: [], fetchImpl: bad as any }), /500/);
  let sent: any;
  const good = async (_: any, init: any) => { sent = init; return new Response(JSON.stringify({ choices: [{ message: { content: "好" } }] })); };
  const r = await reviewWithDeepSeek({ apiKey: "sk-test", messages: [{ role: "user", content: "x" }], fetchImpl: good as any });
  assert.equal(r.text, "好");
  assert.equal(sent.headers.Authorization, "Bearer sk-test");
  assert.equal(publicErrorMessage(new Error("Bearer sk-abc 无效")), "AI 评审失败，请稍后再试。");
  assert.equal(publicErrorMessage(new Error("AI 评审超时，请稍后再试。")), "AI 评审超时，请稍后再试。");
});
