import { useEffect } from "preact/hooks";
import * as R from "../../shared/rules.ts";
import { reviewing, seriesOf, myColor } from "../derive.ts";
import { getState, useApp } from "../store.ts";
import { cancelPending, confirmPick, undo } from "../actions.ts";
import { TopBar } from "./TopBar.tsx";
import { PhaseStrip } from "./PhaseStrip.tsx";
import { TeamColumn } from "./TeamColumn.tsx";
import { HeroPool } from "./HeroPool.tsx";
import { ResultPanel } from "./ResultPanel.tsx";
import { Dialogs } from "./Dialogs.tsx";

function Toasts() {
  const toasts = useApp((s) => s.toasts);
  return (
    <div class="toasts" role="status" aria-live="polite">
      {toasts.map((t) => <div key={t.id} class={`toast ${t.tone}`}>{t.text}</div>)}
    </div>
  );
}

function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable));
}

export function App() {
  const series = useApp(seriesOf);
  const isReview = useApp(reviewing);
  const mine = useApp(myColor);
  const dialogOpen = useApp((s) => Boolean(s.dialog));
  const showPool = !isReview && !R.currentGame(series).complete;
  const step = R.currentStep(series);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (getState().dialog || typing(e.target)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo();
      } else if (e.key === "Escape") cancelPending();
      else if (e.key === "Enter" && getState().pending && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        confirmPick();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div class={`app turn-${step && !isReview ? step.team : "none"} ${mine ? `me-${mine}` : ""}`} aria-hidden={dialogOpen ? "true" : undefined}>
      <TopBar />
      <PhaseStrip />
      <main class="board">
        <TeamColumn color="blue" />
        {showPool ? <HeroPool /> : <ResultPanel />}
        <TeamColumn color="red" />
      </main>
      <Toasts />
    </div>
  );
}

export function Root() {
  return (
    <>
      <App />
      <Dialogs />
    </>
  );
}
