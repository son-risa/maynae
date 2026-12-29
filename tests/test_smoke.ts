// Smoke tests for the hooks, the send tool and plain-lint (node only, no packages).
// フック・送る道具・plain-lint の小さな試験（node だけ。依存なし）。
//
//     node --test tests/test_smoke.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, readdirSync, statSync, utimesSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as dispatchMod from "../dist/claude-code/hooks/dispatch.mts";
import * as cutNoteMod from "../dist/claude-code/hooks/cut-note.mts";
import * as hearsayMod from "../dist/claude-code/hooks/hearsay-guard.mts";
import * as listGuardMod from "../dist/claude-code/hooks/list-guard.mts";
import * as stallMod from "../dist/claude-code/hooks/stall-watch.mts";
import * as gateLib from "../dist/claude-code/hooks/lib/gate.mts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
const HOOKS = join(ROOT, "hooks");
const DISPATCH = join(HOOKS, "dispatch.mts");
const MASK = join(ROOT, "send", "mask_log.ts");
const FIELDS = join(ROOT, "send", "fields.json");
const PLAIN = join(ROOT, "bin", "plain-lint.mjs");

type Row = Record<string, unknown>;

/** A clean environment: none of the knobs of the session that runs the tests leak in / 試験を走らせる側の摘みを持ち込まない */
function cleanEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith("MAYNAE_") || k.startsWith("CLAUDE_") || k === "NODE_TEST_CONTEXT") delete env[k];
  return { ...env, ...extra };
}

function withDir<T>(fn: (dir: string) => T): T {
  const d = mkdtempSync(join(tmpdir(), "maynae-smoke-"));
  try { return fn(d); } finally { rmSync(d, { recursive: true, force: true }); }
}

/** Send one event to dispatch.mts; return [rc, stdout]. MAYNAE_HEARSAY_STOP=1 unless opt.env says otherwise: the tests below check how
 *  hearsay-guard stops, and by default three of its forms only tell (test (c0)) /
 *  受け口に行事を 1 つ流す。opt.env が言わなければ MAYNAE_HEARSAY_STOP=1: 下の試験は hearsay-guard の止め方を確かめ、既定では 3 つの形は知らせるだけ（試験 (c0)） */
function run(event: string, state: string, kw: Row = {}, opt: { lang?: string; env?: Record<string, string> } = {}): [number, string] {
  const d = { hook_event_name: event, session_id: "smoke", transcript_path: join(state, "transcript.jsonl"), ...kw };
  const env = cleanEnv({ MAYNAE_STATE_DIR: state, MAYNAE_LANG: opt.lang ?? "ja", MAYNAE_HEARSAY_STOP: "1", ...(opt.env ?? {}) });
  const r = spawnSync(process.execPath, [DISPATCH], { input: JSON.stringify(d), encoding: "utf8", env, timeout: 60_000 });
  return [r.status ?? -1, r.stdout];
}
const bash = (state: string, command: string, stdout: string) =>
  run("PostToolUse", state, { tool_name: "Bash", tool_input: { command }, tool_response: { stdout } });
const stop = (state: string, message: string) => run("Stop", state, { last_assistant_message: message });

function parse(out: string): Row | null {
  try { return JSON.parse(out) as Row; } catch { return null; }
}
const isBlock = (out: string) => parse(out)?.decision === "block";
function hso(out: string): Row | null {
  const v = parse(out)?.hookSpecificOutput;
  return v && typeof v === "object" ? (v as Row) : null;
}
const context = (out: string) => (hso(out)?.additionalContext as string | undefined) ?? null;
const isDeny = (out: string) => hso(out)?.permissionDecision === "deny";

function decisionLog(state: string, hook: string): Row[] {
  const p = join(state, "guard.jsonl");
  if (!existsSync(p)) return [];
  return readFileSync(p, "utf8").split("\n").filter((l) => l.includes(`"${hook}"`)).map((l) => JSON.parse(l) as Row);
}

// ---- dispatch and hearsay-guard / 受け口と hearsay-guard ----

test("(a) every script in registry.json exists / registry の各 script が在る", () => {
  const reg = JSON.parse(readFileSync(join(HOOKS, "registry.json"), "utf8")) as Record<string, unknown>;
  const names = new Set<string>();
  for (const [k, rows] of Object.entries(reg)) if (!k.startsWith("_")) for (const r of rows as Row[]) names.add(String(r.script));
  assert.ok(names.size, "registry.json has no scripts");
  assert.deepEqual([...names].filter((n) => !existsSync(join(HOOKS, n))), []);
});

test("(b) a plain Stop exits 0 / Stop を流すと rc 0", () => withDir((s) => {
  const [rc, out] = stop(s, "確かめました。0件です");
  assert.equal(rc, 0);
  assert.ok(!isBlock(out), out);
}));

test('(c0) by default, cut output then "0件です" only tells: no block, a note row with tell_only / 既定では、切った後の「0件です」は知らせるだけ', () => withDir((s) => {
  const env = { MAYNAE_HEARSAY_STOP: "", MAYNAE_HEARSAY_TELL: "1" };
  assert.equal(run("PostToolUse", s, { tool_name: "Bash", tool_input: { command: "grep -r foo . | head -5" }, tool_response: { stdout: "a\nb\nc\nd\ne\n" } }, { env })[0], 0);
  const [rc, out] = run("Stop", s, { last_assistant_message: "確かめました。0件です" }, { env });
  assert.equal(rc, 0);
  assert.ok(!isBlock(out), out);
  assert.ok(typeof parse(out)?.systemMessage === "string", out);
  const last = decisionLog(s, "hearsay-guard").at(-1);
  assert.equal(last?.decision, "note");
  assert.equal(last?.rule, "truncated_claim");
  assert.equal(last?.tell_only, true);
}));

//   2026-12-08: the gate counts a cut made by a reading tool (Read limit=, Grep head_limit=), but registry.json sent it Bash only, from
//   the first version on, so that part never ran. Found while writing the table of tools (lib/gate.mts TOOLS) /
//   門は読む道具で切ったこと（Read の limit=・Grep の head_limit=）も数えるが、registry.json は最初の版から Bash だけを送っていて、その部分は
//   一度も動いていなかった。道具の表（lib/gate.mts の TOOLS）を作るときに見つけた
test("(c3) through the entry, Read with limit= then \"0件です\" blocks; Read with no cut does not / 入口を通して、limit= で読んだ後の「0件です」は止める。切らずに読めば止めない", () => withDir((s) => {
  run("PostToolUse", s, { tool_name: "Read", tool_input: { file_path: "/x/a.ts", limit: 40 }, tool_response: { type: "text" } });
  const [rc, out] = stop(s, "確かめました。0件です");
  assert.equal(rc, 0);
  assert.ok(isBlock(out), out);
  assert.equal(decisionLog(s, "hearsay-guard").at(-1)?.rule, "truncated_claim");
  withDir((s2) => {
    run("PostToolUse", s2, { tool_name: "Read", tool_input: { file_path: "/x/a.ts" }, tool_response: { type: "text" } });
    assert.ok(!isBlock(stop(s2, "確かめました。0件です")[1]));
  });
}));

test("(f1) hearsay asserted without checking blocks; the words are general (no internal name) / 確かめずに伝聞を断定すると止める（語は一般の語だけ）", () => withDir((s) => {
  const [rc, out] = stop(s, "別セッションからの指摘で、原因は設定だった");
  assert.equal(rc, 0);
  assert.ok(isBlock(out), out);
  assert.equal(decisionLog(s, "hearsay-guard").at(-1)?.rule, "unverified_hearsay");
}));

//   2026-12-08: 0.26.1 sent this gate the reading and fetching tools, and 形1 counted their rows as checks, so "WebFetch, then 'X said so'"
//   passed. Only a command counts as a check / 0.26.1 で読む道具・外を引く道具の知らせが届き、形1 がその行を確かめに数えたので、「WebFetch
//   の後に『〜の指摘』」が通っていた。確かめに数えるのは命令だけ
test("(f1b) through the entry, hearsay after WebFetch or a cut Read still blocks; after a command it passes / 入口を通して、WebFetch や切った Read の後の伝聞の断定は止める。命令の後は通す", () => {
  const msg = "別セッションからの指摘で、原因は設定だった";
  const after = (tool: string, input: Row): boolean => withDir((s) => {
    run("PostToolUse", s, { tool_name: tool, tool_input: input, tool_response: { stdout: "x\n" } });
    return isBlock(stop(s, msg)[1]);
  });
  assert.equal(after("WebFetch", { url: "https://example.com/a", prompt: "p" }), true, "WebFetch");
  assert.equal(after("WebSearch", { query: "q" }), true, "WebSearch");
  assert.equal(after("Read", { file_path: "/x/a.ts", limit: 40 }), true, "Read limit=");
  assert.equal(after("Bash", { command: "cat notes.md" }), false, "a command / 命令");
});

test("(f2) MAYNAE_HEARSAY_SOURCES adds a source name, matched as plain text / 出どころの名前を足せる（型でなく文字のまま）", () => withDir((s) => {
  const msg = "peer.a からの指摘で、原因は設定だった";
  assert.ok(!isBlock(stop(s, msg)[1]), "no name added: passes / 足さなければ通る");
  assert.ok(isBlock(run("Stop", s, { last_assistant_message: msg }, { env: { MAYNAE_HEARSAY_SOURCES: "peer.a" } })[1]), "added: blocks / 足せば止める");
  assert.ok(!isBlock(run("Stop", s, { last_assistant_message: "peerxa からの指摘で、原因は設定だった" }, { env: { MAYNAE_HEARSAY_SOURCES: "peer.a" } })[1]),
    "the dot is not a wildcard / 点は何にでも当たる印ではない");
}));

test("(f3) data/env-defaults.json gives MAYNAE_* settings to the gates; the environment wins / 既定の file が門に設定を渡す。環境が勝つ", () => withDir((s) => {
  //   A copy of the plugin, so the file sits where a product would put it / plugin の写しに置く（製品が置く場所と同じ）
  const root = join(s, "plugin");
  cpSync(ROOT, root, { recursive: true, filter: (p) => !p.includes("node_modules") });
  mkdirSync(join(root, "data"), { recursive: true });
  const put = (t: string) => writeFileSync(join(root, "data", "env-defaults.json"), t);
  const msg = "peer.a からの指摘で、原因は設定だった";
  const go = (env: Record<string, string> = {}) => {
    const d = { hook_event_name: "Stop", session_id: "smoke", transcript_path: join(s, "transcript.jsonl"), last_assistant_message: msg };
    return spawnSync(process.execPath, [join(root, "hooks", "dispatch.mts")], { input: JSON.stringify(d), encoding: "utf8", timeout: 60_000,
      env: cleanEnv({ MAYNAE_STATE_DIR: s, MAYNAE_LANG: "ja", MAYNAE_HEARSAY_STOP: "1", ...env }) }).stdout;
  };
  assert.ok(!isBlock(go()), "no file: passes / file が無ければ通る");
  put(JSON.stringify({ _why: "a note", MAYNAE_HEARSAY_SOURCES: "peer.a", OTHER: "x", MAYNAE_N: 1 }));
  assert.ok(isBlock(go()), "the file adds the name: blocks / file が名前を足せば止める");
  assert.ok(!isBlock(go({ MAYNAE_HEARSAY_SOURCES: "other" })), "the environment wins / 環境が勝つ");
  put("{ not json");
  assert.ok(!isBlock(go()), "a broken file adds nothing / 壊れた file は何も足さない");
  assert.ok(decisionLog(s, "dispatch").some((r) => r.rule === "env_defaults_bad"), "and says so in the decision log / 判定の記録にそう残す");
  const env: NodeJS.ProcessEnv = { MAYNAE_A: "set" };
  put(JSON.stringify({ MAYNAE_A: "file", MAYNAE_B: "file", maynae_c: "x", PATH: "/x", MAYNAE_D: ["x"] }));
  assert.equal(dispatchMod.envDefaults(join(root, "data", "env-defaults.json"), env), null);
  assert.deepEqual(env, { MAYNAE_A: "set", MAYNAE_B: "file" }, "only unset MAYNAE_* strings / 環境に無い MAYNAE_* の文字列だけ");
  put("[]");
  assert.equal(dispatchMod.envDefaults(join(root, "data", "env-defaults.json"), {}), "not an object");
}));

