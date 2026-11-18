import * as R from "../../shared/rules.ts";
import { seriesOf, shownIndex, myTeam } from "../derive.ts";
import { setState, useApp } from "../store.ts";
import { undo, viewGame } from "../actions.ts";
import { toggleMusic } from "../music.ts";
import { MoreMenu } from "./MoreMenu.tsx";

export function TopBar() {
  const series = useApp(seriesOf);
  const shown = useApp(shownIndex);
  const online = useApp((s) => s.online);
  const me = useApp(myTeam);
  const music = useApp((s) => s.music);
  const score = R.score(series);
  const phase = R.phaseOf(series);

  const gameState = (i: number) => {
    const g = series.games[i]!;
    if (g.winner) return `done win-${g.winner}`;
    if (i === series.gameIndex) return "current";
    return "locked";
  };
  const undoLabel = online ? (online.room?.pendingUndo?.by === me && me ? "收回撤销" : "申请撤销") : "撤销";

  return (
    <header class="topbar">
      <div class="brand">
        <span class="brand-mark" aria-hidden="true" />
        <div>
          <h1>KPL BP 模拟器</h1>
          <p>BO7 全局 BP</p>
        </div>
      </div>

      <div class="scoreboard" aria-label="系列赛比分">
        <span class={`sb-team ${me === "A" ? "is-me" : ""}`}>{series.teams.A.name}</span>
        <span class="sb-score">
          <b>{score.A}</b>
          <i>:</i>
          <b>{score.B}</b>
        </span>
        <span class={`sb-team ${me === "B" ? "is-me" : ""}`}>{series.teams.B.name}</span>
        {phase.kind === "over" && <span class="sb-champion">{R.teamName(series, phase.champion)} 夺冠</span>}
      </div>

      <nav class="games" aria-label="对局">
        {series.games.map((g, i) => (
          <button
            key={i}
            class={`game-tab ${gameState(i)} ${i === shown ? "shown" : ""}`}
            onClick={() => viewGame(i)}
            aria-current={i === shown ? "page" : undefined}
            title={g.winner ? `${R.teamName(series, g.winner)} 胜` : i === series.gameIndex ? "当前局" : "未开始"}
          >
            {i === 6 ? "巅峰" : `G${i + 1}`}
            {g.winner && <small>{g.winner}</small>}
          </button>
        ))}
      </nav>

      <div class="top-actions">
        <button class="btn" onClick={undo}>{undoLabel}</button>
        <button class={`btn ${online ? "btn-live" : "btn-gold"}`} onClick={() => setState({ dialog: { kind: online ? "room" : "online" } })}>
          {online ? (online.connected ? `房间 ${online.code}` : "重连中…") : "联机对战"}
        </button>
        <button class={`btn icon ${music ? "on" : ""}`} onClick={toggleMusic} title={music ? "关闭音乐" : "播放 BP 音乐"} aria-label="背景音乐">
          {music ? "♫" : "♪"}
        </button>
        <MoreMenu />
      </div>
    </header>
  );
}
