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
import { productWords, repoWords, WordsUnreadable } from "../dist/claude-code/hooks/lib/repo-words.mts";

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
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
function run(state: string, repo: string, event: string, kw: Record<string, unknown>, extra: Record<string, string> = {}): [string, Record<string, unknown>[]] {
  const d = { hook_event_name: event, session_id: "words", transcript_path: join(state, "t.jsonl"), cwd: repo, ...kw };
  const log = join(state, "g.jsonl");
  const env = cleanEnv({ MAYNAE_STATE_DIR: state, MAYNAE_GUARD_LOG: log, MAYNAE_LANG: "ja", MAYNAE_HEARSAY_STOP: "1", MAYNAE_INTENT_STOP: "1", HOME: state, ...extra });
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
  assert.deepEqual(repoWords(repo(join(dir, "a"), JSON.stringify({ count_nouns: ["請求書"] })), "count_nouns"), ["請求書"]);
  assert.deepEqual(repoWords(repo(join(dir, "b"), null), "count_nouns"), []);
  assert.deepEqual(repoWords(repo(join(dir, "c"), JSON.stringify({})), "count_nouns"), []);
  //   A words file above the tree's root is not read / 木の根より上の語の file は読まない
  writeFileSync(join(dir, "gate-words.json"), JSON.stringify({ count_nouns: ["外"] }));
  assert.deepEqual(repoWords(repo(join(dir, "i"), null), "count_nouns"), []);
  for (const [k, body] of [["d", "{ not json"], ["e", "[]"], ["g", JSON.stringify({ count_nouns: "請求書" })],
    ["h", JSON.stringify({ count_nouns: [""] })]]) {
    assert.throws(() => repoWords(repo(join(dir, k), body), "count_nouns"), WordsUnreadable, k);
  }
}));

//   A tree's words file can be written by anyone who works there, so it cannot loosen a gate (2026-12-06 review: a file put at the root
//   added a control word, and the claim passed). The product's file still can (the MAYNAE_WORDS_FILE test below) /
//   木の語の file はそこで働く誰でも書けるので、門をゆるめられない（2026-12-06 の査読: 根に置いた file で対照の語を足し、主張が通った）。
//   製品の file はゆるめられる（下の MAYNAE_WORDS_FILE の試験）
test("intent-guard: a control word in a tree's words file does not count; a search for it is not a look at the denying side / 木の語の file の対照の語は数えない", () => withDir((dir) => {
  for (const [k, body, want] of [["with", JSON.stringify({ intent_control: ["ほげ器"] }), true], ["none", null, true]] as const) {
    const st = join(dir, `st-${k}`), cwd = repo(join(dir, k), body);
    run(st, cwd, "PostToolUse", { tool_name: "Grep", tool_input: { pattern: "ほげ器の出力" } });
    const [out, rows] = run(st, cwd, "Stop", { last_assistant_message: "これは設計どおりの動きです。" });
    assert.equal(isBlock(out), want, `${k}: ${out}`);
    assert.equal(lastRule(rows, "intent-guard"), want ? "unprobed" : "probed", k);
  }
}));

test("hearsay-guard: a tree's noun is not a denominator (it would let a claim through) but does make \"no <noun> is left\" a claim after a cut / 木の名詞は分母にしないが、切った後の「<名詞>は無い」は言い切りにする", () => withDir((dir) => {
  const cut = { tool_name: "Bash", tool_input: { command: "grep -rn x src/ | head -40" }, tool_response: { stdout: "a\n".repeat(40) } };
  for (const [k, body, msg, want] of [
    ["denom-with", JSON.stringify({ count_nouns: ["ほげ"] }), "12 本のほげがすべて通りました。", true],
    ["denom-none", null, "12 本のほげがすべて通りました。", true],
    ["none-with", JSON.stringify({ count_nouns: ["ほげ"] }), "ほかに直すほげはありません。", true],
    ["none-none", null, "ほかに直すほげはありません。", false],
  ] as const) {
    const st = join(dir, `st-${k}`), cwd = repo(join(dir, k), body);
    run(st, cwd, "PostToolUse", cut);
    const [out] = run(st, cwd, "Stop", { last_assistant_message: msg });
    assert.equal(isBlock(out), want, `${k}: ${out}`);
  }
}));

