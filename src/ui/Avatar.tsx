import { useState } from "preact/hooks";
import { heroByName } from "../../shared/heroes.ts";
import { heroImage, shortName } from "../lib/images.ts";
import { useApp } from "../store.ts";

/** 英雄头像：图片加载失败或关闭头像时显示两个字。 */
export function Avatar({ name, size = "md" }: { name: string; size?: "sm" | "md" | "lg" }) {
  const images = useApp((s) => s.prefs.images);
  const [brokenFor, setBrokenFor] = useState<string | null>(null);
  const src = images && brokenFor !== name ? heroImage(heroByName(name)) : "";
  return (
    <span class={`avatar avatar-${size}`} aria-hidden="true">
      {src ? <img src={src} alt="" loading="lazy" referrerpolicy="no-referrer" onError={() => setBrokenFor(name)} /> : <span class="avatar-text">{shortName(name)}</span>}
    </span>
  );
}
