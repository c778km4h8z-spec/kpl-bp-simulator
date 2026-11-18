// AI 评审的文字整理：只认很小一部分 Markdown，其余一律当普通文字。
// 模型偶尔还是会冒出 LaTeX 公式或表格，这里先把它们改写成能读的中文，再拆成段落。
// 不生成 HTML 字符串，界面用这些结构自己渲染，不会有注入问题。

export type Inline = { text: string; bold?: boolean; href?: string };
export type Block =
  | { kind: "heading"; text: Inline[] }
  | { kind: "list"; ordered: boolean; items: Inline[][] }
  | { kind: "para"; text: Inline[] };

const LATEX_SYMBOLS: Record<string, string> = {
  times: "×", cdot: "·", div: "÷", pm: "±", to: "→", rightarrow: "→", Rightarrow: "⇒", leftarrow: "←",
  geq: "≥", ge: "≥", leq: "≤", le: "≤", neq: "≠", approx: "≈", gt: ">", lt: "<", infty: "∞",
  uparrow: "↑", downarrow: "↓", quad: " ", qquad: " ", ldots: "…", dots: "…", percent: "%",
};

/** 去掉公式外壳，把常见命令换成符号，剩下的命令名直接删掉。 */
export function cleanLatex(input: string): string {
  let s = input;
  s = s.replace(/\\\[([\s\S]*?)\\\]/g, "$1").replace(/\\\(([\s\S]*?)\\\)/g, "$1");
  s = s.replace(/\$\$([\s\S]*?)\$\$/g, "$1").replace(/\$([^$\n]{1,200})\$/g, "$1");
  for (let i = 0; i < 3; i++) s = s.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, "$1/$2");
  s = s.replace(/\\(?:text|mathrm|mathbf|textbf|operatorname|boxed)\{([^{}]*)\}/g, "$1");
  s = s.replace(/\\([A-Za-z]+)/g, (_, cmd: string) => LATEX_SYMBOLS[cmd] ?? "");
  s = s.replace(/\\%/g, "%").replace(/\\([{}_&#])/g, "$1");
  s = s.replace(/\^\{([^{}]*)\}/g, "^$1").replace(/_\{([^{}]*)\}/g, "$1");
  return s.replace(/\$/g, "");
}

function inline(text: string): Inline[] {
  const out: Inline[] = [];
  // **粗体**、[文字](https://链接)；`代码` 和单个 * 只去掉符号。
  const pattern = /\*\*([^*]+)\*\*|\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g;
  let last = 0;
  for (const m of text.matchAll(pattern)) {
    if (m.index! > last) out.push({ text: text.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ text: m[1], bold: true });
    else out.push({ text: m[2]!, href: m[3]! });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out
    .map((part) => ({ ...part, text: part.text.replace(/`([^`]*)`/g, "$1").replace(/(^|[^*])\*(?!\*)/g, "$1").replace(/__/g, "") }))
    .filter((part) => part.text);
}

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  const lines = cleanLatex(source.replace(/\r\n?/g, "\n")).split("\n");
  let para: string[] = [];
  let list: { ordered: boolean; items: Inline[][] } | null = null;
  const flushPara = () => {
    if (para.length) blocks.push({ kind: "para", text: inline(para.join("")) });
    para = [];
  };
  const flushList = () => {
    if (list) blocks.push({ kind: "list", ...list });
    list = null;
  };
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || /^(-{3,}|\*{3,}|_{3,})$/.test(line) || /^```/.test(line)) {
      flushPara();
      flushList();
      continue;
    }
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    if (heading) {
      flushPara();
      flushList();
      blocks.push({ kind: "heading", text: inline(heading[1]!.replace(/[#*]+$/g, "").trim()) });
      continue;
    }
    // 表格行：分隔行丢掉，其余每行变成一条"格 1：格 2，格 3"。
    if (/^\|.*\|$/.test(line)) {
      // 分隔行说明上一行是表头，表头不当成内容。
      if (/^\|[\s:|-]+\|$/.test(line)) {
        if (list && !list.ordered) list.items.pop();
        continue;
      }
      const cells = line.slice(1, -1).split("|").map((c) => c.trim()).filter(Boolean);
      flushPara();
      if (!list || list.ordered) { flushList(); list = { ordered: false, items: [] }; }
      list.items.push(inline(cells.length > 1 ? `${cells[0]}：${cells.slice(1).join("，")}` : cells[0] ?? ""));
      continue;
    }
    const bullet = line.match(/^[-*+•]\s+(.*)$/);
    const numbered = line.match(/^\d+[.)、]\s*(.*)$/);
    if (bullet || numbered) {
      flushPara();
      const ordered = Boolean(numbered);
      if (!list || list.ordered !== ordered) { flushList(); list = { ordered, items: [] }; }
      list.items.push(inline((bullet ?? numbered)![1]!));
      continue;
    }
    flushList();
    para.push(line.replace(/^>\s?/, ""));
  }
  flushPara();
  flushList();
  return blocks;
}
