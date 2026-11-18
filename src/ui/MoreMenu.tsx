import { useEffect, useRef, useState } from "preact/hooks";
import { getState, setState } from "../store.ts";
import { exportJson, resetLocal } from "../actions.ts";

export function MoreMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", esc); };
  }, [open]);

  const item = (label: string, run: () => void, danger = false) => (
    <button role="menuitem" class={danger ? "danger" : ""} onClick={() => { setOpen(false); run(); }}>{label}</button>
  );
  const online = Boolean(getState().online);

  return (
    <div class="more" ref={ref}>
      <button class="btn icon" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} title="更多" aria-label="更多">⋯</button>
      {open && (
        <div class="menu" role="menu">
          {item("设置", () => setState({ dialog: { kind: "settings" } }))}
          {item("导出记录", exportJson)}
          {!online && item("导入记录", () => setState({ dialog: { kind: "import" } }))}
          {!online && item("清空重来", () => setState({
            dialog: { kind: "confirm", title: "清空整个 BO7？", message: "所有对局的 Ban/Pick 和比分都会清空，不能恢复。", confirm: "清空", danger: true, onConfirm: resetLocal },
          }), true)}
        </div>
      )}
    </div>
  );
}