test("(f4) MAYNAE_DEFAULTS_FILE: another product's settings file reaches the gates, and relative paths start at that file / 別の製品の設定の file が門に届き、相対の道はその file から読む", () => withDir((s) => {
  const f = join(s, "product", "maynae-defaults.json");
  mkdirSync(join(s, "product"), { recursive: true });
  const put = (o: unknown) => writeFileSync(f, JSON.stringify(o));
  const msg = "peer.a からの指摘で、原因は設定だった";
  const go = (more: Record<string, string> = {}) => {
    const d = { hook_event_name: "Stop", session_id: "smoke", transcript_path: join(s, "transcript.jsonl"), last_assistant_message: msg };
    return spawnSync(process.execPath, [join(ROOT, "hooks", "dispatch.mts")], { input: JSON.stringify(d), encoding: "utf8", timeout: 60_000,
      env: cleanEnv({ MAYNAE_STATE_DIR: s, MAYNAE_LANG: "ja", MAYNAE_HEARSAY_STOP: "1", MAYNAE_DEFAULTS_FILE: f, ...more }) }).stdout;
  };
  put({ MAYNAE_HEARSAY_SOURCES: "peer.a" });
  assert.ok(isBlock(go()), "the named file reaches the gate / 名指しの file が門に届く");
  assert.ok(!isBlock(go({ MAYNAE_HEARSAY_SOURCES: "other" })), "the environment wins / 環境が勝つ");
  put({ MAYNAE_WORDS_FILE: "words.json", MAYNAE_PLAIN_CORE: "../core.ts", MAYNAE_HANDOFF_TOOL: "/abs/tool", MAYNAE_ROUNDS_CORE: "",
    MAYNAE_ROUNDS_CORE_PROJECT: "bin/r.ts", PATH: "/x" });
  const e: NodeJS.ProcessEnv = { MAYNAE_DEFAULTS_FILE: f };
  assert.equal(dispatchMod.namedDefaults(e), null);
  assert.deepEqual(e, { MAYNAE_DEFAULTS_FILE: f, MAYNAE_WORDS_FILE: join(s, "product", "words.json"), MAYNAE_PLAIN_CORE: join(s, "core.ts"),
    MAYNAE_HANDOFF_TOOL: "/abs/tool", MAYNAE_ROUNDS_CORE: "", MAYNAE_ROUNDS_CORE_PROJECT: "bin/r.ts" });
  put({ MAYNAE_HANDOFF_TOOL: "bin/letter.mts", MAYNAE_ROUNDS_CORE: "../rounds.ts" });
  const e2: NodeJS.ProcessEnv = { MAYNAE_DEFAULTS_FILE: f };
  dispatchMod.namedDefaults(e2);
  assert.deepEqual(e2, { MAYNAE_DEFAULTS_FILE: f, MAYNAE_HANDOFF_TOOL: join(s, "product", "bin", "letter.mts"), MAYNAE_ROUNDS_CORE: join(s, "rounds.ts") });
  assert.equal(dispatchMod.namedDefaults({}), null, "not set: nothing to say / 置いていなければ何も言わない");
}));

test("(f5) MAYNAE_DEFAULTS_FILE wins over data/env-defaults.json / 名指しの file は plugin の中の既定に勝つ", () => withDir((s) => {
  const root = join(s, "plugin"), f = join(s, "named.json");
  cpSync(ROOT, root, { recursive: true, filter: (p) => !p.includes("node_modules") });
  mkdirSync(join(root, "data"), { recursive: true });
  writeFileSync(join(root, "data", "env-defaults.json"), JSON.stringify({ MAYNAE_HEARSAY_SOURCES: "other" }));
  writeFileSync(f, JSON.stringify({ MAYNAE_HEARSAY_SOURCES: "peer.a" }));
  const d = { hook_event_name: "Stop", session_id: "smoke", transcript_path: join(s, "transcript.jsonl"), last_assistant_message: "peer.a からの指摘で、原因は設定だった" };
  const out = spawnSync(process.execPath, [join(root, "hooks", "dispatch.mts")], { input: JSON.stringify(d), encoding: "utf8", timeout: 60_000,
    env: cleanEnv({ MAYNAE_STATE_DIR: s, MAYNAE_LANG: "ja", MAYNAE_HEARSAY_STOP: "1", MAYNAE_DEFAULTS_FILE: f }) }).stdout;
  assert.ok(isBlock(out), out);
}));

test("(f6) MAYNAE_DEFAULTS_FILE that cannot be used stops the end of the turn once and says why / 使えない名指しの file は、ターンの終わりを 1 度だけ止めて理由を言う", () => withDir((s) => {
  const f = join(s, "named.json");
  const go = (path: string, more: Record<string, unknown> = {}, env: Record<string, string> = {}) => {
    const d = { hook_event_name: "Stop", session_id: "smoke", transcript_path: join(s, "transcript.jsonl"), last_assistant_message: "直しました。", ...more };
    return spawnSync(process.execPath, [join(ROOT, "hooks", "dispatch.mts")], { input: JSON.stringify(d), encoding: "utf8", timeout: 60_000,
      env: cleanEnv({ MAYNAE_STATE_DIR: s, MAYNAE_LANG: "ja", MAYNAE_DEFAULTS_FILE: path, ...env }) }).stdout;
  };
  const says = (out: string, why: string) => assert.ok(isBlock(out) && out.includes("MAYNAE_DEFAULTS_FILE") && out.includes(why), `${why}: ${out}`);
  says(go(f), "not there");
  says(go("named.json"), "not an absolute path");
  says(go(""), "not an absolute path");
  writeFileSync(f, "[]");
  says(go(f), "not an object");
  const bad = () => decisionLog(s, "dispatch").filter((r) => r.rule === "defaults_file_bad").length;
  const n = bad();
  assert.ok(n > 0, "and in the decision log / 判定の記録にも残す");
  assert.ok(!isBlock(go(f, { stop_hook_active: true })), "passes on re-entry / 再入では通す");
  assert.ok(!isBlock(go(f, { hook_event_name: "PreToolUse", tool_name: "Read", tool_input: { file_path: "/x" } })), "stops only the end of a turn / 止めるのはターンの終わりだけ");
  assert.equal(bad(), n + 2, "one row per call, on every event / どの行事でも、呼ぶたびに 1 行");
  const both = go(f, { last_assistant_message: "peer.a からの指摘で、原因は設定だった" }, { MAYNAE_HEARSAY_STOP: "1", MAYNAE_HEARSAY_SOURCES: "peer.a" });
  says(both, "not an object");
  assert.ok(both.includes("hearsay-guard"), "another gate's stop is still told / ほかの門の止めも届く");
  writeFileSync(f, "{}");
  assert.ok(!isBlock(go(f)), "a usable file: nothing to say / 使える file なら何も言わない");
}));

test("(f7) while maynae runs in a conversation, the entry leaves a fresh mark with its version; an entry that cannot call its gates leaves none / 動いている会話ごとに、入口は版の入った新しい印を残す。門を呼べない入口は残さない", () => withDir((s) => {
  const go = (root: string, d: Record<string, unknown>) => spawnSync(process.execPath, [join(root, "hooks", "dispatch.mts")],
    { input: JSON.stringify({ transcript_path: join(s, "transcript.jsonl"), ...d }), encoding: "utf8", timeout: 60_000, env: cleanEnv({ MAYNAE_STATE_DIR: s, MAYNAE_LANG: "ja" }) });
  const dir = join(s, "entry"), mark = join(dir, "smoke-1");
  //   An event no gate is wired to leaves it too / どの門も配線されていない行事でも残す
  go(ROOT, { hook_event_name: "Notification", session_id: "smoke-1" });
  assert.equal(readFileSync(mark, "utf8").trim(), JSON.parse(readFileSync(join(ROOT, ".claude-plugin", "plugin.json"), "utf8")).version);
  const old = new Date(Date.now() - 3_600_000);
  utimesSync(mark, old, old);
  go(ROOT, { hook_event_name: "PreToolUse", session_id: "smoke-1", tool_name: "Read", tool_input: { file_path: "/x" } });
  assert.ok(Date.now() - statSync(mark).mtimeMs < 600_000, "written anew on every event / 行事のたびに新しくなる");
  //   Marks of conversations not seen for a week go away when a conversation starts; the id cannot leave the folder / 1 週間見ない会話の印は、会話の始めに消える。id は folder の外を指せない
  const past = new Date(Date.now() - 8 * 864e5), near = new Date(Date.now() - 6 * 864e5);
  for (const [f, t] of [["gone", past], ["kept", near]] as const) { writeFileSync(join(dir, f), "x"); utimesSync(join(dir, f), t, t); }
  go(ROOT, { hook_event_name: "SessionStart", session_id: "../../smoke-2" });
  assert.deepEqual(readdirSync(dir).sort(), ["kept", "smoke-1", "smoke-2"]);
  const root = join(s, "plugin");
  cpSync(ROOT, root, { recursive: true, filter: (p) => !p.includes("node_modules") });
  writeFileSync(join(root, "hooks", "registry.json"), "[]");
  go(root, { hook_event_name: "PreToolUse", session_id: "smoke-3", tool_name: "Read", tool_input: { file_path: "/x" } });
  assert.ok(!existsSync(join(dir, "smoke-3")), "the wiring cannot be read: no mark / 配線を読めなければ印は無い");
  cpSync(join(ROOT, "hooks", "registry.json"), join(root, "hooks", "registry.json"));
  go(root, { hook_event_name: "PostToolUse", session_id: "smoke-4", tool_name: "Read", tool_input: { file_path: "/x" } });
  assert.ok(existsSync(join(dir, "smoke-4")), "the copy works / 写しは動く");
  rmSync(join(root, "hooks", "lib", "gate.mts"));
  go(root, { hook_event_name: "PostToolUse", session_id: "smoke-5", tool_name: "Read", tool_input: { file_path: "/x" } });
  assert.ok(!existsSync(join(dir, "smoke-5")), "the shared part is missing, no gate runs: no mark / 共有の部品が無く、門が走らなければ印は無い");
  //   A folder in the way stops only itself from going away; a mark that cannot be written stops no tool / 消せない物は、それだけが残る。印を書けなくても道具は止まらない
  mkdirSync(join(dir, "a-folder")); utimesSync(join(dir, "a-folder"), past, past);
  writeFileSync(join(dir, "gone"), "x"); utimesSync(join(dir, "gone"), past, past);
  go(ROOT, { hook_event_name: "SessionStart", session_id: "smoke-2" });
  assert.deepEqual(readdirSync(dir).sort(), ["a-folder", "kept", "smoke-1", "smoke-2", "smoke-4"]);
  rmSync(dir, { recursive: true }); writeFileSync(dir, "");
  assert.equal(go(ROOT, { hook_event_name: "PreToolUse", session_id: "smoke-6", tool_name: "Read", tool_input: { file_path: "/x" } }).stdout, "");
}));

