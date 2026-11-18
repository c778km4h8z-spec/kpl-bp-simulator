// 测试用的小工具：快速打完一局、按顺序录入胜负与选边。
import * as R from "../shared/rules.ts";
import type { Color, Series, TeamId } from "../shared/types.ts";

export function must<T>(result: R.Result<T>): T {
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.state;
}

/** 每一步都选第一个合法英雄，把当前局打完。 */
export function finishGame(series: Series): Series {
  let s = series;
  for (let guard = 0; R.currentStep(s) && guard < 40; guard++) s = must(R.applyHero(s, R.legalHeroes(s)[0]!));
  return s;
}

/** 打完当前局、记录胜者、由败方选边进入下一局。 */
export function playAndAdvance(series: Series, winner: TeamId, loserSide: Color = "blue"): Series {
  let s = finishGame(series);
  s = must(R.setWinner(s, winner));
  return must(R.chooseSide(s, winner === "A" ? "B" : "A", loserSide));
}
