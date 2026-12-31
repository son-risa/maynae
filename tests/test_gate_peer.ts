// peer-guard's checks written in TypeScript. Most were moved from the contract test (P4: the contract test into TypeScript, 2026-11-11):
// the scope and the decision log's place, 条1〜条7 with the asynchronous gatekeeper and SubagentStop, 案C (a body that cannot be checked),
// 条3, the Stop half of 条8, the fail-closed copy, 条8 without body-guard, "the record holds name", 条9, 条11, 条12 and 条13.
// The two 条8 checks that call body-guard (the decision log rows body-guard writes are what peer-guard reads) followed on 2026-11-12 (段3-5);
// "no decision log inside the distributed folder" went to tests/test_wiring.ts. "The verdict line" moved to tests/test_wiring.ts with the
// wiring (2026-11-11); the last four checks (条1 another namespace, 条5 ×2, 条3 the clusterer twice) were moved here at the end of the file.
// The gate is called in the same process (its main, with stdout caught), not started as a child per payload. A call that leaves a
// hook_crashed row fails the test: a crash closes too, and a deny alone would read as the gate's decision. Children are started for the
// stdin / stdout mouth, for the broken copies (fail-closed) and for a copy with no packages/core (条11, 条13).
// Names that already hold "peer-guard" are kept; the others get "peer-guard: " in front. The contract test runs this file and counts it
// as "TS の試験 test_gate_peer.ts: …".
// peer-guard（査読役の起動を門番に確かめさせる門）の検査。大半は契約試験から移した（P4: 契約試験を TypeScript に、2026-11-11）:
// 守備範囲と判定の記録の置き場・条1〜条7（非同期の門番と SubagentStop を含む）・案C・条3・条8 の Stop の側・落ちたら閉じる写し・body-guard を使わない条8・
// 「記録に name がある」・条9・条11・条12・条13。
// body-guard を呼ぶ条8 の 2 本（body-guard が書く判定の記録の行を peer-guard が読む）も 2026-11-12（段3-5）に移した。「配布物の中にログが無い」は
// tests/test_wiring.ts へ。「判定の行の読み取り」は配線と一緒に tests/test_wiring.ts へ移した（2026-11-11）。最後の 4 本（条1 の別の名前空間・条5 の 2 本・
// 条3 の突き合わせ 2 回）は file の末尾に移した。
// 門は入力ごとに子の process で起こさず、同じ process の中で呼ぶ（main を呼び、標準出力を拾う）。呼んだ後に判定の記録に hook_crashed が増えていたら
// 試験を落とす（落ちても閉じるので、deny だけでは門の判定と取り違える）。子で起こすのは、標準入力・標準出力の口と、壊した写し（落ちたら閉じる）と、
// packages/core の無い写し（条11・条13）だけ。
// 名前にもとから「peer-guard」があるものは元のまま、ほかは頭に「peer-guard: 」を足した。契約試験はこの file を走らせ、
// 「TS の試験 test_gate_peer.ts: …」として数える
//
// In this plugin: the bodies (agents/) and the round counter are made up inside the test (neither is shipped), body-guard's tool row is
// written by hand. For `allow ROUND` / `ROUND off` only the gate side is checked: the made-up counter hands the gate owner_allow /
// owner_mode (reading them from the transcript is the counter's job, not shipped here). The verdict line, the registry and 条10 came
// from the wiring test; 条3 across sessions and 条10 at compact and resume came from vicara on 2026-12-12.
// この plugin では: 体（agents/）と巡を数える道具は試験の中で作り物を置く（どちらも配っていない）。body-guard の道具の行は手で書く。
// `allow ROUND`・`ROUND off` は門の側だけを確かめる（作り物の道具が owner_allow・owner_mode を渡す。会話の記録から読むのは道具の仕事で、ここでは配らない）。
// 判定の行・registry・条10 は配線の試験から、セッションをまたぐ条3 と要約・再開の回の条10 は 2026-12-12 に vicara から移した。
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHash } from "node:crypto";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
const HOOKS = join(SRC, "hooks");
const GATE = join(HOOKS, "peer-guard.mts");
const wk = mkdtempSync(join(tmpdir(), "peg-wk-"));
after(() => rmSync(wk, { recursive: true, force: true }));

//   Only our own settings: every MAYNAE_* and CLAUDE_* name and NODE_TEST_CONTEXT is taken out, and the language is fixed /
//   自分の設定だけ: MAYNAE_*・CLAUDE_* と NODE_TEST_CONTEXT を外し、言葉を固定する
for (const k of Object.keys(process.env)) if (/^(MAYNAE_|CLAUDE_)/u.test(k) || k === "NODE_TEST_CONTEXT") delete process.env[k];
process.env.MAYNAE_LANG = "ja";

//   **A made-up plugin folder**: hooks/, data/ and .claude-plugin/ copied, and small made-up bodies in agents/ (the plugin ships no
//   bodies yet; the gate reads only name, tools and cost_kt from them) /
//   **作り物の plugin の置き場**: hooks/・data/・.claude-plugin/ を写し、agents/ に小さな作り物の体を置く（体はまだ配っていない。
//   門が体から読むのは name・tools・cost_kt だけ）
const PLUGIN = join(wk, "plugin");
for (const s of ["hooks", "data", ".claude-plugin"]) cpSync(join(SRC, s), join(PLUGIN, s), { recursive: true });
mkdirSync(join(PLUGIN, "agents"), { recursive: true });
for (const [n, cost, tools] of [["blind-reader", 20, "Read"], ["clusterer", 20, "Read"], ["drafter", 30, "Read"], ["gatekeeper", 25, "Read, Glob, Grep"],
  ["peer", 200, "Read, Glob, Grep"], ["replicator", 30, "Read, Glob, Grep, Bash"]] as [string, number, string][]) {
  writeFileSync(join(PLUGIN, "agents", n + ".md"), `---\nname: ${n}\ndescription: a made-up body for the test\nmodel: inherit\ncost_kt: ${cost}\ntools: ${tools}\n---\n\nbody\n`);
}
//   **A made-up round counter and record search** (the real ones are not shipped): the counter prints the record's `fake` field; the
//   search adds one line when the task holds a #number / **作り物の巡を数える道具と記録を探す道具**（本物は配っていない）
const CORE_REL = join("packages", "core", "bin", "review-rounds.ts");
const FAKE = join(wk, "fakecore");
mkdirSync(join(FAKE, "packages", "core", "bin"), { recursive: true });
writeFileSync(join(FAKE, CORE_REL), 'import { readFileSync } from "node:fs"; import { join } from "node:path";\n'
  + 'const k = process.argv[process.argv.indexOf("--key") + 1];\n'
  + 'const r = JSON.parse(readFileSync(join(process.env.MAYNAE_REVIEW_DIR, k + ".json"), "utf8"));\n'
  //   A record whose fake has `needs_transcript` hands back owner_allow / owner_mode only when the gate passed --transcript (the real
  //   counter reads the owner's words from it) / `needs_transcript` の記録は、門が --transcript を渡したときだけ owner_allow・owner_mode を返す
  + 'const f = r.fake ?? {};\n'
  + 'if (f.needs_transcript && !process.argv.includes("--transcript")) { delete f.owner_allow; delete f.owner_mode; }\n'
  + 'delete f.needs_transcript;\n'
  + 'process.stdout.write(JSON.stringify(r.fake === undefined ? undefined : f));\n');
writeFileSync(join(FAKE, "packages", "core", "bin", "gate-presearch.ts"), 'import { readFileSync } from "node:fs";\n'
  + 'const t = readFileSync(0, "utf8");\n'
  + 'process.stdout.write(JSON.stringify({ block: /#\\d+/u.test(t) ? "PRESEARCH\\nletter.md:2: PR #4242 の答えは a.py:3 に書いた\\nletter.md:3: " + "い".repeat(150) + "\\nPRESEARCH END" : "" }));\n');

//   Our own HOME, state and decision log: the gate reads ~/.claude/agents and ~/.claude/plugins (条1), so the real ~ is not shown to it.
//   Each block below names its own folders, as the contract test did
//   自分だけの HOME・状態・判定の記録。門は ~/.claude/agents と ~/.claude/plugins を読む（条1）ので、本物の ~ は見せない。下の塊はそれぞれ自分の置き場を名指す
const HOME0 = join(wk, "home");
mkdirSync(HOME0, { recursive: true });
process.env.HOME = HOME0;
process.env.XDG_STATE_HOME = join(wk, "xdg");
process.env.MAYNAE_STATE_DIR = join(wk, "xdg", "state");
process.env.CLAUDE_PLUGIN_ROOT = PLUGIN;
process.env.GIT_CONFIG_NOSYSTEM = "1";

type Payload = Record<string, unknown>;
type Env = Record<string, string | undefined>;
type Row = Record<string, unknown>;
const { main, atEpoch, roundsCore, ns } = await import(pathToFileURL(GATE).href) as { main: (d: Payload) => void;
  atEpoch: (raw: string) => number | null; roundsCore: (env?: Env) => string | null; ns: (env?: Env) => string };
const { pyDumps, stamp } = await import(pathToFileURL(join(HOOKS, "lib", "gate.mts")).href) as { pyDumps: (v: unknown) => string; stamp: () => string };