/** A copy of the plugin whose parts a test may break, and a call to its entry / 部品を壊してよいプラグインの写しと、その受け口の呼び出し */
function broken(s: string): { hooks: string; go: (d: Row, env?: Record<string, string>) => string; rules: () => unknown[] } {
  const root = join(s, "plugin"), hooks = join(root, "hooks");
  cpSync(ROOT, root, { recursive: true, filter: (p) => !p.includes("node_modules") });
  const go = (d: Row, env: Record<string, string> = {}) => spawnSync(process.execPath, [join(hooks, "dispatch.mts")], {
    input: JSON.stringify({ session_id: "smoke", transcript_path: join(s, "transcript.jsonl"), cwd: s, ...d }), encoding: "utf8", timeout: 60_000,
    env: cleanEnv({ MAYNAE_STATE_DIR: s, MAYNAE_LANG: "ja", ...env }) }).stdout;
  return { hooks, go, rules: () => decisionLog(s, "dispatch").map((r) => r.rule) };
}
/** A day this many days from today, as the flags write it / 今日から数えた日付（旗の書き方） */
const dayFrom = (n: number) => { const t = new Date(Date.now() + n * 864e5); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; };
const LS: Row = { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "ls" } };
const RC_LOST: Row = { ...LS, tool_input: { command: "make test | tail -5; echo $?" } };

test("(f8) an entry that crashes stops the events that can be stopped; a Stop entered again and the events after a tool pass / 受け口が落ちたら、止められる行事では止める。Stop の再入と道具の後は通す", () => withDir((s) => {
  const { hooks, go, rules } = broken(s);
  writeFileSync(join(hooks, "registry.json"), "[]");
  const says = (out: string) => out.includes("フックの受け口が落ちた");
  const pre = go(LS);
  assert.ok(isDeny(pre) && says(pre), pre);
  for (const ev of ["Stop", "SubagentStop", "UserPromptSubmit"]) { const out = go({ hook_event_name: ev }); assert.ok(isBlock(out) && says(out), `${ev}: ${out}`); }
  assert.equal(go({ hook_event_name: "Stop", stop_hook_active: true }), "");
  assert.equal(go({ ...LS, hook_event_name: "PostToolUse" }), "");
  assert.deepEqual(rules().filter((r) => r === "crashed").length, 6, "one row per call / 呼ぶたびに 1 行");
  assert.equal(go(LS, { MAYNAE_OBSERVE: dayFrom(1) }), "", "nothing is stopped under the observe flag / 観測の旗の下では止めない");
  assert.equal(rules().at(-1), "observe_crashed");
}));

test("(f9) a gate that is missing, fails while loading, exits non-zero or does not end in time leaves a crash row, stops nothing by itself, and the other gates still run / 門が無い・読み込みの段で落ちる・0 でない終了値・時間内に終わらないとき、crash の行を残し、それだけでは止めず、ほかの門は走る", () => withDir((s) => {
  const { hooks, go } = broken(s);
  const entry = join(hooks, "dispatch.mts"), src = readFileSync(entry, "utf8"), limit = "PER_GUARD_TIMEOUT_MS = 10_000;";
  assert.equal(src.split(limit).length, 2, "the limit is 10 seconds / 上限は 10 秒");
  writeFileSync(entry, src.replace(limit, "PER_GUARD_TIMEOUT_MS = 2_000;"));   // only the wait is shortened / 待つ時間だけを縮める
  writeFileSync(join(hooks, "t-throws.mts"), 'throw new Error("t");\n');
  writeFileSync(join(hooks, "t-exits.mts"), "process.exit(3);\n");
  writeFileSync(join(hooks, "t-hangs.mts"), "setInterval(() => {}, 1000);\n");
  writeFileSync(join(hooks, "registry.json"), JSON.stringify({ PreToolUse: ["t-none", "t-throws", "t-exits", "t-hangs", "rc-guard"].map((g) => ({ matcher: "Bash", script: `${g}.mts` })) }));
  const out = go(LS);
  assert.ok(!isDeny(out) && !isBlock(out), out);
  const rows = decisionLog(s, "dispatch").filter((r) => r.decision === "crash").map((r) => `${r.script} ${r.rule}`).sort();
  assert.deepEqual(rows, ["t-exits.mts guard_broken", "t-hangs.mts timeout", "t-none.mts missing_script", "t-throws.mts guard_broken"]);
  assert.equal(decisionLog(s, "rc-guard").length, 1, "the other gate ran / ほかの門は走った");
  assert.ok(isDeny(go(RC_LOST)), "its stop still counts / その門の止めは効く");
}));

test("(f31) the children a timed-out gate left get a signal to end, and the ones that ignore it are killed; the entry returns in time with the stop of another gate / 時間切れの門が残した子には終わりの合図を送り、無視する子は強く止める。受け口は時間内に返り、ほかの門の止めを届ける", () => withDir((s) => {
  const { hooks, go } = broken(s);
  const entry = join(hooks, "dispatch.mts"), src = readFileSync(entry, "utf8"), limit = "PER_GUARD_TIMEOUT_MS = 10_000;";
  assert.equal(src.split(limit).length, 2, "the limit is 10 seconds / 上限は 10 秒");
  writeFileSync(entry, src.replace(limit, "PER_GUARD_TIMEOUT_MS = 2_000;"));   // only the wait is shortened / 待つ時間だけを縮める
  const tidied = join(s, "tidied"), wentOn = join(s, "went-on");
  //   One child tidies up when told to end, the other ignores it / 1 つは合図で片づけて終わり、もう 1 つは合図を無視する
  const kids = { "t-tidies": `trap 'sleep 0.05; echo x > "${tidied}"; exit 0' TERM; while :; do sleep 0.05; done`, "t-ignores": `trap '' TERM; sleep 28; echo x > "${wentOn}"` };
  for (const [g, sh] of Object.entries(kids)) {
    writeFileSync(join(hooks, `${g}.mts`), `import { spawnSync } from "node:child_process";\nspawnSync("sh", ["-c", ${JSON.stringify(sh)}], { encoding: "utf8", timeout: 40_000, killSignal: "SIGKILL" });\n`);
  }
  writeFileSync(join(hooks, "registry.json"), JSON.stringify({ PreToolUse: [...Object.keys(kids), "rc-guard"].map((g) => ({ matcher: "Bash", script: `${g}.mts` })) }));
  const t0 = Date.now(), out = go(RC_LOST), secs = (Date.now() - t0) / 1000;
  const row = decisionLog(s, "dispatch").find((r) => r.rule === "killed_stragglers");
  assert.ok(isDeny(out), `the stop of the other gate is delivered / ほかの門の止めを届ける: ${out}`);
  assert.ok(secs < 20 && !existsSync(wentOn) && Number(row?.hard) >= 1, `${secs.toFixed(1)} s, row=${JSON.stringify(row)}`);
  assert.ok(existsSync(tidied), "a child that ends on the signal is given time to tidy up / 合図で終わる子は、片づける間を待つ");
}));

test("(f10) without the shared part lib/gate.mts no gate is called: the events that can be stopped are stopped, the others pass / 土台の lib/gate.mts が無ければ門を呼ばず、止められる行事では止め、ほかは通す", () => withDir((s) => {
  const { hooks, go, rules } = broken(s);
  rmSync(join(hooks, "lib", "gate.mts"));
  const pre = go(LS), end = go({ hook_event_name: "Stop" });
  assert.ok(isDeny(pre) && pre.includes("hooks/lib/gate.mts"), pre);
  assert.ok(isBlock(end) && end.includes("hooks/lib/gate.mts"), end);
  assert.equal(go({ ...LS, hook_event_name: "PostToolUse" }), "");
  assert.deepEqual(rules().filter((r) => String(r).startsWith("base_missing")), ["base_missing", "base_missing", "base_missing_pass"]);
  //   A gate called without the part fails while loading, and the entry writes a crash row for it / 部品の無いまま呼ばれた門は読み込みで落ち、受け口が crash の行を残す
  assert.deepEqual(decisionLog(s, "dispatch").filter((r) => r.decision === "crash"), [], "no gate was called / 門を 1 つも呼んでいない");
}));

test("(f11) MAYNAE_OBSERVE=END: until END a stop is only counted; a past END or a value without a date stops as usual and leaves a row at Stop / MAYNAE_OBSERVE=終わりの日付: その日までは止めを数えるだけ。切れた日付・日付の無い値はふつうに止め、Stop で 1 行残す", () => withDir((s) => {
  const call = (d: Row, v: string) => run(String(d.hook_event_name), s, d, { env: { MAYNAE_OBSERVE: v } })[1];
  const last = () => decisionLog(s, "dispatch").at(-1);
  assert.ok(!isDeny(call(RC_LOST, dayFrom(1))));
  assert.equal(last()?.rule, "observe_pass");
  assert.deepEqual(last()?.would_block, ["rc-guard.mts"]);
  assert.equal(dispatchMod.observeMode("2030-01-02", "2030-01-02"), "on", "END itself is included / 終わりの日も含む");
  assert.equal(dispatchMod.observeMode("2030-01-02", "2030-01-03"), "expired");
  for (const v of [dayFrom(-2), "1"]) {
    assert.ok(isDeny(call(RC_LOST, v)), v);
    call({ hook_event_name: "Stop", last_assistant_message: "直しました。" }, v);
    assert.ok(decisionLog(s, "dispatch").some((r) => r.rule === "observe_expired" && r.knob === v), v);
  }
}));

test("(f12) when the gates' version differs from the one seen last, one row is written and the mark is updated / 門の版が前に見た版と違えば、1 行残して印を書き換える", () => withDir((s) => {
  const { hooks, go } = broken(s);
  const mark = join(s, "guard.jsonl.version"), rows = () => decisionLog(s, "dispatch").filter((r) => r.rule === "gate_version").map((r) => [r.prev, r.version]);
  const v = "v" + JSON.parse(readFileSync(join(hooks, "..", ".claude-plugin", "plugin.json"), "utf8")).version;
  go(LS);
  assert.deepEqual(rows(), [[null, v]]);
  assert.equal(readFileSync(mark, "utf8"), v);
  go(LS);
  assert.equal(rows().length, 1, "the same version: no row / 同じ版なら書かない");
  writeFileSync(mark, "v0.0.1");
  go(LS);
  assert.deepEqual(rows().at(-1), ["v0.0.1", v]);
  assert.equal(readFileSync(mark, "utf8"), v);
}));

