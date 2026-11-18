import { useState } from "preact/hooks";
import * as R from "../../shared/rules.ts";
import { checkupGame, type TeamCheckup } from "../../shared/checkup.ts";
import { type Color, LANE_NAMES } from "../../shared/types.ts";
import { aiKey, canControl, myTeam, reviewing, seriesOf, shownGame, shownIndex } from "../derive.ts";
import { useApp } from "../store.ts";
import { chooseSide, newSeries, requestAiReview, setWinner } from "../actions.ts";
import { parseMarkdown, type Inline } from "../lib/markdown.ts";
import { onlineAvailable } from "../online.ts";
import { Avatar } from "./Avatar.tsx";

function Flow() {
  const series = useApp(seriesOf);
  const me = useApp(myTeam);
  const control = useApp(canControl);
  const online = useApp((s) => Boolean(s.online));
  const phase = R.phaseOf(series);
  const game = R.currentGame(series);
  const name = (t: "A" | "B") => R.teamName(series, t);
  const colorTeam = (c: Color) => R.teamOn(game, c);

  if (phase.kind === "result" || phase.kind === "side") {
    const loser = phase.kind === "side" ? phase.loser : null;
    const canChoose = loser && (!online || me === loser);
    return (
      <div class="flow">
        <div class="flow-step">
          <h3>第 {series.gameIndex + 1} 局谁赢了？</h3>
          <div class="winner-pick">
            {(["blue", "red"] as Color[]).map((c) => (
              <button
                key={c}
                class={`btn winner ${c} ${game.winner === colorTeam(c) ? "chosen" : ""}`}
                disabled={online && !control}
                onClick={() => setWinner(colorTeam(c))}
              >
                {name(colorTeam(c))} 胜
              </button>
            ))}
          </div>
          {game.winner && <p class="hint">选边之前都可以改。</p>}
        </div>
        {loser && (
          <div class="flow-step">
            <h3>{name(loser)} 输了，由 {name(loser)} 选下一局的边</h3>
            {canChoose ? (
              <div class="side-pick">
                <button class="btn side blue" onClick={() => chooseSide("blue")}>执蓝进入第 {phase.kind === "side" ? phase.nextIndex + 1 : ""} 局</button>
                <button class="btn side red" onClick={() => chooseSide("red")}>执红进入第 {phase.kind === "side" ? phase.nextIndex + 1 : ""} 局</button>
              </div>
            ) : (
              <p class="hint">等 {name(loser)} 选边…</p>
            )}
            {phase.kind === "side" && phase.nextIndex === 6 && <p class="hint">下一局是巅峰对决：没有 Ban，全英雄可选。</p>}
          </div>
        )}
      </div>
    );
  }
  if (phase.kind === "over") {
    return (
      <div class="flow over">
        <h3>{name(phase.champion)} 赢下系列赛，比分 {R.score(series).A} : {R.score(series).B}</h3>
        {(!online || control) && <button class="btn btn-gold" onClick={newSeries}>再来一轮 BO7</button>}
      </div>
    );
  }
  return null;
}

function TeamCard({ team }: { team: TeamCheckup }) {
  const bad = team.checks.filter((c) => !c.ok);
  return (
    <div class={`check-team ${team.color}`}>
      <header>
        <strong>{team.name}</strong>
        <span class="chip">{team.style}</span>
        <span class="chip">{team.curve === "均衡" ? "强势期均衡" : `${team.curve}强`}</span>
      </header>
      <ul class="lineup">
        {team.lineup.map((p) => (
          <li key={p.hero} class={p.laneOk ? "" : "off"}>
            <Avatar name={p.hero} size="sm" />
            <span>{p.hero}</span>
            <small>{p.lane ? LANE_NAMES[p.lane] : "未定"}</small>
          </li>
        ))}
      </ul>
      <ul class="checks">
        {team.checks.map((c) => (
          <li key={c.label} class={c.ok ? "ok" : "warn"}>
            <b>{c.ok ? "✓" : "!"}</b>
            <span>
              <em>{c.label}</em>
              {c.ok ? "" : c.detail}
            </span>
          </li>
        ))}
      </ul>
      {!bad.length && <p class="hint">结构上没有明显缺口。</p>}
    </div>
  );
}