/** Run f with env set (undefined removes a name) and put it back / env を置いて f を走らせ、戻す（undefined は消す） */
function withEnv<T>(env: Env, f: () => T): T {
  const old = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(env)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  try { return f(); } finally {
    for (const [k, v] of Object.entries(old)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}
/** The decision log the gate writes to under the current env (lib/gate.mts's logPath) / いまの env で門が書く判定の記録 */
function decisionLog(): string {
  const st = process.env.MAYNAE_STATE_DIR || join(process.env.XDG_STATE_HOME || join(HOME0, ".local", "state"), "maynae");
  return process.env.MAYNAE_GUARD_LOG || join(st, "guard.jsonl");
}
const linesOf = (p: string): string[] => (existsSync(p) ? readFileSync(p, "utf-8").split("\n").filter((l) => l.trim()) : []);
const rowsOf = (p: string): Row[] => linesOf(p).map((l) => JSON.parse(l) as Row);
/** A row of this gate with this decision and rule (the contract test's _dn(row) == old name) / この門の、この決定と規則の行 */
const isRow = (r: Row | undefined, decision: string, rule: string): boolean =>
  !!r && r.hook === "peer-guard" && r.decision === decision && r.rule === rule;

/** Call the gate in this process; what it printed and the decision log rows it added. **A crash fails the test** /
 *  門をこの process で呼ぶ。刷った文と、足した判定の記録の行。**落ちたら試験を落とす** */
function callNew(d: Payload, env: Env = {}, cwd: string | null = null): { out: string; rows: Row[] } {
  return withEnv(env, () => {
    const lg = decisionLog();
    const n0 = linesOf(lg).length;
    let out = "";
    const write = process.stdout.write;
    const here = process.cwd();
    process.stdout.write = ((s: string | Uint8Array) => { out += String(s); return true; }) as typeof process.stdout.write;
    try {
      if (cwd) process.chdir(cwd);
      main(d);
    } finally {
      process.stdout.write = write;
      if (cwd) process.chdir(here);
    }
    const rows = linesOf(lg).slice(n0).map((l) => JSON.parse(l) as Row);
    const crash = rows.find((r) => r.rule === "hook_crashed");
    if (crash) throw new Error(`門が落ちた（判定の記録に hook_crashed）: ${String(crash.why)} ／ stdout=${out.slice(0, 200)}`);
    return { out, rows };
  });
}
const call = (d: Payload, env: Env = {}, cwd: string | null = null): string => callNew(d, env, cwd).out;

/** Start the gate (or a copy) as a child, as Claude Code does / 門（か写し）を子で起こす（Claude Code と同じ） */
function child(gate: string, d: Payload, env: Env = {}, cwd?: string): { status: number | null; stdout: string; stderr: string } {
  const e: Record<string, string> = {};
  for (const [k, v] of Object.entries({ ...process.env, ...env })) if (v !== undefined) e[k] = v;
  const r = spawnSync(process.execPath, [gate], { input: JSON.stringify(d), encoding: "utf8", env: e, cwd });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}
/** Run f once, inside the first test that asks / f を 1 回だけ、最初に求めた試験の中で走らせる */
function once<T>(f: () => T): () => T {
  let v: { x: T } | undefined;
  return () => (v ??= { x: f() }).x;
}
const tmp = (p: string): string => mkdtempSync(join(wk, p + "-"));
/** The `name:` of each agents/*.md, by file name (the contract test's frontmatter) / agents/*.md の `name:`（file 名の順） */
function agentNames(dir: string): string[] {
  return readdirSync(dir).filter((f) => f.endsWith(".md")).sort().map((f) => {
    const t = readFileSync(join(dir, f), "utf-8");
    const fm = t.startsWith("---") ? t.split("---")[1] : "";
    const m = /^name:[ \t]*(.+?)[ \t]*$/mu.exec(fm);
    return m ? m[1] : f.slice(0, -3);
  });
}

// ---- the mouth: started from outside, stdin to stdout / 口: 外から起こし、標準入力から標準出力へ ----
test("peer-guard: 外から起こすと、標準入力の荷物を読み、名前を渡した体の起動を標準出力で止め、判定の記録に条1 の行を残す（口）", () => {
  const s = tmp("mouth");
  const r = child(GATE, { hook_event_name: "PreToolUse", tool_name: "Agent", session_id: "T-mouth",
    tool_input: { subagent_type: "maynae:peer", name: "x", prompt: "p" } },
  { XDG_STATE_HOME: s, MAYNAE_STATE_DIR: join(s, "state"), MAYNAE_GUARD_LOG: join(s, "g.jsonl") });
  assert.equal(r.status, 0, r.stderr);
  const h = (JSON.parse(r.stdout) as { hookSpecificOutput?: { permissionDecision?: string } }).hookSpecificOutput;
  assert.equal(h?.permissionDecision, "deny", r.stdout);
  const rows = rowsOf(join(s, "g.jsonl"));
  assert.ok(rows.some((x) => isRow(x, "deny", "name")) && !rows.some((x) => x.rule === "hook_crashed"), JSON.stringify(rows));
});

// ---- the scope and the decision log's place / 守備範囲の導出とログの置き場 ----
test("peer-guard: **守備範囲を agents/*.md から導出している**", () => {
  const src = readFileSync(GATE, "utf-8");
  assert.ok(src.includes("agents") && src.includes("glob"));
});
//   Strengthened: the old check read `'__file__' not in src.split('def ')[0] or 'XDG_STATE_HOME' in src`, always true for a TS source.
//   Now the gate is run with only XDG_STATE_HOME given, and the row must land there, with no decision log made inside the plugin
//   強めた: 旧い検査は TS の source ではいつも真だった。XDG_STATE_HOME だけを渡して門を走らせ、行がそこに書かれ、plugin の中に判定の記録が出来ないことを見る
test("peer-guard: **ログを配布物の外に書いている**", () => {
  const s = tmp("place");
  const before = readdirSync(HOOKS).filter((f) => f.endsWith(".jsonl")).length + readdirSync(PLUGIN).filter((f) => f.endsWith(".jsonl")).length;
  call({ tool_name: "Agent", tool_input: { subagent_type: "maynae:peer", name: "x", prompt: "p" } },
    { XDG_STATE_HOME: s, MAYNAE_STATE_DIR: undefined, MAYNAE_GUARD_LOG: undefined });
  assert.ok(rowsOf(join(s, "maynae", "guard.jsonl")).some((r) => isRow(r, "deny", "name")), "XDG_STATE_HOME/maynae/guard.jsonl に行が無い");
  const now = readdirSync(HOOKS).filter((f) => f.endsWith(".jsonl")).length + readdirSync(PLUGIN).filter((f) => f.endsWith(".jsonl")).length;
  assert.equal(now, before);
});

// ---- 条1〜条7 and 案C, on one decision log (the contract test's `log`) / 条1〜条7・案C（1 本の判定の記録を共有する。契約試験の `log`） ----
const A = join(wk, "a");
const logA = join(wk, "a.jsonl");
const envA: Env = { MAYNAE_GUARD_LOG: logA, XDG_STATE_HOME: A, MAYNAE_STATE_DIR: join(A, "state"), MAYNAE_GATE_DIR: join(A, "gate") };
const NAMES = agentNames(join(PLUGIN, "agents"));

for (const [root, ti, want, why] of [
  ...NAMES.map((n) => [PLUGIN, { subagent_type: `maynae:${n}`, name: "x", prompt: "p" }, true, `${n}: 名前空間つき + name → 弾く`]),
  ...NAMES.map((n) => [PLUGIN, { subagent_type: n, name: "x", prompt: "p" }, true, `${n}: 素の名前 + name → 弾く`]),
  [PLUGIN, { subagent_type: "maynae:未来の体", name: "x", prompt: "p" }, true, "**未定義の体でも接頭辞で弾く**"],
  [PLUGIN, { subagent_type: "other:未来の体", name: "x", prompt: "p" }, false, "別の名前空間の未定義の体は弾かない"],
  [PLUGIN, { subagent_type: "maynae:gatekeeper", prompt: "p" }, false, "name 無し → 通す（門番は条2 の対象外）"],
  [PLUGIN, { subagent_type: "maynae:clusterer", prompt: "x" }, false,
    "**突き合わせは条2 の対象外**（課題文を受け取らないので照合できない。外し忘れると条3 が指示した先を条2 が塞ぐ）"],
  [PLUGIN, { subagent_type: "general-purpose", name: "x", prompt: "p" }, false, "対象外の体 → 通す"],
  ["/nonexistent-plugin-root", { subagent_type: "anything", name: "x", prompt: "p" }, true, "**agents/ が読めなければ弾く（fail closed）**"],
] as [string, Payload, boolean, string][]) {
  test(`peer-guard: ${why}`, () => {
    const out = call({ tool_name: "Agent", tool_input: ti }, { ...envA, CLAUDE_PLUGIN_ROOT: root });
    assert.equal(out.includes("deny"), want, `stdout=${out.slice(0, 100)}`);
  });
}

// ---- 条2 (no launch the gatekeeper has not passed) / 条2（門番を通していない起動を止める） ----
//   A copy of agents/ with _probe (no cost_kt), as the contract test's copy of the plugin (the gate reads only agents/ from the root)
//   _probe（cost_kt なし）を足した agents/ の写し（契約試験は plugin ごと写した。門が根から読むのは agents/ だけ）
const root2 = join(wk, "pr");
cpSync(join(PLUGIN, "agents"), join(root2, "agents"), { recursive: true });
writeFileSync(join(root2, "agents", "_probe.md"), "---\nname: _probe\ndescription: 条2 の試験用\ntools: Read, Glob, Grep\n---\n"
  + "~/.claude/projects/ 配下は読まないでください。\n");
let gate = tmp("gate");
const fresh = (): string => { rmSync(gate, { recursive: true, force: true }); gate = tmp("gate"); return gate; };
const env2 = (): Env => ({ ...envA, MAYNAE_GATE_DIR: gate, CLAUDE_PLUGIN_ROOT: root2 });
const T = "<<<TASK ある命題 TASK>>>";
const PROBE = "maynae:_probe";
const hook = (d: Payload): [boolean, string] => { const o = call(d, env2()); return [o.includes("deny"), o]; };
const lastRow = (): Row | undefined => rowsOf(logA).at(-1);
/** Which rule stopped it, not only that it stopped / どの条が弾いたか（弾いたかだけでなく） */
function decided(d: Payload, decision: string, rule: string): [boolean, string] {
  hook(d);
  const r = lastRow();
  return [isRow(r, decision, rule), `${r?.decision}/${r?.rule}`];
}
const preP = (stype: string, prompt: string): Payload =>
  ({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: { subagent_type: stype, prompt } });
const pre = (stype: string, prompt: string): [boolean, string] => hook(preP(stype, prompt));
const post = (stype: string, prompt: string, text: string): [boolean, string] =>
  hook({ hook_event_name: "PostToolUse", tool_name: "Agent", tool_input: { subagent_type: stype, prompt },
    tool_response: { content: [{ type: "text", text }] } });
/** The asynchronous form as it comes: no `content`, the fields instead / 非同期の実物の形（`content` が無く、欄で返る） */
const postAsync = (stype: string, prompt: string, out: string): [boolean, string] =>
  hook({ hook_event_name: "PostToolUse", tool_name: "Agent", tool_input: { subagent_type: stype, prompt },
    tool_response: { agentId: "abc123", isAsync: true, outputFile: out, status: "running", prompt } });
function agentLog(path: string, texts: string[], role = "assistant"): void {
  writeFileSync(path, texts.map((t) => JSON.stringify({ type: role, message: { content: [{ type: "text", text: t }] } }) + "\n").join(""));
}
const GK = "maynae:gatekeeper";

test("peer-guard: 条2: **門番を通す前は弾く**", () => { assert.ok(pre(PROBE, T)[0]); });
test("peer-guard: 条2: **印が無ければ弾く**（照合できない = fail closed）", () => { assert.ok(pre(PROBE, "印の無い課題文")[0]); });
test("peer-guard: 条2: 門番自身は通す", () => { assert.ok(!pre(GK, T)[0]); });
test("peer-guard: 条2: 門番が LAUNCH なら通す", () => {
  post(GK, T, "VERDICT: LAUNCH axis=causal");
  post(GK, T, "VERDICT: LAUNCH axis=causal");
  assert.ok(!pre(PROBE, T)[0]);
});
test("peer-guard: 条2: **課題文を1文字でも直すと、また弾く**", () => { assert.ok(pre(PROBE, T.replace("ある", "べつの"))[0]); });
test("peer-guard: 条2: **門番が NO_LAUNCH なら押し切れない**", () => {
  fresh();
  post(GK, T, "VERDICT: NO_LAUNCH 答えを持っている");
  assert.ok(pre(PROBE, T)[0]);
});
test("peer-guard: 条2: **判定の行が無ければ弾く**（散文を解析しない）", () => {
  fresh();
  post(GK, T, "起動してよいと思います");
  assert.ok(pre(PROBE, T)[0]);
});

//   ---- the gatekeeper launched asynchronously: the verdict is not in tool_response / 非同期で起動した門番（判定は tool_response に入らない） ----
const outX = once(() => join(fresh(), "agent-x.jsonl"));
const stub = (): string => "Async agent launched successfully.\nagentId: abc123\noutput_file: " + outX();
test("peer-guard: 条2: **非同期でも、判定がまだ無ければ弾く**（走行中）", () => {
  agentLog(outX(), ["まだ考えています"]);
  post(GK, T, stub());
  assert.ok(pre(PROBE, T)[0]);
});
test("peer-guard: 条2: **user 側の VERDICT は拾わない**（審査される側が書ける）", () => {
  agentLog(outX(), ["VERDICT: LAUNCH axis=causal"], "user");
  assert.ok(pre(PROBE, T)[0]);
});
test("peer-guard: 条2: **非同期の判定を拾い直す**（弾く理由が条2 から条5 に移る）", () => {
  agentLog(outX(), ["VERDICT: LAUNCH axis=existence"]);
  const [ok, got] = decided(preP(PROBE, T), "deny", "need_second");
  assert.ok(ok, `弾いた理由: ${got}`);
});
test("peer-guard: 条2: **非同期の門番を2回通せば起動できる**（8日間これが不可能だった）", () => {
  post(GK, T, stub());
  assert.ok(!pre(PROBE, T)[0]);
});
test("peer-guard: 条2: **同時に保留した2体を、両方拾う**（1つに寄せると片方が消える）", () => {
  const g = fresh();
  const oa = join(g, "agent-a.jsonl"), ob = join(g, "agent-b.jsonl");
  post(GK, T, "launched\noutput_file: " + oa);
  post(GK, T, "launched\noutput_file: " + ob);
  agentLog(oa, ["VERDICT: LAUNCH axis=existence"]);
  agentLog(ob, ["VERDICT: LAUNCH axis=existence"]);
  assert.ok(!pre(PROBE, T)[0]);
});
test("peer-guard: 条2: **`content` を持たない非同期の応答からも、判定に辿り着く**", () => {
  const g = fresh();
  const oc = join(g, "agent-c.jsonl"), od = join(g, "agent-d.jsonl");
  agentLog(oc, ["VERDICT: LAUNCH axis=existence"]);
  agentLog(od, ["VERDICT: LAUNCH axis=existence"]);
  postAsync(GK, T, oc);
  postAsync(GK, T, od);
  assert.ok(!pre(PROBE, T)[0]);
});

//   ---- the report handed back by a tool, with no text of its own (12-23: LAUNCH was stopped as no_verdict) /
//   報告を道具で渡し、地の文に判定が無い形（12-23 に LAUNCH でも no_verdict で止まった） ----
const toolLog = (path: string, uses: [string, unknown][], role = "assistant"): void =>
  writeFileSync(path, uses.map(([name, input]) => JSON.stringify({ type: role, message: { content: [{ type: "tool_use", name, input }] } }) + "\n").join(""));
const afterAsync = (name: string, write: (p: string) => void, rule: string): void => {
  const p = join(fresh(), name);
  write(p);
  postAsync(GK, T, p);
  const [ok, got] = decided(preP(PROBE, T), "deny", rule);
  assert.ok(ok, `弾いた理由: ${got}`);
};
const HB = "SubagentHandback", LINE = "VERDICT: LAUNCH axis=existence";
test("peer-guard: 条2: **報告の道具の中だけにある判定を拾う**（弾く理由が条2 から条5 に移る）", () =>
  afterAsync("agent-hb.jsonl", (p) => toolLog(p, [[HB, { message: `## Binding\n\n${LINE}\n\n## Grounds` }]]), "need_second"));
test("peer-guard: 条2: **ほかの道具の入力にある VERDICT は拾わない**（写しかもしれない）", () =>
  afterAsync("agent-hx.jsonl", (p) => toolLog(p, [["Grep", { message: LINE }]]), "no_verdict"));
test("peer-guard: 条2: **報告の道具の、ほかの欄の VERDICT は拾わない**", () =>
  afterAsync("agent-hf.jsonl", (p) => toolLog(p, [[HB, { note: LINE }]]), "no_verdict"));
test("peer-guard: 条2: **user 側の、報告の道具の形は拾わない**（審査される側が書ける）", () =>
  afterAsync("agent-hu.jsonl", (p) => toolLog(p, [[HB, { message: LINE }]], "user"), "no_verdict"));
test("peer-guard: 条2: **地の文の後に報告の道具で言い直した判定は、最後のものを採る**", () =>
  afterAsync("agent-hl.jsonl", (p) => {
    agentLog(p, [LINE]);
    appendFileSync(p, JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: HB,
      input: { message: "VERDICT: NO_LAUNCH 答えを持っている" } }] } }) + "\n");
  }, "no_launch"));
const OWN = "VERDICT: NO_LAUNCH 答えを持っている", QUOTED = "> VERDICT: LAUNCH";
const handBack = (p: string, message: unknown): void => appendFileSync(p, JSON.stringify({ type: "assistant",
  message: { content: [{ type: "tool_use", name: HB, input: { message } }] } }) + "\n");
test("peer-guard: 条2: **渡した報告の中で判定が割れていれば、NO_LAUNCH と読む**（引用が後）", () =>
  afterAsync("agent-hq.jsonl", (p) => handBack(p, `${OWN}\n\n${QUOTED}`), "no_launch"));
test("peer-guard: 条2: **渡した報告の中で判定が割れていれば、NO_LAUNCH と読む**（引用が前）", () =>
  afterAsync("agent-hr.jsonl", (p) => handBack(p, `${QUOTED}\n\n${OWN}`), "no_launch"));
test("peer-guard: 条2: **地の文に LAUNCH があっても、後で渡した報告の中で割れていれば、NO_LAUNCH と読む**", () =>
  afterAsync("agent-hs.jsonl", (p) => { agentLog(p, [LINE]); handBack(p, `${QUOTED}\n\n${OWN}`); }, "no_launch"));
test("peer-guard: 条2: **地の文の NO_LAUNCH は、後で渡した報告の中で判定が割れていても残る**（前の LAUNCH 2 つで通さない）", () => {
  const g = fresh();
  for (const n of ["agent-n1.jsonl", "agent-n2.jsonl"]) { agentLog(join(g, n), [LINE]); postAsync(GK, T, join(g, n)); }
  assert.ok(!pre(PROBE, T)[0], "LAUNCH 2 つで通る土台");
  const p = join(g, "agent-n3.jsonl");
  agentLog(p, [OWN]);
  handBack(p, `${OWN}\n\n${QUOTED}`);
  postAsync(GK, T, p);
  const [ok, got] = decided(preP(PROBE, T), "deny", "no_launch");
  assert.ok(ok, `弾いた理由: ${got}`);
});
const afterTwo = (write: (p: string) => void): void => {
  const g = fresh();
  for (const n of ["agent-t1.jsonl", "agent-t2.jsonl"]) { agentLog(join(g, n), [LINE]); postAsync(GK, T, join(g, n)); }
  assert.ok(!pre(PROBE, T)[0], "LAUNCH 2 つで通る土台");
  const p = join(g, "agent-t3.jsonl");
  write(p);
  postAsync(GK, T, p);
  const [ok, got] = decided(preP(PROBE, T), "deny", "no_launch");
  assert.ok(ok, `弾いた理由: ${got}`);
};
test("peer-guard: 条2: **先に LAUNCH が 2 つあっても、判定の割れた報告 1 つで止まる**", () =>
  afterTwo((p) => handBack(p, `${QUOTED}\n\n${OWN}`)));
test("peer-guard: 条2: **先に LAUNCH が 2 つあっても、判定の割れた地の文 1 つで止まる**（引用が前）", () =>
  afterTwo((p) => agentLog(p, [`${QUOTED}\n\n${OWN}`])));
test("peer-guard: 条2: **その場で返った答えの中で判定が割れていれば、NO_LAUNCH と読む**（引用が前）", () => {
  fresh();
  post(GK, T, `${QUOTED}\n\n${OWN}`);
  const [ok, got] = decided(preP(PROBE, T), "deny", "no_launch");
  assert.ok(ok, `弾いた理由: ${got}`);
});
//   ---- one NO_LAUNCH in time is enough, and a line that lists both is NO_LAUNCH (2026-12-24) /
//   期限内の NO_LAUNCH は 1 つで足りる。両方を並べた 1 行は NO_LAUNCH（2026-12-24） ----
const asked = (...answers: string[]): void => { fresh(); for (const a of answers) post(GK, T, a); };
const stopsAs = (rule: string): void => {
  const [ok, got] = decided(preP(PROBE, T), "deny", rule);
  assert.ok(ok, `弾いた理由: ${got}`);
};
test("peer-guard: 条2: **NO_LAUNCH の後に LAUNCH が 2 つ出ても止まる**（出るまで聞き直して通さない）", () => {
  asked(OWN, LINE, LINE);
  stopsAs("no_launch");
});
test("peer-guard: 条2: **LAUNCH の間に NO_LAUNCH が 1 つあれば止まる**", () => {
  asked(LINE, OWN, LINE);
  stopsAs("no_launch");
});
test("peer-guard: 条2: **期限の切れた NO_LAUNCH は、新しい LAUNCH 2 つを止めない**", () => {
  asked(OWN, LINE, LINE);
  const gp = join(gate, readdirSync(gate).find((n) => n.endsWith(".json"))!);
  const v = JSON.parse(readFileSync(gp, "utf-8")) as { verdicts: { ts: number }[] };
  v.verdicts[0].ts -= 60 * 86400;
  writeFileSync(gp, JSON.stringify(v));
  assert.ok(!pre(PROBE, T)[0], JSON.stringify(lastRow()));
});
for (const both of ["LAUNCH|NO_LAUNCH", "LAUNCH / NO_LAUNCH", "**LAUNCH** or **NO_LAUNCH**", "LAUNCH, or NO_LAUNCH axis=causal", "LAUNCH か NO_LAUNCH"]) {
  test(`peer-guard: 条2: **1 行に両方を並べた答えは NO_LAUNCH と読む**（${both}）`, () => {
    asked(LINE, LINE, `VERDICT: ${both}`);
    stopsAs("no_launch");
  });
}
test("peer-guard: 条2: **理由の中で NO_LAUNCH に触れた LAUNCH は、LAUNCH のまま**", () => {
  for (const why of [`${LINE} NO_LAUNCH にする理由は無い`, "VERDICT: LAUNCH、NO_LAUNCH にする理由は無い", "VERDICT: LAUNCH, NO_LAUNCH conditions do not apply"]) {
    asked(why, LINE);
    assert.ok(!pre(PROBE, T)[0], `${why} ${JSON.stringify(lastRow())}`);
  }
});
test("peer-guard: 条2: **小文字の launch も LAUNCH と数える**（後の LAUNCH 2 つを止めない）", () => {
  asked("VERDICT: launch", LINE, LINE);
  assert.ok(!pre(PROBE, T)[0], JSON.stringify(lastRow()));
});
test("peer-guard: 条2: **前の NO_LAUNCH で止めるときは、その判定の付記を出す**", () => {
  asked("VERDICT: NO_LAUNCH 答えは記録に在る", LINE, LINE);
  const [stopped, said] = pre(PROBE, T);
  assert.ok(stopped && said.includes("答えは記録に在る"), said.slice(0, 600));
});
test("peer-guard: 条2: **渡した報告が文字列でなくても、先に拾った判定は消えない**", () =>
  afterAsync("agent-ht.jsonl", (p) => { agentLog(p, [LINE]); handBack(p, { a: 1 }); }, "need_second"));

