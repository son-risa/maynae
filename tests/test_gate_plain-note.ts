// plain-note's checks. The gate is called in the same process (its main, awaited, with stdout caught), not started as a child per
// payload. One check starts it from outside, for the stdin / stdout mouth, and reads the note's wording. Two more start it from outside
// because what they look at lies outside main: a broken payload (read by run) and a tree with no core.
// plain-note の検査。門は入力ごとに子の process で起こさず、同じ process の中で呼ぶ（main を await で呼び、標準出力を拾う）。標準入力・標準出力の口のために
// 1 件を外から起こし、注記の文面まで見る。ほかに 2 件、見る所が main の外にあるので外から起こす: 壊れた入力（run が読む）と、芯の無い木。
//   Why the gate exists: texts for people are mostly written in the chat and copied out (a handwritten letter, a phone message, Word).
//   Starting only from writing a file misses the commonest way. **Record only, first; it never stops** (2026-10-20, the owner's decision)
//   門がある理由: 人に渡す文はたいてい会話の中で書かれて写される（手書きの手紙・スマホのメッセージ・Word）。file を書く所だけを起点にしない。
//   **まず記録だけで、決して止めない**（2026-10-20、オーナーの決め）
//
//   **The core is a stand-in here.** The judging lives in a core (plain-check.ts: which words and forms are hit) that this plugin does not
//   ship; the product that runs the gate names it (by default three folders up from hooks/, or MAYNAE_PLAIN_CORE). These checks put a
//   small stand-in core with fixed answers and look at the gate's own work: what it asks, what it keeps in the decision log and in
//   findings.jsonl, that it never stops, and that it does nothing without a core. Which words the real core hits is that core's test
//   **芯はここでは代わりの物。** 判定（どの語・形に当てるか）は芯（plain-check.ts）にあり、この plugin は芯を配らない。門を走らせる製品が芯を指す
//   （既定は hooks/ から 3 つ上、または MAYNAE_PLAIN_CORE）。ここでは答えの決まった小さな代わりの芯を置き、門そのものの仕事を見る: 何を促すか・
//   判定の記録と findings.jsonl に何を残すか・決して止めないこと・芯が無ければ何もしないこと。本物の芯がどの語に当たるかは、その芯の試験が見る
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

//   Start from a clean environment: no knob of the session that runs the tests leaks in / 試験を走らせる側の摘みを持ち込まない
for (const k of Object.keys(process.env)) if (/^(MAYNAE_|CLAUDE_)/.test(k) || k === "NODE_TEST_CONTEXT") delete process.env[k];
const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
const HOOKS = join(PLUGIN, "hooks");
const GATE = join(HOOKS, "plain-note.mts");

//   A folder of our own for the state, the decision log and HOME. The gate reads MAYNAE_STATE_DIR and MAYNAE_GUARD_LOG on each call
//   (stateDir() and logPath() in lib/gate.mts), so each check below sets a fresh pair just before calling it
//   状態・判定の記録・HOME の、自分だけの置き場。門は MAYNAE_STATE_DIR と MAYNAE_GUARD_LOG を呼ぶたびに読む（lib/gate.mts の stateDir()・logPath()）ので、
//   下の検査は呼ぶ直前に新しい組を置く
const wk = mkdtempSync(join(tmpdir(), "pn-wk-"));
process.env.CLAUDE_PLUGIN_ROOT = PLUGIN;
process.env.XDG_STATE_HOME = wk;
process.env.MAYNAE_STATE_DIR = join(wk, "state");
process.env.MAYNAE_GUARD_LOG = join(wk, "g.jsonl");
process.env.MAYNAE_LANG = "ja";
process.env.HOME = join(wk, "home");
mkdirSync(process.env.HOME, { recursive: true });
after(() => { rmSync(wk, { recursive: true, force: true }); });