test("(f13) every gate in registry.json leaves a row in the decision log, with one of the six decision words / registry の門はどれも、判定の記録に 6 語のどれかで行を残す", () => withDir((s) => {
  const reg = JSON.parse(readFileSync(join(HOOKS, "registry.json"), "utf8")) as Record<string, unknown>;
  const gates = new Set(Object.entries(reg).filter(([k]) => !k.startsWith("_")).flatMap(([, rows]) => (rows as Row[]).map((r) => String(r.script).replace(/\.mts$/u, ""))));
  assert.ok(gates.size > 20, String(gates.size));
  const input = { command: "ls", file_path: join(s, "a.md"), content: "a", prompt: "p", subagent_type: "maynae:peer" };
  for (const tool_name of ["Agent", "Bash", "Write", "SendMessage", "AskUserQuestion"]) run("PreToolUse", s, { cwd: s, tool_name, tool_input: input });
  for (const ev of ["Stop", "UserPromptSubmit", "PreCompact"]) run(ev, s, { cwd: s, prompt: "はい", last_assistant_message: "直しました。" });
  const rows = readFileSync(join(s, "guard.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Row);
  assert.deepEqual([...gates].filter((g) => !rows.some((r) => r.hook === g)), [], "gates without a row / 行の無い門");
  assert.deepEqual(rows.filter((r) => r.decision === "crash"), [], "a gate that crashed did not judge / 落ちた門は判じていない");
  assert.deepEqual(rows.filter((r) => !dispatchMod.DECISIONS.has(String(r.decision))), []);
}));

test("(f14) rc-guard at Stop judges nothing and says so in the decision log / rc-guard は Stop では何も判じず、判じなかったことを記録に残す", () => withDir((s) => {
  assert.ok(!isBlock(stop(s, "`make test | tail -5; echo $?` の結果は 0 でした。")[1]));
  assert.deepEqual(decisionLog(s, "rc-guard").map((r) => [r.decision, r.rule]), [["skip", "not_applicable"]]);
}));

test("(f15) discard-guard lets a discard through when git cannot tell what would be lost, and records that it could not judge / discard-guard は、何が消えるかを git から読めなければ通し、判じられなかったことを記録に残す", () => withDir((s) => {
  const [, out] = run("PreToolUse", s, { cwd: join(s, "not-there"), tool_name: "Bash", tool_input: { command: "git reset --hard" } });
  assert.ok(!isDeny(out), out);
  assert.deepEqual(decisionLog(s, "discard-guard").map((r) => [r.decision, r.rule]), [["pass", "unknown"]]);
}));

//   Rows of the settings and external systems tables that no test checked: each knob is moved and what the gate does is read /
//   確かめる試験の無かった設定と外部システムの行。摘みを動かして、門の動きの違いを読む
const agent = (s: string, subagent_type: string, extra: Row = {}, env: Record<string, string> = {}) =>
  run("PreToolUse", s, { cwd: s, tool_name: "Agent", tool_input: { subagent_type, prompt: "p", ...extra } }, { env })[1];
const peerRule = (s: string) => decisionLog(s, "peer-guard").at(-1)?.rule;
const TASK_F: Row = { prompt: "<<<TASK ある命題 TASK>>>" };
function putAgent(dir: string, name: string): string {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.md`), `---\nname: ${name}\ntools: Read\n---\nbody\n`);
  return dir;
}

test("(f16) MAYNAE_AGENT_ROOTS adds folders where bodies that declare tools: are looked for, and takes none away / MAYNAE_AGENT_ROOTS は tools: を宣言した体を探す置き場を足し、減らさない", () => withDir((s) => {
  const home = join(s, "home"), plugins = join(home, ".claude", "plugins");
  const env = { HOME: home, MAYNAE_AGENT_ROOTS: `${putAgent(join(s, "one"), "t-one")}:${putAgent(join(s, "two"), "t-two")}` };
  putAgent(join(s, ".claude", "agents"), "t-here");
  putAgent(join(home, ".claude", "agents"), "t-home");
  putAgent(join(plugins, "a", "b", "agents"), "t-plugin2");
  putAgent(join(plugins, "a", "b", "c", "agents"), "t-plugin3");
  assert.ok(!isDeny(agent(s, "t-one", { name: "x" }, { HOME: home })), "not looked for without the knob / 摘みが無ければ探さない");
  for (const n of ["t-one", "t-two", "t-here", "t-home", "t-plugin2", "t-plugin3", "maynae:peer"]) assert.ok(isDeny(agent(s, n, { name: "x" }, env)), n);
}));

test("(f17) MAYNAE_GATE_COST_KT moves the cost line under which a body needs no gatekeeper / MAYNAE_GATE_COST_KT は、門番に掛けずに起こせる体の費用の線を動かす", () => withDir((s) => {
  const rule = (who: string, env: Record<string, string> = {}) => { agent(s, `maynae:${who}`, TASK_F, env); return peerRule(s); };
  assert.deepEqual([rule("peer"), rule("replicator")], ["no_verdict", "cheap"], "the default line, 100 / 既定の線 100");
  assert.equal(rule("peer", { MAYNAE_GATE_COST_KT: "1000" }), "cheap");
  assert.equal(rule("replicator", { MAYNAE_GATE_COST_KT: "10" }), "no_verdict");
}));

test("(f18) MAYNAE_GATE_TTL_SEC moves how long a gatekeeper's verdict may be used / MAYNAE_GATE_TTL_SEC は、門番の判定を使ってよい長さを動かす", () => withDir((s) => {
  const ts = Date.now() / 1000 - 3600;   // an hour ago / 1 時間前
  mkdirSync(join(s, "gate"), { recursive: true });
  const h = createHash("sha256").update("ある命題").digest("hex").slice(0, 16);
  writeFileSync(join(s, "gate", `${h}.json`), JSON.stringify({ verdict: "LAUNCH", verdicts: [1, 2].map(() => ({ verdict: "LAUNCH", axis: "causal", ts })) }));
  assert.ok(!isDeny(agent(s, "maynae:peer", TASK_F)), String(peerRule(s)));
  assert.ok(isDeny(agent(s, "maynae:peer", TASK_F, { MAYNAE_GATE_TTL_SEC: "1800" })));
  assert.equal(peerRule(s), "stale");
}));

test("(f19) MAYNAE_PEER_TAIL_HOURS moves how far back a tool call of the body is looked for / MAYNAE_PEER_TAIL_HOURS は、体が道具を呼んだ行をどこまで遡って探すかを動かす", () => {
  for (const [hours, want] of [["", false], ["1", true]] as [string, boolean][]) withDir((s) => {
    const t = new Date(Date.now() - 2 * 3600e3 + 9 * 3600e3).toISOString().slice(0, 19) + "+0900";   // two hours ago / 2 時間前
    const row = (hook: string, rule: string) => JSON.stringify({ at: t, hook, decision: "pass", rule, session: "smoke", agent_type: "maynae:peer" }) + "\n";
    writeFileSync(join(s, "guard.jsonl"), row("body-guard", "tool_ok") + row("x", "pad").repeat(5));   // reading stops after a run of old rows / 古い行が続いた所で読むのをやめる
    const env: Record<string, string> = hours ? { MAYNAE_PEER_TAIL_HOURS: hours } : {};
    run("PostToolUse", s, { cwd: s, tool_name: "Agent", tool_input: { subagent_type: "maynae:peer", ...TASK_F }, tool_response: { content: [{ type: "text", text: "観測回数 3回" }] } }, { env });
    assert.equal(decisionLog(s, "peer-guard").some((r) => r.rule === "report_unbacked"), want, `hours=${hours}`);
    assert.equal(isBlock(run("Stop", s, { cwd: s, last_assistant_message: "直しました。" }, { env })[1]), want, `hours=${hours}`);
  });
});

test("(f20) MAYNAE_PUSH_LOOKBACK moves how many merges are looked at for the branch being pushed / MAYNAE_PUSH_LOOKBACK は、push する枝を探すマージの数を動かす", () => withDir((s) => {
  const git = (...a: string[]) => {
    const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...a], { cwd: s, encoding: "utf8" });
    assert.equal(r.status, 0, `git ${a.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  git("init", "-q", "-b", "t-old");
  git("commit", "-q", "--allow-empty", "-m", "base");
  const base = git("rev-parse", "HEAD"), tree = git("rev-parse", "HEAD^{tree}");
  const side = git("commit-tree", tree, "-p", base, "-m", "side");
  const old = git("commit-tree", tree, "-p", base, "-p", side, "-m", "Merge pull request #1 from o/t-old");
  const later = git("commit-tree", tree, "-p", old, "-p", side, "-m", "Merge pull request #2 from o/t-later");
  git("update-ref", "refs/remotes/origin/main", later);
  git("update-ref", "refs/remotes/origin/t-old", base);
  //   branch-guard also stops this push for its own reason, so push-guard's own row is read / branch-guard も別の理由で止めるので、push-guard の行を読む
  const rule = (env: Record<string, string> = {}) => {
    run("PreToolUse", s, { cwd: s, tool_name: "Bash", tool_input: { command: "git push origin t-old" } }, { env });
    return decisionLog(s, "push-guard").map((r) => r.rule).filter((r) => r === "merged_branch" || r === "not_merged").at(-1);
  };
  assert.equal(rule(), "merged_branch", "the older of the two merges is seen / 2 つのうち古い方も見る");
  assert.equal(rule({ MAYNAE_PUSH_LOOKBACK: "1" }), "not_merged", "only the newest merge is seen / 新しい方の 1 つだけを見る");
}));

test("(f21) with CLAUDE_CONFIG_DIR set, transcript-guard also guards its projects/ / CLAUDE_CONFIG_DIR を置くと、transcript-guard はその projects/ も守る", () => withDir((s) => {
  const write = (dir: string, env: Record<string, string> = {}) =>
    isDeny(run("PreToolUse", s, { cwd: s, tool_name: "Write", tool_input: { file_path: join(dir, "projects", "p", "a.jsonl"), content: "{}" } }, { env })[1]);
  const conf = join(s, "conf");
  assert.ok(!write(conf));
  assert.ok(write(conf, { CLAUDE_CONFIG_DIR: conf }));
  assert.ok(write(join(homedir(), ".claude"), { CLAUDE_CONFIG_DIR: conf }), "the folder under the home is still guarded / 家の下の置き場も守り続ける");
}));

test("(f22) LC_MESSAGES sets the language of a gate's message after LC_ALL and before LANG / LC_MESSAGES は LC_ALL の次、LANG の前に、門の文の言語を決める", () => withDir((s) => {
  const ja = (LC_ALL: string, LC_MESSAGES: string, LANG: string) => {
    const out = run("PreToolUse", s, RC_LOST, { lang: "", env: { LC_ALL, LC_MESSAGES, LANG } })[1];
    assert.ok(isDeny(out), out);
    return /[ぁ-ん]/u.test(String(hso(out)?.permissionDecisionReason));
  };
  assert.deepEqual([ja("", "ja_JP.UTF-8", "en_US.UTF-8"), ja("", "en_US.UTF-8", "ja_JP.UTF-8"), ja("en_US.UTF-8", "ja_JP.UTF-8", "ja_JP.UTF-8")], [true, false, false]);
}));

test("(f23) an input that is not JSON is read as an empty PreToolUse: nothing is stopped and nothing crashes / JSON でない入力は空の PreToolUse と読み、止めず、落ちない", () => withDir((s) => {
  const env = cleanEnv({ MAYNAE_STATE_DIR: s, MAYNAE_LANG: "ja" });
  for (const input of ["{not json", "[]", ""]) {
    const r = spawnSync(process.execPath, [DISPATCH], { input, encoding: "utf8", env, timeout: 60_000 });
    assert.deepEqual([r.status, r.stdout], [0, ""], input);
  }
  const rows = readFileSync(join(s, "guard.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Row);
  assert.deepEqual(rows.filter((r) => ["crash", "deny"].includes(String(r.decision))), []);
  //   A gate called on its own reads it the same way / 門を直に呼んでも同じに読む
  const r = spawnSync(process.execPath, [join(HOOKS, "rc-guard.mts")], { input: "{not json", encoding: "utf8", env, timeout: 60_000 });
  assert.deepEqual([r.status, r.stdout], [0, ""]);
}));

test("(f24) compact-note lists the letters touched under HANDOFF_DIR as well as under ~/handoff / compact-note は、~/handoff に加えて HANDOFF_DIR の下の触れた便も載せる", () => withDir((s) => {
  const box = join(s, "box"), tp = join(s, "transcript.jsonl");
  const cat = (p: string) => JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id: "x", name: "Bash", input: { command: `cat ${p}` } }] } });
  writeFileSync(tp, [cat(`${box}/t-box.md`), cat("~/handoff/t-home.md")].join("\n") + "\n");
  const letters = (sid: string, env: Record<string, string>) => {
    run("PreCompact", s, { cwd: s, session_id: sid, transcript_path: tp, trigger: "auto" }, { env });
    const body = readFileSync(join(s, "compact", `${sid}.md`), "utf8");
    return ["t-box.md", "t-home.md"].filter((n) => body.includes(n));
  };
  assert.deepEqual(letters("T-one", { HANDOFF_DIR: box }), ["t-box.md", "t-home.md"]);
  assert.deepEqual(letters("T-two", { HANDOFF_DIR: "" }), ["t-home.md"]);
}));