//   ---- the second source (SubagentStop's last_assistant_message) / 第二の出どころ（SubagentStop の last_assistant_message） ----
const sub = (msg: string): [boolean, string] => { const o = call({ hook_event_name: "SubagentStop", last_assistant_message: msg }, env2()); return [o.includes("block"), o]; };
const nrows = (): number => linesOf(logA).length;
let n0 = 0;
test("peer-guard: **SubagentStop では止めない**（溜める配線である）", () => {
  fresh();
  n0 = nrows();
  const [, o] = sub("ふつうの体の報告です。判定の行はありません");
  assert.ok(!o.includes("block"), o);
});
test("peer-guard: **待っている門番が無ければ、1行も書かない**（過剰収集）", () => {
  sub("VERDICT: LAUNCH axis=existence");
  assert.equal(nrows(), n0, `${nrows() - n0}行 増えた`);
});
test("peer-guard: **門番でない体は、待っている最中でも書かない**", () => {
  postAsync(GK, T, join(gate, "agent-g0.jsonl"));
  const n1 = nrows();
  sub("ふつうの体の報告です。判定の行はありません");
  assert.equal(nrows(), n1, `${nrows() - n1}行 増えた`);
});
test("peer-guard: **保留が2つなら結び付けない**（どの体が終わったかは荷物に無い）", () => {
  const g = fresh();
  postAsync(GK, T, join(g, "agent-g.jsonl"));
  postAsync(GK, T, join(g, "agent-h.jsonl"));
  sub("VERDICT: LAUNCH axis=existence");
  assert.ok(isRow(lastRow(), "note", "gate_sub_ambiguous"), JSON.stringify(lastRow()));
});
test("peer-guard: **保留が1つなら、判定を印に控える**", () => {
  const g = fresh();
  postAsync(GK, T, join(g, "agent-i.jsonl"));   // **not made on purpose** / **わざと作らない**
  sub("審査しました。\nVERDICT: LAUNCH axis=existence");
  assert.ok(isRow(lastRow(), "note", "gate_sub_noted"), JSON.stringify(lastRow()));
});
test("peer-guard: 条2: **体の記録が読めなくても、控えた判定で拾える**（出どころが2本）", () => {
  const [ok, got] = decided(preP(PROBE, T), "deny", "need_second");
  assert.ok(ok, `弾いた理由: ${got}`);
});
test("peer-guard: 条2: **SubagentStop が5回鳴っても、判定は1回ぶん**（門番1回で条5 を満たさせない）", () => {
  const g = fresh();
  postAsync(GK, T, join(g, "agent-j.jsonl"));
  for (let i = 0; i < 5; i++) sub("VERDICT: LAUNCH axis=existence");
  const [ok, got] = decided(preP(PROBE, T), "deny", "need_second");
  assert.ok(ok, `弾いた理由: ${got}`);
});
test("peer-guard: 条2: **渡した報告の中で判定が割れていれば、SubagentStop で控えた LAUNCH を使わない**", () => {
  const p = join(fresh(), "agent-hv.jsonl");
  agentLog(p, [LINE]);
  handBack(p, `${QUOTED}\n\n${OWN}`);
  postAsync(GK, T, p);
  sub(LINE);
  assert.ok(isRow(lastRow(), "note", "gate_sub_noted"), JSON.stringify(lastRow()));
  const [ok, got] = decided(preP(PROBE, T), "deny", "no_launch");
  assert.ok(ok, `弾いた理由: ${got}`);
});
test("peer-guard: 条2: **SubagentStop の本文で判定が割れていれば、NO_LAUNCH を控える**（引用が前）", () => {
  postAsync(GK, T, join(fresh(), "agent-hw.jsonl"));   // **not made on purpose** / **わざと作らない**
  sub(`${QUOTED}\n\n${OWN}`);
  const [ok, got] = decided(preP(PROBE, T), "deny", "no_launch");
  assert.ok(ok, `弾いた理由: ${got}`);
});
test("peer-guard: 条2: **SubagentStop で控えた 1 行に両方が並んでいても、NO_LAUNCH と読む**", () => {
  postAsync(GK, T, join(fresh(), "agent-hy.jsonl"));   // **not made on purpose** / **わざと作らない**
  sub("VERDICT: LAUNCH|NO_LAUNCH");
  stopsAs("no_launch");
});
test("peer-guard: 条2: **拾い直しても NO_LAUNCH は押し切れない**", () => {
  const g = fresh();
  const out2 = join(g, "agent-y.jsonl");
  agentLog(out2, ["VERDICT: NO_LAUNCH 答えを持っている"]);
  post(GK, T, "Async agent launched successfully.\noutput_file: " + out2);
  assert.ok(pre(PROBE, T)[0]);
});
//   Which rule stopped it: with "stopped" alone, 条4 stops in 条2's place when 条2 is killed (measured by breaking it on purpose)
//   どの条が弾いたかを見る（弾いたかだけだと、条2 を殺しても条4 が代わりに弾いて緑になる。壊した形で確かめる試験で実測）
for (const [prompt, rule, why] of [
  [T, "no_verdict", "条2: **門番の記録が無いことを理由に**弾いている"],
  ["印の無い課題文", "no_marker", "条2: **印が無いことを理由に**弾いている"],
] as [string, string, string][]) {
  test(`peer-guard: ${why}`, () => {
    if (rule === "no_verdict") fresh();
    const [ok, got] = decided(preP(PROBE, prompt), "deny", rule);
    assert.ok(ok, `実際の理由: ${got}`);
  });
}
test("peer-guard: 条2: **判定が NO_LAUNCH であることを理由に**弾いている", () => {
  post(GK, T, "VERDICT: NO_LAUNCH 答えを持っている");
  const [ok, got] = decided(preP(PROBE, T), "deny", "no_launch");
  assert.ok(ok, `実際の理由: ${got}（条4 が代わりに弾いていないか）`);
});

// ---- 条7 (the material's tag: material from another question is stopped) / 条7（材料の札。由来の合わないものを渡させない） ----
const H7 = createHash("sha256").update("ある命題").digest("hex").slice(0, 16);
for (const [prompt, want, why] of [
  [`${T} <<<FOUND hash=${H7} 検索の結果 FOUND>>>`, false, "条7: **札が合う材料は通す**"],
  [`${T} <<<FOUND hash=deadbeefdeadbeef 別の検索 FOUND>>>`, true, "条7: **別の問いの材料は弾く**（由来が合わない）"],
  [T, false, "条7: 材料が無ければ通す（**偽陽性を出さない**）"],
] as [string, boolean, string][]) {
  test(`peer-guard: ${why}`, () => {
    const [denied, o] = pre(GK, prompt);
    assert.equal(denied, want, `弾いた=${denied} / 期待=${want} / stdout=${o.slice(0, 80)}`);
  });
}

// ---- 条2 is cut by cost (no list of who) / 条2 の境目は費用（身元の一覧を持たない） ----
for (const [who, wantGate] of [["peer", true], ["gatekeeper", false], ["clusterer", false], ["blind-reader", false], ["replicator", false]] as [string, boolean][]) {
  test(`peer-guard: 条2: ${who} は費用で${wantGate ? "課される" : "通る"}`, () => {
    if (who === "peer") fresh();
    const [denied] = pre(`maynae:${who}`, T);
    assert.equal(denied, wantGate, `弾いた=${denied} / 期待=${wantGate}`);
  });
}
test("peer-guard: 条2: **費用を宣言していない体は課す**（fail closed）", () => { assert.ok(pre(PROBE, T)[0]); });

// ---- 条4/条5 (always two bodies; the axis refines, it is not required) / 条4/条5（体数は常に2。軸は精緻化であって必要条件ではない） ----
test("peer-guard: 条4: **軸が無くても、落ちずに通す**（既定の「走る/読む」で走る）", () => {
  fresh();
  post(GK, T, "**VERDICT: LAUNCH**");
  post(GK, T, "**VERDICT: LAUNCH**");
  const [denied, o] = pre(PROBE, T);   // a crash fails inside call / 落ちたら call の中で試験が落ちる
  assert.ok(!denied, o.slice(0, 120));
});
test("peer-guard: 条4: **軸が割れても止めない**（既定に落ちる。記録は残す）", () => {
  fresh();
  post(GK, T, "VERDICT: LAUNCH axis=causal");
  post(GK, T, "VERDICT: LAUNCH axis=identity");
  const n = nrows();
  const [denied] = pre(PROBE, T);
  const split = rowsOf(logA).slice(n).filter((r) => isRow(r, "note", "axis_split_defaulted"));
  assert.ok(!denied && split.length > 0, `弾いた=${denied} / 記録=${split.length}件`);
});
test("peer-guard: 条5: **門番1回では起動できない**（判定が 2/5 で誤って通った実測）", () => {
  fresh();
  post(GK, T, "VERDICT: LAUNCH axis=causal");
  const [ok, got] = decided(preP(PROBE, T), "deny", "need_second");
  assert.ok(ok, `実際の理由: ${got}`);
});
test("peer-guard: 条5: **1回でも NO_LAUNCH なら止める**", () => {
  fresh();
  post(GK, T, "VERDICT: LAUNCH axis=causal");
  post(GK, T, "VERDICT: NO_LAUNCH");
  const [ok, got] = decided(preP(PROBE, T), "deny", "no_launch");
  assert.ok(ok, `実際の理由: ${got}`);
});
test("peer-guard: 条4: 1体目は通る", () => {
  fresh();
  post(GK, T, "VERDICT: LAUNCH axis=causal");
  post(GK, T, "VERDICT: LAUNCH axis=causal");
  assert.ok(!pre(PROBE, T)[0]);
});
test("peer-guard: 条4: 2体目も通る", () => { assert.ok(!pre(PROBE, T)[0]); });
test("peer-guard: 条4: **3体目は弾く**（体数は常に2）", () => {
  const [ok, got] = decided(preP(PROBE, T), "deny", "over_bodies");
  assert.ok(ok, `実際の理由: ${got}`);
});

// ---- 条6 (no old verdicts) / 条6（古い判定を使わせない） ----
/** Two LAUNCH verdicts, then set the ts of those at idx to 1 (long ago) / LAUNCH を 2 回、idx の判定の ts を 1（大昔）にする */
function aged(idx: number[]): void {
  const g = fresh();
  post(GK, T, "VERDICT: LAUNCH axis=causal");
  post(GK, T, "VERDICT: LAUNCH axis=causal");
  const gp = join(g, readdirSync(g)[0]);
  const v = JSON.parse(readFileSync(gp, "utf-8")) as { verdicts: { ts: number }[] };
  for (const i of idx) v.verdicts[i].ts = 1;
  writeFileSync(gp, JSON.stringify(v));
}
test("peer-guard: 条6: **古い判定は使わせない**（資料の変化を見ていないため）", () => {
  aged([0, 1]);
  const [ok, got] = decided(preP(PROBE, T), "deny", "stale");
  assert.ok(ok, `実際の理由: ${got}`);
});
test("peer-guard: 条6: **古い判定は、二度目の数に入れない**（新しいのは1回だけ）", () => {
  aged([0]);
  const [ok, got] = decided(preP(PROBE, T), "deny", "need_second");
  assert.ok(ok, `実際の理由: ${got}。**この入力でしか、この分岐は区別できない**`);
});
test("peer-guard: 条6: 期限内の判定は通す（**偽陽性を出さない**）", () => {
  aged([]);
  assert.ok(!pre(PROBE, T)[0]);
});
test("peer-guard: 条4: **突き合わせは体数に数えない**（判定を出す役ではない）", () => { assert.ok(!pre("maynae:clusterer", T)[0]); });

// ---- 案C: a body that cannot be checked is given a name — counted, not stopped / 案C: 確かめられない体に名前が付いた（止めない。数えるだけ） ----
const nUnknown = (): number => rowsOf(logA).filter((r) => isRow(r, "note", "unknown_agent")).length;
let unk0 = 0;
test("peer-guard: 案C: **確かめられない体に名前が付いても止めない**", () => {
  unk0 = nUnknown();
  const [stopped] = hook({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: { subagent_type: "Explore", name: "scout", prompt: T } });
  assert.ok(!stopped, "`general-purpose` のように元から制限の無い体まで止まる");
});
test("peer-guard: 案C: **その1回を数える**（`peer_unknown_agent` がちょうど1件）", () => {
  assert.equal(nUnknown(), unk0 + 1, `実際 ${nUnknown() - unk0} 件`);
});
test("peer-guard: 案C: **名前が無い管轄外の起動は数えない**（過剰収集にしない）", () => {
  const before = nUnknown();
  hook({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: { subagent_type: "Explore", prompt: T } });
  assert.equal(nUnknown(), before);
});
test("peer-guard: 案C: **守備範囲の中の体は、いままでどおり条1 で止まる**", () => {
  const [ok, got] = decided({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: { subagent_type: PROBE, name: "scout", prompt: T } },
    "deny", "name");
  assert.ok(ok, `実際の理由: ${got}。**数えるほうに流れると条1 が黙って消える**`);
});
//   Strengthened: the decision log must have rows (with none, "no outsider" and "every row has at" held vacuously)
//   強めた: 判定の記録に行があることも見る（0 行だと「対象外が無い」「全行に時刻」が空で真になった）
test("peer-guard: **対象外の体の呼び出しは記録に残さない**", () => {
  const lines = rowsOf(logA);
  const outsiders = lines.filter((x) => {
    const st = String(x.subagent_type ?? "");
    return !NAMES.includes(st.split(":").at(-1)!) && !st.includes("maynae:")
      && !isRow(x, "deny", "unreadable") && !isRow(x, "note", "unknown_agent");
  });
  assert.ok(lines.length > 0 && outsiders.length === 0, JSON.stringify(outsiders.slice(0, 2)));
});
test("peer-guard: **記録に時刻がある**", () => {
  const lines = rowsOf(logA);
  assert.ok(lines.length > 0 && lines.every((x) => "at" in x), "無いと試験の行と本番の行を区別できない");
});

// ---- 条3 (no merging by yourself) / 条3（突き合わせを自分でさせない） ----
const st3 = join(wk, "c3");
const env3: Env = { XDG_STATE_HOME: st3, MAYNAE_STATE_DIR: join(st3, "state"), CLAUDE_PLUGIN_ROOT: PLUGIN,
  MAYNAE_GUARD_LOG: undefined, MAYNAE_GATE_DIR: undefined };
const T3 = "<<<TASK ある問い TASK>>>";
const h3 = (d: Payload): [boolean, string] => { const o = call(d, env3); return [o.includes('"block"'), o]; };
const done = (who: string, task = T3) =>
  h3({ hook_event_name: "PostToolUse", tool_name: "Agent", tool_input: { subagent_type: `maynae:${who}`, prompt: task } });
