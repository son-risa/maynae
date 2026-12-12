// Each gate, given an input outside what it watches, lets it through and says so in the ledger (2026-12-13).
// These branches (mostly `skip`) were passed only by vicara's tests until maynae took over the reachability check (tests/test_reachability.ts).
// Each gate is started as its own process, so the ledger row's writer is the gate itself.
// どの門も、見張る範囲の外の入力を受けたら通し、台帳にそう書く（2026-12-13）。
// この枝（ほとんど skip）は、maynae が到達の検査（tests/test_reachability.ts）を引き取るまで、vicara の試験だけが通していた。
// 門はそれぞれ自分の process で起こすので、台帳の行の書き手は門そのもの。
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HOOKS = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code", "hooks");
const td = mkdtempSync(join(tmpdir(), "scope-"));
after(() => rmSync(td, { recursive: true, force: true }));

type Row = Record<string, unknown>;
let n = 0;
/** Run one gate on one input in a fresh state folder; its exit code, stdout, and the ledger rows it wrote
 *  1 つの門を 1 つの入力で、新しい状態の folder で走らせる。終了値・標準出力・書いた台帳の行を返す */
function run(gate: string, d: Row, env: Record<string, string> = {}): { status: number | null; out: string; rows: Row[] } {
  const state = join(td, `s${n++}`);
  const clean: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(clean)) if (k.startsWith("MAYNAE_") || k.startsWith("CLAUDE_") || k === "NODE_TEST_CONTEXT") delete clean[k];
  const r = spawnSync(process.execPath, [join(HOOKS, gate + ".mts")], {
    input: JSON.stringify({ session_id: "scope", transcript_path: join(state, "none.jsonl"), cwd: td, ...d }),
    encoding: "utf-8", env: { ...clean, MAYNAE_STATE_DIR: state, MAYNAE_LANG: "en", ...env }, timeout: 60_000,
  });
  const log = join(state, "guard.jsonl");
  const rows = existsSync(log) ? readFileSync(log, "utf-8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Row) : [];
  return { status: r.status, out: r.stdout, rows };
}
const said = (rows: Row[], hook: string) => rows.filter((r) => r.hook === hook).map((r) => `${r.decision}/${r.rule}`);

const bash = (command: string): Row => ({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } });
const read: Row = { hook_event_name: "PreToolUse", tool_name: "Read", tool_input: { file_path: "/x" } };
const post: Row = { hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: "ls" }, tool_response: { stdout: "" } };

//   [gate, input, the row it must write] ／ [門, 入力, 書くべき行]
const CASES: [string, Row, string][] = [
  ["branch-guard", post, "skip/not_applicable"],
  ["branch-guard", read, "skip/not_bash"],
  ["discard-guard", post, "skip/not_applicable"],
  ["discard-guard", read, "skip/not_bash"],
  ["pr-guard", post, "skip/not_applicable"],
  ["pr-guard", read, "skip/not_bash"],
  ["cut-note", read, "skip/not_applicable"],
  ["push-guard", read, "skip/not_applicable"],
  ["secret-guard", post, "skip/not_applicable"],
  ["progress-guard", bash("ls"), "skip/not_applicable"],
  ["stall-watch", bash("ls"), "skip/not_applicable"],
  ["intent-guard", { hook_event_name: "Stop", last_assistant_message: "" }, "skip/no_message"],
];

for (const [gate, d, want] of CASES) {
  test(`${gate}: an input outside what it watches passes, and the ledger says ${want}`, () => {
    const r = run(gate, d);
    assert.equal(r.status, 0, r.out);
    assert.ok(!/"deny"|"block"/.test(r.out), r.out);
    assert.ok(said(r.rows, gate).includes(want), JSON.stringify(said(r.rows, gate)));
  });
}

test("list-guard: an edit whose old text is not in the file is not applied, so it is not judged (skip/not_applied)", () => {
  const list = join(td, "list.json");
  writeFileSync(list, JSON.stringify({ watch: "【([^】]+)】", items: ["承認済み", "保留"] }));
  const doc = join(td, "doc.md");
  writeFileSync(doc, "a: 【保留】\n");
  const r = run("list-guard", { hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: doc, old_string: "not in the file", new_string: "【却下】" } }, { MAYNAE_LIST: list });
  assert.equal(r.status, 0, r.out);
  assert.ok(!/"deny"/.test(r.out), r.out);
  assert.deepEqual(said(r.rows, "list-guard"), ["skip/not_applied"]);
});

test("npm-age-guard: shortening npm's wait for new versions on the command line is stopped (deny/npm_age_bypass)", () => {
  const r = run("npm-age-guard", bash("npm install --min-release-age=0 left-pad"));
  assert.match(r.out, /"deny"/);
  assert.deepEqual(said(r.rows, "npm-age-guard"), ["deny/npm_age_bypass"]);
});
