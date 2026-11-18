// 给 DeepSeek 的评审提示词。由服务器根据对局事实拼出来，浏览器不能塞任意文字进去。

import { checkupGame } from "./checkup.ts";
import { reviewDraft } from "./draft-eval.ts";
import { heroMeta, META_SUMMARY, pct, TIER_LABELS } from "./meta.ts";
import { colorName, stepsFor, teamOn, usedByTeam } from "./rules.ts";
import { TRAITS, TAG_LABELS } from "./traits.ts";
import { type Color, type Series, LANE_NAMES } from "./types.ts";

export const AI_SYSTEM_PROMPT = `你是王者荣耀 KPL 职业战队的 BP 教练，正在给队员做一局的赛后 BP 复盘。
你会拿到这一局的完整 BP、职业赛版本数据，以及按这些数据算出的逐手复盘。先用这些材料，
需要时再联网查最新版本改动和近期 KPL 里这些英雄的用法；结论要落到这一局的具体阵容上。
引用数字时带上样本，比如"年总 181 局里 BP 率 83%"；逐手复盘的结论可以反驳，但要说出理由。

输出格式（必须严格遵守）：
- 用简体中文，只用 Markdown 的二级标题（## ）、无序列表（- ）和加粗（**）。
- 禁止使用 LaTeX、公式、$ 符号、表格、代码块、emoji。
- 不要给胜率、百分比、打分或任何"指数"。
- 每条列表一两句话，全文 600 字以内。
- 严格按下面 5 个标题输出，不要加别的标题：
## 结论
（一两句话：哪边的 BP 更好，为什么）
## 蓝方怎么赢
## 红方怎么赢
## 关键的 Ban/Pick
（2–3 条：哪一手影响最大；如果有更好的选择，只能推荐当时还能选的英雄）
## 对局提醒
（对线、节奏、团战各一句）`;

function line(series: Series, gameIndex: number, color: Color): string {
  const game = series.games[gameIndex]!;
  const name = colorName(series, color, game);
  const bans = game[color].bans.map((b) => b ?? "空").join("、");
  const picks = game[color].picks
    .map((p) => (p.hero ? `${p.lane ? LANE_NAMES[p.lane] : "位置未定"} ${p.hero}` : "未选"))
    .join("，");
  return `${color === "blue" ? "蓝方" : "红方"}「${name}」\n- 禁用：${game.mode === "peak" ? "无（巅峰对决）" : bans}\n- 阵容：${picks}`;
}

function heroNotes(series: Series, gameIndex: number): string {
  const game = series.games[gameIndex]!;
  const heroes = [...game.blue.picks, ...game.red.picks].map((p) => p.hero).filter((h): h is string => Boolean(h));
  return heroes
    .map((h) => {
      const t = TRAITS[h];
      const m = heroMeta(h);
      const tags = t?.tags.map((x) => TAG_LABELS[x]).join("、") || "无标注";
      const stats = m.picks + m.bans
        ? `${TIER_LABELS[m.tier]}，BP 率 ${pct(m.presence)}，出场 ${m.picks} 局 ${m.wins} 胜，禁用 ${m.bans} 次`
        : "这个版本职业赛没出场";
      return `- ${h}：${stats}；特点：${tags}${t?.note ? `；机制：${t.note}` : ""}`;
    })
    .join("\n");
}

function stepNotes(series: Series, gameIndex: number): string {
  const review = reviewDraft(series, gameIndex);
  const lines = review.steps.map((st) => {
    const mark = st.verdict === "good" ? "好" : st.verdict === "bad" ? "问题" : "一般";
    return `${st.n}. ${st.color === "blue" ? "蓝" : "红"}${st.type === "ban" ? "禁" : "选"} ${st.hero ?? "空"}【${mark}】${st.notes.join("；")}${st.better.length ? `（当时可选：${st.better.join("、")}）` : ""}`;
  });
  const teams = (["blue", "red"] as Color[]).map((c) => {
    const t = review.teams[c];
    return `${t.name}：版本强势英雄 ${t.strongPicks.length} 个，好棋 ${t.good} 手，问题 ${t.bad} 手${t.wastedBans.length ? `，浪费 Ban 位 ${t.wastedBans.length} 个` : ""}`;
  });
  return [...lines, "", ...teams, review.key.length ? `关键手：第 ${review.key.map((k) => k.n).join("、")} 手` : "没有明显的关键失误"].join("\n");
}

/** 拼出用户消息：这一局的全部事实 + 本地体检结论。 */
export function buildReviewPrompt(series: Series, gameIndex: number, question = ""): string {
  const game = series.games[gameIndex]!;
  const order = stepsFor(game)
    .slice(0, game.stepIndex)
    .map((step, i) => {
      const hero = step.type === "ban" ? game[step.team].bans[step.slot] : game[step.team].picks[step.slot]?.hero;
      return `${i + 1}. ${step.team === "blue" ? "蓝" : "红"}${step.type === "ban" ? "禁" : "选"} ${hero ?? "（空）"}`;
    })
    .join("\n");
  const used = (["blue", "red"] as Color[])
    .map((c) => {
      const list = [...usedByTeam(series, teamOn(game, c), gameIndex)];
      return `${colorName(series, c, game)}前面几局已用（本局不能再选）：${list.length ? list.join("、") : "无"}`;
    })
    .join("\n");
  const check = checkupGame(game, { blue: colorName(series, "blue", game), red: colorName(series, "red", game) });
  const problems = (["blue", "red"] as Color[])
    .map((c) => {
      const t = check.teams[c];
      const bad = t.checks.filter((k) => !k.ok).map((k) => `${k.label}：${k.detail}`);
      return `${t.name}：${t.style}，${t.curve === "均衡" ? "强势期均衡" : `${t.curve}强`}。${bad.length ? `问题：${bad.join("；")}` : "结构上没有明显缺口"}`;
    })
    .join("\n");

  return [
    `KPL 赛制 BO7 全局 BP，第 ${gameIndex + 1} 局${game.mode === "peak" ? "（巅峰对决：没有 Ban，全英雄可选）" : ""}。`,
    "",
    line(series, gameIndex, "blue"),
    line(series, gameIndex, "red"),
    "",
    "BP 顺序：",
    order || "（还没开始）",
    "",
    game.mode === "peak" ? "" : `全局 BP 限制：\n${used}\n`,
    `版本数据（${META_SUMMARY.current.label} ${META_SUMMARY.current.games} 局，${META_SUMMARY.current.patch}，来源：腾讯官方赛事数据）：`,
    heroNotes(series, gameIndex),
    "",
    "逐手复盘（按上面的版本数据和全局 BP 规则算出，可以反驳）：",
    stepNotes(series, gameIndex),
    "",
    "本地体检的结论（参考，可以反驳）：",
    problems,
    question ? `\n用户追问：${question}` : "",
  ]
    .filter((x) => x !== null)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
