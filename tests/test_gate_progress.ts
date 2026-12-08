// progress-guard's checks, moved from the contract test (P4: the contract test into TypeScript, 2026-10-29).
// progress-note writes the turn's mark at UserPromptSubmit; progress-guard reads it at Stop and looks at the last reply's first line and
// the table of minutes left. Both are called in the same process (their main, with stdout caught), not started as children per payload.
// One check still starts them from outside, for the stdin / stdout mouth.
// The names are the contract test's names unchanged; the contract test runs this file and counts it as "TS の試験 test_gate_progress.ts: …".
// progress-guard の検査。契約試験から移した（P4: 契約試験を TypeScript に、2026-10-29）。
// progress-note が UserPromptSubmit で書いたターンの印を読み、Stop で最後の返事の 1 行目と残り分数の表を見る。2 回目は止めない。
// 2 つとも入力ごとに子の process で起こさず、同じ process の中で呼ぶ（main を呼び、標準出力を拾う）。標準入力・標準出力の口のために、1 件だけ外から起こす。
// 名前は契約試験の名前のまま。契約試験はこの file を走らせ、「TS の試験 test_gate_progress.ts: …」として数える
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

//   Start from a clean environment: no knob of the session that runs the tests leaks in / 試験を走らせる側の摘みを持ち込まない
for (const k of Object.keys(process.env)) if (/^(MAYNAE_|CLAUDE_)/.test(k) || k === "NODE_TEST_CONTEXT") delete process.env[k];

const HOOKS = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code", "hooks");
const GATE = join(HOOKS, "progress-guard.mts"), NOTE = join(HOOKS, "progress-note.mts");

//   A folder of our own for the state and the decision log. The gates read them from the environment on each call, so set them first
//   状態と判定の記録の、自分だけの置き場。門は呼ぶたびに環境変数から読むので、先に置く
const wk = mkdtempSync(join(tmpdir(), "pg-wk-"));
const LOG = join(wk, "g.jsonl");
process.env.MAYNAE_STATE_DIR = join(wk, "st");
process.env.MAYNAE_GUARD_LOG = LOG;
process.env.MAYNAE_LANG = "ja";
after(() => { rmSync(wk, { recursive: true, force: true }); });

type Main = (d: Record<string, unknown>) => void;
const { main: guard } = await import(GATE) as { main: Main };
const { main: note } = await import(NOTE) as { main: Main };

/** Call a main in this process; what it printed, or what it threw / main をこの process で呼ぶ。刷った文か、投げたもの */
function call(main: Main, d: Record<string, unknown>): { out: string; threw: unknown } {
  let out = "", threw: unknown = null;
  const write = process.stdout.write;
  process.stdout.write = ((s: string | Uint8Array) => { out += String(s); return true; }) as typeof process.stdout.write;
  try { main(d); } catch (e) { threw = e; } finally { process.stdout.write = write; }
  return { out, threw };
}

/** The reason when it blocked, else "" / 止めたときの理由。止めていなければ空 */
function reason(out: string): string {
  try {
    const o = JSON.parse(out);
    return o.decision === "block" ? String(o.reason ?? "") : "";
  } catch { return ""; }
}

/** One turn: the user's prompt (with mark, progress-note writes the turn's mark), then one Stop with reply. (result, the decision log's last rule)
 *  利用者の発言 prompt のターンで（mark なら progress-note でターンの印を書いて）、返事 reply の Stop を 1 回。(結果, 判定の記録の最後の rule) */
