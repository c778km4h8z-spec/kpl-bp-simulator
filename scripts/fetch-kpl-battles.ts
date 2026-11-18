// 从腾讯官方赛事数据接口逐局抓 BP，追加到 data/kpl-2026-finals-knockout.txt。
// 接口会限流：严格串行，默认每局间隔 1.5 秒，失败的局记下来，下次重跑会自动跳过已抓到的。
//
//   node scripts/fetch-kpl-battles.ts data/kpl-2026-finals-missing.txt [--gap 1500]
//
// 待抓文件每行：大场ID|小局ID。只收完整 BP 的常规局（10 Ban 10 Pick），巅峰对决自动跳过。
// 抓完后：node scripts/import-kpl-data.ts <kpl-bp-dataset 目录> 重新生成版本数据。

import { appendFile, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const OUT = path.join(root, "data/kpl-2026-finals-knockout.txt");
const API = "https://prod.comp.smoba.qq.com/leaguesite/battle/open?battle_id=";
const LANE_CODE: Record<string, string> = { 对抗路: "抗", 打野: "野", 中路: "中", 发育路: "发", 游走: "辅" };

/** 把接口返回的 data 转成一行；不是完整常规局时返回原因字符串。 */
export function toLine(matchId: string, battleId: string, d: any): { line: string } | { skip: string } {
  const bp: any[] = Array.isArray(d?.bp_list) ? d.bp_list : [];
  const bans = bp.filter((x) => Number(x.is_ban_or_pick) === 0).length;
  const picks = bp.length - bans;
  if (bans !== 10 || picks !== 10) return { skip: `不是完整常规局（${bans} Ban / ${picks} Pick，巅峰对决或数据残缺）` };
  if (d.win_camp !== 1 && d.win_camp !== 2) return { skip: "没有胜负" };
  const draft = bp.map((x) => `${Number(x.camp) === 1 ? "B" : "R"}${Number(x.is_ban_or_pick) === 0 ? "b" : "p"}${x.hero_name}`).join(",");
  const players: any[] = Array.isArray(d.battle_player_list) ? d.battle_player_list : [];
  const lanes = players.filter((p) => LANE_CODE[p.position_desc]).map((p) => `${p.hero_name}=${LANE_CODE[p.position_desc]}`);
  if (lanes.length !== 10) return { skip: `分路不全（${lanes.length}/10）` };
  const team = (c: any) => String(c?.team_name ?? "?").replace(/\|/g, "");
  return { line: [matchId, battleId, d.win_camp === 1 ? "B" : "R", team(d.camp1), team(d.camp2), draft, lanes.join(",")].join("|") };
}

async function main() {
  const listFile = process.argv[2];
  if (!listFile) throw new Error("用法：node scripts/fetch-kpl-battles.ts <待抓列表> [--gap 毫秒]");
  const gapIndex = process.argv.indexOf("--gap");
  const gap = gapIndex > 0 ? Number(process.argv[gapIndex + 1]) : 1500;
  const done = new Set((await readFile(OUT, "utf8")).split("\n").map((l) => l.split("|")[1]).filter(Boolean));
  const todo = (await readFile(listFile, "utf8")).split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map((l) => l.split("|") as [string, string]).filter(([, id]) => !done.has(id));
  console.log(`待抓 ${todo.length} 局（已有 ${done.size} 局），每局间隔 ${gap}ms`);
  let ok = 0;
  const failed: string[] = [];
  for (const [matchId, battleId] of todo) {
    try {
      const res = await fetch(API + encodeURIComponent(battleId), {
        headers: { "User-Agent": "Mozilla/5.0 (KPL BP simulator; non-commercial research)", Referer: "https://pvp.qq.com/" },
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body: any = await res.json();
      if (Number(body.code) !== 200) throw new Error(`code=${body.code} ${body.message ?? ""}`);
      const out = toLine(matchId, battleId, body.data);
      if ("skip" in out) {
        console.log(`  跳过 ${battleId}：${out.skip}`);
      } else {
        await appendFile(OUT, out.line + "\n");
        ok++;
        console.log(`  ✓ ${battleId}`);
      }
    } catch (error: any) {
      failed.push(battleId);
      console.log(`  ✗ ${battleId}：${error.message}（下次重跑会再试）`);
    }
    await new Promise((r) => setTimeout(r, gap));
  }
  console.log(`完成：新增 ${ok} 局，失败 ${failed.length} 局`);
  if (failed.length) process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
