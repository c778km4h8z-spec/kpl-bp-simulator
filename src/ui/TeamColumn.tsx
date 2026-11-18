import { useState } from "preact/hooks";
import * as R from "../../shared/rules.ts";
import { heroByName } from "../../shared/heroes.ts";
import { type Color, LANES, LANE_NAMES } from "../../shared/types.ts";
import { myColor, myTeam, reviewing, seriesOf, shownGame } from "../derive.ts";
import { setState, useApp } from "../store.ts";
import { setLane } from "../actions.ts";
import { Avatar } from "./Avatar.tsx";

export function TeamColumn({ color }: { color: Color }) {
  const series = useApp(seriesOf);
  const game = useApp(shownGame);
  const isReview = useApp(reviewing);
  const mine = useApp(myColor);
  const me = useApp(myTeam);
  const online = useApp((s) => Boolean(s.online));
  const [laneMenu, setLaneMenu] = useState<number | null>(null);

  const team = R.teamOn(game, color);
  const step = isReview ? null : R.currentStep(series);
  const active = step?.team === color;
  const editable = !isReview && (!online || mine === color);
  const board = game[color];

  return (
    <aside class={`team team-${color} ${active ? "is-active" : ""} ${online && mine === color ? "is-mine" : ""}`} aria-label={`${color === "blue" ? "蓝方" : "红方"} ${R.teamName(series, team)}`}>
      <header class="team-head">
        <span class="side-tag">{color === "blue" ? "蓝" : "红"}</span>
        <div class="team-name">
          <strong>{R.teamName(series, team)}</strong>
          <small>
            {team} 队{online && me === team ? "（你）" : ""}
          </small>
        </div>
        {(!online || me === team) && (
          <button class="btn ghost small" onClick={() => setState({ dialog: { kind: "rename", team } })}>改名</button>
        )}
      </header>

      {game.mode === "normal" && (
        <div class="bans" aria-label="禁用">
          {board.bans.map((hero, i) => {
            const now = step?.type === "ban" && step.team === color && step.slot === i;
            const passed = R.stepsFor(game).findIndex((s) => s.type === "ban" && s.team === color && s.slot === i) < game.stepIndex;
            return (
              <div key={i} class={`ban ${hero ? "filled" : ""} ${now ? "now" : ""}`} title={hero ?? (passed ? "空 Ban" : `Ban ${i + 1}`)}>
                {hero ? <Avatar key={hero} name={hero} size="sm" /> : <span>{passed ? "空" : i + 1}</span>}
              </div>
            );
          })}
        </div>
      )}

      <ol class="picks" aria-label="阵容">
        {board.picks.map((pick, i) => {
          const now = step?.type === "pick" && step.team === color && step.slot === i;
          return (
            <li key={i} class={`pick ${pick.hero ? "filled" : ""} ${now ? "now" : ""}`}>
              {/* key 换成英雄名：新英雄落位时重新挂载，播放一次锁定动画（对手的选择也会播）。 */}
              {pick.hero ? <Avatar key={pick.hero} name={pick.hero} size="lg" /> : <span class="pick-empty">{i + 1}</span>}
              <div class="pick-body">
                <strong>{pick.hero ?? (now ? "选择中…" : "")}</strong>
                {pick.hero && (
                  <button
                    class={`lane-chip ${pick.lane ? `lane-${pick.lane}` : ""} ${pick.lane && !heroByName(pick.hero)?.lanes.includes(pick.lane) ? "off" : ""}`}
                    disabled={!editable}
                    onClick={() => setLaneMenu(laneMenu === i ? null : i)}
                    aria-expanded={laneMenu === i}
                    title={editable ? "点击调整分路" : undefined}
                  >
                    {pick.lane ? LANE_NAMES[pick.lane] : "选分路"}
                  </button>
                )}
              </div>
              {laneMenu === i && editable && (
                <div class="lane-menu" role="menu">
                  {LANES.map((lane) => (
                    <button
                      key={lane}
                      role="menuitemradio"
                      aria-checked={pick.lane === lane}
                      class={`lane-${lane} ${heroByName(pick.hero)?.lanes.includes(lane) ? "fit" : ""}`}
                      onClick={() => { setLaneMenu(null); setLane(color, i, lane); }}
                    >
                      {LANE_NAMES[lane]}
                    </button>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </aside>
  );
}
