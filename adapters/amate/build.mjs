#!/usr/bin/env node
// Builds dist/amate: the maynae gates as a JavaScript package that a harness imports and calls (docs/design/harness-neutral.md,
// step 2). AMATE runs on Node and strips types from its own sources, but not from a package under node_modules, so this build
// strips them here: each .mts under packages/core/hooks becomes a .js in the same place, and relative imports of ".mts" are
// rewritten to ".js". The layout stays as in dist/claude-code (hooks/, hooks/lib/, data/), so the gates find their data the same way.
// The types are adapters/amate/index.d.ts, written by hand and held to the source by adapters/amate/types-check.mts.
// The output is kept in the repo; tests/test_build_amate.ts runs `--check`.
// dist/amate を組み立てる: maynae の門を、ハーネスが import して呼ぶ JavaScript の package にする（設計の文書の段 2）。AMATE は node で走り、
// 自分のソースの型は剥がすが、node_modules の下の package の型は剥がさない。そこでこの組み立てが剥がす: packages/core/hooks の .mts を
// 同じ場所の .js にし、相対の ".mts" の import を ".js" に書き換える。並びは dist/claude-code と同じ（hooks/・hooks/lib/・data/）なので、
// 門は同じ道で自分のデータを見つける。型は adapters/amate/index.d.ts（手で書き、types-check.mts が正本に縛る）。
// 出力は repo に置く。tests/test_build_amate.ts が `--check` を走らせる。
//
//     node adapters/amate/build.mjs           write dist/amate / 書く
//     node adapters/amate/build.mjs --check   compare only; exit 1 on any difference / 比べるだけ。違えば rc 1
import { stripTypeScriptTypes } from "node:module";
import { mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const OUT = join(ROOT, "dist", "amate");

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

//   Only relative specifiers in quotes: "./x.mts", '../lib/y.mts'. A gate name built at run time (evaluate.mts) picks its extension
//   from its own file, so it needs no rewrite /
//   引用符の中の相対の名前だけ。走るときに組み立てる門の名前（evaluate.mts）は自分の file の拡張子を使うので、書き換えは要らない
const REL_MTS = /(["'])(\.\.?\/[^"'\n]*?)\.mts\1/gu;

/** One source file as JavaScript / 正本の 1 file を JavaScript に */
export function toJs(src) {
  //   **Trailing spaces are dropped** (2026-12-15): node 24 and 26 leave a different number of spaces where types were stripped, so the
  //   output would follow the node version. The sources hold no line that ends in any Unicode whitespace; node 24 left lines that only ASCII spaces did not clear (the build test checks the dist byte for byte) /
  //   **行末の空白を落とす**（2026-12-15）: 型を消した跡に残る空白の数が node 24 と 26 で違い、出力が node の版に依った。正本には空白で終わる行が無い
  return stripTypeScriptTypes(src, { mode: "strip" }).replace(/[^\S\r\n\u2028\u2029]+$/gmu, "").replace(REL_MTS, (_m, q, p) => `${q}${p}.js${q}`);
}

/** The files the build writes: package path → bytes / 書く file */
export function plan(root = ROOT) {
  const files = new Map();
  const put = (at, bytes) => {
    if (files.has(at)) throw new Error(`two sources for ${at} / ${at} に正本が 2 つ`);
    files.set(at, bytes);
  };
  const hooks = join(root, "packages", "core", "hooks");
  for (const p of walk(hooks)) {
    const rel = relative(hooks, p).split("\\").join("/");
    if (rel.endsWith(".mts")) put("hooks/" + rel.slice(0, -4) + ".js", Buffer.from(toJs(readFileSync(p, "utf8"))));
    else put("hooks/" + rel, readFileSync(p));
  }
  const data = join(root, "packages", "core", "data");
  for (const p of walk(data)) put("data/" + relative(data, p).split("\\").join("/"), readFileSync(p));
  //   The version: a few gates read it from .claude-plugin/plugin.json next to hooks/ (the observe knob's expiry), so it goes there too /
  //   版: いくつかの門は hooks/ の隣の .claude-plugin/plugin.json から読む（数えるだけの摘みの期限）ので、そこにも置く
  const pluginJson = readFileSync(join(root, "adapters", "claude-code", ".claude-plugin", "plugin.json"));
  const { version } = JSON.parse(pluginJson.toString("utf8"));
  put(".claude-plugin/plugin.json", Buffer.from(JSON.stringify({ name: "maynae", version }, null, 2) + "\n"));
  put("package.json", Buffer.from(JSON.stringify({
    name: "maynae-amate",
    version,
    description: "maynae gates as functions, for a harness that runs them in its own process",
    license: "MIT",
    type: "module",
    exports: { ".": { types: "./index.d.ts", default: "./index.js" } },
    engines: { node: ">=22.18" },
  }, null, 2) + "\n"));
  put("index.js", Buffer.from('export { evaluate, evaluateWith, TIMEOUT_MS } from "./hooks/lib/evaluate.js";\n'));
  put("index.d.ts", readFileSync(join(root, "adapters", "amate", "index.d.ts")));
  return files;
}

function main() {
  const check = process.argv.includes("--check");
  const want = plan();
  let have = new Map();
  try { have = new Map(walk(OUT).map((p) => [relative(OUT, p).split("\\").join("/"), readFileSync(p)])); } catch { /* no output yet / まだ無い */ }
  const differ = [];
  //   A changed file names its first differing line, so a red check on another machine shows where (2026-12-15) /
  //   違った file は最初に違う行を出す。別の機械で赤になったときに場所が分かる（2026-12-15）
  const firstDiff = (x, y) => {
    const a = x.toString("utf8").split("\n"), b = y.toString("utf8").split("\n");
    const i = a.findIndex((l, k) => l !== b[k]);
    const n = i < 0 ? a.length : i;
    const tail = (l) => [...(l ?? "")].slice(-4).map((c) => "U+" + c.codePointAt(0).toString(16).padStart(4, "0")).join(" ");
    return ` (line ${n + 1}: repo ${JSON.stringify((b[n] ?? "<none>").slice(0, 120))} [${tail(b[n])}] / build ${JSON.stringify((a[n] ?? "<none>").slice(0, 120))} [${tail(a[n])}])`;
  };
  for (const [at, bytes] of want) if (!have.has(at) || !have.get(at).equals(bytes)) differ.push(have.has(at) ? `changed ${at}${firstDiff(bytes, have.get(at))}` : `missing ${at}`);
  for (const at of have.keys()) if (!want.has(at)) differ.push(`extra ${at}`);
  if (check) {
    if (differ.length) {
      console.error(`dist/amate is not the build output (${differ.length}): run node adapters/amate/build.mjs / 組み立ての出力と違う\n  ` + differ.join("\n  "));
      process.exit(1);
    }
    console.log(`ok: dist/amate is the build output (${want.size} files) / 組み立ての出力と同じ`);
    return;
  }
  rmSync(OUT, { recursive: true, force: true });
  for (const [at, bytes] of want) {
    mkdirSync(dirname(join(OUT, at)), { recursive: true });
    writeFileSync(join(OUT, at), bytes);
  }
  console.log(`wrote dist/amate (${want.size} files) / 書いた`);
}

//   Run only when called directly (real paths, as in adapters/claude-code/build.mjs) / 直に呼ばれたときだけ走る
if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])) main();
