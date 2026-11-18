// AI 评审文字整理：公式、表格、乱格式都要变成能读的中文。
import test from "node:test";
import assert from "node:assert/strict";
import { cleanLatex, parseMarkdown } from "../src/lib/markdown.ts";

const text = (blocks: ReturnType<typeof parseMarkdown>) => JSON.stringify(blocks);

test("LaTeX 公式被改写成普通符号，不留 $ 和反斜杠", () => {
  assert.equal(cleanLatex("伤害约 $1.2 \\times$ 对面"), "伤害约 1.2 × 对面");
  assert.equal(cleanLatex("\\(\\frac{3}{4}\\)"), "3/4");
  assert.equal(cleanLatex("$$\\text{经济} \\geq 2000$$"), "经济 ≥ 2000");
  assert.equal(cleanLatex("胜率 60\\%"), "胜率 60%");
  assert.doesNotMatch(cleanLatex("\\[ P(win) = \\sum_{i} x_i \\]"), /[\\$]/);
});

test("标题、列表、粗体、链接都能识别", () => {
  const blocks = parseMarkdown("## 结论\n**蓝方**更好\n\n- 第一条\n- 第二条\n1. 有序\n[来源](https://pvp.qq.com/)");
  assert.equal(blocks[0]!.kind, "heading");
  assert.equal(blocks[1]!.kind, "para");
  assert.deepEqual((blocks[1] as any).text[0], { text: "蓝方", bold: true });
  assert.equal(blocks[2]!.kind, "list");
  assert.equal((blocks[2] as any).items.length, 2);
  assert.equal((blocks[3] as any).ordered, true);
  assert.equal((blocks[4] as any).text[0].href, "https://pvp.qq.com/");
});

test("表格变成列表，表头和分隔行不出现", () => {
  const blocks = parseMarkdown("| 时间 | 重点 |\n|---|---|\n| 4 分钟 | 第一条龙 |\n| 8 分钟 | 推中塔 |");
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0]!.kind, "list");
  assert.match(text(blocks), /4 分钟：第一条龙/);
  assert.doesNotMatch(text(blocks), /时间：重点|---/);
});

test("不认识的链接协议不会变成链接", () => {
  assert.doesNotMatch(text(parseMarkdown("[点我](javascript:alert(1))")), /href/);
});