test("(f25) node's compile cache goes beside the decision log, or to NODE_COMPILE_CACHE / node の翻訳の控えは判定の記録と同じ folder に置く。NODE_COMPILE_CACHE が在ればそこに置く", () => withDir((s) => {
  const log = join(s, "logs"), own = join(s, "own"), beside = join(log, "node-compile-cache");
  mkdirSync(log);
  const go = (NODE_COMPILE_CACHE: string) => run("PreToolUse", s, LS, { env: { MAYNAE_GUARD_LOG: join(log, "g.jsonl"), NODE_COMPILE_CACHE } });
  go(own);
  assert.ok(readdirSync(own).length > 0 && !existsSync(beside));
  go("");
  assert.ok(readdirSync(beside).length > 0 && !existsSync(join(s, "node-compile-cache")));
}));

test("(f26) when ps cannot be run, peer-guard does not judge the heavy runtimes and says so / ps を起こせなければ、peer-guard は重い実行系を判じず、判じなかったことを記録に残す", () => withDir((s) => {
  const env = { PATH: join(s, "no-bin"), MAYNAE_VM_FAKE: "colima" };
  run("SessionStart", s, { cwd: s, source: "startup" }, { env: { MAYNAE_VM_FAKE: "" } });
  const [rc, out] = run("Stop", s, { cwd: s, last_assistant_message: "直しました。" }, { env });
  assert.ok(rc === 0 && !isBlock(out), out);
  assert.ok(decisionLog(s, "peer-guard").some((r) => r.decision === "skip" && r.rule === "vm_undecidable"));
}));

test("(f27) push-guard reads ~name as written when /bin/sh does not know the name / push-guard は、/bin/sh が知らない ~名前 を書かれたまま読む", async () => {
  const { pyExpanduser } = await import("../dist/claude-code/hooks/push-guard.mts");
  assert.equal(pyExpanduser("~t-no-such-user/a"), "~t-no-such-user/a");
  assert.ok(pyExpanduser("~root/a").startsWith("/"), "a known name is opened / 知っている名は開く");
});

test("(f28) push-guard reads a repository written without a host as one on GH_HOST, or on github.com / push-guard は、ホストの無い repo の名を GH_HOST（無ければ github.com）の物と読む", async () => {
  const before = process.env.GH_HOST, at = "../dist/claude-code/hooks/push-guard.mts";
  const load = async (host: string) => { process.env.GH_HOST = host; return (await import(`${at}?host=${host}`)).splitRepo as (x: string) => string[]; };
  try {
    const own = await load("ghe.example.com"), none = await load("");
    assert.deepEqual([own("o/r"), none("o/r")], [["ghe.example.com", "o/r"], ["github.com", "o/r"]]);
    assert.deepEqual(own("https://github.com/o/r"), ["github.com", "o/r"], "a host that is written wins / 書いてあるホストが勝つ");
  } finally { if (before === undefined) delete process.env.GH_HOST; else process.env.GH_HOST = before; }
});

test("(f29) without MAYNAE_SEND_CONFIG the masking tool reads maynae/send.json under XDG_CONFIG_HOME / MAYNAE_SEND_CONFIG が無ければ、隠して写す道具は XDG_CONFIG_HOME の下の maynae/send.json を読む", () => withDir((s) => {
  const src = join(s, "in.jsonl"), conf = join(s, "conf", "maynae"), other = join(s, "other.json");
  mkdirSync(conf, { recursive: true });
  writeFileSync(src, "{}\n");
  writeFileSync(join(conf, "send.json"), JSON.stringify({ t_unknown: [] }));   // a key the tool does not know stops it / 知らない鍵は道具を止める
  writeFileSync(other, "{}");
  const rc = (env: Record<string, string>) => spawnSync(process.execPath, [MASK, src, join(s, "out.jsonl")], { encoding: "utf8", timeout: 60_000, env: cleanEnv({ MAYNAE_STATE_DIR: s, ...env }) }).status;
  assert.notEqual(rc({ XDG_CONFIG_HOME: join(s, "conf") }), 0);
  assert.equal(rc({ XDG_CONFIG_HOME: join(s, "none") }), 0);
  mkdirSync(join(s, ".config", "maynae"), { recursive: true });
  writeFileSync(join(s, ".config", "maynae", "send.json"), JSON.stringify({ t_unknown: [] }));
  assert.notEqual(rc({ XDG_CONFIG_HOME: "", HOME: s }), 0, "~/.config when XDG_CONFIG_HOME is not set / XDG_CONFIG_HOME が無ければ ~/.config");
  assert.equal(rc({ XDG_CONFIG_HOME: join(s, "conf"), MAYNAE_SEND_CONFIG: other }), 0, "MAYNAE_SEND_CONFIG comes first / MAYNAE_SEND_CONFIG が先");
}));

test("(f30) peer-guard reads the guarded bodies from agents/ of CLAUDE_PLUGIN_ROOT, or from the folder above hooks/ / peer-guard は守る体の名を CLAUDE_PLUGIN_ROOT の agents/ から読む。無ければ hooks/ の上の folder から読む", () => withDir((s) => {
  putAgent(join(s, "root", "agents"), "t-body");
  const go = (who: string, CLAUDE_PLUGIN_ROOT: string) => isDeny(agent(s, who, { name: "x" }, { HOME: s, CLAUDE_PLUGIN_ROOT }));
  assert.deepEqual([go("t-body", join(s, "root")), go("peer", join(s, "root"))], [true, false]);
  assert.deepEqual([go("t-body", ""), go("peer", "")], [false, true]);
}));

test('(c) cut output, then "0件です" blocks / 切った後の「0件です」は止める', () => withDir((s) => {
  assert.equal(bash(s, "grep -r foo . | head -5", "a\nb\nc\nd\ne\n")[0], 0);
  const [rc, out] = stop(s, "確かめました。0件です");
  assert.equal(rc, 0);
  assert.ok(isBlock(out), out);
}));

test("(d) cutting the output of a command that acts does not block / 何かをする命令の出力を切っても止めない", () => withDir((s) => {
  assert.equal(bash(s, "git push -q 2>&1 | tail -1", "done\n")[0], 0);
  const [rc, out] = stop(s, "確かめました。0件です");
  assert.equal(rc, 0);
  assert.ok(!isBlock(out), out);
}));

test("(e) 「見込み」 passes only with an unfinished note in the same sentence / 「見込み」は終わっていないことと同じ文でだけ通す", () => {
  const cases: [string, boolean][] = [
    ["全部で 5 件の見込みです", true],
    ["まだ途中で、全部で 5 件の見込みです", false],
    ["まだ途中です。全部で 5 件の見込みです", true],
    ["100 件中 40 件まで見て、全部で 5 件の見込みです", false],
    ["出力を最後まで見て、全部で 5 件の見込みです", true],
    ["40 件中 40 件まで見て、全部で 5 件の見込みです", true],
    ["途中の見込み違いを直し、呼ぶ所は全部消しました", true],
  ];
  for (const [msg, want] of cases) withDir((s) => {
    bash(s, "grep -rn x src/ | head -40", "a\n".repeat(40));
    const [rc, out] = stop(s, msg);
    assert.equal(rc, 0);
    assert.equal(isBlock(out), want, `${msg}: ${out}`);
  });
});

test("(f) the block asks for the whole answer again (ja, en); the rewrite's Stop is recorded as second_stop / 止める文はまるごと書き直しを頼む", () => {
  for (const [lng, word, msg] of [["ja", "まるごと書き直して", "確かめました。0件です"], ["en", "repeat the whole answer", "Checked. None found."]]) withDir((s) => {
    bash(s, "grep -r foo . | head -5", "a\nb\nc\nd\ne\n");
    const [, out] = run("Stop", s, { last_assistant_message: msg }, { lang: lng });
    assert.ok(isBlock(out) && out.includes(word), `${lng}: ${out}`);
    //   The ask is not doubled: the table's ask no longer carries the rewrite sentence / 書き直しの文は 1 回だけ
    assert.equal(out.split(word).length - 1, 1, out);
  });
  withDir((s) => {
    bash(s, "grep -r foo . | head -5", "a\nb\nc\nd\ne\n");
    const [rc, out] = run("Stop", s, { last_assistant_message: "確かめました。0件です", stop_hook_active: true });
    assert.ok(rc === 0 && !isBlock(out), out);
    const rows = decisionLog(s, "hearsay-guard");
    assert.equal(rows.at(-1)?.rule, "second_stop");
  });
});

test("(f2) on the interactive screen the block asks for one line only / 対話の画面では 1 行だけを頼む", () => withDir((s) => {
  bash(s, "grep -r foo . | head -5", "a\nb\nc\nd\ne\n");
  const [, out] = run("Stop", s, { last_assistant_message: "確かめました。0件です" }, { env: { CLAUDE_CODE_ENTRYPOINT: "cli" } });
  assert.ok(isBlock(out) && out.includes("範囲の 1 行だけ") && !out.includes("まるごと書き直して"), out);
}));

