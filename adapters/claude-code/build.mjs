#!/usr/bin/env node
// Builds dist/claude-code, the Claude Code plugin, from the harness-neutral packages and this adapter
// (docs/design/harness-neutral.md, section 5). It only copies files: Node runs .ts and .mts directly, so nothing is compiled.
// Claude Code's marketplace installs from git, so the output is kept in the repo; tests/test_build.ts runs `--check`, which
// fails when dist/claude-code is not exactly what this build writes (a hand edit to the output, or a source change not built).
// dist/claude-code（Claude Code の plugin）を、ハーネスに依らない packages とこの口から組み立てる（設計の文書の 5 節）。file を写すだけ:
// node は .ts と .mts を直に走らせるので、何も compile しない。Claude Code の marketplace は git から入れるので、出力は repo に置く。
// tests/test_build.ts が `--check` を走らせ、dist/claude-code がこの組み立ての出力と 1 字でも違えば赤にする（出力の手直し、組み立て忘れ）。
//
//     node adapters/claude-code/build.mjs           write dist/claude-code / 書く
//     node adapters/claude-code/build.mjs --check   compare only; exit 1 on any difference / 比べるだけ。違えば rc 1
import { mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const OUT = join(ROOT, "dist", "claude-code");

/** Where each source folder goes in the plugin: [source folder, folder in the plugin] / 正本の folder と、plugin の中の置き場 */
export const LAYOUT = [
  ["packages/core/hooks", "hooks"],              // the gates and their library / 門と部品
  ["packages/core/data", "data"],                // the gate messages / 門の文
  ["packages/manners/skills", "skills"],         // the manners / 作法
  ["packages/manners/bin", "bin"],               // plain-lint
  ["packages/bodies/agents", "agents"],          // the bodies / 体
  ["packages/send", "send"],                     // the send tool / 送る道具
  ["packages/slot", "slot"],                     // the slot for heavy runs / 重い走行の枠
  ["packages/usage", "usage"],                   // the usage status line / 使用率の status line
  ["adapters/claude-code/hooks", "hooks"],       // the entry, hooks.json and the registry / 入口・hooks.json・registry
  ["adapters/claude-code/.claude-plugin", ".claude-plugin"],
];

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

/** The files the build writes: plugin path → bytes. Two sources for one path is an error / 書く file。同じ道に 2 つの正本は誤り */
export function plan(root = ROOT) {
  const files = new Map();
  for (const [src, to] of LAYOUT) {
    const base = join(root, src);
    for (const p of walk(base)) {
      const at = join(to, relative(base, p)).split("\\").join("/");
      if (files.has(at)) throw new Error(`two sources for ${at} / ${at} に正本が 2 つ`);
      files.set(at, readFileSync(p));
    }
  }
  return files;
}

function main() {
  const check = process.argv.includes("--check");
  const want = plan();
  let have = new Map();
  try { have = new Map(walk(OUT).map((p) => [relative(OUT, p).split("\\").join("/"), readFileSync(p)])); } catch { /* no output yet / まだ無い */ }
  const differ = [];
  for (const [at, bytes] of want) if (!have.has(at) || !have.get(at).equals(bytes)) differ.push(have.has(at) ? `changed ${at}` : `missing ${at}`);
  for (const at of have.keys()) if (!want.has(at)) differ.push(`extra ${at}`);
  if (check) {
    if (differ.length) {
      console.error(`dist/claude-code is not the build output (${differ.length}): run node adapters/claude-code/build.mjs / 組み立ての出力と違う\n  ` + differ.join("\n  "));
      process.exit(1);
    }
    console.log(`ok: dist/claude-code is the build output (${want.size} files) / 組み立ての出力と同じ`);
    return;
  }
  rmSync(OUT, { recursive: true, force: true });
  for (const [at, bytes] of want) {
    mkdirSync(dirname(join(OUT, at)), { recursive: true });
    writeFileSync(join(OUT, at), bytes);
  }
  console.log(`wrote dist/claude-code (${want.size} files) / 書いた`);
}

//   Run only when called directly; real paths, since a temp folder can have two names (/var and /private/var on macOS) /
//   直に呼ばれたときだけ走る。一時 folder は名前が 2 つあり得る（macOS の /var と /private/var）ので、実の道で比べる
if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])) main();