//   The stand-in core: a letter (手紙) asks for a text; ** in a reply is a markdown hit in a handwritten draft; a .md or .txt file is a
//   document; 第 3 版 in a document is writer_history and CI is undefined_abbrev /
//   代わりの芯: 「手紙」は文面の相談。返事の ** は手書きの文面の markdown の当たり。.md・.txt は文書。文書の「第 3 版」は writer_history、「CI」は undefined_abbrev
const CORE = join(wk, "core", "plain-check.ts");
mkdirSync(dirname(CORE), { recursive: true });
writeFileSync(CORE, [
  "export const loadTable = () => ({});",
  "export const asksForText = (p: string) => p.includes('手紙');",
  "export const checkReply = (r: string) => ({ drafts: 1, findings: r.includes('**') ? [{ rule: 'markdown', medium: 'handwritten', where: 'draft' }] : [] });",
  "export const isDocFile = (p: string) => /\\.(md|txt)$/.test(p);",
  "export const checkText = (b: string) => [...(b.includes('第 3 版') ? [{ rule: 'writer_history', medium: 'unknown' }] : []),",
  "  ...(b.includes('CI') ? [{ rule: 'undefined_abbrev', medium: 'unknown' }] : [])];",
  "",
].join("\n"));
process.env.MAYNAE_PLAIN_CORE = CORE;

type Main = (d: Record<string, unknown>) => Promise<void>;
const { main, corePath } = await import(pathToFileURL(GATE).href) as { main: Main; corePath: (env?: NodeJS.ProcessEnv) => string | null };

