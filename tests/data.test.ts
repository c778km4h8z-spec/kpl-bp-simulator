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