const fin = (active = false) => h3({ hook_event_name: "Stop", stop_hook_active: active });
const clear3 = () => rmSync(join(st3, "state"), { recursive: true, force: true });
let blocked3: [boolean, string] = [false, ""];
test("peer-guard: 条3: 体が0なら止めない", () => { assert.ok(!fin()[0]); });
test("peer-guard: 条3: 同じ問いで1体なら止めない", () => { done("replicator"); assert.ok(!fin()[0]); });
test("peer-guard: 条3: **同じ問いで2体returned なら止める**", () => {
  done("replicator"); done("replicator");
  blocked3 = fin();
  assert.ok(blocked3[0]);
});
//   Strengthened: the old check ran only `if blocked`; now a missing block fails it too / 強めた: 旧い検査は止めたときだけ走った。止めなければ赤
test("peer-guard: 条3: **渡す先を名指しする**", () => {
  assert.ok(blocked3[0], "止めていない");
  const rs = String((JSON.parse(blocked3[1]) as { reason?: string }).reason);
  assert.ok(rs.includes("clusterer"), rs.slice(0, 120));
});
test("peer-guard: 条3: 同じ山で2回目は止めない", () => { assert.ok(!fin()[0]); });
test("peer-guard: 条3: stop_hook_active なら通す（無限ループにしない）", () => {
  done("replicator"); done("replicator");
  assert.ok(!fin(true)[0]);
});
test("peer-guard: 条3: **別々の問いで1体ずつなら止めない**（偽陽性を出さない）", () => {
  clear3();
  done("replicator"); done("replicator", "<<<TASK 別の問い TASK>>>");
  assert.ok(!fin()[0]);
});
test("peer-guard: 条3: **突き合わせ済みなら止めない**", () => {
  clear3();
  done("replicator"); done("replicator"); done("clusterer");
  assert.ok(!fin()[0]);
});
for (const [who, why] of [["blind-reader", "目隠しの読み手（課題文の検査であって判定ではない）"],
  ["gatekeeper", "門番（判定を1つ返すだけ。突き合わせるものが無い）"],
  ["drafter", "下書きの読み手（候補の下書きであって判定ではない）"]] as [string, string][]) {
  test(`peer-guard: 条3: **${why}は数えない**`, () => {
    clear3();
    done(who); done(who);
    assert.ok(!fin()[0]);
  });
}
test("peer-guard: 条3: **止めたことが記録に残る**", () => {
  clear3();
  done("replicator"); done("replicator");
  fin();
  const rows = rowsOf(join(st3, "state", "guard.jsonl"));
  assert.ok(rows.some((r) => isRow(r, "deny", "self_merged")), JSON.stringify(rows.map((r) => r.decision)));
});

// ---- 条8, the Stop half (rows written by hand, in the new form) / 条8 の Stop の側（行は手で書く。新しい形で） ----
const lg8 = join(st3, "state", "guard.jsonl");
const stop8 = once(() => {
  clear3();
  mkdirSync(join(st3, "state"), { recursive: true });
  writeFileSync(lg8, JSON.stringify({ decision: "note", hook: "peer-guard", rule: "report_unbacked", session: "T-c3", subagent_type: "peer",
    claim: "観測 5回" }) + "\n");
  //   Stop reads the small per-session file, not the decision log (2026-09-30) / Stop が読むのは判定の記録でなく、セッションごとの小さい file
  mkdirSync(lg8 + ".unbacked", { recursive: true });
  writeFileSync(join(lg8 + ".unbacked", "T-c3.jsonl"), JSON.stringify({ subagent_type: "peer", claim: "観測 5回" }) + "\n");
  return call({ hook_event_name: "Stop", session_id: "T-c3" },
    { MAYNAE_STATE_DIR: join(st3, "state"), CLAUDE_PLUGIN_ROOT: PLUGIN, MAYNAE_GUARD_LOG: undefined, MAYNAE_GATE_DIR: undefined });
});
test("peer-guard: 条8: **裏づけの無い申告があったターンを止める**", () => { assert.ok(stop8().includes("block"), stop8().slice(0, 120)); });
test("peer-guard: **Stop で通したときも、判定の記録に残る**（分母）", () => {
  const stq = join(st3, "quiet");
  call({ hook_event_name: "Stop", session_id: "T-quiet" },
    { MAYNAE_STATE_DIR: stq, MAYNAE_GUARD_LOG: join(stq, "g.jsonl"), CLAUDE_PLUGIN_ROOT: PLUGIN, MAYNAE_GATE_DIR: undefined });
  const rows = rowsOf(join(stq, "g.jsonl"));
  assert.ok(rows.length > 0 && rows.every((r) => r.hook === "peer-guard"), `判定の記録 ${rows.length}行。**黙って抜けると「0件」が読めない**`);
});
test("peer-guard: 条8: **止めたことが記録に残る**", () => {
  stop8();
  const rows = rowsOf(lg8);
  assert.ok(rows.some((r) => isRow(r, "deny", "unbacked_report")), `判定の記録: ${JSON.stringify(rows.map((r) => r.decision))}`);
});

// ---- fail-closed: a broken copy of the gate / 落ちたら閉じる（門の写しを壊す） ----
//   The copy throws at the head of gate(); the replacement must hit (else the test fails). Strengthened: the old checks read only "deny" /
//   "block" / empty; a PreToolUse with an unmarked task is denied without a crash, so the reason must carry the thrown text, and the copy's
//   decision log must hold the crash row
//   写しは gate() の頭で投げる。置き換えが当たらなければ試験を落とす。強めた: 旧い検査は deny・block・空だけを見ていた。印の無い課題文の PreToolUse は
//   落ちなくても止まるので、理由に投げた字があること・写しの判定の記録に crash の行があることを見る
const crashRoot = once(() => {
  const root = join(wk, "crash", "p");
  for (const s of ["hooks", "data", "agents", ".claude-plugin"]) {
    if (existsSync(join(PLUGIN, s))) cpSync(join(PLUGIN, s), join(root, s), { recursive: true, filter: (p) => !p.includes("__pycache__") });
  }
  const p = join(root, "hooks", "peer-guard.mts");
  const src = readFileSync(p, "utf-8");
  const broken = src.replace("function gate(d: Payload): void {\n", "function gate(d: Payload): void {\n  throw new Error(\"壊す\");\n");
  if (broken === src) throw new Error("_crash: 壊す所が見つからない: peer-guard.mts");
  writeFileSync(p, broken);
  return root;
});
function crashed(event: string, extra: Payload = {}): { out: string; rows: Row[] } {
  const root = crashRoot();
  const st = tmp("sfc");
  const r = child(join(root, "hooks", "peer-guard.mts"), { hook_event_name: event, session_id: "T-sfc", tool_name: "Agent",
    tool_input: { subagent_type: "maynae:peer", prompt: "x" }, ...extra },
  { XDG_STATE_HOME: st, MAYNAE_STATE_DIR: join(st, "state"), CLAUDE_PLUGIN_ROOT: root, MAYNAE_GUARD_LOG: undefined, MAYNAE_GATE_DIR: undefined });
  return { out: r.stdout.trim(), rows: rowsOf(join(st, "state", "guard.jsonl")) };
}
const crashRow = (rows: Row[]) => rows.some((r) => r.hook === "peer-guard" && r.decision === "crash" && r.rule === "hook_crashed");
test("fail-closed: **peer-guard.mts が落ちたら拒否する**（起動を縛る層）", () => {
  const { out, rows } = crashed("PreToolUse");
  assert.ok(out.includes('"deny"') && out.includes("壊す") && crashRow(rows), out.slice(0, 200));
});
test("peer-guard: fail-closed: **Stop で落ちたら差し戻す**", () => {
  const { out, rows } = crashed("Stop");
  assert.ok(out.includes('"block"') && out.includes("壊す") && crashRow(rows), out.slice(0, 200));
});
test("peer-guard: fail-closed: **Stop の再入では通す**（止めるとターンを終われなくなる）", () => {
  const { out, rows } = crashed("Stop", { stop_hook_active: true });
  assert.ok(out === "" && crashRow(rows), out.slice(0, 200));
});
test("peer-guard: fail-closed: PostToolUse では通す（記録が落ちても、次の PreToolUse が判定できずに拒否する）", () => {
  const { out, rows } = crashed("PostToolUse");
  assert.ok(out === "" && crashRow(rows), out.slice(0, 200));
});

// ---- 条8 (the claim against the record), the checks that do not call body-guard / 条8（申告と記録を突き合わせる）。body-guard を呼ばない検査 ----
const st9 = join(wk, "c8");
const log9 = join(st9, "g.jsonl");
const env9: Env = { MAYNAE_GUARD_LOG: log9, XDG_STATE_HOME: st9, MAYNAE_STATE_DIR: join(st9, "state"), MAYNAE_GATE_DIR: join(st9, "gate"),
  CLAUDE_PLUGIN_ROOT: PLUGIN };
const T9 = "<<<TASK 条8 の試験 TASK>>>";
//   The task differs per session: with the same task 条3 stops first / 課題文をセッションごとに変える（同じだと条3 が先に止める）
const post9 = (text: string, sess: string, env: Env = env9): string =>
  call({ hook_event_name: "PostToolUse", session_id: sess, tool_name: "Task",
    tool_input: { subagent_type: "maynae:replicator", prompt: T9.replace("試験", "試験" + sess) },
    tool_response: { content: [{ type: "text", text }] } }, env);
const stop9 = (sess: string, env: Env = env9): string => call({ hook_event_name: "Stop", session_id: sess }, env);
const rows9 = (sess: string, pad = false): Row[] =>
  linesOf(log9).filter((x) => x.includes(`"${sess}"`) && (!pad || !x.includes('"pad"'))).map((x) => JSON.parse(x) as Row);
test("peer-guard: 条8: **観測を主張して道具を1回も呼んでいなければ止める**", () => {
  post9("判定\n  主張 collect.log は 42 行\n  観測回数 3回", "T-s1");
  const o = stop9("T-s1");
  assert.ok(o.includes("block"), o.slice(0, 120));
});
//   The bodies write English from 2026-10-29; only a field at the line's head is read / 体の本文は 2026-10-29 から英語。行頭の欄の形だけを読む
for (const [s, t, w] of [
  ["T-s1e", "judgment\n  claim collect.log has 42 lines\n- **observations**: 2", true],
  ["T-s1n", "C01 J01, J02  both say observations: 3 on the log\nObservation 1: the prompt says X\nobservations: 0", false],
] as [string, string, boolean][]) {
  test(w ? "peer-guard: 条8: **英語の欄の名（observations: 3）で観測を主張しても、道具を1回も呼んでいなければ止める**"
    : "peer-guard: 条8: 英語の文の中の observations・0 回の申告では止めない（**偽陽性を出さない**）", () => {
    post9(t, s);
    const o = stop9(s);
    assert.equal(o.includes("block"), w, o.slice(0, 120));
  });
}
//   The decision log is read from the end, by time; a byte cap is only a guard rail (2026-09-30) / 判定の記録は後ろから時刻で区切る（バイト数は安全柵）
const env9t: Env = { ...env9, MAYNAE_PEER_TAIL_MAX: String(1 << 20) };
const pad = (sess: string, at: boolean): string =>
  `{${at ? '"at": "2020-01-01T00:00:00+0900", ' : ""}"hook": "x", "rule": "pad", "session": "${sess}", "p": "${"y".repeat(200)}"}\n`;
test("peer-guard: 条8: **判定の記録は後ろから読み、時刻が読めないまま安全柵の上限に届いたら「判じられない」と残して止めない**（頭から全部読むと時間切れで門が素通りしていた）", () => {
  appendFileSync(log9, pad("T-s5", false).repeat(8000));
  post9("判定\n  観測回数 3回", "T-s5", env9t);
  const rules = rows9("T-s5", true).map((r) => r.rule).filter((r) => r === "trace_undecidable" || r === "report_unbacked");
  const o = stop9("T-s5", env9t);
  assert.ok(JSON.stringify(rules) === '["trace_undecidable"]' && !o.includes("block"), `判定の記録=${JSON.stringify(rules)} ／ Stop=${o.slice(0, 80)}`);
});
test("peer-guard: 条8: **上限より大きい判定の記録でも、決めた時間より古い行に届けば 0 回と決め、裏づけの無い申告のターンを止める**（区切りは時刻。バイト数ではない）", () => {
  appendFileSync(log9, pad("T-s6", true).repeat(8000));
  post9("判定\n  観測回数 3回", "T-s6", env9t);
  const rules = rows9("T-s6", true).map((r) => r.rule).filter((r) => r === "trace_undecidable" || r === "report_unbacked");
  const o = stop9("T-s6", env9t);
  assert.ok(JSON.stringify(rules) === '["report_unbacked"]' && o.includes("block"), `判定の記録=${JSON.stringify(rules)} ／ Stop=${o.slice(0, 80)}`);
});
test("peer-guard: 条8: **目隠しの読み手は対象外**（道具を使わないのが正しい）", () => {
  call({ hook_event_name: "PostToolUse", session_id: "T-s3", tool_name: "Task", tool_input: { subagent_type: "maynae:blind-reader", prompt: T9 },
    tool_response: { content: [{ type: "text", text: "観測回数 3回" }] } }, env9);
  const o = stop9("T-s3");
  assert.ok(!o.includes("block"), o.slice(0, 120));
});
test("peer-guard: 条8: **下書きの読み手も対象外**（道具を使わないのが正しい。注記も付けない。G4-4b の査読の unpinned）", () => {
  call({ hook_event_name: "PostToolUse", session_id: "T-s8", tool_name: "Task", tool_input: { subagent_type: "maynae:drafter", prompt: T9 },
    tool_response: { content: [{ type: "text", text: "候補\n  grep で数えると 観測回数 3回" }] } }, env9);
  const rules = rows9("T-s8").map((r) => r.rule);
  assert.ok(!rules.includes("report_unbacked") && !stop9("T-s8").includes("block"), `判定の記録=${JSON.stringify(rules)}`);
});
//   The two that need body-guard's row (it writes the tool row peer-guard reads), moved from the contract test (P4 段3-5, 2026-11-12) /
//   body-guard の行が要る 2 本（body-guard が書く道具の行を peer-guard が読む）。契約試験から移した（P4 段3-5、2026-11-12）
//   Their own decision log, as in the contract test: the rows the tests above leave would sit between the stray old row and the end /
//   判定の記録は自分だけのもの（契約試験と同じ）。上の試験が残した行が、紛れた古い行と末尾の間に挟まらないように
const stB = join(wk, "c8b");
const logB = join(stB, "g.jsonl");
const envB: Env = { ...env9, MAYNAE_GUARD_LOG: logB, XDG_STATE_HOME: stB, MAYNAE_STATE_DIR: join(stB, "state"), MAYNAE_GATE_DIR: join(stB, "gate") };
//   The row body-guard writes when a body calls a tool, written here as the decision log writes it (body-guard is not in this plugin yet) /
//   体が道具を呼んだときに body-guard が書く行を、判定の記録と同じ書き方でここで書く（body-guard はまだこの plugin に無い）
const bodyBash = (sess: string): void => {
  mkdirSync(stB, { recursive: true });
  appendFileSync(logB, pyDumps({ at: stamp(), event: "PreToolUse", session: sess, hook: "body-guard", decision: "pass", rule: "tool_ok",
    agent_type: "maynae:replicator", tool: "Bash", target: "wc -l a.log" }) + "\n");
};
test("peer-guard: 条8: 道具を呼んでいれば通す（**偽陽性を出さない**）", () => {
  bodyBash("T-s2");
  post9("判定\n  観測回数 3回", "T-s2", envB);
  const o = stop9("T-s2", envB);
  assert.ok(!o.includes("block"), o.slice(0, 120));
});
test("peer-guard: 条8: **古い時刻の行が 1 行紛れただけでは 0 回と決めない**（古い行が続いたら決める。道具を呼んだ体を誤って止めない）", () => {
  bodyBash("T-s7");
  //   Written as the decision log writes ("at": with a space, as pad above); JSON.stringify's "at":"…" is not read as a time /
  //   判定の記録と同じ書き方（"at": の後に空白。上の pad と同じ）。JSON.stringify の "at":"…" は時刻と読まれず、紛れた行にならない
  appendFileSync(logB, '{"at": "2020-01-01T00:00:00+0900", "hook": "x", "rule": "stray", "session": "T-s7"}\n');
  post9("判定\n  観測回数 3回", "T-s7", envB);
  const rules = linesOf(logB).filter((x) => x.includes('"T-s7"')).map((x) => (JSON.parse(x) as Row).rule);
  assert.ok(!rules.includes("report_unbacked") && !stop9("T-s7", envB).includes("block"), `判定の記録=${JSON.stringify(rules)}`);
});

test("peer-guard: 条8: **判定の記録の時刻は、`\"at\":` の後の空白が有っても無くても同じ時刻と読む**（振り分け役の行は空白なしで書かれる）", () => {
  const spaced = atEpoch('{"at": "2026-11-29T15:00:00+0900", "hook": "x"}');
  const tight = atEpoch('{"at":"2026-11-29T15:00:00+0900","hook":"dispatch"}');
  assert.equal(spaced, Date.UTC(2026, 10, 29, 6, 0, 0) / 1000);
  assert.equal(tight, spaced);
  //   Still only that key and that shape / 読むのはその欄とその形だけ
  assert.equal(atEpoch('{"seen_at":"2026-11-29T15:00:00+0900"}'.replace('"seen_at"', '"at"  ')), null);
  assert.equal(atEpoch('{"at":"2026-11-29 15:00:00"}'), null);
});