test("intent-guard and hearsay-guard: a words file that cannot be read stops the end of the turn, with its own rule / 読めない語の file はターンの終わりで止める", () => withDir((dir) => {
  const st = join(dir, "st"), cwd = repo(dir, "{ not json");
  const [out, rows] = run(st, cwd, "Stop", { last_assistant_message: "終わりました。" });
  assert.ok(isBlock(out), out);
  assert.ok(String(JSON.parse(out).reason).includes("gate-words.json"), out);
  assert.equal(lastRule(rows, "hearsay-guard"), "words_unreadable");
  //   intent-guard does not use a tree's words, so a broken tree file is not its reason to stop (2026-12-06 review) /
  //   intent-guard は木の語を使わないので、壊れた木の file では止めない（2026-12-06 の査読）
  assert.notEqual(lastRule(rows, "intent-guard"), "words_unreadable");
}));

//   2026-12-06 review, safety: a long noun in a tree's file, holding a real claim, made the one match skipped as a question swallow it /
//   2026-12-06 の査読（止め漏れ）: 本物の言い切りを中に含む長い名詞を木の file に書くと、問いとして読み飛ばした 1 つの当たりがそれを飲み込んだ
test("hearsay-guard: a long noun in a tree's words file does not swallow a real claim after a cut / 木の file の長い名詞が、切った後の本物の言い切りを飲み込まない", () => withDir((dir) => {
  const cut = { tool_name: "Bash", tool_input: { command: "grep -rn x src/ | head -40" }, tool_response: { stdout: "a\n".repeat(40) } };
  for (const [k, noun, msg] of [
    ["a", "ほかに漏れはありません。念のため見た他", "直しました。ほかに漏れはありません。念のため見た他はないか、次に調べます。"],
    ["b", "呼び出し元は見つかりませんでした。念のため見た他", "直しました。呼び出し元は見つかりませんでした。念のため見た他はないか、次に調べます。"],
  ] as const) {
    const st = join(dir, `st-${k}`), cwd = repo(join(dir, k), JSON.stringify({ count_nouns: [noun] }));
    run(st, cwd, "PostToolUse", cut);
    const [out] = run(st, cwd, "Stop", { last_assistant_message: msg });
    assert.ok(isBlock(out), `${k}: ${out}`);
  }
}));

