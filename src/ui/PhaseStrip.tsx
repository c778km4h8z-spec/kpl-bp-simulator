import { useEffect, useState } from "preact/hooks";
import * as R from "../../shared/rules.ts";
import type { Step } from "../../shared/types.ts";
import { myTeam, reviewing, seriesOf, shownGame, shownIndex, waitReason } from "../derive.ts";
import { useApp } from "../store.ts";
import { answerUndo } from "../actions.ts";
import { shortName } from "../lib/images.ts";

function Countdown() {
  const deadline = useApp((s) => s.online?.room?.deadline ?? null);
  const skew = useApp((s) => s.online?.clockSkew ?? 0);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!deadline) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [deadline]);
  if (!deadline) return null;
  const left = Math.max(0, Math.ceil((deadline - (now + skew)) / 1000));
  return <span class={`countdown ${left <= 10 ? "urgent" : ""}`} aria-live="off">{left}</span>;
}

function stepValue(game: ReturnType<typeof shownGame>, step: Step): string | null {
  return step.type === "ban" ? game[step.team].bans[step.slot] ?? null : game[step.team].picks[step.slot]?.hero ?? null;
}

export function PhaseStrip() {
  const series = useApp(seriesOf);
  const game = useApp(shownGame);
  const index = useApp(shownIndex);
  const isReview = useApp(reviewing);
  const wait = useApp(waitReason);
  const pendingUndo = useApp((s) => s.online?.room?.pendingUndo ?? null);
  const me = useApp(myTeam);

  const steps = R.stepsFor(game);
  const step = isReview ? null : R.currentStep(series);
  const phase = R.phaseOf(series);
  const actor = step ? R.colorName(series, step.team, game) : "";

  let title: string;
  let sub: string;
  let tone: string;
  if (step) {
    tone = step.team;
    title = `${step.team === "blue" ? "蓝方" : "红方"} ${step.type === "ban" ? `禁用 ${step.slot + 1}` : `选人 ${step.slot + 1}`}`;
    sub = wait || `轮到 ${actor}${game.mode === "peak" ? "，巅峰对决全英雄可选" : ""}`;
  } else if (isReview) {
    tone = "neutral";
    title = `第 ${index + 1} 局回看`;
    sub = game.winner ? `${R.teamName(series, game.winner)} 获胜` : "没有记录胜负";
  } else if (phase.kind === "result") {
    tone = "gold";
    title = "BP 完成";
    sub = "录入这一局的胜负";
  } else if (phase.kind === "side") {
    tone = "gold";
    title = `${R.teamName(series, phase.loser)} 选边`;
    sub = me && me !== phase.loser ? "等败方选择下一局执蓝还是执红" : "败方决定下一局执蓝还是执红";
  } else {
    tone = "gold";
    title = phase.kind === "over" ? `${R.teamName(series, phase.champion)} 赢下系列赛` : "";
    sub = `最终比分 ${R.score(series).A} : ${R.score(series).B}`;
  }

  return (
    <section class={`phase tone-${tone}`} aria-live="polite">
      <div class="phase-main">
        <div class="phase-title">
          <strong key={`${index}-${game.stepIndex}-${phase.kind}`}>{title}</strong>
          <span>{sub}</span>
        </div>
        <Countdown />
        {pendingUndo && me && pendingUndo.by !== me && (
          <div class="undo-ask" role="alert">
            <span>对方想撤销上一步</span>
            <button class="btn btn-gold" onClick={() => answerUndo(true)}>同意</button>
            <button class="btn" onClick={() => answerUndo(false)}>拒绝</button>
          </div>
        )}
      </div>
      <ol class="track" aria-label="BP 进度">
        {steps.map((st, i) => {
          const value = stepValue(game, st);
          const state = i < game.stepIndex ? "done" : i === game.stepIndex && !game.complete ? "now" : "todo";
          return (
            <li key={i} class={`cell ${st.team} ${st.type} ${state}`} title={`${st.label}${value ? `：${value}` : ""}`}>
              {state === "done" ? (value ? shortName(value) : "空") : st.type === "ban" ? "禁" : "选"}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
