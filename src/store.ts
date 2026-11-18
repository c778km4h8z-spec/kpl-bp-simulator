// 整个页面只有一个状态仓库。组件用 useApp() 订阅需要的那一小块。
import { useEffect, useState } from "preact/hooks";
import type { PublicRoom, Seat } from "../shared/protocol.ts";
import type { Lane, Series } from "../shared/types.ts";
import { createSeries, normalize, validate } from "../shared/rules.ts";
import { load, loadJson, save } from "./lib/storage.ts";

export const STORAGE_KEY = "wzry-kpl-bp-simulator-v1";
const PREFS_KEY = "wzry-bp-prefs-v2";

export interface OnlineView {
  code: string;
  seat: Seat | null;
  connected: boolean;
  /** 第一次连上之前为 null。 */
  room: PublicRoom | null;
  /** 本地先走一步的预测状态；服务器回话后清掉。让操作不用等网络。 */
  optimistic: { state: Series; actionId: string } | null;
  /** 服务器时钟减本机时钟，用来算倒计时。 */
  clockSkew: number;
}

export interface AiView {
  status: "loading" | "done" | "error";
  text?: string;
  citations?: { url: string; title: string }[];
  error?: string;
  remaining?: number | null;
}

export interface Toast {
  id: number;
  text: string;
  tone: "info" | "warn";
}

export type Dialog =
  | { kind: "online" }
  | { kind: "room" }
  | { kind: "join"; code: string }
  | { kind: "settings" }
  | { kind: "confirm"; title: string; message: string; confirm: string; danger?: boolean; onConfirm: () => void; cancel?: string; onCancel?: () => void }
  | { kind: "rename"; team: "A" | "B" }
  | { kind: "import" };

export interface Prefs {
  images: boolean;
  ai: boolean;
  /** 单机时的逐手复盘开关；联机时以房间设置为准。 */
  review: boolean;
  /** 单机时英雄池版本数据的开关；联机时以房间设置为准。 */
  pool: boolean;
  musicVolume: number;
  name: string;
}

export interface AppState {
  local: Series;
  localUndo: Series[];
  online: OnlineView | null;
  /** 正在回看的已完成局；null 表示看当前局。 */
  viewIndex: number | null;
  pending: string | null;
  lane: Lane | "all";
  query: string;
  onlyAvailable: boolean;
  prefs: Prefs;
  music: boolean;
  dialog: Dialog | null;
  toasts: Toast[];
  ai: Record<string, AiView>;
}

function initialLocal(): { series: Series; notice: string | null } {
  const raw = load(STORAGE_KEY);
  if (!raw) return { series: createSeries(), notice: null };
  try {
    const parsed = JSON.parse(raw);
    const verdict = validate(parsed);
    if (verdict.ok) return { series: normalize(parsed), notice: null };
    save(`${STORAGE_KEY}-broken-${Date.now()}`, raw);
    return { series: createSeries(), notice: `本地存档有问题（${verdict.problems[0]?.message}），已另存备份并重新开始。` };
  } catch {
    return { series: createSeries(), notice: "本地存档读不出来，已重新开始。" };
  }
}

const boot = initialLocal();
const defaultPrefs: Prefs = { images: true, ai: true, review: true, pool: true, musicVolume: 0.32, name: "" };

let state: AppState = {
  local: boot.series,
  localUndo: [],
  online: null,
  viewIndex: null,
  pending: null,
  lane: "all",
  query: "",
  onlyAvailable: false,
  prefs: { ...defaultPrefs, ...loadJson<Partial<Prefs>>(PREFS_KEY, {}) },
  music: false,
  dialog: null,
  toasts: [],
  ai: {},
};

const listeners = new Set<() => void>();

export function getState(): AppState {
  return state;
}

export function setState(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)): void {
  const next = typeof patch === "function" ? patch(state) : patch;
  state = { ...state, ...next };
  if ("local" in next) persistLocal();
  if ("prefs" in next) save(PREFS_KEY, JSON.stringify(state.prefs));
  for (const fn of listeners) fn();
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

let saveWarned = false;
function persistLocal(): void {
  if (save(STORAGE_KEY, JSON.stringify(state.local)) || saveWarned) return;
  saveWarned = true;
  queueMicrotask(() => toast("浏览器不让保存进度（可能是无痕模式），刷新后会丢失。", "warn"));
}

/** 订阅仓库的一部分；只有这部分变了才重渲染。 */
export function useApp<T>(select: (s: AppState) => T): T {
  const [value, setValue] = useState(() => select(state));
  useEffect(() => {
    const check = () => {
      const next = select(state);
      setValue((prev) => (Object.is(prev, next) ? prev : next));
    };
    check();
    return subscribe(check);
  }, []);
  return value;
}

let toastId = 0;
export function toast(text: string, tone: Toast["tone"] = "info"): void {
  const id = ++toastId;
  setState((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, tone }] }));
  setTimeout(() => setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), tone === "warn" ? 5200 : 3200);
}

if (boot.notice) queueMicrotask(() => toast(boot.notice!, "warn"));