test("MAYNAE_WORDS_FILE: a product's words reach a folder outside any repo; a relative path is read from the plugin root; set but missing stops / 製品の語は repo の外の folder にも届く", () => withDir((dir) => {
  const plug = join(dir, "plug"), out = join(dir, "outside", "work");
  mkdirSync(join(plug, "data"), { recursive: true });
  mkdirSync(out, { recursive: true });
  writeFileSync(join(plug, "data", "gate-words.json"), JSON.stringify({ count_nouns: ["ほげ"], intent_control: ["ほげ器"] }));
  const rel = { MAYNAE_WORDS_FILE: "data/gate-words.json", CLAUDE_PLUGIN_ROOT: plug };
  //   repo-words itself: both files' words together, once each / 2 つの file の語を合わせ、重ねない
  process.env.MAYNAE_WORDS_FILE = join(plug, "data", "gate-words.json");
  try {
    assert.deepEqual(repoWords(out, "count_nouns"), ["ほげ"]);
    assert.deepEqual(repoWords(repo(join(dir, "r"), JSON.stringify({ count_nouns: ["ほげ", "ふが"] })), "count_nouns"), ["ほげ", "ふが"]);
  } finally { delete process.env.MAYNAE_WORDS_FILE; }
  //   hearsay-guard outside any repo: with the product's file the noun is a denominator; without it, it is not /
  //   repo の外での hearsay-guard: 製品の file があれば名詞は分母、無ければ分母でない
  for (const [k, extra, want] of [["with", rel, false], ["none", {}, true]] as const) {
    const st = join(dir, `st-h-${k}`);
    run(st, out, "PostToolUse", { tool_name: "Bash", tool_input: { command: "grep -rn x src/ | head -40" }, tool_response: { stdout: "a\n".repeat(40) } }, extra);
    const [o] = run(st, out, "Stop", { last_assistant_message: "12 本のほげがすべて通りました。" }, extra);
    assert.equal(isBlock(o), want, `${k}: ${o}`);
  }
  //   intent-guard outside any repo / repo の外での intent-guard
  for (const [k, extra, want] of [["with", rel, false], ["none", {}, true]] as const) {
    const st = join(dir, `st-i-${k}`);
    run(st, out, "PostToolUse", { tool_name: "Grep", tool_input: { pattern: "ほげ器の出力" } }, extra);
    const [o] = run(st, out, "Stop", { last_assistant_message: "これは設計どおりの動きです。" }, extra);
    assert.equal(isBlock(o), want, `${k}: ${o}`);
  }
  //   Set but the file is not there, or relative with no plugin root: stops / 指したのに無い、相対なのに根が無い: 止める
  for (const [k, extra] of [["missing", { MAYNAE_WORDS_FILE: join(plug, "none.json") }], ["no-root", { MAYNAE_WORDS_FILE: "data/gate-words.json" }]] as const) {
    const st = join(dir, `st-x-${k}`);
    const [o, rows] = run(st, out, "Stop", { last_assistant_message: "終わりました。" }, extra);
    assert.ok(isBlock(o), `${k}: ${o}`);
    assert.equal(lastRule(rows, "hearsay-guard"), "words_unreadable", k);
    assert.ok(String(JSON.parse(o).reason).includes(k === "missing" ? "is not there" : "CLAUDE_PLUGIN_ROOT is not set"), `${k}: ${o}`);
  }
}));

test("MAYNAE_WORDS_FILE: set to an empty string, or a file without a list a gate asks for, stops; the product named the file itself / 空の文字列や、門が頼む一覧の無い file は止める", () => withDir((dir) => {
  const plug = join(dir, "plug"), out = join(dir, "outside", "work");
  mkdirSync(join(plug, "data"), { recursive: true });
  mkdirSync(out, { recursive: true });
  writeFileSync(join(plug, "data", "only-nouns.json"), JSON.stringify({ count_nouns: ["ほげ"] }));
  writeFileSync(join(plug, "data", "both.json"), JSON.stringify({ count_nouns: [], intent_control: [] }));
  process.env.MAYNAE_WORDS_FILE = join(plug, "data", "only-nouns.json");
  try {
    assert.deepEqual(productWords("count_nouns"), ["ほげ"]);
    assert.throws(() => productWords("intent_control"), WordsUnreadable);
    process.env.MAYNAE_WORDS_FILE = join(plug, "data", "both.json");
    assert.deepEqual(productWords("intent_control"), []);
    process.env.MAYNAE_WORDS_FILE = " ";
    assert.throws(() => productWords("count_nouns"), WordsUnreadable);
  } finally { delete process.env.MAYNAE_WORDS_FILE; }
  for (const [k, extra, hook] of [["empty", { MAYNAE_WORDS_FILE: "" }, "hearsay-guard"], ["empty", { MAYNAE_WORDS_FILE: "" }, "intent-guard"],
    ["no-list", { MAYNAE_WORDS_FILE: join(plug, "data", "only-nouns.json") }, "intent-guard"]] as const) {
    const st = join(dir, `st-${k}-${hook}`);
    const [o, rows] = run(st, out, "Stop", { last_assistant_message: "終わりました。" }, extra);
    assert.ok(isBlock(o), `${k}: ${o}`);
    assert.equal(lastRule(rows, hook), "words_unreadable", `${k} ${hook}`);
  }
}));