test("(h) a blocked Stop row keeps the message length / 止めた行にも文の長さを残す", () => withDir((s) => {
  const msg = "確かめました。0件です";
  bash(s, "grep -r foo . | head -5", "a\nb\nc\nd\ne\n");
  const [, out] = stop(s, msg);
  assert.ok(isBlock(out), out);
  const last = decisionLog(s, "hearsay-guard").at(-1);
  assert.equal(last?.decision, "deny");
  assert.equal(last?.msg_len, Array.from(msg).length);
}));

// ---- cut-note ----

function preBash(state: string, command: string, mode: string | null = "bypassPermissions"): string | null {
  const kw: Row = { tool_name: "Bash", tool_input: { command } };
  if (mode !== null) kw.permission_mode = mode;
  const [rc, out] = run("PreToolUse", state, kw);
  assert.equal(rc, 0);
  if (!out.trim()) return null;
  return ((hso(out)?.updatedInput as Row | undefined)?.command as string | undefined) ?? null;
}

test("(f) `grep -rn x . | head -5` is rewritten; it shows the first 5 lines and a count line, same rc / 書き換えた命令は先頭 5 行と添え書き", () => withDir((s) => withDir((w) => {
  writeFileSync(join(w, "a.txt"), "x\n".repeat(12));
  const cmd = "grep -rn x . | head -5";
  const neu = preBash(s, cmd);
  assert.ok(neu && neu !== cmd, String(neu));
  const env = { ...process.env, LC_ALL: "C" };
  const orig = spawnSync("bash", ["-c", cmd], { cwd: w, encoding: "utf8", env });
  const got = spawnSync("bash", ["-c", neu!], { cwd: w, encoding: "utf8", env });
  const lines = got.stdout.split("\n").filter((l, i, a) => i < a.length - 1 || l !== "");
  assert.equal(got.status, orig.status);
  assert.deepEqual(lines.slice(0, 5), orig.stdout.split("\n").filter(Boolean));
  assert.equal(lines.length, 6, got.stdout);
  assert.equal(lines[5], "[全体 12 行のうち 1〜5 行目を表示。6〜12 行目は見ていません]");
})));

test("(g) `false && echo a | head -1` is not rewritten / `&&` の左が在る命令は書き換えない", () => withDir((s) => {
  assert.equal(preBash(s, "false && echo a | head -1"), null);
}));

test("(h) the rewritten `yes | head -n 2` stops at the cap / 書き換えた `yes | head -n 2` は上限で止まる", () => withDir((s) => {
  const neu = preBash(s, "yes | head -n 2");
  assert.ok(neu && neu.includes("head -c 20000000"), String(neu));
  const got = spawnSync("bash", ["-c", neu!], { encoding: "utf8", timeout: 60_000 });
  const lines = got.stdout.split("\n").filter(Boolean);
  assert.equal(got.status, 0);
  assert.deepEqual(lines.slice(0, 2), ["y", "y"]);
  assert.equal(lines.length, 3, got.stdout);
  assert.ok(lines[2].includes("20MB"), lines[2]);
}));

test("(i) PostToolUse on `cd x && grep y | head -n 8` adds a note / 書き換えなかった切り方に注記を添える", () => withDir((s) => {
  const [rc, out] = bash(s, "cd x && grep y | head -n 8", "a\nb\n");
  assert.equal(rc, 0);
  assert.ok(context(out)?.includes("`head -n 8`"), out);
}));

test("(j) a Grep result that showed part of the matches gets a note / Grep の結果に探した範囲を添える", () => withDir((s) => {
  const [rc, out] = run("PostToolUse", s, { tool_name: "Grep", tool_input: { pattern: "x", path: "src" }, tool_response: { totalFiles: 9, numFiles: 3 } });
  assert.equal(rc, 0);
  assert.ok(context(out)?.includes("9 file のうち 3 file"), out);
}));

test("(g) outside bypassPermissions the command is not rewritten / 権限の確認を省く形でなければ書き換えない", () => {
  for (const mode of ["default", "acceptEdits", null]) withDir((s) => {
    assert.equal(preBash(s, "seq 1 57 | head -5", mode), null, String(mode));
    assert.equal(decisionLog(s, "cut-note").at(-1)?.rule, "not_bypass", String(mode));
  });
});

// ---- list-guard: the gate a person chooses / 人が選ぶ門 ----

const LIST = { watch: "【([^】]+)】", items: ["承認済み", "保留"] };

function preWrite(state: string, list: string | null, tool: string, input: Row): [number, string] {
  return run("PreToolUse", state, { tool_name: tool, tool_input: input, cwd: state }, { env: list ? { MAYNAE_LIST: list } : {} });
}

test("(L1) a negative control: an item on the list passes, the same write with an unlisted item stops / 一覧に在るものは通し、無いものは止める", () => withDir((s) => {
  const list = join(s, "list.json");
  writeFileSync(list, JSON.stringify(LIST));
  const doc = join(s, "doc.md");
  let [rc, out] = preWrite(s, list, "Write", { file_path: doc, content: "状態: 【承認済み】\n次: 【 保留 】\n" });
  assert.ok(rc === 0 && !isDeny(out), out);
  assert.equal(decisionLog(s, "list-guard").at(-1)?.rule, "clear");
  [rc, out] = preWrite(s, list, "Write", { file_path: doc, content: "状態: 【承認済み】\n次: 【却下】\n" });
  assert.ok(rc === 0 && isDeny(out) && out.includes("却下"), out);
  const last = decisionLog(s, "list-guard").at(-1)!;
  assert.equal(last.rule, "unlisted");
  //   The decision log keeps the count, not the thing / 判定の記録には数だけ
  assert.ok(last.n === 1 && !JSON.stringify(last).includes("却下"), JSON.stringify(last));
}));

test("(L2) an Edit that adds an unlisted item stops; one that keeps an existing unlisted item passes / 増やす Edit だけを止める", () => withDir((s) => {
  const list = join(s, "list.json");
  writeFileSync(list, JSON.stringify(LIST));
  const doc = join(s, "doc.md");
  writeFileSync(doc, "a: 【却下】\nb: 【保留】\n");
  let [, out] = preWrite(s, list, "Edit", { file_path: doc, old_string: "b: 【保留】", new_string: "b: 【承認済み】" });
  assert.ok(!isDeny(out), out);
  [, out] = preWrite(s, list, "Edit", { file_path: doc, old_string: "b: 【保留】", new_string: "b: 【差し戻し】" });
  assert.ok(isDeny(out) && out.includes("差し戻し"), out);
}));

test("(L3) a negative control: any write to the list itself stops, by every tool that writes / 一覧そのものへの書き込みは止める", () => withDir((s) => {
  const list = join(s, "list.json");
  writeFileSync(list, JSON.stringify(LIST));
  const writes: [string, Row][] = [
    ["Write", { file_path: list, content: JSON.stringify({ ...LIST, items: [...LIST.items, "却下"] }) }],
    ["Edit", { file_path: list, old_string: "保留", new_string: "却下" }],
    ["Bash", { command: `echo '{}' > ${list}` }],
    ["Bash", { command: `sed -i '' 's/保留/却下/' list.json` }],
  ];
  for (const [tool, input] of writes) {
    const [rc, out] = preWrite(s, list, tool, input);
    assert.ok(rc === 0 && isDeny(out) && out.includes("list.json"), `${tool}: ${out}`);
    assert.equal(decisionLog(s, "list-guard").at(-1)?.rule, "list_readonly");
  }
  //   Reading the list is not a write / 読むのは書き込みでない
  const [, out] = preWrite(s, list, "Bash", { command: `cat ${list}` });
  assert.ok(!isDeny(out), out);
  assert.equal(readFileSync(list, "utf8"), JSON.stringify(LIST));
}));

test("(L4) no list: idle; an unreadable list: told, not stopped / 一覧が無ければ寝る・読めなければ知らせて止めない", () => withDir((s) => {
  const doc = join(s, "doc.md");
  let [, out] = preWrite(s, null, "Write", { file_path: doc, content: "【却下】" });
  assert.ok(!isDeny(out), out);
  assert.equal(decisionLog(s, "list-guard").at(-1)?.rule, "no_list");
  const bad = join(s, "bad.json");
  writeFileSync(bad, "{not json");
  [, out] = preWrite(s, bad, "Write", { file_path: doc, content: "【却下】" });
  assert.ok(!isDeny(out) && (context(out) ?? "").includes("MAYNAE_LIST"), out);
  assert.equal(decisionLog(s, "list-guard").at(-1)?.rule, "list_unreadable");
}));

// ---- the send tool / 送る道具 ----

//   Made-up secrets of each shape that must never be sent / 送ってはいけない形の作り物
const SECRETS = ["taro.yamada@example.com", "090-1234-5678", join(homedir(), "projects", "x"),
  "sk-ant-api03-FAKEKEYFAKEKEY0000", "example-org/private#1234", "#4321", "山田太郎"];

function mask(state: string, rows: Row[], site?: unknown): { rc: number; said: string; out: string | null; salt: string } {
  const src = join(state, "in.jsonl"), dst = join(state, "out.jsonl"), sp = join(state, "site.json");
  writeFileSync(src, rows.map((r) => JSON.stringify(r) + "\n").join(""));
  if (site !== undefined) writeFileSync(sp, JSON.stringify(site));
  const r = spawnSync(process.execPath, [MASK, src, dst], { encoding: "utf8", timeout: 60_000, env: cleanEnv({ MAYNAE_STATE_DIR: state, MAYNAE_SEND_CONFIG: sp }) });
  const sf = join(state, "send-salt");
  return { rc: r.status ?? -1, said: r.stdout + r.stderr, out: existsSync(dst) ? readFileSync(dst, "utf8") : null, salt: existsSync(sf) ? readFileSync(sf, "utf8") : "" };
}

/** One row with the secret in every kind of field and in unlisted ones / 全ての種の欄と名簿に無い欄に入れる */
const secretRow = (sec: string): Row => ({
  at: "2026-10-18T08:00:00+0900", event: sec, hook: "hearsay-guard", decision: "deny", rule: sec, tool: "mcp__mail__" + sec,
  by: [sec, "cut-note.mts"], msg_len: sec, session: sec, cmd: sec, why: sec, line: sec, ["unlisted_" + sec.slice(0, 3)]: 1, [sec]: 1,
  brand_new_field: sec,
});

test("(i) no made-up secret and not the salt reaches the output or stdout / 作り物の秘密も塩も、出力にも表示にも出ない", () => withDir((s) => {
  let { rc, said, out, salt } = mask(s, SECRETS.map(secretRow));
  assert.ok(rc === 0 && out, said);
  assert.equal(out!.split("\n").filter(Boolean).length, SECRETS.length);
  for (const x of [...SECRETS, salt]) assert.ok(x && !out!.includes(x) && !said.includes(x), x);
  const row = JSON.parse(out!.split("\n")[0]) as Row;
  assert.equal(row.rule, "other");
  assert.equal(row.tool, "other");
  assert.deepEqual(row.by, ["other", "cut-note.mts"]);
  assert.ok(!("msg_len" in row) && !("cmd" in row) && row.at === "2026-10-18T08:00", JSON.stringify(row));
  //   A time field holding something else is dropped, not cut / 時刻の欄に別の値が入っていたら、切らずに落とす
  ({ rc, said, out, salt } = mask(s, SECRETS.map((x) => ({ at: x }))));
  assert.ok(rc === 0 && SECRETS.every((x) => !out!.includes(x)) && said.includes('"not_time"'), said);
}));

