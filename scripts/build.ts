// 构建：把 src/ 打包成一个自带 CSS 和 JS 的 index.html。
// 产物同时写到 dist/（发布用）和仓库根目录 index.html（双击就能单机用）。
import { build } from "esbuild";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = path.join(root, "dist");
const watch = process.argv.includes("--dev");

const result = await build({
  entryPoints: [path.join(root, "src/main.tsx")],
  bundle: true,
  write: false,
  outdir: "out",
  format: "iife",
  target: ["es2020"],
  minify: !watch,
  sourcemap: false,
  jsx: "automatic",
  jsxImportSource: "preact",
  legalComments: "none",
  logLevel: "warning",
});
const js = result.outputFiles.find((f) => f.path.endsWith(".js"))!.text;
const css = result.outputFiles.find((f) => f.path.endsWith(".css"))?.text ?? "";
const template = await readFile(path.join(root, "src/index.html"), "utf8");
// 用函数替换，避免代码里的 $& 之类被当成替换模式。
const html = template
  .replace("/*__CSS__*/", () => css.replace(/<\/style/gi, "<\\/style"))
  .replace("/*__JS__*/", () => js.replace(/<\/script/gi, "<\\/script"));

let commit = "unknown";
try { commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root, encoding: "utf8" }).trim(); } catch { /* 没有 git 也能构建 */ }

await writeFile(path.join(root, "index.html"), html);
await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
await writeFile(path.join(dist, "index.html"), html);
await cp(path.join(root, "_headers"), path.join(dist, "_headers"));
await cp(path.join(root, "assets"), path.join(dist, "assets"), { recursive: true });
await writeFile(path.join(dist, "release.json"), JSON.stringify({
  app: "kpl-bp-simulator", commit, builtAt: new Date().toISOString(),
  indexSha256: createHash("sha256").update(html).digest("hex"),
}, null, 2) + "\n");
console.log(`index.html ${(html.length / 1024).toFixed(0)} KB（JS ${(js.length / 1024).toFixed(0)} KB，CSS ${(css.length / 1024).toFixed(0)} KB）`);