type Row = Record<string, unknown>;
const jsonl = (p: string): Row[] => existsSync(p) ? readFileSync(p, "utf-8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l)) : [];
type Run = { out: string; rules: unknown[]; found: Row[] };
let n = 0;

/** Run plain-note once in this process, in a fresh state folder. (what it printed, the decision log's rules, the rows of findings.jsonl).
 *  `env` overrides the state folder and the like for this call only. A throw fails the test (a throw is not a decision) /
 *  plain-note をこの process で 1 回、新しい状態の置き場で走らせる。（刷った文, 判定の記録の rule の並び, findings.jsonl の行）。
 *  `env` はこの呼び出しだけ状態の置き場などを差し替える。投げたら試験が落ちる（投げたのは判定ではない） */
async function pn(payload: Row, env: Record<string, string> = {}): Promise<Run> {
  const w = join(wk, `pn-${n++}`);
  mkdirSync(w, { recursive: true });
  const set: Record<string, string> = { MAYNAE_STATE_DIR: w, MAYNAE_GUARD_LOG: join(w, "g.jsonl"), ...env };
  const keep = Object.fromEntries(Object.keys(set).map((k) => [k, process.env[k]]));
  Object.assign(process.env, set);
  let out = "";
  const write = process.stdout.write;
  process.stdout.write = ((s: string | Uint8Array) => { out += String(s); return true; }) as typeof process.stdout.write;
  try {
    await main({ session_id: "T-plain", ...payload });
  } finally {
    process.stdout.write = write;
    for (const [k, v] of Object.entries(keep)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  return {
    out,
    rules: jsonl(join(w, "g.jsonl")).filter((x) => x.hook === "plain-note").map((x) => x.rule),
    found: jsonl(join(w, "plain-note", "findings.jsonl")),
  };
}

/** The additionalContext of what the gate printed, or "" / 刷った文の additionalContext。無ければ "" */
function ctx(out: string): string {
  try { return String(JSON.parse(out)?.hookSpecificOutput?.additionalContext ?? ""); } catch { return ""; }
}

/** Start the gate from outside with node, as Claude Code starts it / Claude Code と同じく node で外から起こす */
const spawnGate = (gate: string, input: string, env: Record<string, string>) =>
  spawnSync("node", [gate], { input, encoding: "utf-8", timeout: 60_000, env: { ...process.env, ...env } });

//   **The ask on UserPromptSubmit, through the mouth** (stdin in, stdout out). The wording of the note is read, and its head names the
//   product (MAYNAE_BRAND, maynae by default). A prompt the core does not read as asking for a text gets nothing
//   **相談の頭の注記は、口を通して**（標準入力から入れ、標準出力から出す）。注記の文面まで見る。頭は製品の名前（MAYNAE_BRAND、既定は maynae）。
//   芯が文面の相談と読まない発言には何も出さない
test("**plain-note: 利用者自身の発言が人に渡す文の相談なら、読み手と使い道を確かめ、文面を印の囲みに入れるよう促す**（相談でなければ促さない。頭の名前は MAYNAE_BRAND）", async () => {
  const w = join(wk, "mouth");
  mkdirSync(w, { recursive: true });
  const ask = JSON.stringify({ session_id: "T-plain", hook_event_name: "UserPromptSubmit", prompt: "母へのお礼の手紙の文面を考えてください" });
  const r = spawnGate(GATE, ask, { MAYNAE_STATE_DIR: w, MAYNAE_GUARD_LOG: join(w, "g.jsonl") });
  assert.equal(r.status, 0, r.stderr);
  const note = ctx(r.stdout);
  assert.ok(note.startsWith("maynae plain-note:") && note.includes("```文面:") && note.includes("1 回だけ聞く"), `相談=${JSON.stringify(note.slice(0, 80))}`);
  assert.deepEqual(jsonl(join(w, "g.jsonl")).filter((x) => x.hook === "plain-note").map((x) => x.rule), ["prompt_noted"]);
  const named = ctx(spawnGate(GATE, ask, { MAYNAE_STATE_DIR: w, MAYNAE_GUARD_LOG: join(w, "g.jsonl"), MAYNAE_BRAND: "acme" }).stdout);
  assert.ok(named.startsWith("acme plain-note:"), `名前=${JSON.stringify(named.slice(0, 40))}`);
  const plain = await pn({ hook_event_name: "UserPromptSubmit", prompt: "便に書いてから合流まで進めてください" });
  assert.ok(!plain.out.trim(), `ふつう: 刷った ${plain.out.slice(0, 80)}`);
  assert.deepEqual(plain.rules, ["prompt_plain"]);
});

//   **The decision log keeps none of the message's or the reply's text** (rule ids, uses, starting point and time only. Review, 2026-10-20).
//   The two calls share one decision log, as one session would
//   **判定の記録に発言の文を残さない**（規則 id・使い道・起点・時刻だけ。査読、2026-10-20）。2 回の呼び出しは、1 つの会話と同じく判定の記録を共有する
test("**plain-note: 判定の記録には規則 id・使い道・起点・時刻だけを残し、発言や返事の文は残さない**", async () => {
  const lw = join(wk, "decisions");
  mkdirSync(lw, { recursive: true });
  const env = { MAYNAE_STATE_DIR: lw, MAYNAE_GUARD_LOG: join(lw, "g.jsonl") };
  await pn({ hook_event_name: "UserPromptSubmit", prompt: "叔母の佐和子さんへのお礼の手紙の文面を考えてください" }, env);
  await pn({ hook_event_name: "Stop", last_assistant_message: "```文面:手書き\n**佐和子さんへ**\n```" }, env);
  const led = existsSync(join(lw, "g.jsonl")) ? readFileSync(join(lw, "g.jsonl"), "utf-8") : "";
  const rows = jsonl(join(lw, "g.jsonl"));
  assert.ok(rows.length === 2 && !led.includes("佐和子") && !led.includes("お礼"), `判定の記録=${JSON.stringify(led.slice(0, 300))}`);
  assert.deepEqual(rows[1].rules, ["markdown"], `判定の記録=${JSON.stringify(led.slice(0, 300))}`);
  assert.deepEqual(rows[1].media, ["handwritten"], `判定の記録=${JSON.stringify(led.slice(0, 300))}`);
});

test("**plain-note: 返事の後に芯で確かめ、当たりを findings.jsonl に記録する**（止めない。当たりが無ければ記録しない）", async () => {
  const reply = await pn({ hook_event_name: "Stop", last_assistant_message: "CI は通りました。\n```文面:手書き\n**お元気ですか**\n```" });
  const clean = await pn({ hook_event_name: "Stop", last_assistant_message: "CI は通りました。\n```文面:手書き\nお元気ですか\n```" });
  const row = reply.found[0] ?? {};
  assert.ok(!reply.out.trim(), `当たり: 刷った ${reply.out.slice(0, 80)}`);
  assert.deepEqual(reply.rules, ["reply_found"]);
  assert.ok(reply.found.length === 1 && row.kind === "reply" && row.n === 1 && row.drafts === 1 && row.session === "T-plain", JSON.stringify(row));
  assert.deepEqual(((row.findings ?? []) as Row[]).map((f) => f.rule), ["markdown"]);
  assert.ok(!clean.out.trim());
  assert.deepEqual(clean.rules, ["reply_clean"]);
  assert.equal(clean.found.length, 0);
});

test("**plain-note: 人に渡す文書の file を書いた後に、書いた中身を確かめて記録する**（Write は中身、Edit は新しい文。文書でない file は見ない）", async () => {
  const doc = await pn({ hook_event_name: "PostToolUse", tool_name: "Write", tool_input: { file_path: "/x/handoff/note.md", content: "第 3 版から変えました。" } });
  const edit = await pn({ hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: { file_path: "/x/docs/a.md", old_string: "第 3 版", new_string: "CI が通った" } });
  const code = await pn({ hook_event_name: "PostToolUse", tool_name: "Write", tool_input: { file_path: "/x/hooks/a.py", content: "# 第 3 版" } });
  const fclean = await pn({ hook_event_name: "PostToolUse", tool_name: "Write", tool_input: { file_path: "/x/handoff/ok.md", content: "お知らせです。来週は休みます。" } });
  const first = (r: Run) => (((r.found[0] ?? {}).findings ?? [{}]) as Row[])[0]?.rule;
  assert.deepEqual(doc.rules, ["file_found"]);
  assert.equal(first(doc), "writer_history");
  assert.equal(doc.found[0]?.path, "/x/handoff/note.md");
  assert.deepEqual(edit.rules, ["file_found"]);
  assert.equal(first(edit), "undefined_abbrev");
  assert.deepEqual(code.rules, ["not_doc"]);
  assert.deepEqual(fclean.rules, ["file_clean"]);
  assert.equal(fclean.found.length, 0);
  assert.ok(![doc, edit, code, fclean].some((r) => r.out.trim()), "PostToolUse で何か刷った");
});

//   **Where the core is looked for**: by default ../../packages/core/src/plain-check.ts from the plugin folder (three folders up from
//   hooks/, the plugin run as a repo tree); MAYNAE_PLAIN_CORE names another one, relative to the plugin folder or absolute
//   **芯を探す所**: 既定は plugin の置き場から ../../packages/core/src/plain-check.ts（hooks/ から 3 つ上。plugin を repo の木のまま走らせるとき）。
//   MAYNAE_PLAIN_CORE で別の芯を指す（plugin の置き場からの道か、絶対の道）
test("plain-note: 芯は既定で hooks/ から 3 つ上の packages/core を探し、MAYNAE_PLAIN_CORE で差し替える（相対は plugin の置き場から）", () => {
  const def = resolve(PLUGIN, "..", "..", "packages", "core", "src", "plain-check.ts");
  assert.equal(corePath({}), existsSync(def) ? def : null);
  assert.equal(corePath({ MAYNAE_PLAIN_CORE: CORE }), CORE);
  assert.equal(corePath({ MAYNAE_PLAIN_CORE: relative(PLUGIN, CORE) }), CORE);
  assert.equal(corePath({ MAYNAE_PLAIN_CORE: join(wk, "nope.ts") }), null);
});

//   **Where there is no core** (an installed plugin without one) it prints nothing and writes no_core. The gate and lib/gate.mts are
//   copied into the hooks of a tree with no packages, and started from outside with no MAYNAE_PLAIN_CORE
//   **芯が無い置き場**（芯の無い入れた plugin）では何も出さず、判定の記録に no_core と書く。口と lib/gate.mts を packages の無い木の hooks に写し、
//   MAYNAE_PLAIN_CORE なしで外から起こす
test("**plain-note: 芯が無い置き場では何も出さず、判定の記録に芯が無かったことを残す**（入れた plugin で文書の相談をしても止めない）", () => {
  const nc = join(wk, "nocore");
  const h = join(nc, "plugins", "some-plugin", "hooks");
  mkdirSync(join(h, "lib"), { recursive: true });
  copyFileSync(GATE, join(h, "plain-note.mts"));
  copyFileSync(join(HOOKS, "lib", "gate.mts"), join(h, "lib", "gate.mts"));
  const r = spawnGate(join(h, "plain-note.mts"),
    JSON.stringify({ hook_event_name: "UserPromptSubmit", session_id: "T-plain", prompt: "母へのお礼の手紙の文面を考えてください" }),
    { MAYNAE_STATE_DIR: nc, MAYNAE_GUARD_LOG: join(nc, "g.jsonl"), MAYNAE_PLAIN_CORE: "" });
  const rules = jsonl(join(nc, "g.jsonl")).map((x) => x.rule);
  assert.ok(r.status === 0 && !r.stdout.trim(), `rc=${r.status} 出力=${JSON.stringify(r.stdout.slice(0, 80))} ${r.stderr.slice(0, 200)}`);
  assert.deepEqual(rules, ["no_core"]);
});

//   **It never stops**: re-entry, a broken payload, findings that cannot be written, an empty reply: neither block nor deny. The broken payload
//   is read by run(), outside main, so that one case is started from outside. "Cannot be written": a file is put where the state folder's
//   plain-note folder should be
//   **決して止めない**: 再入・入力が壊れている・当たりを書けない・返事が空の回も、block も deny も出さない。壊れた入力は main の外の run() が読むので、
//   その 1 件は外から起こす。「書けない」は、置き場の plain-note の道に file を置いて作る
test("**plain-note: 決して止めない**（再入・入力が壊れている・当たりを書けない・返事が空の回も、block も deny も出さない。落ちたら判定の記録に残す）", async () => {
  const blk = join(wk, "blk");
  mkdirSync(blk, { recursive: true });
  writeFileSync(join(blk, "plain-note"), "");
  const stops = (s: string) => s.includes("block") || s.includes("\"decision\"") || s.includes("deny");
  const reentry = await pn({ hook_event_name: "Stop", stop_hook_active: true, last_assistant_message: "**太字** と ★" });
  const unwritable = await pn({ hook_event_name: "Stop", last_assistant_message: "**太字** と ★" }, { MAYNAE_STATE_DIR: blk });
  const empty = await pn({ hook_event_name: "Stop", last_assistant_message: "" });
  const rw = join(wk, "raw");
  mkdirSync(rw, { recursive: true });
  const raw = spawnGate(GATE, "{not json", { MAYNAE_STATE_DIR: rw, MAYNAE_GUARD_LOG: join(rw, "g.jsonl") });
  const bad = Object.entries({ reentry: reentry.out, unwritable: unwritable.out, empty: empty.out, raw: raw.stdout })
    .filter(([, s]) => stops(s)).map(([k, s]) => `${k}: ${s.slice(0, 80)}`);
  assert.equal(raw.status, 0, raw.stderr);
  assert.deepEqual(bad, [], `止めた回: ${bad.join(" ／ ")}`);
  assert.deepEqual(reentry.rules, ["reply_found"]);
  assert.deepEqual(unwritable.rules, ["check_failed"]);
  assert.deepEqual(empty.rules, ["reply_empty"]);
});