test("(j) the same id gets the same pseudonym; a new salt gives a new one / 同じ値は同じ仮名、塩が変われば別", () => {
  const rows = [{ session: "abc" }, { session: "abc" }, { session: "xyz" }];
  const p = withDir((s) => mask(s, rows).out!.split("\n").filter(Boolean).map((l) => (JSON.parse(l) as Row).session as string));
  assert.ok(p[0] === p[1] && p[1] !== p[2] && !p[0].includes("abc") && p[0].length === 16, p.join(","));
  const p2 = withDir((s) => (JSON.parse(mask(s, rows).out!.split("\n")[0]) as Row).session);
  assert.notEqual(p2, p[0]);
});

test("(k) site rules drop or hash; any other key stops and writes nothing / この機械の決まりは落とす・仮名にするだけ", () => {
  const row = { event: "Stop", tool: "Bash", rule: "ok", msg_len: 9 };
  withDir((s) => {
    const { rc, said, out } = mask(s, [row], { drop: ["tool"], hash: ["rule", "msg_len"] });
    const got = JSON.parse(out!) as Row;
    assert.ok(rc === 0 && !("tool" in got) && got.event === "Stop", said);
    assert.ok(got.rule !== "ok" && String(got.rule).length === 16 && got.msg_len !== 9, JSON.stringify(got));
  });
  for (const bad of [{ allow: ["cmd"] }, { drop: "tool" }, { keep: [] }]) withDir((s) => {
    const { rc, out, said } = mask(s, [row], bad);
    assert.ok(rc === 2 && out === null, `${JSON.stringify(bad)} ${rc} ${said}`);
  });
});

//   2026-12-15: the gate version (version, prev of gate_version) is public, so it goes raw in its two shapes; anything else is dropped
//   2026-12-15: 門の版は公開の情報なので、2 つの形だけ生のまま送る。ほかの値は欄ごと落とす
test("(o) a gate version goes as is in its two shapes; any other value is dropped and counted / 門の版は 2 つの形だけ生のまま、ほかは落として数える", () => withDir((s) => {
  const good = ["0123456789ab", "abc1234", "0123456789abcdef0123456789abcdef01234567", "v0.32.0", "v10.200.3000"];
  const bad = ["0123456789AB", "abc123", "0123456789abcdef0123456789abcdef012345678", "v0.32", "0.32.0", "v0.32.0\n", "v0.32.0-rc1",
    "V0.32.0", "abc1234 ", "v０.32.0", 123, true, ["abc1234"], ...SECRETS];
  const rows: Row[] = [...good.map((v) => ({ version: v, prev: null })), ...bad.map((v) => ({ version: v, prev: v }))];
  const { rc, said, out } = mask(s, rows);
  assert.ok(rc === 0 && out, said);
  const got = out!.split("\n").filter(Boolean).map((l) => JSON.parse(l) as Row);
  assert.deepEqual(got.slice(0, good.length), good.map((v) => ({ version: v, prev: null })));
  for (const r of got.slice(good.length)) assert.deepEqual(r, {}, JSON.stringify(r));
  assert.equal((JSON.parse(said) as { not_version: Row }).not_version.version, bad.length, said);
  for (const x of SECRETS) assert.ok(!out!.includes(x) && !said.includes(x), x);
  //   A site rule can still hash it (it only narrows) / この機械の決まりで仮名にもできる（減らす向き）
  const h = JSON.parse(mask(s, [{ version: "v0.32.0" }], { hash: ["version"] }).out!) as Row;
  assert.ok(typeof h.version === "string" && /^[0-9a-f]{16}$/u.test(h.version) && h.version !== "v0.32.0", JSON.stringify(h));
}));

test("(n) --day writes only that day's rows; a malformed day stops / 1 日分だけ書く。日の形が違えば止める", () => withDir((s) => {
  const rows = [{ at: "2026-10-17T23:59:00+0900", rule: "ok" }, { at: "2026-10-18T00:01:00+0900", rule: "ok" }, { rule: "ok" }];
  const src = join(s, "in.jsonl"), dst = join(s, "out.jsonl");
  writeFileSync(src, rows.map((r) => JSON.stringify(r) + "\n").join(""));
  const env = cleanEnv({ MAYNAE_STATE_DIR: s, MAYNAE_SEND_CONFIG: join(s, "none.json") });
  let r = spawnSync(process.execPath, [MASK, src, dst, "--day", "2026-10-18"], { encoding: "utf8", env });
  const out = readFileSync(dst, "utf8").split("\n").filter(Boolean);
  assert.ok(r.status === 0 && out.length === 1 && (JSON.parse(out[0]) as Row).at === "2026-10-18T00:01", r.stdout);
  assert.equal((JSON.parse(r.stdout) as Row).other_day, 2);
  r = spawnSync(process.execPath, [MASK, src, dst + "2", "--day", "18-10-2026"], { encoding: "utf8", env });
  assert.ok(r.status === 2 && !existsSync(dst + "2"), r.stderr);
}));

test("(l) fields.json lists every rule and decision the gates declare, and nothing else / 名簿の rule と decision が門の宣言と食い違わない", () => {
  const f = (JSON.parse(readFileSync(FIELDS, "utf8")) as { fields: Record<string, { values?: string[] }> }).fields;
  const rules = new Set<string>(), decisions = new Set<string>();
  for (const m of [dispatchMod, cutNoteMod, hearsayMod, listGuardMod, stallMod]) {
    for (const x of m.RULES) rules.add(x);
    for (const x of m.DECISIONS) decisions.add(x);
  }
  decisions.add("decision_undeclared");
  assert.deepEqual([...f.rule.values!].sort(), [...rules].sort());
  assert.deepEqual([...f.decision.values!].sort(), [...decisions].sort());
  assert.deepEqual([...f.hook.values!].sort(), ["cut-note", "dispatch", "hearsay-guard", "list-guard", "stall-watch"]);
});

test("(m) every field the gates wrote in this run is on the list / 門がこの試験で書いた欄は、全部名簿に載っている", () => withDir((s) => {
  const f = (JSON.parse(readFileSync(FIELDS, "utf8")) as { fields: Record<string, unknown> }).fields;
  bash(s, "grep -r foo . | head -5", "a\nb\nc\nd\ne\n");
  stop(s, "確かめました。0件です");
  preBash(s, "seq 1 57 | head -5", "default");
  const list = join(s, "list.json");
  writeFileSync(list, JSON.stringify(LIST));
  preWrite(s, list, "Write", { file_path: join(s, "d.md"), content: "【却下】" });
  preWrite(s, list, "Edit", { file_path: list, old_string: "a", new_string: "b" });
  preWrite(s, null, "Write", { file_path: join(s, "d.md"), content: "x" });
  //   Progress turns (2026-12-16, review): one decided by a product's judge mark, one by the words. Their rows carry judge_by and
  //   word_asked, and both reach the receiver / 進捗のターン（2026-12-16、査読）: 製品の判定の印で決まる回と、語で決まる回。行の judge_by と
  //   word_asked が、送った先まで届く
  const said = "進捗は？";
  run("UserPromptSubmit", s, { prompt: said, cwd: s });
  const jdir = join(s, "progress-judge");
  mkdirSync(jdir, { recursive: true });
  writeFileSync(join(jdir, gateLib.turnKey({ session_id: "smoke", transcript_path: join(s, "transcript.jsonl") })),
    JSON.stringify({ asked: true, by: "haiku", prompt: gateLib.promptKey(said) }));
  stop(s, "承知しました。");
  run("UserPromptSubmit", s, { prompt: "ありがとう", cwd: s });
  stop(s, "承知しました。");
  const rows = readFileSync(join(s, "guard.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Row);
  const keys = new Set<string>();
  for (const r of rows) for (const k of Object.keys(r)) keys.add(k);
  assert.ok(keys.size);
  assert.deepEqual([...keys].filter((k) => !(k in f)), []);
  const prog = rows.filter((r) => r.hook === "progress-guard" && r.decision !== "idle");
  assert.deepEqual(prog.map((r) => [r.judge_by, r.word_asked]), [["haiku", true], ["word", false]], JSON.stringify(prog));
  const { rc, out } = mask(s, prog);
  assert.ok(rc === 0 && out);
  assert.deepEqual(out!.split("\n").filter(Boolean).map((l) => { const r = JSON.parse(l) as Row; return [r.judge_by, r.word_asked]; }),
    [["haiku", true], ["word", false]], out!);
}));

// ---- plain-lint ----

function plain(body: string, flags: string[] = [], lng = "ja"): [number, string] {
  return withDir((d) => {
    const p = join(d, "doc.md");
    writeFileSync(p, body);
    const r = spawnSync(process.execPath, [PLAIN, ...flags, p], { encoding: "utf8", timeout: 60_000, env: cleanEnv({ MAYNAE_LANG: lng }) });
    return [r.status ?? -1, r.stdout];
  });
}

test("plain-lint: each check hits / 点検がそれぞれ当たる", () => {
  const doc = ["設定は `app.feature.flag` で変える。", "前回の版から直しました。", "どうしますか？", "", "", "", "",
    "道具を使うたびの確かめがある。", "試験が気づいた。", "判定の欄は効く。"].join("\n");
  const [rc, out] = plain(doc, ["--json"]);
  assert.equal(rc, 0);
  const got = (JSON.parse(out) as { line: number; rule: string }[]).map((x) => [x.line, x.rule]).sort((a, b) => Number(a[0]) - Number(b[0]));
  assert.deepEqual(got, [[1, "internal_id"], [2, "writer_history"], [3, "unanswerable"], [8, "nominalized_verb"], [9, "machine_notices"], [10, "kiku_verdict"]]);
});

test("plain-lint: negative controls / 当たらない形", () => {
  const doc = ["「気づく」を試験に使わない。", "`app.feature.flag`（役の設定）を使う。", "`docs.plan.md` と `x.y.mjs` を読む。", "`AB_CD_EF` を立てる。",
    "```", "前回の版", "```", "案 A と案 B があります。どうしますか？", "", "選択肢は 2 つです。", "", "どうしますか？"].join("\n");
  const [rc, out] = plain(doc, ["--json"]);
  assert.equal(rc, 0);
  assert.deepEqual(JSON.parse(out), []);
});

test("plain-lint: lines without Japanese are reported, not read as clean / 英語の行は当たらないと刷る", () => {
  let [rc, out] = plain("# Title\nThe gate noticed it.\n日本語の行。\n", [], "ja");
  assert.equal(rc, 0);
  assert.ok(out.includes("候補 0 件") && out.includes("読んだ 3 行のうち 2 行は日本語の無い文で"), out);
  [, out] = plain("日本語の行だけ。\n", [], "en");
  assert.ok(out.includes("0 candidates") && !out.includes("no Japanese"), out);
  //   A table rule, a line, a bare URL and 々 are not counted as prose without Japanese / 表の区切り・横線・URL だけ・々 は数えない
  [, out] = plain("| 列 | 列 |\n|---|---|\n---\nhttps://example.com/a\n々\n", [], "en");
  assert.ok(!out.includes("no Japanese"), out);
});

test("plain-lint: no argument exits 2 with usage / 引数なしは rc 2 と使い方", () => {
  const r = spawnSync(process.execPath, [PLAIN], { encoding: "utf8", timeout: 60_000, env: cleanEnv({ MAYNAE_LANG: "en" }) });
  assert.ok(r.status === 2 && r.stderr.includes("usage"), `${r.status} ${r.stderr}`);
});


// ---- a gate's plain text reaches the model (2026-12-04) / 門の素の文がモデルに届く ----
test("dispatch: plain text on PreToolUse/PostToolUse is wrapped as additionalContext; JSON and other events stay / 素の文は注記に包む", () => {
  const [w] = dispatchMod.wrapPlain(["**note** text"], "PreToolUse");
  assert.deepEqual(JSON.parse(w), { hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: "**note** text" } });
  assert.equal(JSON.parse(dispatchMod.wrapPlain(["x"], "PostToolUse")[0]).hookSpecificOutput.hookEventName, "PostToolUse");
  const j = JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: "a" } });
  assert.deepEqual(dispatchMod.wrapPlain([j], "PreToolUse"), [j]);
  assert.deepEqual(dispatchMod.wrapPlain(["x"], "UserPromptSubmit"), ["x"]);
  assert.deepEqual(dispatchMod.wrapPlain(["x"], "Stop"), ["x"]);
});

