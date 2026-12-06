// A repo's own words for the gates' word lists (lib/repo-words.mts, 2026-12-06). A product's field words left intent-guard's and
// hearsay-guard's lists; a repo adds them back in its words file gate-words.json. No file adds nothing; a file that cannot be read
// stops at the end of the turn, rather than judging with fewer words than the repo asked for.
// 門の語の一覧に repo が足す語（lib/repo-words.mts、2026-12-06）。製品ごとの分野の語を intent-guard と hearsay-guard の一覧から外し、
// repo は語の file gate-words.json で足し戻す。file が無ければ何も足さない。読めない file は、repo が頼んだより少ない語で判定せず、
// ターンの終わりで止める。
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { repoWords, WordsUnreadable } from "../hooks/lib/repo-words.mts";

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..");
const DISPATCH = join(PLUGIN, "hooks", "dispatch.mts");

function withDir<T>(fn: (dir: string) => T): T {
  const d = mkdtempSync(join(tmpdir(), "maynae-words-"));
  try { return fn(d); } finally { rmSync(d, { recursive: true, force: true }); }
}
function cleanEnv(extra: Record<string, string>): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith("MAYNAE_") || k.startsWith("CLAUDE_") || k === "NODE_TEST_CONTEXT") delete env[k];
  return { ...env, ...extra };
}
/** One event through the entry, in a repo folder `repo`; [stdout, the decision log's rows] / 受け口に行事を 1 つ流す */
function run(state: string, repo: string, event: string, kw: Record<string, unknown>): [string, Record<string, unknown>[]] {
  const d = { hook_event_name: event, session_id: "words", transcript_path: join(state, "t.jsonl"), cwd: repo, ...kw };
  const log = join(state, "g.jsonl");
  const env = cleanEnv({ MAYNAE_STATE_DIR: state, MAYNAE_GUARD_LOG: log, MAYNAE_LANG: "ja", MAYNAE_HEARSAY_STOP: "1", HOME: state });
  const r = spawnSync(process.execPath, [DISPATCH], { input: JSON.stringify(d), encoding: "utf8", env, cwd: repo, timeout: 60_000 });
  let rows: Record<string, unknown>[] = [];
  try { rows = readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { /* none yet */ }
  return [r.stdout, rows];
}
const isBlock = (out: string): boolean => { try { return JSON.parse(out).decision === "block"; } catch { return false; } };
const lastRule = (rows: Record<string, unknown>[], hook: string): unknown => rows.filter((r) => r.hook === hook).at(-1)?.rule;

/** A repo folder (its root marked by maynae.json) with a words file (`body` as written; null for none) and a sub folder to work in /
 *  語の file を置いた repo の folder（根の印は maynae.json） */
function repo(dir: string, body: string | null): string {
  const r = join(dir, "repo");
  mkdirSync(join(r, "sub"), { recursive: true });
  writeFileSync(join(r, "maynae.json"), "{}");
  if (body !== null) writeFileSync(join(r, "gate-words.json"), body);
  return join(r, "sub");
}

test("repo-words: the nearest words file's list, up to the root; none adds nothing; a broken file or list throws / 根までで最も近い語の file の一覧。無ければ何も足さない。壊れていれば投げる", () => withDir((dir) => {
  assert.deepEqual(repoWords(repo(join(dir, "a"), JSON.stringify({ count_nouns: ["約束"] })), "count_nouns"), ["約束"]);
  assert.deepEqual(repoWords(repo(join(dir, "b"), null), "count_nouns"), []);
  assert.deepEqual(repoWords(repo(join(dir, "c"), JSON.stringify({})), "count_nouns"), []);
  //   A words file above the tree's root is not read / 木の根より上の語の file は読まない
  writeFileSync(join(dir, "gate-words.json"), JSON.stringify({ count_nouns: ["外"] }));
  assert.deepEqual(repoWords(repo(join(dir, "i"), null), "count_nouns"), []);
  for (const [k, body] of [["d", "{ not json"], ["e", "[]"], ["g", JSON.stringify({ count_nouns: "約束" })],
    ["h", JSON.stringify({ count_nouns: [""] })]]) {
    assert.throws(() => repoWords(repo(join(dir, k), body), "count_nouns"), WordsUnreadable, k);
  }
}));

test("intent-guard: a search for a repo's own control word counts as looking at the denying side; without the word it does not / repo の語を探せば否定する側を見たと数える", () => withDir((dir) => {
  for (const [k, body, want] of [["with", JSON.stringify({ intent_control: ["ほげ器"] }), false], ["none", null, true]] as const) {
    const st = join(dir, `st-${k}`), cwd = repo(join(dir, k), body);
    run(st, cwd, "PostToolUse", { tool_name: "Grep", tool_input: { pattern: "ほげ器の出力" } });
    const [out, rows] = run(st, cwd, "Stop", { last_assistant_message: "これは設計どおりの動きです。" });
    assert.equal(isBlock(out), want, `${k}: ${out}`);
    assert.equal(lastRule(rows, "intent-guard"), want ? "unprobed" : "probed", k);
  }
}));

test("hearsay-guard: \"N 本の<repo の語>がすべて\" is a denominator after a cut only when the repo adds the noun / repo が名詞を足したときだけ分母と読む", () => withDir((dir) => {
  for (const [k, body, want] of [["with", JSON.stringify({ count_nouns: ["ほげ"] }), false], ["none", null, true]] as const) {
    const st = join(dir, `st-${k}`), cwd = repo(join(dir, k), body);
    run(st, cwd, "PostToolUse", { tool_name: "Bash", tool_input: { command: "grep -rn x src/ | head -40" }, tool_response: { stdout: "a\n".repeat(40) } });
    const [out] = run(st, cwd, "Stop", { last_assistant_message: "12 本のほげがすべて通りました。" });
    assert.equal(isBlock(out), want, `${k}: ${out}`);
  }
}));

test("intent-guard and hearsay-guard: a words file that cannot be read stops the end of the turn, with its own rule / 読めない語の file はターンの終わりで止める", () => withDir((dir) => {
  const st = join(dir, "st"), cwd = repo(dir, "{ not json");
  const [out, rows] = run(st, cwd, "Stop", { last_assistant_message: "終わりました。" });
  assert.ok(isBlock(out), out);
  assert.ok(String(JSON.parse(out).reason).includes("gate-words.json"), out);
  assert.equal(lastRule(rows, "hearsay-guard"), "words_unreadable");
  assert.equal(lastRule(rows, "intent-guard"), "words_unreadable");
}));