function renderInline(parts: Inline[]) {
  return parts.map((p, i) =>
    p.href ? <a key={i} href={p.href} target="_blank" rel="noreferrer noopener">{p.text}</a> : p.bold ? <strong key={i}>{p.text}</strong> : <span key={i}>{p.text}</span>,
  );
}

function AiReview({ index }: { index: number }) {
  const series = useApp(seriesOf);
  const enabled = useApp((s) => s.prefs.ai);
  const ai = useApp((s) => s.ai);
  const [question, setQuestion] = useState("");
  if (!enabled) return null;
  const view = ai[aiKey(series, index)];
  if (!onlineAvailable()) return <p class="hint ai-note">AI 评审需要通过网站打开（本地文件不能调用服务器）。</p>;

  return (
    <section class="ai">
      <header class="ai-head">
        <h3>AI 教练评审</h3>
        <span class="hint">DeepSeek 联网分析，点了才会请求，每个网络每天 20 次</span>
      </header>
      {view?.status === "done" && (
        <article class="ai-body">
          {parseMarkdown(view.text ?? "").map((b, i) =>
            b.kind === "heading" ? <h4 key={i}>{renderInline(b.text)}</h4>
              : b.kind === "list" ? (b.ordered ? <ol key={i}>{b.items.map((it, j) => <li key={j}>{renderInline(it)}</li>)}</ol> : <ul key={i}>{b.items.map((it, j) => <li key={j}>{renderInline(it)}</li>)}</ul>)
              : <p key={i}>{renderInline(b.text)}</p>,
          )}
          {Boolean(view.citations?.length) && (
            <details class="sources">
              <summary>参考来源（{view.citations!.length}）</summary>
              <ul>{view.citations!.map((c) => <li key={c.url}><a href={c.url} target="_blank" rel="noreferrer noopener">{c.title}</a></li>)}</ul>
            </details>
          )}
        </article>
      )}
      {view?.status === "error" && <p class="ai-error">{view.error}</p>}
      <form
        class="ai-ask"
        onSubmit={(e) => { e.preventDefault(); requestAiReview(index, question); }}
      >
        <input
          class="search"
          maxLength={200}
          value={question}
          placeholder="想重点问什么？可以不填"
          onInput={(e) => setQuestion((e.target as HTMLInputElement).value)}
        />
        <button class="btn btn-gold" disabled={view?.status === "loading"} type="submit">
          {view?.status === "loading" ? "分析中，约 20–40 秒…" : view?.status === "done" ? "重新评审" : "让 AI 评审这一局"}
        </button>
      </form>
      {view?.remaining != null && <p class="hint">今天还能用 {view.remaining} 次</p>}
    </section>
  );
}

export function ResultPanel() {
  const series = useApp(seriesOf);
  const game = useApp(shownGame);
  const index = useApp(shownIndex);
  const isReview = useApp(reviewing);
  const check = checkupGame(game, { blue: R.colorName(series, "blue", game), red: R.colorName(series, "red", game) });

  return (
    <section class="result" aria-label="本局结果">
      {!isReview && <Flow />}
      <section class="checkup">
        <header class="checkup-head">
          <h3>第 {index + 1} 局阵容体检</h3>
          <span class="hint">只看阵容结构，不算胜率</span>
        </header>
        {check.points.length > 0 && (
          <ul class="points">
            {check.points.map((p) => <li key={p}>{p}</li>)}
          </ul>
        )}
        <div class="check-teams">
          <TeamCard team={check.teams.blue} />
          <TeamCard team={check.teams.red} />
        </div>
      </section>
      <AiReview index={index} />
    </section>
  );
}