test("dispatch: pr-guard's 'no record, not stopped' reaches the model as a note through the entry (repo without a settings file) / 査読を求めない repo の知らせが注記で届く", () => {
  withDir((dir) => {
    const repo = join(dir, "repo"), state = join(dir, "state");
    mkdirSync(repo); mkdirSync(state);
    const g = (...a: string[]) => spawnSync("git", ["-C", repo, ...a], { encoding: "utf8", env: cleanEnv() });
    g("init", "-q", "-b", "work"); writeFileSync(join(repo, "a.txt"), "a\n"); g("add", "-A");
    g("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "a");
    const [rc, out] = run("PreToolUse", state, { tool_name: "Bash", cwd: repo, tool_input: { command: "gh pr create --title x --body y" } },
      { env: { CLAUDE_PROJECT_DIR: repo } });
    assert.equal(rc, 0);
    assert.ok(!isDeny(out), out.slice(0, 200));
    const c = context(out);
    assert.ok(c !== null && c.includes("止めていません"), `the note must be JSON additionalContext, not plain text / ${out.slice(0, 200)}`);
  });
});

//   **The verdict and its one renderer** (docs/design/harness-neutral.md, step 1). The expected strings are the ones the gates printed by
//   hand before the verdict existed, written out here, not built with the renderer
//   **判定の形と、その書き出し 1 つ**（設計の文書の段 1）。期待の文字列は、判定の形を入れる前に門が手で出していたものを書き写した（書き出しで作らない）
test("(v1) each verdict is rendered as the JSON Claude Code read before the verdict existed / 判定は、前と同じ Claude Code の JSON になる", () => {
  const r = gateLib.toClaudeCode;
  assert.equal(r({ deny: "x" }), '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"x"}}');
  assert.equal(r({ block: "y" }), '{"decision":"block","reason":"y"}');
  assert.equal(r({ note: { event: "SessionStart", text: "n" } }), '{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"n"}}');
  assert.equal(r({ tell: "t" }), '{"systemMessage":"t"}');
  assert.equal(r({ tell: "u", note: { event: "SessionStart", text: "m" } }),
    '{"systemMessage":"u","hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"m"}}');
  assert.equal(r({ rewrite: { event: "PreToolUse", input: { command: "ls" } } }), '{"hookSpecificOutput":{"hookEventName":"PreToolUse","updatedInput":{"command":"ls"}}}');
  assert.equal(r({ plain: "p" }), "p");
});

test("(v2) no gate writes to stdout except through emit; only the entry (dispatch) and emit itself do / 門は emit を通してだけ出す。直に書くのは受け口と emit だけ", () => {
  const files = [...readdirSync(HOOKS).filter((n) => n.endsWith(".mts")).map((n) => join(HOOKS, n)),
    ...readdirSync(join(HOOKS, "lib")).filter((n) => n.endsWith(".mts")).map((n) => join(HOOKS, "lib", n))];
  const hits: string[] = [];
  for (const p of files) {
    const n = readFileSync(p, "utf8").split(/process\.stdout\.write|console\.log\(/u).length - 1;
    if (n) hits.push(`${p.slice(HOOKS.length + 1)}:${n}`);
  }
  assert.deepEqual(hits.sort(), ["dispatch.mts:1", "lib/gate.mts:1"]);
});

test("(v3) the person's words are read only through humanWords: lastUserText is called inside lib/turn.mts and nowhere else among the hooks / 人の言葉は読み口を通してだけ読む", () => {
  const files = [...readdirSync(HOOKS).filter((n) => n.endsWith(".mts")).map((n) => join(HOOKS, n)),
    ...readdirSync(join(HOOKS, "lib")).filter((n) => n.endsWith(".mts")).map((n) => join(HOOKS, "lib", n))];
  const hits: string[] = [];
  for (const p of files) {
    const n = readFileSync(p, "utf8").split(/\blastUserText\(/u).length - 1;
    if (n) hits.push(`${p.slice(HOOKS.length + 1)}:${n}`);
  }
  //   two in turn.mts: its own declaration and the default reader / turn.mts の 2 つは、宣言と既定の読み方
  assert.deepEqual(hits.sort(), ["lib/turn.mts:2"]);
});

//   **The state is kept only through state()** (docs/design/harness-neutral.md, step 1, port 3). stateDir() is the default store's own
//   place, so outside lib/gate.mts it may appear only where a gate shows a path (compact-note), where a gate is for Claude Code only (peer-guard,
//   docs/design/harness-neutral.md section 4) and where the state is written by tools outside the gates and stays a file (pr-guard's review records and the owner's words that allowed a merge, push-guard's
//   local CI stamp). A new gate that builds a state path itself turns this red
//   **状態は state() を通してだけ持つ**（設計の文書の段 1、口 3）。stateDir() は既定の置き場の場所なので、lib/gate.mts の外で使えるのは、
//   道を見せる所（compact-note）、Claude Code だけの門（peer-guard、設計の文書の 4 節）、門の外の道具が書いて file のまま残す所（pr-guard の査読の記録と、合流を許したオーナーの言葉・
//   push-guard の手元 CI の印）だけ。状態の道を自分で組む新しい門はここで赤になる
test("(v4) the gates keep their state only through state(): stateDir( outside lib/gate.mts only where listed / 状態は state() を通してだけ持つ", () => {
  const files = [...readdirSync(HOOKS).filter((n) => n.endsWith(".mts")).map((n) => join(HOOKS, n)),
    ...readdirSync(join(HOOKS, "lib")).filter((n) => n.endsWith(".mts") && n !== "gate.mts").map((n) => join(HOOKS, "lib", n))];
  const hits: string[] = [];
  for (const p of files) {
    const n = readFileSync(p, "utf8").split(/\bstateDir\(/u).length - 1;
    if (n) hits.push(`${p.slice(HOOKS.length + 1)}:${n}`);
  }
  assert.deepEqual(hits.sort(), ["compact-note.mts:1", "peer-guard.mts:2", "pr-guard.mts:2", "push-guard.mts:1"]);
});

//   **The gates know only the tools in lib/gate.mts TOOLS** (docs/design/harness-neutral.md, step 1, port 4). Another harness translates
//   its tools into these names before it calls a gate, so a name outside the table would never be reached from there. Held here:
//   every name in registry.json's matchers, and every Claude Code tool name written in a gate. stall-watch and compact-note are left out:
//   the names they read are in Claude Code's transcript, which the record reader covers, not the payload
//   **門が分かる道具は lib/gate.mts の TOOLS だけ**（設計の文書の段 1、口 4）。ほかのハーネスは門を呼ぶ前に自分の道具をこの名前に言い換えるので、
//   表の外の名前はそこからは届かない。ここで縛るのは、registry.json の matcher の名前全部と、門に書かれた Claude Code の道具の名前全部。
//   stall-watch と compact-note は外す: 読む名前は Claude Code の会話の記録の中のもので、payload でなく記録の読み口の側
test("(v5) the tool names in registry.json and in the gates are all in TOOLS / registry と門の道具の名前は、すべて TOOLS にある", async () => {
  const { TOOLS } = await import("../dist/claude-code/hooks/lib/gate.mts");
  const known = new Set(Object.keys(TOOLS));
  const reg = JSON.parse(readFileSync(join(HOOKS, "registry.json"), "utf8")) as Record<string, unknown>;
  const fromRegistry = new Set<string>();
  for (const list of Object.values(reg)) {
    if (!Array.isArray(list)) continue;
    for (const g of list as Array<{ matcher?: string }>) {
      for (const n of String(g.matcher ?? "").split("|")) if (n && n !== "*") fromRegistry.add(n);
    }
  }
  //   Claude Code's tool names as of 2026-12 (a name added later and written in a gate is caught when it is added here) /
  //   2026-12 時点の Claude Code の道具の名前（後で増えた名前は、ここに足したときに捕まる）
  const CC = ["Agent", "Task", "Bash", "BashOutput", "KillShell", "Read", "Write", "Edit", "MultiEdit", "NotebookEdit", "Grep", "Glob",
    "WebFetch", "WebSearch", "Skill", "SendMessage", "TodoWrite", "TaskStop", "TaskOutput", "CronCreate", "CronDelete", "Monitor",
    "ExitPlanMode", "EnterPlanMode", "AskUserQuestion", "ToolSearch"];
  const fromGates = new Set<string>();
  //   lib/span-transcript.mts is the span gates' record reader (like stall-watch) / lib/span-transcript.mts は区間の門の記録の読み口（stall-watch と同じ）
  const files = [...readdirSync(HOOKS).filter((n) => n.endsWith(".mts") && n !== "stall-watch.mts" && n !== "compact-note.mts").map((n) => join(HOOKS, n)),
    ...readdirSync(join(HOOKS, "lib")).filter((n) => n.endsWith(".mts") && n !== "gate.mts" && n !== "span-transcript.mts").map((n) => join(HOOKS, "lib", n))];
  for (const p of files) {
    const src = readFileSync(p, "utf8");
    for (const n of CC) if (src.includes(`"${n}"`)) fromGates.add(n);
  }
  const outside = [...fromRegistry, ...fromGates].filter((n) => !known.has(n));
  assert.deepEqual([...new Set(outside)].sort(), [], "a tool name outside TOOLS / TOOLS の外の道具の名前");
  assert.ok(fromRegistry.size >= 8 && fromGates.size >= 8, `too few names found: registry ${fromRegistry.size}, gates ${fromGates.size} / 見つけた名前が少なすぎる`);
});