function turn(prompt: string, reply: unknown, sid: string, extra: Record<string, unknown> = {}, mark = true): [{ out: string; threw: unknown }, string | null] {
  const base = { session_id: sid, transcript_path: join(wk, sid + ".jsonl"), cwd: wk };
  if (mark) call(note, { ...base, hook_event_name: "UserPromptSubmit", prompt });
  const r = call(guard, { ...base, hook_event_name: "Stop", last_assistant_message: reply, ...extra });
  const rows = existsSync(LOG)
    ? readFileSync(LOG, "utf-8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((x) => x.hook === "progress-guard")
    : [];
  return [r, rows.length ? rows[rows.length - 1].rule : null];
}

const GOOD = "進めています。いまは CI を待っています（あと約 10 分）。\n\n| 仕事 | 状態 | 残り | 根拠 |\n|---|---|---|---|\n| CI | 走行中 | 約 10 分 | 前回の実測 |";
const quiet = (r: { out: string; threw: unknown }) => r.threw === null && !r.out.trim();

test("**progress-guard: 進み具合を聞かれたターンの返事に、「進めています。いまは」で始まる 1 行目か残り分数の表が無ければ、見本 1 行と表の見出しを添えて 1 回止める**", () => {
  const bad = {
    "no-head": turn("進捗は？", "承知しました。\n\n| 仕事 | 状態 | 残り |\n|---|---|---|\n| CI | 走行中 | 約 10 分 |", "T-pg1"),
    "no-table": turn("後何分ですか？", "進めています。いまは CI を待っています（あと約 10 分）。", "T-pg2"),
    "no-minutes": turn("/loop 合流まで進めてください", "進めています。いまは CI を待っています。\n\n| 仕事 | 状態 |\n|---|---|\n| CI | 走行中 |", "T-pg3"),
  };
  const miss = Object.entries(bad).filter(([, [r, rule]]) =>
    !(reason(r.out).includes("進めています。いまは○○を待っています（あと約 N 分）。") && reason(r.out).includes("| 仕事 | 状態 | 残り | 根拠 |"))
    || rule !== "off_form").map(([k, [r, rule]]) => `${k}: ${r.out.slice(0, 120)} ${rule}`);
  assert.deepEqual(miss, [], `止めなかった・見本が無い`);
});

test("**progress-guard: 形どおりの返事・進み具合を聞いていないターン・同じターンの 2 回目では止めない**（2 回目は記録だけ。ターンの印が無い・確かめが落ちた回も止めない）", () => {
  const ok: Record<string, [ReturnType<typeof turn>, string]> = {
    "good": [turn("進捗は？", GOOD, "T-pg4"), "form_ok"],
    "not-asked": [turn("ありがとう", "承知しました。", "T-pg5"), "not_asked"],
    "second": [turn("進捗は？", "承知しました。", "T-pg6", { stop_hook_active: true }), "second_stop"],
    "no-mark": [turn("進捗は？", "承知しました。", "T-pg7", {}, false), "no_turn"],
    "not-str": [turn("進捗は？", 5, "T-pg8"), "check_failed"],
  };
  //   "Did not throw" stands for the old exit code 0: run() would turn a throw into a crash / 「投げない」が元の終了コード 0 の代わり（投げると run() が落ちた扱いにする）
  const bad = Object.entries(ok).filter(([, [[r, rule], want]]) => !quiet(r) || rule !== want)
    .map(([k, [[r, rule], want]]) => `${k}: ${String(r.threw)} ${r.out.slice(0, 100)} ${rule}≠${want}`);
  assert.deepEqual(bad, [], "止めた・判定の記録が違う");
});

//   A reply whose work is all done is not stopped (a done first line, or every "left" in the table is 0 min / done).
//   "約 20 分です。" alone is stopped (2026-10-20, from a review)
//   仕事が全部終わった返事は止めない（完了の 1 行目か、表の残りがどれも 0 分・済み）。「約 20 分です。」だけの返事は止める（2026-10-20、査読の指摘）
test("**progress-guard: 仕事が全部終わった返事（1 行目が完了の形か、表の残りがどれも 0 分・済み）は止めない**（「約 20 分です。」だけの返事は止める）", () => {
  const done: Record<string, ReturnType<typeof turn>> = {
    "done-head": turn("合流まで進めてください", "**柱 3 を合流しました**（PR #180 → 本線 cddbd37）。両機の写しも揃えました。", "T-pg9"),
    "done-table": turn("進捗は？", "今夜の分です。\n\n| 仕事 | 状態 | 残り |\n|---|---|---|\n| A | 合流済み | 0 分 |\n| D | 済み | 済み |", "T-pg10"),
    //   Letters as Python reads them (2026-10-28, light 1 of the review when it moved to TS): re.I reads ı as i, and strip also drops \x1c–\x1f
    //   Python の読み方に合わせた字（2026-10-28、TS に移したときの査読の軽 1）: re.I は ı を i と読み、strip は \x1c〜\x1f も外す
    "dotless-i": turn("進捗は？", "Fınished.", "T-pg14"),
    "py-space": turn("進捗は？", "今夜の分です。\n\n| 仕事 | 残り |\n|---|---|\n| A |\x1f0 分\x1f |", "T-pg15"),
  };
  const bad = Object.entries(done).filter(([, [r, rule]]) => r.out.trim() || rule !== "done_reply").map(([k, [r, rule]]) => `${k}: ${r.out.slice(0, 100)} ${rule}`);
  const [still, stillRule] = turn("後何分ですか？", "約 20 分です。", "T-pg11");
  assert.ok(bad.length === 0 && stillRule === "off_form" && reason(still.out), `止めた: ${bad} ／ 「約 20 分です。」=${stillRule}`);
});

//   The mark is cleared after the judgement: after a stop and after a pass alike, the next Stop with no new prompt has no mark and is not stopped
//   印は判定の後に消す: 止めた後も通した後も、新しい発言の無い次の Stop は印が無いので止めない
test("**progress-guard: Stop で判定した後はターンの印を消し、新しい発言の無い次の Stop を古い印で止めない**（止めた後も通した後も）", () => {
  const f1 = turn("進捗は？", "承知しました。", "T-pg12");
  const f2 = turn("", "承知しました。", "T-pg12", {}, false);
  const f3 = turn("進捗は？", GOOD, "T-pg13");
  const f4 = turn("", "承知しました。", "T-pg13", {}, false);
  assert.ok(f1[1] === "off_form" && reason(f1[0].out) && !f2[0].out.trim() && f2[1] === "no_turn"
    && f3[1] === "form_ok" && !f4[0].out.trim() && f4[1] === "no_turn",
    `止めた後=${f1[1]}→${f2[1]} ${f2[0].out.slice(0, 60)} ／ 通した後=${f3[1]}→${f4[1]} ${f4[0].out.slice(0, 60)}`);
});

//   **From outside, through the mouth** (stdin in, stdout out, started by node as Claude Code starts them)
//   **外から、口を通して**（標準入力から入れ、標準出力から出す。Claude Code と同じく node で起こす）
test("progress-guard: 外から起こしても（標準入力・標準出力の口）、形どおりでない返事を見本を添えて止める", () => {
  const base = { session_id: "T-pgo", transcript_path: join(wk, "T-pgo.jsonl"), cwd: wk };
  const run = (f: string, d: Record<string, unknown>) =>
    spawnSync("node", [f], { input: JSON.stringify(d), encoding: "utf-8", env: { ...process.env } });
  run(NOTE, { ...base, hook_event_name: "UserPromptSubmit", prompt: "進捗は？" });
  const r = run(GATE, { ...base, hook_event_name: "Stop", last_assistant_message: "承知しました。" });
  assert.equal(r.status, 0, r.stderr);
  //   The reason carries the sample line: a crash also blocks on Stop, so "block" alone would not tell the gate from the crash closing
  //   理由に見本の 1 行が入る: 落ちても Stop では block を出すので、block だけでは門の判定と落ちたときの閉じ方を見分けられない
  assert.ok(reason(r.stdout).includes("| 仕事 | 状態 | 残り | 根拠 |"), `stdout=${r.stdout.slice(0, 100)}`);
});

//   **Another harness's state store** (docs/design/harness-neutral.md, step 1, port 3): a harness whose instances share no files puts a
//   store of its own. The mark progress-note writes goes there, progress-guard reads it from there and stops, and removes it; no file is
//   written, neither the mark nor the decision log
//   **ほかのハーネスの状態の置き場**（設計の文書の段 1、口 3）: file を共有しない実体で動くハーネスは、自分の置き場を置く。progress-note が書く印は
//   そこへ行き、progress-guard はそこから読んで止め、消す。印も判定の記録も、file は 1 つも書かない
test("progress: **ハーネスが置いた状態の置き場で印を書いて読み、止めて消す。file は 1 つも書かない**", async () => {
  const lib = await import(join(HOOKS, "lib", "gate.mts")) as typeof import("../dist/claude-code/hooks/lib/gate.mts");
  const kept = new Map<string, string>();
  const rows: Record<string, unknown>[] = [];
  const at = (f: string, k: string) => f + "/" + k;
  const mem: import("../dist/claude-code/hooks/lib/gate.mts").StateStore = {
    read: (f, k) => kept.get(at(f, k)) ?? null,
    write: (f, k, t) => { kept.set(at(f, k), t); },
    remove: (f, k) => { kept.delete(at(f, k)); },
    update(f, k, fn) { const v = fn(this.read(f, k)); if (v === null) this.remove(f, k); else this.write(f, k, v); },
    append: (f, k, l) => { kept.set(at(f, k), (kept.get(at(f, k)) ?? "") + l + "\n"); },
    createOnce: (f, k, t) => { if (kept.has(at(f, k))) return false; kept.set(at(f, k), t); return true; },
    list: (f) => [...kept.keys()].filter((x) => x.startsWith(f + "/")).map((x) => x.slice(f.length + 1)).sort(),
    log: (r) => { rows.push(r); },
  };
  const sid = "T-pgmem";
  const base = { session_id: sid, transcript_path: join(wk, sid + ".jsonl"), cwd: wk };
  const logBefore = existsSync(LOG) ? readFileSync(LOG, "utf-8") : "";
  const old = lib.useState(mem);
  try {
    call(note, { ...base, hook_event_name: "UserPromptSubmit", prompt: "進捗は？" });
    assert.deepEqual([...kept.keys()].map((k) => k.split("/")[0]), ["progress-note"], "the mark is in the harness's store / 印はハーネスの置き場に");
    const r = call(guard, { ...base, hook_event_name: "Stop", last_assistant_message: "承知しました。" });
    assert.ok(reason(r.out), "progress-guard stops on the mark it read there / そこから読んだ印で止める");
    assert.equal(kept.size, 0, "and removes the mark there / 印をそこで消す");
    assert.ok(rows.some((x) => x.hook === "progress-guard" && x.decision === "deny"), "the decision goes to the harness's log / 判定はハーネスの記録へ");
  } finally { lib.useState(old); }
  const dir = join(wk, "st", "progress-note");
  assert.ok(!existsSync(dir) || !readdirSync(dir).some((n) => n.includes(sid)), "no mark file / 印の file は無い");
  assert.equal(existsSync(LOG) ? readFileSync(LOG, "utf-8") : "", logBefore, "no row in the decision log file / 判定の記録の file に行は無い");
});
