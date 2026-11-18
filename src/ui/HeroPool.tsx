import { useMemo } from "preact/hooks";
import * as R from "../../shared/rules.ts";
import { HEROES, aliasesOf, heroByName } from "../../shared/heroes.ts";
import { traitsOf, TAG_LABELS } from "../../shared/traits.ts";
import { heroMeta, pct, TIER_LABELS } from "../../shared/meta.ts";
import { type Lane, LANES, LANE_NAMES } from "../../shared/types.ts";
import { canPick, featureOn, seriesOf, waitReason } from "../derive.ts";
import { setState, useApp } from "../store.ts";
import { cancelPending, confirmPick, tapHero } from "../actions.ts";
import { Avatar } from "./Avatar.tsx";

const SEARCH_TEXT = new Map(HEROES.map((h) => [h.name, [h.name, ...aliasesOf(h.name)].join(" ").toLowerCase()]));

export function HeroPool() {
  const series = useApp(seriesOf);
  const lane = useApp((s) => s.lane);
  const query = useApp((s) => s.query);
  const onlyAvailable = useApp((s) => s.onlyAvailable);
  const pending = useApp((s) => s.pending);
  const myTurn = useApp(canPick);
  const wait = useApp(waitReason);
  const showMeta = useApp((s) => featureOn(s, "pool"));
  const step = R.currentStep(series);

  const statuses = useMemo(() => new Map(HEROES.map((h) => [h.name, R.heroStatus(series, h.name)])), [series]);
  const q = query.trim().toLowerCase();
  const heroes = HEROES.filter((h) => {
    if (q && !SEARCH_TEXT.get(h.name)!.includes(q)) return false;
    if (lane !== "all" && !h.lanes.includes(lane)) return false;
    if (onlyAvailable && !statuses.get(h.name)!.ok) return false;
    return true;
  });
  const pendingHero = heroByName(pending);
  const verb = step?.type === "ban" ? "禁用" : "选择";

  return (
    <section class={`pool ${myTurn ? "my-turn" : "not-my-turn"}`} aria-label="英雄池">
      <div class="pool-tools">
        <input
          class="search"
          type="search"
          value={query}
          placeholder="搜英雄，比如 马超、成吉思汗"
          aria-label="搜索英雄"
          onInput={(e) => setState({ query: (e.target as HTMLInputElement).value })}
        />
        <div class="lane-tabs" role="tablist" aria-label="按分路筛选">
          {(["all", ...LANES] as (Lane | "all")[]).map((key) => (
            <button key={key} role="tab" aria-selected={lane === key} class={lane === key ? "on" : ""} onClick={() => setState({ lane: key })}>
              {key === "all" ? "全部" : LANE_NAMES[key]}
            </button>
          ))}
        </div>
        <label class="toggle">
          <input type="checkbox" checked={onlyAvailable} onChange={(e) => setState({ onlyAvailable: (e.target as HTMLInputElement).checked })} />
          只看能选的
        </label>
      </div>

      <div class="grid" role="listbox" aria-label="英雄">
        {heroes.map((h) => {
          const st = statuses.get(h.name)!;
          const selected = pending === h.name;
          return (
            <button
              key={h.name}
              role="option"
              aria-selected={selected}
              aria-disabled={!st.ok}
              aria-label={h.name}
              aria-description={st.ok ? undefined : st.reason}
              class={`hero ${st.ok ? "" : "off"} ${selected ? "selected" : ""}`}
              onClick={() => tapHero(h.name)}
              title={st.ok ? h.name : `${h.name}：${st.reason}`}
            >
              <Avatar name={h.name} />
              {showMeta && (heroMeta(h.name).tier === "S" || heroMeta(h.name).tier === "A") && <em class={`tier tier-${heroMeta(h.name).tier}`} title={TIER_LABELS[heroMeta(h.name).tier]}>{heroMeta(h.name).tier}</em>}
              <span class="hero-name">{h.name}</span>
              {!st.ok && <span class="hero-reason">{st.reason}</span>}
            </button>
          );
        })}
        {!heroes.length && <p class="empty">没有符合条件的英雄，换个关键词或分路试试。</p>}
      </div>

      <footer class={`confirm ${pendingHero ? "show" : ""} ${step?.team ?? ""}`}>
        {pendingHero ? (
          <>
            <Avatar name={pendingHero.name} />
            <div class="confirm-info">
              <strong>{pendingHero.name}</strong>
              <span>
                {!showMeta ? pendingHero.roles.join("/") : (() => {
                  const m = heroMeta(pendingHero.name);
                  return m.picks + m.bans > 0
                    ? `职业赛 BP 率 ${pct(m.presence)}，出场 ${m.picks} 局 ${m.wins} 胜`
                    : "这个版本职业赛没出场";
                })()}
                ，{pendingHero.lanes.map((l) => LANE_NAMES[l]).join("、")}
                {traitsOf(pendingHero.name).tags.length ? `，擅长${traitsOf(pendingHero.name).tags.slice(0, 3).map((t) => TAG_LABELS[t]).join("、")}` : ""}
              </span>
            </div>
            <button class="btn" onClick={cancelPending}>取消</button>
            <button class={`btn btn-confirm ${step?.type ?? ""}`} onClick={confirmPick}>确认{verb}</button>
          </>
        ) : (
          <p class="confirm-hint">{myTurn ? `点英雄预选，再点一次或按回车确认${verb}` : wait}</p>
        )}
      </footer>
    </section>
  );
}