// ---- D. read the record's fields / D. 記録の項目を、実際に読む ----
//   Strengthened: `name` is always a key of the row (null when not given); now the value must be the name passed
//   強めた: `name` は行にいつも欄として在る（渡さなければ null）。渡した名前が値として残ることを見る
test("peer-guard: **記録に `name` の項目がある**（条1 が何を見て弾いたかを残す）", () => {
  const s = tmp("rec");
  const lg = join(s, "rec.jsonl");
  call({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: { subagent_type: "maynae:peer", name: "x", prompt: "p" } },
    { MAYNAE_GUARD_LOG: lg, MAYNAE_GATE_DIR: join(s, "gate"), MAYNAE_BLIND_DIR: join(s, "blind"), XDG_STATE_HOME: s,
      MAYNAE_STATE_DIR: join(s, "state"), CLAUDE_PLUGIN_ROOT: PLUGIN });
  assert.ok(rowsOf(lg).some((r) => "name" in r && r.name === "x"), "落としても緑だった（壊した形 18）");
});

// ---- 条9 (P12): no summary in place of the bodies' text / 条9（P12）要約だけを渡させない ----
const P12 = join(wk, "p12");
const env12: Env = { XDG_STATE_HOME: P12, MAYNAE_STATE_DIR: join(P12, "state"), CLAUDE_PLUGIN_ROOT: PLUGIN, MAYNAE_GUARD_LOG: undefined,
  MAYNAE_GATE_DIR: undefined };
const P12T = "<<<TASK 要約だけを渡させない TASK>>>";
//   The two bodies differ: the same text folds into one tail and "cut only one" cannot be tested / 2 体の中身は別にする（同じだと尾が 1 つに潰れる）
const B1 = "判定Aです。" + "あ".repeat(120) + "。以上が結論で、根拠は資料の3節にある。";
const B2 = "判定Bです。" + "い".repeat(120) + "。こちらの結論は別で、根拠は5節にある。";
const p12 = (d: Payload): { out: string; rows: Row[] } => callNew({ tool_name: "Agent", session_id: "T-p12", cwd: PLUGIN, ...d }, env12);
const toMerge = (prompt: string) => p12({ hook_event_name: "PreToolUse", tool_input: { subagent_type: "maynae:clusterer", prompt } });
//   Strengthened: the folder alone could be there empty; now a tail file must be in it / 強めた: folder だけなら空でも在りうる。尾の file があることを見る
test("peer-guard: **条9: 体が返した本文の尾を残す**（渡すときに照合するため）", () => {
  for (const b of [B1, B2]) {
    p12({ hook_event_name: "PostToolUse", tool_input: { subagent_type: "maynae:peer", prompt: P12T }, tool_response: { content: [{ text: b }] } });
  }
  const relay = join(P12, "state", "relay");
  assert.ok(existsSync(relay) && readdirSync(relay).some((f) => f.endsWith(".json")));
});
test("peer-guard: **条9: 丸ごと渡せば通す**（偽陽性を出さない）", () => {
  const { out } = toMerge(P12T + "\nA: " + B1 + "\nB: " + B2);
  assert.ok(!out.includes("deny"), out.slice(0, 80));
});
//   Strengthened: the deny must be 条9's (the decision log's relay_truncated), not any deny / 強めた: 条9 の止め（判定の記録の relay_truncated）であること
test("peer-guard: **条9: 切って渡したら止める**（19件中10件を切って渡した実測）", () => {
  const { out, rows } = toMerge(P12T + "\nA: " + B1.slice(0, 70) + "\nB: " + B2);
  assert.ok(out.includes("deny") && rows.some((r) => isRow(r, "deny", "relay_truncated")), "要約を束ねても、結果は同じ形で返る。**下流から区別が付かない**");
});
test("peer-guard: **条9: 改行を入れ直しただけなら通す**（空白を落として照合する）", () => {
  const chunks: string[] = [];
  for (let i = 0; i < B1.length; i += 20) chunks.push(B1.slice(i, i + 20));
  const { out } = toMerge(P12T + "\nA:\n" + chunks.join("\n") + "\nB: " + B2);
  assert.ok(!out.includes("deny"), out.slice(0, 80));
});
//   Strengthened: the old check looked for "deny_relay_truncated" in stdout, a word the gate never prints, so it was always true. Now the
//   same short prompt is stopped before the clusterer returns (the control) and passes after
//   強めた: 旧い検査は門が刷らない語（deny_relay_truncated）を stdout に探していて、いつも真だった。突き合わせが返る前は同じ短い課題文が止まり（対照）、
//   返った後は通ることを見る
test("peer-guard: **条9: 突き合わせが済んだら、尾を持ち越さない**", () => {
  const before = toMerge(P12T + "\n短い");
  p12({ hook_event_name: "PostToolUse", tool_input: { subagent_type: "maynae:clusterer", prompt: P12T }, tool_response: { content: [{ text: "まとめました" }] } });
  const afterR = toMerge(P12T + "\n短い");
  assert.ok(before.rows.some((r) => isRow(r, "deny", "relay_truncated")), `対照（返る前）が止まらない: ${before.out.slice(0, 80)}`);
  assert.ok(!afterR.out.includes("deny") && !afterR.rows.some((r) => isRow(r, "deny", "relay_truncated")), afterR.out.slice(0, 120));
});

