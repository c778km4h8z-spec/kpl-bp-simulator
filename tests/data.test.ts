// 英雄数据完整性。node --test tests/data.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { HEROES, HERO_ALIASES, heroByName } from "../shared/heroes.ts";
import { TRAITS, TAG_LABELS } from "../shared/traits.ts";
import { LANES } from "../shared/types.ts";

test("英雄名不重复、不为空，分路合法，每个英雄至少一条路", () => {
  const names = HEROES.map((h) => h.name);
  assert.equal(new Set(names).size, names.length);
  for (const h of HEROES) {
    assert.ok(h.name.trim());
    assert.ok(h.lanes.length >= 1, `${h.name} 没有分路`);
    assert.ok(h.lanes.every((l) => LANES.includes(l)), `${h.name} 有未知分路`);
    assert.ok(h.roles.length >= 1, `${h.name} 没有职业`);
  }
});

test("五条路都有足够多的英雄可选（BO7 每队要用 30 个不同英雄）", () => {
  for (const lane of LANES) assert.ok(HEROES.filter((h) => h.lanes.includes(lane)).length >= 14, `${lane} 英雄太少`);
});

test("元流之子五种形态标成同一家族，覆盖五条路", () => {
  const forms = HEROES.filter((h) => h.name.startsWith("元流之子"));
  assert.equal(forms.length, 5);
  assert.ok(forms.every((h) => h.family === "yuanliu"));
  assert.deepEqual(new Set(forms.flatMap((h) => h.lanes)), new Set(LANES));
});

test("别名都指向真实英雄", () => {
  for (const [alias, name] of Object.entries(HERO_ALIASES)) {
    assert.ok(heroByName(name), `${alias} → ${name} 不存在`);
    assert.equal(heroByName(alias)?.name, name);
  }
});

test("每个英雄都有特征数据，标签都认识", () => {
  for (const h of HEROES) {
    const t = TRAITS[h.name];
    assert.ok(t, `${h.name} 缺特征`);
    assert.ok(t.tags.every((tag) => tag in TAG_LABELS), `${h.name} 有未知标签`);
    assert.ok(["ap", "ad", "mix"].includes(t.damage));
  }
  assert.equal(Object.keys(TRAITS).length, HEROES.length, "特征表里有名单外的英雄");
});

test("抓取脚本：完整常规局转成数据行，巅峰对决和残缺数据跳过", async () => {
  const { toLine } = await import("../scripts/fetch-kpl-battles.ts");
  const heroes = ["盾山", "鲁班大师", "司空震", "曹操", "海月", "夏洛特", "张飞", "太乙真人", "公孙离", "莱西奥", "大司命", "沈梦溪", "关羽", "西施", "哪吒", "武则天", "姜子牙", "影", "赵云", "夏侯惇"];
  const kinds = "bbbbppppppbbbbbbpppp";
  const camps = [1, 2, 1, 2, 1, 2, 2, 1, 1, 2, 2, 1, 2, 1, 2, 1, 2, 1, 1, 2];
  const bp_list = heroes.map((hero_name, i) => ({ camp: camps[i], is_ban_or_pick: kinds[i] === "b" ? 0 : 1, hero_name }));
  const lanes = ["对抗路", "打野", "中路", "发育路", "游走"];
  const picked = bp_list.filter((x) => x.is_ban_or_pick === 1);
  const battle_player_list = picked.map((p, i) => ({ camp: p.camp, hero_name: p.hero_name, position_desc: lanes[i % 5] }));
  const ok = toLine("2026111401", "x_24", { win_camp: 1, bp_list, battle_player_list, camp1: { team_name: "北京WB" }, camp2: { team_name: "北京JDG" } });
  assert.ok("line" in ok);
  const line = (ok as { line: string }).line;
  assert.match(line, /^2026111401\|x_24\|B\|北京WB\|北京JDG\|Bb盾山,Rb鲁班大师,Bb司空震,Rb曹操,Bp海月,/);
  assert.equal(line.split("|")[6]!.split(",").length, 10);
  const peak = toLine("m", "x", { win_camp: 2, bp_list: picked, battle_player_list });
  assert.ok("skip" in peak);
  assert.ok("skip" in toLine("m", "x", { win_camp: 1, bp_list, battle_player_list: battle_player_list.slice(0, 9) }));
});
