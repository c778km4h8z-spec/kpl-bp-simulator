import type { Hero } from "../../shared/heroes.ts";

/** 官方头像地址；没有公开头像的英雄返回空串，界面显示文字头像。 */
export function heroImage(hero: Hero | null): string {
  if (!hero) return "";
  if (hero.icon) return hero.icon;
  if (hero.id && hero.id < 9000) return `https://game.gtimg.cn/images/yxzj/img201606/heroimg/${hero.id}/${hero.id}.jpg`;
  return "";
}

/** 文字头像用的两个字。 */
export function shortName(name: string): string {
  const clean = name.replace(/[()（）]/g, "").replace(/^元流之子/, "元");
  return clean.length <= 2 ? clean : clean.slice(0, 2);
}