// ---- 条11: no review round goes on without the advice (2026-10-11) / 条11: 査読の巡を、助言を見ずに続けさせない ----
//   A small git store: round 1 adds a line (record k1, the finding is an unpinned line → go on); round 2 fixes k1 and adds one more (k2,
//   the finding is the line the last fix added → stop and take stock). **Tried with the gatekeeper's launch** (the gatekeeper leaves at the
//   cheap-body exit first, so a reviewer's payload would be green without the rule running)
//   小さな git の置き場: 1 巡目が 1 行足し（k1・続けてよい）、2 巡目が k1 を直してさらに 1 行足す（k2・止めて棚卸しへ）。**門番の起動の荷物で試す**
const R11 = join(wk, "r11");
const W11 = join(R11, "w");
const git = (cwd: string, ...a: string[]): string =>
  (spawnSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" }).stdout ?? "").trim();
const K1 = "a1".repeat(8), K2 = "b2".repeat(8), KBAD = "c3".repeat(8), KNONE = "d4".repeat(8), KOTHER = "e5".repeat(8);
const RD = join(R11, "review");
const f11 = (id: string, find: string, kind: string) => ({ id, file: "a.py", find, kind, evidence: "消しても赤くならない" });
const setup11 = once(() => {
  mkdirSync(R11, { recursive: true });
  spawnSync("git", ["init", "-q", "-b", "main", W11]);
  writeFileSync(join(W11, "a.py"), "old = 1\n");
  git(W11, "add", "-A"); git(W11, "commit", "-q", "-m", "base");
  const b = git(W11, "rev-parse", "HEAD");
  git(W11, "checkout", "-q", "-b", "fix");
  writeFileSync(join(W11, "a.py"), "old = 1\nnew = 2\n");
  git(W11, "commit", "-qam", "round 1");
  const s1 = git(W11, "rev-parse", "HEAD");
  writeFileSync(join(W11, "a.py"), "old = 1\nnew = 2\nguard = 3\n");
  git(W11, "commit", "-qam", "round 2");
  const s2 = git(W11, "rev-parse", "HEAD");
  mkdirSync(RD);
  for (const [k, r] of [
    [K1, { sha: s1, key: K1, base: b, scope: { files: ["a.py"], inputs: "commit を書く人" }, findings: [f11("f1", "new = 2", "unpinned")], fake: { advice: "continue", round: 1 } }],
    [K2, { sha: s2, key: K2, base: b, follows: [{ key: K1, finding: "f1" }], findings: [f11("f2", "guard = 3", "unpinned")],
      fake: { advice: "stop_stocktake", round: 2, findings: [{ id: "f2", kind: "unpinned", place: "a.py:3" }] } }],
    [KBAD, { sha: s2, key: KBAD, base: b, follows: [{ key: K1, finding: "f1" }], findings: [f11("f3", "nowhere", "unpinned")],
      fake: { advice: "stop_stocktake", problems: ["f3: find is not in a.py"] } }],
    [KOTHER, { sha: "f".repeat(40), key: KOTHER, base: b, scope: { files: ["a.py"], inputs: "x" }, findings: [f11("f4", "new = 2", "repair")], fake: { advice: "continue" } }],
  ] as [string, unknown][]) writeFileSync(join(RD, k + ".json"), JSON.stringify(r));
  return { b, s1 };
});
const env11: Env = { XDG_STATE_HOME: R11, MAYNAE_STATE_DIR: join(R11, "state"), MAYNAE_REVIEW_DIR: RD, CLAUDE_PLUGIN_ROOT: PLUGIN,
  CLAUDE_PROJECT_DIR: FAKE, MAYNAE_ROUNDS_CORE_PROJECT: CORE_REL, MAYNAE_LANG: "en", MAYNAE_GUARD_LOG: undefined, MAYNAE_GATE_DIR: undefined };
let ntp = 0;
/** A transcript: rows of (what was said, the head's kind; null = no origin) / 会話の記録（発言と頭の形の列。null は origin なし） */
function tpm(rows: [string, string | null][]): string {
  const p = join(R11, `tp-${ntp++}.jsonl`);
  writeFileSync(p, rows.map(([s, w]) => JSON.stringify({ type: "user", message: { content: s }, ...(w ? { origin: { kind: w } } : {}) }) + "\n").join(""));
  return p;
}
const task11 = (prompt: string) => ({ subagent_type: "maynae:gatekeeper", prompt: "<<<TASK 直しの再査読\nFIRST: a.py\n" + prompt + "\nTASK>>>" });
function r11n(prompt: string, said: string | null = null, who = "human", rows: [string, string | null][] | null = null): { out: string; rows: Row[] } {
  setup11();
  return callNew({ hook_event_name: "PreToolUse", tool_name: "Agent", session_id: "T-r11", cwd: W11,
    transcript_path: rows ? tpm(rows) : said !== null ? tpm([[said, who]]) : "", tool_input: task11(prompt) }, env11);
}
const r11 = (prompt: string, said: string | null = null, who = "human", rows: [string, string | null][] | null = null): string =>
  r11n(prompt, said, who, rows).out;
const g11 = once(() => ({
  stop: r11("FOLLOWS: " + K2), go: r11("FOLLOWS: " + K1),
  bad: r11("FOLLOWS: " + KBAD), none: r11("FOLLOWS: " + KNONE), other: r11("FOLLOWS: " + KOTHER), plain: r11("前の巡の記録を書かない問い"),
}));
test("peer-guard: **条11: 前の巡の記録の助言が「続けてよい」でなければ、門番の起動を止める。続けてよい・FOLLOWS 無しは通す**", () => {
  const g = g11();
  assert.ok(g.stop.includes("advises not to go on") && g.stop.includes("stop_stocktake") && !g.go.includes("deny") && !g.plain.includes("deny"),
    `止める=${g.stop.slice(0, 120)} ／ 続ける=${g.go.slice(0, 80)} ／ 無し=${g.plain.slice(0, 80)}`);
});
test("peer-guard: **条11: FOLLOWS の行が鍵だけの形で読めなければ、黙って飛ばさずに門番の起動を止める**（鍵の後ろに指摘の番号を書いた形など）", () => {
  const tail = r11("FOLLOWS: " + K2 + " f2");
  const tail2 = r11("FOLLOWS: " + K1 + "\nFOLLOWS: " + K1 + " f1");
  assert.ok(tail.includes("only 0 read as a bare key") && tail2.includes("only 1 read as a bare key") && !g11().go.includes("deny"),
    `後ろに番号=${tail.slice(0, 120)} ／ 2 本のうち 1 本=${tail2.slice(0, 120)}`);
});
test("peer-guard: **条11: 記録の欄に誤りがある・記録が無い・記録の commit が作業の木に無いときは、助言を出さずに止める**（道具の rc は読まない）", () => {
  const g = g11();
  assert.ok(g.bad.includes("errors in its fields") && g.none.includes("not in the record store") && g.other.includes("not in this working tree"),
    `誤り=${g.bad.slice(0, 80)} ／ 無い=${g.none.slice(0, 80)} ／ 別の木=${g.other.slice(0, 80)}`);
});
test("peer-guard: **条11: 課題文の `TREE:` の木に記録の commit が在れば、そこで引く**（cwd が別の repo でも 2 巡目の門番を起こせる。commit の無い木・相対の道は止める）", () => {
  setup11();
  const x = tmp("r11x");
  spawnSync("git", ["init", "-q", "-b", "main", x]);
  const at = (prompt: string, cwd: string, runIn: string | null = null): string =>
    call({ hook_event_name: "PreToolUse", tool_name: "Agent", session_id: "T-r11", cwd, tool_input: task11(prompt) }, env11, runIn);
  const away = at("FOLLOWS: " + K1, x);
  const tree = at("FOLLOWS: " + K1 + "\nTREE: " + W11, x);
  const treebad = at("FOLLOWS: " + K1 + "\nTREE: " + x, x);
  //   A relative path that exists from the gate process's cwd (a missing one falls at isdir and leaves the absolute-path condition unbound)
  //   相対の道は、門の process の cwd から在る道を書く（在らない道だと isdir で落ち、絶対の道かを見る条件が縛られない）
  const treerel = at("FOLLOWS: " + K1 + "\nTREE: w", x, R11);
  assert.ok(away.includes("not in this working tree") && !tree.includes("deny") && treebad.includes("not in this working tree")
    && treerel.includes("not in this working tree"),
  `cwd だけ=${away.slice(0, 80)} ／ TREE=${tree.slice(0, 80)} ／ 無い木=${treebad.slice(0, 80)} ／ 相対=${treerel.slice(0, 80)}`);
});
//   `CAUSE: ci` (2026-12-05, from a product's PR): a round closed with 0 findings (KCLOSED at round 1's commit) passes only when a made-up gh
//   shows a failed run on that commit or a later one. A failed run on an earlier commit, a green run, a gh that fails, and a round whose
//   advice is not "closed" still stop / `CAUSE: ci`: 指摘 0 で閉じた巡は、作り物の gh がその commit か後の commit の failure を見せたときだけ通す
const KCLOSED = "f6".repeat(8);
const GHBIN = join(R11, "ghbin");
const setupCi = once(() => {
  const { b, s1 } = setup11();
  writeFileSync(join(RD, KCLOSED + ".json"), JSON.stringify({ sha: s1, key: KCLOSED, base: b, follows: [{ key: K1, finding: "f1" }], findings: [],
    fake: { advice: "closed", round: 2, findings: [] } }));
  mkdirSync(GHBIN, { recursive: true });
  writeFileSync(join(GHBIN, "gh"), '#!/bin/sh\nprintf "%s" "$FAKE_GH_OUT"\nexit "$FAKE_GH_RC"\n', { mode: 0o755 });
  return { b, s1, s2: git(W11, "rev-parse", "fix") };
});
const ci11 = (prompt: string, runs: unknown, rc = "0"): { out: string; rows: Row[] } => {
  setupCi();
  return callNew({ hook_event_name: "PreToolUse", tool_name: "Agent", session_id: "T-r11", cwd: W11, transcript_path: "", tool_input: task11(prompt) },
    { ...env11, PATH: GHBIN + ":" + (process.env.PATH ?? ""), FAKE_GH_OUT: JSON.stringify(runs), FAKE_GH_RC: rc });
};
test("peer-guard: **条11: `CAUSE: ci` は、指摘 0 で閉じた巡の commit か後の commit の CI が failure のときだけ通す**（前の commit の赤・緑・gh の失敗は止める）", () => {
  const { b, s1, s2 } = setupCi();
  const later = ci11("FOLLOWS: " + KCLOSED + "\nCAUSE: ci", [{ databaseId: 7, headSha: s2, conclusion: "failure" }]);
  const same = ci11("FOLLOWS: " + KCLOSED + "\nCAUSE: ci", [{ databaseId: 8, headSha: s1, conclusion: "failure" }]);
  const before = ci11("FOLLOWS: " + KCLOSED + "\nCAUSE: ci", [{ databaseId: 9, headSha: b, conclusion: "failure" }]);
  const green = ci11("FOLLOWS: " + KCLOSED + "\nCAUSE: ci", [{ databaseId: 10, headSha: s2, conclusion: "success" }]);
  const ghbad = ci11("FOLLOWS: " + KCLOSED + "\nCAUSE: ci", [], "1");
  assert.ok(!later.out.includes("deny") && later.rows.some((r) => isRow(r, "pass", "round_cause_ci")) && !same.out.includes("deny")
    && before.out.includes("could not be confirmed") && green.out.includes("could not be confirmed") && ghbad.out.includes("gh_failed")
    && before.rows.some((r) => isRow(r, "deny", "round_cause_unverified")),
  `後=${later.out.slice(0, 80)} ／ 同じ=${same.out.slice(0, 80)} ／ 前=${before.out.slice(0, 120)} ／ 緑=${green.out.slice(0, 80)} ／ gh=${ghbad.out.slice(0, 400)} ／ 行=${JSON.stringify(before.rows).slice(0, 300)}`);
});
test("peer-guard: **条11: `CAUSE: ci` が無ければ閉じた巡は今までどおり止め、閉じていない巡（stop_stocktake）は `CAUSE: ci` があっても止める**", () => {
  const { s2 } = setupCi();
  const red = [{ databaseId: 7, headSha: s2, conclusion: "failure" }];
  const plain = ci11("FOLLOWS: " + KCLOSED, red);
  const notClosed = ci11("FOLLOWS: " + K2 + "\nCAUSE: ci", red);
  assert.ok(plain.out.includes("advises not to go on") && plain.out.includes("closed") && notClosed.out.includes("advises not to go on")
    && notClosed.out.includes("stop_stocktake"), `無し=${plain.out.slice(0, 120)} ／ 閉じていない=${notClosed.out.slice(0, 120)}`);
});
//   `allow ROUND` and `ROUND off`: the round counter reads the owner's words from the transcript and hands the gate owner_allow /
//   owner_mode. Reading the transcript is the counter's job and is not tried here; what the gate does with the two fields is (it hands
//   the counter the transcript, passes only an advice stop, and only when every stopped round carries the owner's word) /
//   `allow ROUND` と `ROUND off`: 会話の記録から利用者の語を読むのは巡を数える道具で、門は owner_allow・owner_mode を受け取る。記録を読む所はここでは
//   試さない。試すのは門の側（道具に会話の記録を渡す・助言の止めだけを通す・止めた巡がすべて利用者の語を持つときだけ通す）
const KA = "a7".repeat(8), KO = "b8".repeat(8);
const setupOwn = once(() => {
  const { b } = setup11();
  const s2 = git(W11, "rev-parse", "fix");
  for (const [k, fake] of [
    [KA, { advice: "stop_stocktake", round: 2, owner_allow: "棚卸しに回すと 1 週間止まるため", needs_transcript: true }],
    [KO, { advice: "stop_stocktake", round: 2, owner_mode: { target: "fix" }, needs_transcript: true }],
  ] as [string, unknown][]) writeFileSync(join(RD, k + ".json"), JSON.stringify({ sha: s2, key: k, base: b, follows: [{ key: K1, finding: "f1" }], findings: [], fake }));
});
const own11 = (prompt: string): { out: string; rows: Row[] } => { setupOwn(); return r11n(prompt, "進めてください"); };
test("peer-guard: **条11: 道具が利用者の `allow ROUND` を返せば、助言の止めを通し、理由を判定の記録に残す**（門は道具に会話の記録を渡す）", () => {
  const { out, rows } = own11("FOLLOWS: " + KA);
  assert.ok(!out.includes("deny"), out.slice(0, 160));
  assert.ok(rows.some((r) => isRow(r, "pass", "allow_round") && String(r.why).includes("棚卸しに回すと 1 週間止まるため")), JSON.stringify(rows).slice(0, 300));
});
test("peer-guard: **条11: 道具が利用者の `ROUND off` を返せば、助言の止めを飛ばし、判定の記録に残す**", () => {
  const { out, rows } = own11("FOLLOWS: " + KO);
  assert.ok(!out.includes("deny") && rows.some((r) => isRow(r, "pass", "round_off")), `${out.slice(0, 160)} ／ ${JSON.stringify(rows).slice(0, 300)}`);
});
test("peer-guard: **条11: 利用者の語があっても、助言でない止め（記録が無いなど）が混ざれば通さない**", () => {
  const a = own11("FOLLOWS: " + KA + "\nFOLLOWS: " + KNONE);
  const o = own11("FOLLOWS: " + KO + "\nFOLLOWS: " + KNONE);
  assert.ok(a.out.includes("deny") && !a.rows.some((r) => isRow(r, "pass", "allow_round")), `allow=${a.out.slice(0, 160)}`);
  assert.ok(o.out.includes("deny") && !o.rows.some((r) => isRow(r, "pass", "round_off")), `off=${o.out.slice(0, 160)}`);
});
test("peer-guard: **条11: `ROUND off` は、止めた巡のすべてが持つときだけ飛ばす**（1 つでも持たない巡があれば止める）", () => {
  const { out } = own11("FOLLOWS: " + KO + "\nFOLLOWS: " + K2);
  assert.ok(out.includes("advises not to go on"), out.slice(0, 160));
});
//   `ANOTHER ROUND: <why>`: the AI writes the reason itself; the user is told (2026-12-31, the owner) / AI が理由を書いて進み、利用者に知らせる
test("peer-guard: **条11: 課題文の `ANOTHER ROUND: <理由>` は助言の止めを通し、理由を AI の物として記録に残し、利用者に知らせる**", () => {
  const { out, rows } = own11("FOLLOWS: " + K2 + "\nANOTHER ROUND: 守りの漏れを直したので、差分だけもう一度見る");
  const said = JSON.parse(out) as Row;
  const row = rows.find((r) => isRow(r, "pass", "round_reported"));
  assert.ok(row && row.by === "ai" && String(row.why).includes("差分だけもう一度見る"), JSON.stringify(rows).slice(0, 300));
  assert.ok(!out.includes("deny") && String(said.systemMessage).includes("差分だけもう一度見る") && String(said.systemMessage).includes("stop_stocktake"), out);
});
test("peer-guard: **条11: `ANOTHER ROUND:` は、理由が 10 字に足りないとき・巡の番号だけの行・助言でない止めが混ざるときは通さない**", () => {
  const long = "ANOTHER ROUND: 前の便に書いてあった長い理由の文です";
  for (const tail of ["> " + long, "    " + long, "`" + long + "`", "```\n" + long + "\n```", "~~~\n```\n" + long + "\n~~~",
    "ANOTHER ROUND: <why it is needed>", "ANOTHER ROUND: <なぜもう 1 巡要るか>", "ANOTHER ROUND: ..............", "ANOTHER ROUND: 要る", "ANOTHER ROUND:\n理由は次の行に書いた長い文です", "ROUND: 3 巡目。守りの漏れを直した", "ANOTHER ROUND: 守りの漏れを直したので見る\nFOLLOWS: " + KNONE]) {
    const { out, rows } = own11("FOLLOWS: " + K2 + "\n" + tail);
    assert.ok(out.includes("deny") && !out.includes("systemMessage") && !rows.some((r) => isRow(r, "pass", "round_reported")), `${tail}: ${out.slice(0, 160)}`);
    //   A stop the line cannot lift is shown first / この行で越えられない止めを先に見せる
    assert.ok(rows.some((r) => isRow(r, "deny", tail.includes(KNONE) ? "round_no_record" : "round_advice")), `${tail}: ${JSON.stringify(rows).slice(0, 300)}`);
  }
});
//   A core that fails (rc not 0, or empty) is not read as advice / 芯が落ちたら（rc が 0 でない・出力が空）、助言と読まずに止める
const C11 = join(R11, "brokencore");
const core11 = (js: string): void => {
  mkdirSync(join(C11, "packages", "core", "bin"), { recursive: true });
  writeFileSync(join(C11, "packages", "core", "bin", "review-rounds.ts"), js);
};
test("peer-guard: **条11: 巡を数える道具が落ちたら、助言と読まずに「道具が動かなかった」で止める**", () => {
  setup11();
  core11('process.stderr.write("boom\\n"); process.exit(1);\n');
  const o = withEnv({ CLAUDE_PROJECT_DIR: C11 }, () => call({ hook_event_name: "PreToolUse", tool_name: "Agent", session_id: "T-r11", cwd: W11,
    transcript_path: "", tool_input: task11("FOLLOWS: " + K1) }, { ...env11, CLAUDE_PROJECT_DIR: C11 }));
  assert.ok(o.includes("did not run") && o.includes("boom"), o.slice(0, 160));
});
test("peer-guard: **条11: 巡を数える道具が助言の JSON を出しても rc が 0 でなければ、助言と読まずに止める**", () => {
  setup11();
  core11('process.stdout.write(JSON.stringify({advice: "continue", round: 1})); process.exit(1);\n');
  const o = call({ hook_event_name: "PreToolUse", tool_name: "Agent", session_id: "T-r11", cwd: W11, transcript_path: "",
    tool_input: task11("FOLLOWS: " + K1) }, { ...env11, CLAUDE_PROJECT_DIR: C11 });
  assert.ok(o.includes("did not run") && o.includes("rc=1"), o.slice(0, 160));
});
//   A store with no core (a copy of the installed plugin): pass, and write round_core_missing (the anchor gate's core: missing).
//   Strengthened: only the rows this call wrote are read (the broken cores above also left presearch_failed rows with core_missing)
//   芯の無い置き場（入れた plugin の写しなど）では止めずに通し、判定の記録に round_core_missing を書く。強めた: この呼び出しが書いた行だけを読む
//   （上の壊れた芯の回も core_missing の presearch_failed を残していた）
const noCore = once(() => {
  setup11();
  const P = join(R11, "x", "plugins", "maynae");
  for (const s of ["hooks", "data", "agents", ".claude-plugin"]) cpSync(join(PLUGIN, s), join(P, s), { recursive: true, filter: (p) => !p.includes("__pycache__") });
  const lg = join(R11, "state", "guard.jsonl");
  const n = linesOf(lg).length;
  const r = child(join(P, "hooks", "peer-guard.mts"), { hook_event_name: "PreToolUse", tool_name: "Agent", session_id: "T-r11", cwd: W11,
    tool_input: task11("FOLLOWS: " + K2) }, { ...env11, CLAUDE_PLUGIN_ROOT: P, CLAUDE_PROJECT_DIR: W11 });
  return { out: r.stdout, rows: linesOf(lg).slice(n).map((l) => JSON.parse(l) as Row) };
});
test("peer-guard: **条11: 芯（packages/core）の無い置き場では止めずに通し、判定の記録に round_core_missing を書く**", () => {
  const { out, rows } = noCore();
  assert.ok(!out.includes("deny") && rows.some((r) => isRow(r, "note", "round_core_missing")), out.slice(0, 120));
});
test("peer-guard: **条13: 芯（packages/core）の無い置き場では、記録を探さずに課題文を書き換えず、判定の記録に presearch_failed を書く**", () => {
  const { out, rows } = noCore();
  assert.ok(!out.includes("updatedInput") && rows.some((r) => r.rule === "presearch_failed" && JSON.stringify(r).includes("core_missing")),
    `${out.slice(0, 120)} ／ ${JSON.stringify(rows).slice(0, 300)}`);
});

// ---- 条12: a change review names the files to read first, pastes no diff, stays short (2026-10-22) / 条12: 変更の査読の課題文の形 ----
const T12 = join(wk, "t12");
mkdirSync(T12, { recursive: true });
const env12b: Env = { XDG_STATE_HOME: T12, MAYNAE_STATE_DIR: join(T12, "state"), CLAUDE_PLUGIN_ROOT: PLUGIN, MAYNAE_LANG: "en",
  MAYNAE_GUARD_LOG: undefined, MAYNAE_GATE_DIR: undefined };
const t12 = (prompt: string, st = "maynae:gatekeeper"): string =>
  call({ hook_event_name: "PreToolUse", tool_name: "Agent", session_id: "T-t12", cwd: T12,
    tool_input: { subagent_type: st, prompt: "<<<TASK 変更の査読\n" + prompt + "\nTASK>>>" } }, env12b);
const T12S = "SCOPE: PR #1 の a.py と b.py。入力を作れるのは依頼者\n";
test("peer-guard: **条12: 変更の査読（SCOPE: か FOLLOWS: の行がある）の課題文に、最初に見る file を 1〜10 本名指す FIRST: の行が無ければ止める。SCOPE も FOLLOWS も無い問いは見ない**", () => {
  const ok = t12(T12S + "FIRST: a.py, `b.py`\n命題: a.py の判定は空の入力で止める");
  const none = t12(T12S + "命題: a.py の判定は空の入力で止める");
  const empty = t12(T12S + "FIRST:\n命題: a.py の判定は空の入力で止める");
  const many = t12(T12S + "FIRST: " + Array.from({ length: 11 }, (_, i) => `f${i}.py`).join(", ") + "\n命題: x");
  const follows = t12("FOLLOWS: " + "a1".repeat(8) + "\n命題: 直しで止まる");
  const en = t12(T12S + "First: check that the gate denies the empty input");
  const to = t12(T12S + "FIRST: a.py と b.py と c.py と d.py と e.py と f.py\n命題: x");
  const bad = t12("FOLLOWS: zz\n命題: 直しで止まる");
  const plain = t12("命題: a.py の判定は空の入力で止める");
  assert.ok(none.includes("no `FIRST:` line") && empty.includes("(0 read)") && many.includes("(11 read)") && follows.includes("no `FIRST:` line")
    && !ok.includes("deny") && !plain.includes("deny") && en.includes("no `FIRST:` line") && !to.includes("deny") && bad.includes("read as a bare key"),
  `無い=${none.slice(0, 80)} ／ 空=${empty.slice(0, 80)} ／ 11 本=${many.slice(0, 80)} ／ 通す=${ok.slice(0, 80)} ／ 印無し=${plain.slice(0, 80)} ／ 英語=${en.slice(0, 80)} ／ と=${to.slice(0, 80)} ／ 読めない FOLLOWS=${bad.slice(0, 80)}`);
});
test("peer-guard: **条12: 変更の査読の課題文に diff の塊（diff --git・@@ の行）を貼っていたら止める。箇条書きの - や区切りの --- は止めない**", () => {
  const diff = t12(T12S + "FIRST: a.py\n差分:\ndiff --git a/a.py b/a.py\n+new = 2");
  const hunk = t12(T12S + "FIRST: a.py\n    @@ -1,2 +1,3 @@\n+new = 2");
  const minus = t12(T12S + "FIRST: a.py\n- a.py の 3 行目\n--- 区切り ---");
  const bullet = t12(T12S + "FIRST: a.py\n- diff --git a/a.py b/a.py");
  const cc = t12(T12S + "FIRST: a.py\n@@@ -1,2 -1,2 +1,3 @@@");
  assert.ok(diff.includes("pastes a diff block") && hunk.includes("pastes a diff block") && !minus.includes("deny")
    && bullet.includes("pastes a diff block") && cc.includes("pastes a diff block"),
  `diff=${diff.slice(0, 80)} ／ hunk=${hunk.slice(0, 80)} ／ 箇条書き=${minus.slice(0, 80)} ／ 印付き=${bullet.slice(0, 80)} ／ cc=${cc.slice(0, 80)}`);
});
//   4000 characters pass and 4001 stop (the <<<TASK…TASK>>> wrapper counts) / ちょうど 4000 字で通り、4001 字で止まる（包みも字数に入る）
test("peer-guard: **条12: 変更の査読の課題文が 4000 字を超えたら止める。上限より短い課題文と、変更の査読でない問いは止めない**", () => {
  const W = ("<<<TASK 変更の査読\n" + "\nTASK>>>").length;
  const head = T12S + "FIRST: a.py\n";
  const long = t12(head + "あ".repeat(4001 - W - head.length));
  const edge = t12(head + "あ".repeat(4000 - W - head.length));
  const longplain = t12("命題: " + "あ".repeat(5000));
  assert.ok(long.includes("characters long (limit 4000)") && !edge.includes("deny") && !longplain.includes("deny"),
    `長い=${long.slice(0, 80)} ／ 上限の内=${edge.slice(0, 80)} ／ 印無し=${longplain.slice(0, 80)}`);
});
test("peer-guard: **条12: 課題文の形は、門番だけでなく査読の体の起動でも見る。突き合わせの体は見ない**", () => {
  const peer = t12(T12S + "命題: x", "maynae:peer");
  const merge = t12(T12S + "命題: x", "maynae:clusterer");
  assert.ok(peer.includes("no `FIRST:` line") && !merge.includes("FIRST"), `体=${peer.slice(0, 80)} ／ 突き合わせ=${merge.slice(0, 80)}`);
});

// ---- 条13: before the gatekeeper runs, search the records by machine; hand what was found over when it starts (2026-12-30) /
//      条13: 門番が起きる前に、記録を機械で探し、始まるときに渡す ----
const T13 = join(wk, "t13");
mkdirSync(join(T13, "handoff"), { recursive: true });
writeFileSync(join(T13, "handoff", "letter.md"), "前置き\nPR #4242 の答えは a.py:3 に書いた\n");
const env13: Env = { XDG_STATE_HOME: T13, MAYNAE_STATE_DIR: join(T13, "state"), CLAUDE_PLUGIN_ROOT: PLUGIN, MAYNAE_LANG: "en",
  MAYNAE_HANDOFF_DIR: join(T13, "handoff"), MAYNAE_GUARD_LOG: undefined, MAYNAE_GATE_DIR: undefined, CLAUDE_PROJECT_DIR: FAKE,
  MAYNAE_ROUNDS_CORE_PROJECT: CORE_REL };
function t13(task: string, st = "maynae:gatekeeper", env: Env = env13): [string, string, Record<string, unknown> | null] {
  const prompt = "<<<TASK " + task + "\nTASK>>>";
  const out = call({ hook_event_name: "PreToolUse", tool_name: "Agent", session_id: "T-t13", cwd: T13,
    tool_input: { subagent_type: st, prompt, description: "d" } }, env);
  let nu: Record<string, unknown> | null = null;
  try { nu = ((JSON.parse(out) as { hookSpecificOutput: { updatedInput: Record<string, unknown> } }).hookSpecificOutput.updatedInput) ?? null; } catch { nu = null; }
  return [prompt, out, nu];
}
const log13 = (): string => (existsSync(join(T13, "state")) ? readdirSync(join(T13, "state")).filter((f) => f.endsWith(".jsonl"))
  .map((f) => readFileSync(join(T13, "state", f), "utf-8")).join("") : "");
const g13 = once(() => ({ nokey: t13("命題: 門は空の入力で止める"),
  peer: t13("命題: PR #4242 の門は空の入力で止める", "maynae:peer") }));
/** A body starts in session sid (default: t13's): the note it is given, or "" / 会話 sid で体が始まる: 渡される注記（無ければ ""） */
function begin13(env: Env = env13, sid = "T-t13", agent = "maynae:gatekeeper"): string {
  const out = call({ hook_event_name: "SubagentStart", session_id: sid, cwd: T13, agent_id: "a1", agent_type: agent }, env);
  if (!out.trim()) return "";
  const h = (JSON.parse(out) as { hookSpecificOutput: { hookEventName: string; additionalContext: string } }).hookSpecificOutput;
  assert.equal(h.hookEventName, "SubagentStart");
  return h.additionalContext;
}
const own13 = (name: string): Env => ({ ...env13, MAYNAE_GATE_DIR: join(T13, name) });
test("peer-guard: **条13: 門番の起動の課題文に鍵（sha・#PR・file の名前）があれば、便と査読の記録を探して当たった行を置き、起動の中身は変えずに通す**", () => {
  const e = own13("g-keep");
  const [, o] = t13("命題: PR #4242 の門は空の入力で止める", "maynae:gatekeeper", e);
  const kept = readdirSync(e.MAYNAE_GATE_DIR!).filter((n) => n.includes("presearch"));
  assert.ok(o.trim() === "" && kept.length === 1 && log13().includes("presearch_added"), `出力=${o.slice(0, 160)} ／ 置いた物=${kept}`);
  assert.match(readFileSync(join(e.MAYNAE_GATE_DIR!, kept[0]), "utf-8"), /^TASK: 命題: PR #4242 の門は空の入力で止める TASK\nPRESEARCH\nletter\.md:2: PR #4242/u);
});
test("peer-guard: **条13: 門番が始まるとき、置いた塊を課題文の始めと一緒に渡す。同じ課題文の 2 体目にも渡す**", () => {
  const e = own13("g-one");
  t13("命題: PR #4242 の門は空の入力で止める", "maynae:gatekeeper", e);
  for (const got of [begin13(e), begin13(e)]) {
    assert.ok(got.includes("TASK: 命題: PR #4242 の門は空の入力で止める") && got.includes("letter.md:2: PR #4242") && got.includes("PRESEARCH END"), got.slice(0, 200));
  }
  assert.ok(log13().includes("presearch_given"));
});
test("peer-guard: **条13: いくつか待っているときは、課題文の始めと塊の道を渡し、塊そのものは混ぜない**", () => {
  const e = own13("g-many");
  t13("命題: PR #4242 の門は空の入力で止める", "maynae:gatekeeper", e);
  t13("命題: PR #4343 の門は長い入力で止める", "maynae:gatekeeper", e);
  const got = begin13(e);
  const paths = [...got.matchAll(/^- (.*\.presearch)$/gmu)].map((m) => m[1]);
  assert.ok(paths.length === 2 && !got.includes("letter.md:2") && got.includes("TASK: 命題: PR #4242") && got.includes("TASK: 命題: PR #4343"), got.slice(0, 400));
  for (const p of paths) assert.ok(readFileSync(p, "utf-8").includes("PRESEARCH END"), p);
});
test("peer-guard: **条13: ほかの会話の塊・10 分より古い塊は渡さず、門番でない体には何も渡さない**", () => {
  const e = own13("g-not");
  t13("命題: PR #4242 の門は空の入力で止める", "maynae:gatekeeper", e);
  assert.equal(begin13(e, "T-other"), "");
  assert.equal(begin13(e, "T-t13", "maynae:peer"), "");
  assert.notEqual(begin13(e), "");
  const f = join(e.MAYNAE_GATE_DIR!, readdirSync(e.MAYNAE_GATE_DIR!)[0]);
  const old = Date.now() / 1000 - 601;
  utimesSync(f, old, old);
  assert.equal(begin13(e), "");
  assert.ok(!existsSync(f), "古い塊は消す");
});
test("peer-guard: **条13: 塊に絵文字の半分が残っていても、門は落ちずに置いて渡す**", () => {
  const C = join(T13, "halfcore", "packages", "core", "bin");
  mkdirSync(C, { recursive: true });
  writeFileSync(join(C, "review-rounds.ts"), "process.exit(0);\n");
  writeFileSync(join(C, "gate-presearch.ts"), 'process.stdout.write(JSON.stringify({ block: "PRESEARCH\\nletter.md:2: x\\ud83d\\nPRESEARCH END" }));\n');
  const e = { ...own13("g-half"), CLAUDE_PROJECT_DIR: join(T13, "halfcore") };
  assert.equal(t13("命題: PR #4242 の門は空の入力で止める", "maynae:gatekeeper", e)[1].trim(), "");
  assert.ok(begin13(e).includes("letter.md:2: x\uFFFD\nPRESEARCH END"));
});
test("peer-guard: **条13: 体の始まりの行事が受け口につながっていて、受け口を通しても門番に塊が届く**", () => {
  const e = own13("g-wire");
  t13("命題: PR #4242 の門は空の入力で止める", "maynae:gatekeeper", e);
  const hooks = (JSON.parse(readFileSync(join(HOOKS, "hooks.json"), "utf-8")) as { hooks: Record<string, { matcher?: string; hooks: { command: string }[] }[]> }).hooks;
  assert.ok(hooks.SubagentStart?.some((h) => !h.matcher && h.hooks[0].command.includes("dispatch.mts")));
  const r = child(join(HOOKS, "dispatch.mts"), { hook_event_name: "SubagentStart", session_id: "T-t13", cwd: T13, agent_id: "a1", agent_type: "maynae:gatekeeper" }, e);
  assert.ok(r.stdout.includes('"hookEventName":"SubagentStart"') && r.stdout.includes("letter.md:2: PR #4242"), `${r.stdout.slice(0, 300)} ${r.stderr.slice(0, 200)}`);
});
test("peer-guard: **条13: 門番でない体の起動では、課題文に鍵が在っても探さず、塊を置かない**", () => {
  const e = own13("g-peer");
  mkdirSync(e.MAYNAE_GATE_DIR!, { recursive: true });
  t13("命題: PR #4242 の門は空の入力で止める", "maynae:peer", e);
  assert.deepEqual(readdirSync(e.MAYNAE_GATE_DIR!).filter((n) => n.includes("presearch")), []);
  assert.equal(begin13(e), "", "査読係の課題の塊が、次の門番に渡る");
});
test("peer-guard: **条13: 塊を置く folder が作れなくても、門は落ちずに起動を通し、判定の記録に presearch_failed を書く**", () => {
  writeFileSync(join(T13, "not-a-dir"), "");
  const e = own13(join("not-a-dir", "gate"));
  assert.equal(t13("命題: PR #4242 の門は空の入力で止める", "maynae:gatekeeper", e)[1].trim(), "");
  assert.ok(log13().includes("not_kept") && !log13().includes("hook_crashed"));
});
test("peer-guard: **条13: 鍵の無い課題文と、門番でない体の起動では、課題文を書き換えない**", () => {
  const g = g13();
  const l = log13();
  assert.ok(g.nokey[1].trim() === "" && l.includes("presearch_no_keys") && !g.peer[1].includes("updatedInput") && !g.peer[1].includes("PRESEARCH"),
    `鍵なし=${g.nokey[1].slice(0, 80)} ／ 体=${g.peer[1].slice(0, 80)}`);
});
//   A core that returns JSON of another shape: the gate does not fall, does not rewrite, and writes presearch_failed
//   芯が形の違う JSON を返しても、門の本体は落ちずに書き換えず、判定の記録に presearch_failed を書く
test("peer-guard: **条13: 記録を探す道具が null や rc 1 の {} を返しても、門は落ちずに課題文を書き換えず、判定の記録に presearch_failed を書く**", () => {
  g13();
  const C = join(T13, "brokencore", "packages", "core", "bin");
  mkdirSync(C, { recursive: true });
  writeFileSync(join(C, "review-rounds.ts"), "process.exit(0);\n");
  const outs: [string, string, Record<string, unknown> | null][] = [];
  for (const js of ['process.stdout.write("null");\n', 'process.stdout.write("{}"); process.exit(1);\n']) {
    writeFileSync(join(C, "gate-presearch.ts"), js);
    outs.push(t13("命題: PR #4242 の門は空の入力で止める", "maynae:gatekeeper", { ...env13, CLAUDE_PROJECT_DIR: join(T13, "brokencore") }));
  }
  const l = log13();
  assert.ok(outs.every((x) => x[2] === null && !x[1].includes("deny")) && l.split('"presearch_failed"').length - 1 >= 2 && !l.includes("hook_crashed"),
    `出力=${JSON.stringify(outs.map((x) => x[1].slice(0, 80)))} ／ 判定の記録=${l.slice(-200)}`);
});

// ---- written in TS from the start / はじめから TS で書いた検査 ----
/** One pending gatekeeper mark with the given body, one SubagentStop carrying a verdict: the decision log's decisions /
 *  門番の保留の印を 1 つ（中身は引数）置き、判定の行を持つ SubagentStop を 1 回流す: 判定の記録の決め */
function subStopWith(name: string, body: string): string[] {
  const gdir = join(wk, name + "-gate");
  mkdirSync(gdir, { recursive: true });
  writeFileSync(join(gdir, "abc123.x.async"), body);
  const log = join(wk, name + "-g.jsonl");
  const payload = { hook_event_name: "SubagentStop", session_id: "T-S", cwd: wk, last_assistant_message: "VERDICT: LAUNCH" };
  const env = { ...process.env, MAYNAE_GATE_DIR: gdir, MAYNAE_GUARD_LOG: log, MAYNAE_STATE_DIR: join(wk, name + "-state"),
    CLAUDE_PROJECT_DIR: wk, PATH: process.env.PATH ?? "" };
  delete (env as Record<string, string | undefined>).CLAUDE_PLUGIN_ROOT;
  const r = spawnSync(process.execPath, [GATE], { cwd: wk, input: JSON.stringify(payload), encoding: "utf8", env });
  assert.equal(r.status, 0, r.stderr);
  const rows = existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).map((x) => JSON.parse(x)) : [];
  return rows.map((x) => `${x.decision}_${x.rule}`);
}

//   **A mark that cannot be read leaves gate_sub_note_failed** (ts-run3/pr/peer CI, 2026-11-06): the Python gate chose the name in a
//   conditional expression, so the reachability test never counted this branch; the TS gate names it on its own line. A readable mark is the
//   control: it is noted
//   **読めない印は gate_sub_note_failed を残す**（3 本まとめた枝の手元 CI、2026-11-06）。旧の Python は名前を三項演算子で選んでいたので、
//   到達の試験がこの枝を数えていなかった。TS では 1 行に分かれて名前が見える。読める印を対照に置く（noted を残す）
test("peer-guard: **門番の保留の印が JSON として読めないと、SubagentStop は crash の gate_sub_note_failed を残す**（読める印なら gate_sub_noted）", () => {
  const bad = subStopWith("bad", "not json {");
  assert.ok(bad.includes("crash_gate_sub_note_failed"), `${bad}`);
  const good = subStopWith("good", "{}");
  assert.ok(good.includes("note_gate_sub_noted") && !good.includes("crash_gate_sub_note_failed"), `${good}`);
});

// ---- moved last from the contract test (P4, 2026-11-11, with the bundles H1 and C): 条1 other namespace, 条5 ×2, 条3 the clusterer twice ----
// ---- 最後に契約試験から移した 4 本（P4、2026-11-11、束 H1・C と一緒に）: 条1 の別の名前空間・条5 の 2 本・条3 の突き合わせ 2 回 ----
//   **The boundary itself cannot be tested** (kept from the contract test): with `ts = now - TTL` the gate's clock moves on, so the
//   difference is TTL + run time and never lands inside `<=`. With no way to fix the clock, no input tells `<=` from `<`
//   (broken form 11 stays green; close to a change that alters nothing — a verdict exactly 6 hours old does not happen in use)
//   **境界ちょうどは、試験できない**（契約試験から写した註）: `ts = now - TTL` と置いても判定側の時刻が進むので、差は TTL + 実行時間になり `<=` の
//   内側に入らない。時刻を固定する口が無いので `<=` と `<` を区別する入力は作れない（壊した形 11 は緑のまま。6 時間ちょうどで判定が分かれる場面は実運用でも起きない）
const L4 = tmp("last4");
const env4: Env = { MAYNAE_GUARD_LOG: join(L4, "g.jsonl"), MAYNAE_GATE_DIR: join(L4, "gate"), MAYNAE_BLIND_DIR: join(L4, "blind"),
  XDG_STATE_HOME: L4, MAYNAE_STATE_DIR: join(L4, "state"), CLAUDE_PLUGIN_ROOT: PLUGIN };

//   **Another namespace**: only the `bare(st)` match decides / **別の名前空間つき**。`bare(st)` の照合だけが効く入力
//   Strengthened: the row is 条1's (deny/name), not only a deny on stdout / 強めた: 標準出力の deny だけでなく、判定の記録の行が条1（deny/name）であること
test("peer-guard: 条1: **別の名前空間でも、体の名前が一致すれば守備範囲**（`other-ns:peer`）", () => {
  const r = callNew({ hook_event_name: "PreToolUse", tool_name: "Agent",
    tool_input: { subagent_type: "other-ns:peer", name: "x", prompt: "p" } }, env4);
  assert.ok(r.out.includes("deny") && r.rows.some((x) => isRow(x, "deny", "name")),
    `\`bare(st) in names\` を落としても緑だった（壊した形 3）。stdout=${r.out.slice(0, 100)} ／ 行=${JSON.stringify(r.rows.map((x) => `${x.decision}/${x.rule}`))}`);
});

//   **Three LAUNCH verdicts**: the input that tells `ok[-2:]` from `ok[:2]` (the first two split, the last two agree)
//   **LAUNCH が3件以上**。`ok[-2:]` と `ok[:2]` を区別する入力（先頭2件は割れ、末尾2件は揃う）
const T5 = "<<<TASK 三回の判定 TASK>>>";
const rows5 = once((): Row[] => {
  const e = { ...env4, MAYNAE_GATE_DIR: join(L4, "gate5") };
  for (const ax of ["identity", "causal", "causal"]) {
    call({ hook_event_name: "PostToolUse", tool_name: "Agent", tool_input: { subagent_type: "maynae:gatekeeper", prompt: T5 },
      tool_response: { content: [{ type: "text", text: `VERDICT: LAUNCH axis=${ax}` }] } }, e);
  }
  return callNew({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: { subagent_type: "maynae:peer", prompt: T5 } },
    { ...e, MAYNAE_GUARD_LOG: join(L4, "three.jsonl") }).rows;
});
test("peer-guard: 条5: 軸が3件あっても通す（許否は変わらない）", () => {
  const r = rows5();
  assert.ok(r.length > 0 && isRow(r.at(-1), "pass", "verdict"), `実際の理由: ${r.length ? `${r.at(-1)?.decision}/${r.at(-1)?.rule}` : null}`);
});
//   **Not by allow / deny; by the record.** The original looks at the last two (causal, causal) → they agree → no row; broken form 15
//   looks at the first two (identity, causal) → split → `axis_split_defaulted`. The first version saw only the last row (pass_verdict
//   either way). **The gatekeeper's second run pointed this out** (2026-08-18)
//   **許否では区別できない。記録で区別する。** 原本は末尾2件（causal, causal）→ 揃う → 何も記録しない。壊した形 15 は先頭2件（identity, causal）→ 割れる →
//   `axis_split_defaulted` を残す。前の版は最終行しか見ておらず、どちらも pass_verdict なので緑だった（**門番の2回目が指摘した**、2026-08-18）
//   Strengthened: the call must have written a row at all (an empty decision log was green) / 強めた: 行が 1 つも無ければ赤（空の判定の記録で緑だった）
test("peer-guard: 条5: 軸の照合は**直近2件**を見る（先頭2件なら割れたと記録してしまう）", () => {
  const r = rows5();
  const sp = r.filter((x) => isRow(x, "note", "axis_split_defaulted"));
  assert.ok(r.length > 0 && sp.length === 0,
    `\`axis_split_defaulted\` が ${sp.length} 件出た: ${JSON.stringify(sp[0]?.axes ?? null)}。\`ok[-2:]\` を \`ok[:2]\` にしても緑だった（壊した形 15）`);
});

//   **The clusterer called twice**: see directly that 条3 does not count it / **突き合わせだけを2回**。条3 が数えないことを、直接見る
//   Strengthened: the two calls carry the Stop's session (the old check sent them with none, so the pile was another session's and the Stop
//   could never block — green whatever NOT_COUNTED held); the three calls do not crash (callNew); the control — two replicators — does stop
//   強めた: 2 回の呼び出しに Stop と同じ session を付ける（旧い検査は session 無しで送り、山が別のセッションのものになって Stop は決して止まらず、
//   NOT_COUNTED が何であっても緑だった）。3 回の呼び出しが落ちていない（callNew）こと、対照（追試者 2 体）なら止まることも見る
test("peer-guard: 条3: **突き合わせを2回呼んでも止めない**（判定を出す体ではない）", () => {
  const stopAfter = (who: string, sid: string): string => {
    const s = tmp("c3x");
    const e: Env = { ...env4, XDG_STATE_HOME: s, MAYNAE_STATE_DIR: join(s, "state"), MAYNAE_GUARD_LOG: join(s, "g.jsonl"),
      MAYNAE_GATE_DIR: join(s, "gate") };
    const Tc = "<<<TASK 突き合わせを二回 TASK>>>";
    for (let i = 0; i < 2; i++) {
      callNew({ hook_event_name: "PostToolUse", tool_name: "Agent", session_id: sid, tool_input: { subagent_type: `maynae:${who}`, prompt: Tc },
        tool_response: { content: [{ type: "text", text: "まとめました" }] } }, e);
    }
    return callNew({ hook_event_name: "Stop", session_id: sid }, e).out;
  };
  const out = stopAfter("clusterer", "T-sc");
  assert.ok(!out.includes("block"),
    `NOT_COUNTED から clusterer を外しても緑だった（壊した形 13）。**MERGE の枝が山を消すので、数えても結果が同じだった** ／ stdout=${out.slice(0, 120)}`);
  const ctl = stopAfter("replicator", "T-sc2");
  assert.ok(ctl.includes("block"), `対照（追試者 2 体）で止まらない: ${ctl.slice(0, 120)}`);
});

// ---- moved from the wiring test: reading the verdict line, the registry, 条10 (a heavy runtime left running) /
//      配線の試験から移したもの: 判定の行の読み取り・registry・条10（重い実行系を起こしたまま終わる） ----
//   When the gatekeeper wrote `**VERDICT: NO_LAUNCH**` in bold it was not recorded. The gate must not have crashed either (a crash
//   records no verdict, so "prose is not read" would be green on a crash) /
//   門番が強調記法で書いたとき、記録されなかった。門が落ちていないことも見る（落ちても判定は記録されず、「散文は拾わない」が緑になる）
const TV = "<<<TASK 判定の行の試験 TASK>>>";
for (const [said, want, why] of [
  ["VERDICT: LAUNCH bodies=1", "LAUNCH", "素の行"],
  ["**VERDICT: NO_LAUNCH**", "NO_LAUNCH", "**強調記法**（実測で取り逃がした形）"],
  ["## 判定\n\n**VERDICT: LAUNCH bodies=2 kind=peer**\n", "LAUNCH", "見出しの下の強調"],
  ["- VERDICT: NO_LAUNCH 理由", "NO_LAUNCH", "箇条書き"],
  ["`VERDICT: LAUNCH`", "LAUNCH", "コード記法"],
  ["判定は LAUNCH だと思います", null, "**散文は拾わない**"],
] as [string, string | null, string][]) {
  test(`peer-guard: 判定の行: ${why}`, () => {
    const stv = tmp("wr-v");
    const gd = join(stv, "gate");
    const r = child(GATE, { hook_event_name: "PostToolUse", tool_name: "Agent", tool_input: { subagent_type: "maynae:gatekeeper", prompt: TV },
      tool_response: { content: [{ type: "text", text: said }] } }, { MAYNAE_STATE_DIR: stv, MAYNAE_GATE_DIR: gd, MAYNAE_GUARD_LOG: undefined });
    let got: unknown = null;
    if (existsSync(gd)) for (const fn of readdirSync(gd)) got = (JSON.parse(readFileSync(join(gd, fn), "utf-8")) as Row).verdict;
    const crashed = rowsOf(join(stv, "guard.jsonl")).filter((x) => x.rule === "hook_crashed");
    assert.ok(got === want && r.status === 0 && !crashed.length && !r.stderr.trim(),
      `期待 ${want} / 実際 ${got}  入力 ${JSON.stringify(said.slice(0, 40))} / rc=${r.status} 落ちた行=${crashed.length} stderr=${r.stderr.slice(0, 120)}`);
  });
}
test("peer-guard: **registry が 5 つの行事に peer-guard を載せている**（SubagentStop が落ちると、門番の判定の出どころが 1 本に戻る）", () => {
  const reg = JSON.parse(readFileSync(join(HOOKS, "registry.json"), "utf-8")) as Record<string, Row[]>;
  const has = (ev: string, role: string, matcher?: string): boolean =>
    (reg[ev] ?? []).some((r) => r.script === "peer-guard.mts" && r.role === role && r.matcher === matcher);
  assert.ok(has("PreToolUse", "判定", "Agent") && has("PostToolUse", "溜める", "Agent") && has("Stop", "判定") && has("SubagentStop", "溜める")
    && has("SessionStart", "溜める"));
});
/** One Stop with a made-up runtime added (MAYNAE_VM_FAKE only adds names, so every machine looks the same); prev is the baseline
 *  (null: none) / 名前を足して環境に依存させない。prev は基準（null は無し） */
function vmCase(prev: unknown[] | null, msg = "", fake = "maynae-test-vm"): { blocked: boolean; rules: string[]; crashed: number } {
  const d = tmp("wr-vm");
  if (prev !== null) { mkdirSync(join(d, "vm"), { recursive: true }); writeFileSync(join(d, "vm", "T-vmT_.json"), JSON.stringify(prev)); }
  const lg = join(d, "g.jsonl");
  const r = child(GATE, { hook_event_name: "Stop", stop_hook_active: false, session_id: "T-vmT", cwd: wk, last_assistant_message: msg },
    { MAYNAE_STATE_DIR: d, MAYNAE_GUARD_LOG: lg, MAYNAE_GATE_DIR: undefined, MAYNAE_VM_FAKE: fake });
  const rows = rowsOf(lg);
  return { blocked: r.stdout.includes("block"), rules: rows.map((x) => `${x.decision}_${x.rule}`), crashed: rows.filter((x) => x.rule === "hook_crashed").length };
}
test("peer-guard: 条10: **最初のターンは基準を置くだけ**（止めない）", () => {
  const v = vmCase(null);
  assert.ok(!v.blocked && !v.crashed, JSON.stringify(v));
});
test("peer-guard: 条10: **始めに無かったものが走っていたら止める**", () => {
  const v = vmCase([]);
  assert.ok(v.blocked && !v.crashed && v.rules.includes("deny_vm_left"), JSON.stringify(v));
});
test("peer-guard: 条10: **`allow VM` と書けば通る**（判定の記録に残る）", () => {
  const v = vmCase([], "続けます。allow VM");
  assert.ok(!v.blocked && !v.crashed && v.rules.includes("pass_allow_vm"), JSON.stringify(v));
});
//   SessionStart sets the baseline by its source, then one Stop: at compact the baseline already there is kept (compact happens mid-turn),
//   at resume it is set again (moved from vicara's K-30 checks, 2026-12-12) /
//   会話の始めの種類ごとに基準を置き、続けて Stop を 1 回。要約の回は在る基準を残し（要約はターンの途中でも起きる）、再開の回は置き直す
//   （vicara の K-30 の検査から移した、2026-12-12）
function vmStart(source: string, prev: unknown[] | null): { blocked: boolean; crashed: number } {
  const d = tmp("wr-vms");
  if (prev !== null) { mkdirSync(join(d, "vm"), { recursive: true }); writeFileSync(join(d, "vm", "T-vmS_.json"), JSON.stringify(prev)); }
  const lg = join(d, "g.jsonl");
  const env: Env = { MAYNAE_STATE_DIR: d, MAYNAE_GUARD_LOG: lg, MAYNAE_GATE_DIR: undefined, MAYNAE_VM_FAKE: "maynae-test-vm" };
  child(GATE, { hook_event_name: "SessionStart", source, session_id: "T-vmS", cwd: wk }, env);
  const r = child(GATE, { hook_event_name: "Stop", stop_hook_active: false, session_id: "T-vmS", cwd: wk, last_assistant_message: "" }, env);
  return { blocked: r.stdout.includes("block"), crashed: rowsOf(lg).filter((x) => x.rule === "hook_crashed").length };
}
test("peer-guard: 条10: **要約の回は在る基準を残す**（ターンの途中で起こしたものを基準に入れない）", () => {
  const v = vmStart("compact", []);
  assert.ok(v.blocked && !v.crashed, JSON.stringify(v));
});
test("peer-guard: 条10: **再開の回は基準を置き直す**（会話の外で起こしたものを、次の Stop で咎めない）", () => {
  const v = vmStart("resume", []);
  assert.ok(!v.blocked && !v.crashed, JSON.stringify(v));
});

// ---- 条3 across sessions (moved from vicara's wiring test, 2026-12-12) / 条3 のセッションの分け（vicara の配線の試験から移した） ----
//   Two sessions share one state folder; A launches two reviewers on one task, B launches none. B's Stop must not block, and must not
//   clear A's pile / 2 つのセッションが同じ状態の置き場を使う。A は同じ問いで 2 体、B は 0 体。B の Stop は止めず、A の山も消さない
const piles = once(() => {
  const ps = tmp("wr-ps");
  const env: Env = { XDG_STATE_HOME: ps, MAYNAE_STATE_DIR: join(ps, "state"), CLAUDE_PLUGIN_ROOT: PLUGIN, MAYNAE_GUARD_LOG: join(ps, "g.jsonl"),
    MAYNAE_GATE_DIR: undefined };
  const TX = "<<<TASK 同時走行の分離 TASK>>>";
  const launch = (s: string) => child(GATE, { hook_event_name: "PostToolUse", tool_name: "Agent", session_id: s, transcript_path: "/dev/null",
    cwd: PLUGIN, tool_input: { subagent_type: "maynae:peer", prompt: TX } }, env);
  const stop = (s: string) => child(GATE, { hook_event_name: "Stop", session_id: s, transcript_path: "/dev/null", cwd: PLUGIN }, env);
  launch("T-sessA"); launch("T-sessA");
  const rB = stop("T-sessB");
  const rA = stop("T-sessA");
  return { rA, rB, crashed: rowsOf(join(ps, "g.jsonl")).filter((x) => x.rule === "hook_crashed").length };
});
test("peer-guard: 条3: **他のセッションの山では止めない**", () => {
  const { rB, crashed } = piles();
  assert.ok(!rB.stdout.includes("block") && !crashed, `B は 1 体も起動していないのに止まった ／ 落ちた行 ${crashed}`);
});
test("peer-guard: 条3: **山を積んだ本人は止まる**（他のセッションの Stop に山を消されない）", () => {
  const { rA, crashed } = piles();
  assert.ok(rA.stdout.includes("block") && !crashed, `A で止まらなかった ／ 落ちた行 ${crashed}`);
});

// ---- the settings a product passes (new with the move to this plugin) / 製品が渡す設定（この plugin に移したときに足した） ----
test("peer-guard: **体の名前空間は MAYNAE_AGENT_NS で決まり、既定は maynae**（呼ぶたびに読む）", () => {
  const st = tmp("ns");
  const go = (who: string, env: Env): string => call({ hook_event_name: "PreToolUse", tool_name: "Agent",
    tool_input: { subagent_type: who, name: "x", prompt: "p" } }, { MAYNAE_STATE_DIR: st, MAYNAE_GUARD_LOG: undefined, ...env });
  assert.equal(ns({}), "maynae:");
  assert.equal(ns({ MAYNAE_AGENT_NS: "acme" }), "acme:");
  assert.ok(go("acme:未来の体", { MAYNAE_AGENT_NS: "acme" }).includes("deny") && !go("maynae:未来の体", { MAYNAE_AGENT_NS: "acme" }).includes("deny")
    && go("maynae:未来の体", { MAYNAE_AGENT_NS: undefined }).includes("deny") && !go("acme:未来の体", { MAYNAE_AGENT_NS: undefined }).includes("deny"));
});
test("peer-guard: MAYNAE_AGENT_NS にコンマで並べた名前空間の体を、どれも守る。門の文は先頭の名で体を呼ぶ", () => {
  const st = tmp("ns2");
  const go = (set: string, who: string): boolean => call({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: { subagent_type: who, name: "x", prompt: "p" } },
    { MAYNAE_STATE_DIR: st, MAYNAE_GUARD_LOG: undefined, MAYNAE_AGENT_NS: set }).includes("deny");
  for (const set of ["acme, maynae", " acme , maynae "]) {
    assert.deepEqual(["acme:未来の体", "maynae:未来の体", "other:未来の体"].map((who) => go(set, who)), [true, true, false], JSON.stringify(set));
  }
  assert.deepEqual(["acme, maynae", "acme ", " , "].map((set) => ns({ MAYNAE_AGENT_NS: set })), ["acme:", "acme:", "maynae:"]);
});
test("peer-guard: **巡を数える道具は設定で指す**（project からの道を先に、次に plugin の置き場からの道か絶対の道。どちらも無ければ null）", () => {
  const core = join(FAKE, CORE_REL);
  assert.equal(roundsCore({}), null);
  assert.equal(roundsCore({ CLAUDE_PROJECT_DIR: FAKE }), null);
  assert.equal(roundsCore({ MAYNAE_ROUNDS_CORE_PROJECT: CORE_REL }), null);
  assert.equal(roundsCore({ CLAUDE_PROJECT_DIR: FAKE, MAYNAE_ROUNDS_CORE_PROJECT: CORE_REL }), core);
  assert.equal(roundsCore({ MAYNAE_ROUNDS_CORE: relative(SRC, core) }), core);
  assert.equal(roundsCore({ MAYNAE_ROUNDS_CORE: core }), core);
  assert.equal(roundsCore({ CLAUDE_PROJECT_DIR: wk, MAYNAE_ROUNDS_CORE_PROJECT: CORE_REL, MAYNAE_ROUNDS_CORE: core }), core);
  assert.equal(roundsCore({ MAYNAE_ROUNDS_CORE: join("no", "such.ts") }), null);
});
test("peer-guard: **会話の始めは条10 の基準だけを置き、ほかの知らせは出さない**", () => {
  const st = tmp("ss");
  const r = child(GATE, { hook_event_name: "SessionStart", source: "startup", session_id: "T-ss", cwd: wk },
    { MAYNAE_STATE_DIR: st, MAYNAE_GUARD_LOG: undefined, MAYNAE_GATE_DIR: undefined, MAYNAE_VM_FAKE: "maynae-test-vm" });
  assert.ok(r.status === 0 && r.stdout.trim() === "" && existsSync(join(st, "vm", "T-ss_.json")), `${r.stdout.slice(0, 120)} ${r.stderr.slice(0, 120)}`);
});
