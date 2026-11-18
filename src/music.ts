// BP 背景音乐：只有用户点了才加载，避免手机上白白下载 5MB。
import { getState, setState, toast } from "./store.ts";

const SRC = "assets/bgm/2023-kpl-spring.m4a";
let audio: HTMLAudioElement | null = null;

function ensure(): HTMLAudioElement {
  if (audio) return audio;
  audio = new Audio();
  audio.loop = true;
  audio.preload = "none";
  audio.setAttribute("playsinline", "");
  audio.src = new URL(SRC, document.baseURI).href;
  audio.volume = getState().prefs.musicVolume;
  audio.addEventListener("play", () => setState({ music: true }));
  audio.addEventListener("pause", () => setState({ music: false }));
  audio.addEventListener("error", () => {
    setState({ music: false });
    toast("背景音乐加载失败，不影响 BP", "warn");
  });
  return audio;
}

export async function toggleMusic(): Promise<void> {
  const a = ensure();
  if (!a.paused) return a.pause();
  try {
    await a.play();
  } catch {
    toast("浏览器拦住了播放，再点一次音乐按钮试试", "warn");
  }
}

export function setVolume(volume: number): void {
  const v = Math.max(0, Math.min(1, volume));
  if (audio) audio.volume = v;
  setState((s) => ({ prefs: { ...s.prefs, musicVolume: v } }));
}
