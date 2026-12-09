// dist/amate, the gates as a JavaScript package for a harness that runs them in its own process (docs/design/harness-neutral.md,
// step 2), is exactly what adapters/amate/build.mjs writes, and runs on a Node that strips no types, as a package under node_modules does.
// dist/amate（自分の process で門を走らせるハーネスのための JavaScript の package、設計の文書の段 2）は adapters/amate/build.mjs が書く物と
// 1 字も違わず、型を剥がさない node でも走る（node_modules の下の package と同じ）。
//
//     node --test tests/test_build_amate.ts
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist", "amate");
const wk = mkdtempSync(join(tmpdir(), "build-amate-"));
after(() => { rmSync(wk, { recursive: true, force: true }); });

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
}

test("build amate: **dist/amate は組み立ての出力と 1 字も違わない**（--check が rc 0）", () => {
  const r = spawnSync(process.execPath, [join(ROOT, "adapters", "amate", "build.mjs"), "--check"], { encoding: "utf8", cwd: ROOT });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  assert.match(r.stdout, /^ok: dist\/amate is the build output \(\d+ files\)/u);
});

test("build amate: 出力に .mts は無く、相対の .mts の import も残らない", () => {
  const files = walk(DIST);
  assert.deepEqual(files.filter((p) => p.endsWith(".mts")), []);
  const left = files.filter((p) => p.endsWith(".js"))
    .filter((p) => /(["'])\.\.?\/[^"'\n]*\.mts\1/u.test(readFileSync(p, "utf8")));
  assert.deepEqual(left, []);
});

test("build amate: index.js が出す名前と index.d.ts が宣言する値の名前が同じ", () => {
  const js = readFileSync(join(DIST, "index.js"), "utf8");
  const dts = readFileSync(join(DIST, "index.d.ts"), "utf8");
  const exported = (/export \{([^}]*)\}/u.exec(js)?.[1] ?? "").split(",").map((s) => s.trim()).filter(Boolean).sort();
  const declared = [...dts.matchAll(/^export declare (?:const|function) (\w+)/gmu)].map((m) => m[1]).sort();
  assert.deepEqual(exported, ["TIMEOUT_MS", "evaluate", "evaluateWith"]);
  assert.deepEqual(declared, exported);
});

//   The harness's view: import the package by its file URL on a Node with type stripping off, run a gate with a store in memory,
//   and get its verdict as a value. Nothing reaches stdout but what the script prints itself /
//   ハーネスから見た形: 型を剥がさない node で package を import し、メモリの置き場で門を走らせ、判定を値で受け取る。
//   標準出力には台本が自分で刷る物しか出ない
test("build amate: **型を剥がさない node で import でき、門が判定を値で返す**（人の言葉も渡せる）", () => {
  const script = join(wk, "use.mjs");
  writeFileSync(script, `
import { evaluate, TIMEOUT_MS } from ${JSON.stringify(pathToFileURL(join(DIST, "index.js")).href)};
const rows = [];
const kv = new Map();
const state = {
  read: (f, k) => kv.get(f + "/" + k) ?? null, write: (f, k, t) => { kv.set(f + "/" + k, t); }, remove: (f, k) => { kv.delete(f + "/" + k); },
  update: (f, k, fn) => { const v = fn(kv.get(f + "/" + k) ?? null); if (v === null) kv.delete(f + "/" + k); else kv.set(f + "/" + k, v); },
  append: (f, k, l) => { kv.set(f + "/" + k, (kv.get(f + "/" + k) ?? "") + l + "\\n"); },
  createOnce: (f, k, t) => { if (kv.has(f + "/" + k)) return false; kv.set(f + "/" + k, t); return true; },
  list: (f) => [...kv.keys()].filter((x) => x.startsWith(f + "/")).map((x) => x.slice(f.length + 1)),
  log: (row) => { rows.push(row); },
};
const piped = { hook_event_name: "PreToolUse", tool_name: "Bash", session_id: "T-am", tool_input: { command: 'python3 x.py | tail -4; echo "rc=$?"' } };
const r = await evaluate("rc-guard", piped, { state, humanWords: () => "" });
process.stdout.write(JSON.stringify({ timeout: TIMEOUT_MS, deny: typeof r.verdicts[0]?.deny, n: r.verdicts.length, crashed: r.crashed,
  timedOut: r.timedOut, rows: rows.map((x) => [x.hook, x.decision]) }));
`);
  const env: Record<string, string | undefined> = { ...process.env, MAYNAE_STATE_DIR: join(wk, "state"), MAYNAE_LANG: "en" };
  delete env.NODE_TEST_CONTEXT;
  for (const k of Object.keys(env)) if (k.startsWith("CLAUDE_")) delete env[k];
  const r = spawnSync(process.execPath, ["--no-experimental-strip-types", script], { encoding: "utf8", cwd: wk, env });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { timeout: 10_000, deny: "string", n: 1, crashed: false, timedOut: false, rows: [["rc-guard", "deny"]] });
});

//   The control for the test above: the same Node refuses the source .mts, so the green above is not Node stripping types after all /
//   上の試験の対照: 同じ node は正本の .mts を読まない。上の緑は、結局 node が型を剥がしていた、ではない
test("build amate: 対照: 型を剥がさない node は正本の .mts を import できない", () => {
  const script = join(wk, "src.mjs");
  writeFileSync(script, `await import(${JSON.stringify(pathToFileURL(join(ROOT, "packages", "core", "hooks", "lib", "evaluate.mts")).href)});\n`);
  const env: Record<string, string | undefined> = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, ["--no-experimental-strip-types", script], { encoding: "utf8", cwd: wk, env });
  assert.notEqual(r.status, 0);
});
