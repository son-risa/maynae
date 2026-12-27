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
import { spawn, spawnSync } from "node:child_process";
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

//   The three first lines (2026-12-16, the owner's choice) / 3 つの 1 行目（2026-12-16、オーナーの決め）
const SAMPLES = ["進めています。いまは○○を待っています（あと約 N 分）。", "止まっていました。理由は○○です。いま△△から再開しました。", "いま実施している作業はありません。"];
const TABLE = "\n\n| 仕事 | 状態 | 残り | 根拠 |\n|---|---|---|---|\n";

test("**progress-guard: 進み具合を聞かれたターンの返事が、3 つの状態（進めています・止まっていました・いま実施している作業はありません）のどれでも始まらないか、進行中か止まっていたのに残り分数の表が無いか、表に止まっていた仕事があるのに 1 行目が止まっていたと言わなければ、3 つの見本と表の見出しを添えて 1 回止める**", () => {
  const bad = {
    "no-head": turn("進捗は？", "承知しました。\n\n| 仕事 | 状態 | 残り |\n|---|---|---|\n| CI | 走行中 | 約 10 分 |", "T-pg1"),
    "no-table": turn("後何分ですか？", "進めています。いまは CI を待っています（あと約 10 分）。", "T-pg2"),
    "no-minutes": turn("/loop 合流まで進めてください", "進めています。いまは CI を待っています。\n\n| 仕事 | 状態 |\n|---|---|\n| CI | 走行中 |", "T-pg3"),
    "stopped-no-table": turn("進捗は？", "止まっていました。理由は CI の枠が埋まっていたことです。いま CI から再開しました。", "T-pg16"),
    //   Mixed: one stopped job makes the whole reply "had stopped" / 混ざった: 1 つでも止まっていたら返事全体が止まっていた
    "mixed-says-going": turn("進捗は？", "進めています。いまは CI を待っています（あと約 10 分）。" + TABLE + "| CI | 今 | 約 10 分 | 前回の実測 |\n| 査読 | 止まっていた | 約 15 分 | 返事が来ていない |", "T-pg17"),
    "mixed-says-none": turn("進捗は？", "いま実施している作業はありません。" + TABLE + "| 査読 | stopped | 約 15 分 | 返事が来ていない |", "T-pg18"),
    //   Until 2026-12-16 these passed as finished replies; the no-work first line replaces that / 2026-12-16 までは終わった返事として通した。作業なしの 1 行目に置き換えた
    //   The State column under an English "Status" header / 英語の見出し Status の状態の欄
    "mixed-status": turn("進捗は？", "In progress. Now waiting for CI (about 10 more minutes).\n\n| Work | Status | Remaining | Basis |\n|---|---|---|---|\n| CI | running | about 10 min | last run |\n| Review | stalled | about 15 min | no answer |", "T-pg25"),
    //   The no-work phrase goes on: it is not no work (review, 2026-12-16) / 作業なしの語に続きがある: 作業なしと読まない（査読、2026-12-16）
    "none-but-waiting": turn("進捗は？", "いま実施している作業はありませんが、CI を待っています。", "T-pg26"),
    "none-but-waiting-en": turn("進捗は？", "No work is in progress, but CI is running.", "T-pg27"),
    "done-only": turn("合流まで進めてください", "**柱 3 を合流しました**（PR #180 → 本線 cddbd37）。", "T-pg9"),
    "zero-table": turn("進捗は？", "今夜の分です。\n\n| 仕事 | 状態 | 残り |\n|---|---|---|\n| A | 合流済み | 0 分 |", "T-pg10"),
    "minutes-only": turn("後何分ですか？", "約 20 分です。", "T-pg11"),
  };
  const miss = Object.entries(bad).filter(([, [r, rule]]) =>
    !(SAMPLES.every((x) => reason(r.out).includes(x)) && reason(r.out).includes("| 仕事 | 状態 | 残り | 根拠 |"))
    || rule !== "off_form").map(([k, [r, rule]]) => `${k}: ${r.out.slice(0, 120)} ${rule}`);
  assert.deepEqual(miss, [], `止めなかった・見本が無い`);
  //   The mixed case names what is missing: the stopped first line / 混ざった場合は、欠けたものとして止まっていたと言う 1 行目を挙げる
  for (const k of ["mixed-says-going", "mixed-says-none", "mixed-status"] as const)
    assert.ok(reason(bad[k][0].out).includes("「止まっていました。」で始まる 1 行目（表に、止まっていた自分の仕事があります）"), `${k}: ${reason(bad[k][0].out).slice(0, 160)}`);
});

//   2026-12-27, the owner: one row that waits for a person, or another conversation's job, made the whole reply "had stopped" /
//   2026-12-27、オーナーの指摘: 人の返事を待つ 1 行や、ほかの会話の仕事のために、返事全体が「止まっていました」になった
test("progress-guard: **止まっていたと数えるのは、自分の仕事の行だけ**（人の返事を待つ行・伝聞の行・「止まりません」などの別の意味の字は数えない）", () => {
  const say = "進めています。いまは CI を待っています（あと約 10 分）。" + TABLE + "| CI | 今 | 約 10 分 | 前回の実測 |\n";
  const en = "In progress. Now waiting for CI (about 10 more minutes).\n\n| Work | State | Remaining | Basis |\n|---|---|---|---|\n| CI | now | about 10 min | last run |\n";
  const passes = [
    //   Waits for a person / 人の返事待ち
    say + "| 門の直し | 伺い中で止まっている | 約 60 分 | 下の問い |", say + "| 門の直し | 止まっていた | お返事の後 | 門が命令を止めた |",
    say + "| 配備 | **止まっていた（許し待ち）** | 約 5 分 | 下の問い |", say + "| 配備 | 止まっていた | 承認の後に約 5 分 | 画面で見た |",
    en + "| Deploy | stopped, waiting for approval | about 5 min | the page |", en + "| Deploy | stopped | 5 min after your answer | the page |",
    say + "| 門の直し | **止まっている。伺い中** | 返事から約 60 分 | 下の問い |", say + "| 判定の直し | 止まっていた | お返事しだい | 3 巡で止めた |",
    say + "| 配備 | 止まっている | 山田さんが上の 1 行を打つ | 画面で見た |", say + "| 台帳 | 止まっている | 許しをいただいてから約 30 分 | 門が止めた |",
    say + "| 配備 | 止まっている（オーナー待ち） | 約 5 分 | 画面で見た |", say + "| 配備 | 止まっている（オーナーの確認待ち） | 返事が来たら約 10 分 | 画面で見た |", say + "| 配備 | 止まっている（お返事待ちの間に、別の直しを進めています） | 約 5 分 | 画面で見た |",
    //   The steps after the answer (review) / 返事の後の段取り（査読）
    say + "| 配備 | 止まっている（オーナーの返事待ち） | 返事が来たらすぐ再開、約 10 分 | 画面で見た |", say + "| 配備 | 止まっている（返事待ち） | 返事の後、約 30 分。その後 CI 約 5 分 | 画面で見た |",
    say + "| 配備 | 止まっている（承認待ち） | 承認をいただいた後、約 10 分 | 画面で見た |", en + "| Deploy | Stopped, waiting for your approval | about 5 min after approval, then CI | the page |",
    en + "| Deploy | Stopped | about 5 min once you approve | the page |", say + "| 配備 | 止まっていた | ご指示しだい | 画面で見た |", say + "| 名札付け | 止まったまま | 決め直しを待つ | 記録 |",
    say + "| 配備 | 止まっている | 約 1 分（山田さんが上の 1 行を打てば終わる） | 画面で見た |", say + "| 送り | 止まっていた | オーナーの 1 行の後、すぐ | 画面で見た |", en + "| Deploy | Stopped, waiting for you | about 5 min | the page |",
    //   A negative beside the word / 打ち消しが並ぶ
    say + "| 直し | 前は止まっていた。いまは止まらずに進行中 | 約 5 分 | 記録 |", en + "| Fix | stopped before, not stopped now | about 5 min | the log |",
    //   Another conversation's job / ほかの会話の仕事
    say + "| 取り込み（ほかの会話） | 止まっていた | 約 30 分 | 伝聞 |", en + "| Merge (another conversation) | stalled | about 30 min | hearsay |",
    //   The word in another sense / 別の意味の字
    say + "| 目的 3 | 段 B の飛ばしが止まりません。13 通りのうち 7 通りが止まります | 約 30 分 | 試した |", say + "| 検査 | まだ。了承の後に止まるようにする | 約 30 分 | 計画 |",
    say + "| 仮想の機械 | 止まりました | 0 分 | 確かめた |", say + "| 見回り | 止まっているか見る。止まっていたら起こす | 約 5 分 | 予定 |", en + "| Review | never stopped | about 5 min | the log |",
  ];
  const stops = [
    say + "| 査読 | 止まっていた | 約 15 分 | 枠が空いたのに気づかなかった |", say + "| 査読 | **止まっていた** | 約 15 分 | 返事待ちに気づかなかった |",
    say + "| 査読 | 止まっていたので起こし直した | 約 15 分 | 記録 |", en + "| Review | Had stopped | about 15 min | the log |", en + "| Review | stalled | about 15 min | missed your answer |",
    say + "| 査読 | 止まっていました（理由は PC の眠り） | 約 15 分 | 記録 |", en + "| Review | It had stopped | about 15 min | the log |",
    //   A person or an answer is named, but nothing waits for them (review) / 人や返事の字は在るが、待っていない（査読）
    say + "| 走行 | 止まっていた（オーナーの Mac が眠っていた） | 約 15 分 | 記録 |", say + "| 走行 | 止まっていた | 約 10 分（オーナーの PC で走る） | 記録 |",
    say + "| 直し | 止まっていた（お返事に気づかなかった） | 約 15 分 | 記録 |", say + "| 直し | 止まっていた（返事の後、始めなかった） | 約 15 分 | 記録 |",
    say + "| 直し | 止まっていた（返事待ちの間に落ちた） | 約 15 分 | 記録 |", en + "| Fix | Stopped after your reply | about 15 min | the log |",
    //   Its own work comes first, or has restarted; or the wait was a mistake (review) / 自分の仕事が先に在る・もう再開した・待ちだと思い違いした（査読）
    say + "| 走行 | 止まっていた（PC の眠り）。いま再開 | 約 10 分。その後は承認待ち | 記録 |", say + "| 走行 | 止まっていた（PC の眠り） | 約 10 分、終わったらオーナーが決める | 記録 |",
    say + "| 走行 | 止まっていた（PC の眠り） | 約 10 分（許可をいただいたので進める） | 記録 |", en + "| Run | stopped (the Mac slept) | about 10 min, then waiting for your approval | the log |",
    say + "| 走行 | 止まっていた | 約 10 分、そのあと承認待ち | 記録 |", say + "| 走行 | 止まっていた | 約 10 分 → 承認待ち | 記録 |", say + "| 走行 | 止まっていた | 約 10 分（後でオーナーの確認待ち） | 記録 |",
    en + "| Run | stopped | about 10 min, after that waiting for your approval | the log |", say + "| 走行 | 止まっていた（返事待ちの間に Mac が眠った） | 約 10 分 | 記録 |",
    say + "| 走行 | 止まっていて、さきほど再開した | 約 10 分 | 記録 |", say + "| 走行 | 止まっていた（承認待ちと勘違い） | 約 10 分 | 記録 |",
    //   The present tense / 今の形
    say + "| レンズの査読 | 止まっています | — | 伺うと書いたが、まだ伺っていない |", say + "| 作法の走行 | 04:54 から止まっている | 約 15 分 | 記録 |",
    say + "| 名札付け | 止まったまま | 約 15 分 | 記録 |", say + "| 直し | 止まっていた | たくさんの試験で約 60 分 | 記録 |",
    //   One of its own among rows that do not count / 数えない行に混ざった自分の仕事
    say + "| 配備 | 止まっていた | お返事の後 | 下の問い |\n| 査読 | 止まっていた | 約 15 分 | 記録 |",
  ];
  const wrong = [...passes.map((m, i) => [m, "form_ok", `T-pgo${i}`]), ...stops.map((m, i) => [m, "off_form", `T-pgs${i}`])]
    .filter(([m, want, id]) => turn("進捗は？", m, id)[1] !== want).map(([m]) => m.split("\n").pop());
  assert.deepEqual(wrong, [], "判定が違う行");
});

test("**progress-guard: 形どおりの返事・進み具合を聞いていないターン・同じターンの 2 回目では止めない**（2 回目は記録だけ。ターンの印が無い・確かめが落ちた回も止めない）", () => {
  const ok: Record<string, [ReturnType<typeof turn>, string]> = {
    "good": [turn("進捗は？", GOOD, "T-pg4"), "form_ok"],
    "stopped": [turn("進捗は？", "止まっていました。理由は CI の枠が埋まっていたことです。いま CI から再開しました。" + TABLE + "| CI | 今 | 約 20 分 | 前回の実測 |", "T-pg19"), "form_ok"],
    "mixed-says-stopped": [turn("進捗は？", "止まっていました。理由は返事が来ていないことです。いま催促しました。" + TABLE + "| CI | 今 | 約 10 分 | 前回の実測 |\n| 査読 | 止まっていた | 約 15 分 | 返事待ち |", "T-pg20"), "form_ok"],
    "english": [turn("進捗は？", "It had stopped. The reason was a full CI slot.\n\n| Work | State | Remaining | Basis |\n|---|---|---|---|\n| CI | stopped | about 20 min | last run |", "T-pg21"), "form_ok"],
    //   A negative in the state column is not a stopped job (review, 2026-12-16) / 状態の欄の否定形は止まっていた仕事ではない（査読、2026-12-16）
    "not-halted": [turn("進捗は？", "進めています。いまは CI を待っています（あと約 10 分）。" + TABLE + "| CI | 止まらずに進行中 | 約 10 分 | 前回の実測 |\n| 査読 | 止まっていない | 約 5 分 | 返事あり |\n| Lint | not stopped | 約 1 分 | 走行中 |", "T-pg28"), "form_ok"],
    //   Bold and spaces around the first line are taken off / 1 行目の太字と前後の空白は外して読む
    "bold-head": [turn("進捗は？", "  **進めています。いまは CI を待っています（あと約 10 分）。**" + TABLE + "| CI | 今 | 約 10 分 | 前回の実測 |", "T-pg29"), "form_ok"],
    //   A later table with its own headers is read with its own columns, not the first table's (review, 2026-12-16) /
    //   見出しの違う後ろの表は、最初の表の列でなく自分の見出しで読む（査読、2026-12-16）
    "other-table": [turn("進捗は？", "進めています。いまは CI を待っています（あと約 10 分）。" + TABLE + "| CI | 今 | 約 10 分 | 前回の実測 |\n\n| 過去の事件 | 起きたこと |\n|---|---|\n| 12-10 の CI | 止まった |", "T-pg32"), "form_ok"],
    //   Only a progress table (one with the remaining column) is read: a past-incidents table with a 状態 column is not (2026-12-16) /
    //   読むのは進捗の表（残りの欄を持つ表）だけ。「状態」の欄を持つ過去の事件の表は読まない（2026-12-16）
    "past-table": [turn("進捗は？", "進めています。いまは CI を待っています（あと約 10 分）。" + TABLE + "| CI | 今 | 約 10 分 | 前回の実測 |\n\n| 過去の事件 | 状態 |\n|---|---|\n| 12-10 の CI | 止まった |", "T-pg33"), "form_ok"],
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

//   No work (all done included) needs no table (2026-12-16, the owner's choice; replaced the finished-reply exception)
//   作業なし（全部終わった場合も含む）は表が要らない（2026-12-16、オーナーの決め。終わった返事の例外を置き換えた）
test("**progress-guard: 1 行目が「いま実施している作業はありません」（全部終わった場合も含む）の返事は、表が無くても止めない**", () => {
  const none: Record<string, ReturnType<typeof turn>> = {
    "none": turn("進捗は？", "いま実施している作業はありません。柱 3 は合流しました（PR #180）。", "T-pg22"),
    "none-done-table": turn("進捗は？", "いま実施している作業はありません。" + TABLE + "| A | 済み | – | 合流した |", "T-pg23"),
    "english": turn("進捗は？", "No work is in progress. PR #180 was merged.", "T-pg24"),
    //   Python's whitespace before the first line (strip also drops \x1c–\x1f) / 1 行目の前の Python の空白（strip は \x1c〜\x1f も外す）
    "py-space": turn("進捗は？", "\x1fいま実施している作業はありません。", "T-pg15"),
    "bold": turn("進捗は？", "**いま実施している作業はありません。**", "T-pg30"),
    "line-end": turn("進捗は？", "いま実施している作業はありません\n\n柱 3 は合流しました。", "T-pg31"),
  };
  const bad = Object.entries(none).filter(([, [r, rule]]) => r.out.trim() || rule !== "no_work").map(([k, [r, rule]]) => `${k}: ${r.out.slice(0, 100)} ${rule}`);
  assert.deepEqual(bad, [], "止めた・判定の記録が違う");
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

//   The slot for a product's judge (2026-12-16): a judge mark in progress-judge/ decides instead of the word mark, a pending one is waited
//   for, and its fallback decides when it is not decided in time / 製品の判定の口（2026-12-16）: progress-judge/ の印が語の印の代わりに決める。
//   まだ決めている印は待ち、間に合わなければ fallback で決める
const judgeLib = async () => ({
  lib: await import(join(HOOKS, "lib", "gate.mts")) as typeof import("../dist/claude-code/hooks/lib/gate.mts"),
  mod: await import(GATE) as { JUDGE_FOLDER: string; JUDGE_WAIT_MS: number; judged: (d: Record<string, unknown>, prompt: string, now?: () => number) => [boolean, string] | null },
});
const rowOf = (sid: string) => readFileSync(LOG, "utf-8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
  .filter((x) => x.hook === "progress-guard" && x.session === sid).pop();

test("**progress-guard: 製品の判定の印（progress-judge）が在れば語の印の代わりに使い、決めている途中の印は決まるまで待ち、間に合わなければ fallback で決める。どちらで決めたか（judge_by）と語の答え（word_asked）を毎回記録に並べる**", async () => {
  const { lib, mod: { JUDGE_FOLDER } } = await judgeLib();
  const judgeTurn = (prompt: string, mark: Record<string, unknown>, sid: string) => {
    const base = { session_id: sid, transcript_path: join(wk, sid + ".jsonl"), cwd: wk };
    call(note, { ...base, hook_event_name: "UserPromptSubmit", prompt });
    lib.state().write(JUDGE_FOLDER, lib.turnKey(base), JSON.stringify({ prompt: lib.promptKey(prompt), ...mark }));
    const r = call(guard, { ...base, hook_event_name: "Stop", last_assistant_message: "承知しました。" });
    return { r, row: rowOf(sid), left: lib.state().read(JUDGE_FOLDER, lib.turnKey(base)) };
  };
  //   No word, the judge says asked: stops / 語は無いが判定は聞いた: 止める
  const a = judgeTurn("今どうなっていますか", { asked: true, by: "clf" }, "T-pj1");
  assert.ok(reason(a.r.out), "judge yes stops / 判定が yes なら止める");
  assert.equal(a.row.judge_by, "clf"); assert.equal(a.row.word_asked, false); assert.equal(a.left, null, "the judge mark is removed / 判定の印は消す");
  assert.ok(!("by" in a.row), "not the send list's `by` / 送る名簿の by の欄は使わない");
  //   A word, the judge says not asked: passes / 語は在るが判定は聞いていない: 通す
  const b = judgeTurn("進捗の門の仕組みを教えて", { asked: false, by: "haiku" }, "T-pj2");
  assert.ok(quiet(b.r)); assert.equal(b.row.rule, "not_asked"); assert.equal(b.row.judge_by, "haiku"); assert.equal(b.row.word_asked, true);
  //   Pending past its time: the fallback decides, either way / 時間を過ぎても決めている途中: fallback で決める（yes でも no でも）
  const c = judgeTurn("ありがとう", { pending: true, until: Date.now() - 1, fallback: true, by: "haiku" }, "T-pj3");
  assert.ok(reason(c.r.out)); assert.equal(c.row.judge_by, "haiku_fallback");
  const c2 = judgeTurn("進捗は？", { pending: true, until: Date.now() - 1, fallback: false, by: "haiku" }, "T-pj3b");
  assert.ok(quiet(c2.r), c2.r.out); assert.equal(c2.row.rule, "not_asked"); assert.equal(c2.row.judge_by, "haiku_fallback"); assert.equal(c2.row.word_asked, true);
  //   Pending, decided by another process while the gate waits / 決めている途中で、門が待つ間に別の過程が決める
  const sid = "T-pj4", base = { session_id: sid, transcript_path: join(wk, sid + ".jsonl"), cwd: wk };
  call(note, { ...base, hook_event_name: "UserPromptSubmit", prompt: "進捗は？" });
  const path = join(process.env.MAYNAE_STATE_DIR!, JUDGE_FOLDER, lib.turnKey(base));
  const pk = lib.promptKey("進捗は？");
  lib.state().write(JUDGE_FOLDER, lib.turnKey(base), JSON.stringify({ pending: true, until: Date.now() + 5000, fallback: true, by: "haiku", prompt: pk }));
  assert.ok(existsSync(path), `the mark file is where the writer below writes / 印の file の道: ${path}`);
  const t0 = Date.now();
  spawn(process.execPath, ["-e", `setTimeout(() => require("fs").writeFileSync(${JSON.stringify(path)}, JSON.stringify({asked: false, by: "haiku", prompt: ${JSON.stringify(pk)}})), 300)`], { stdio: "ignore" });
  const r = call(guard, { ...base, hook_event_name: "Stop", last_assistant_message: "承知しました。" });
  const took = Date.now() - t0;
  assert.ok(quiet(r), r.out); assert.equal(rowOf(sid).judge_by, "haiku"); assert.ok(took >= 250 && took < 4000, `waited ${took} ms`);
  //   A broken judge mark: the word mark decides as before / 壊れた判定の印: これまでどおり語の印で決める
  const e = judgeTurn("進捗は？", { asked: "yes" }, "T-pj5");
  assert.ok(reason(e.r.out)); assert.equal(e.row.judge_by, "word");
});

//   2026-12-16, review: the judge mark has the same key for every turn of a chat. A late answer written after the gate decided and removed the
//   marks must not decide the next turn / 2026-12-16、査読: 判定の印の鍵はターンごとでない。門が決めて印を消した後に遅れて書かれた答えで、次のターンを決めない
test("**progress-guard: 判定の印は、同じ発言の語の印と組のときだけ使う（発言の指紋 prompt）。前のターンに遅れて書かれた判定の印で次のターンを止めず、語の印が無いターンは判定の印だけでは何もしない**", async () => {
  const { lib, mod: { JUDGE_FOLDER } } = await judgeLib();
  const sid = "T-pj6", base = { session_id: sid, transcript_path: join(wk, sid + ".jsonl"), cwd: wk };
  //   Turn 1: pending past its time, the fallback (no) decides and the marks are removed / ターン 1: 時間切れで fallback（no）が決め、印を消す
  call(note, { ...base, hook_event_name: "UserPromptSubmit", prompt: "あれはどうなった" });
  lib.state().write(JUDGE_FOLDER, lib.turnKey(base), JSON.stringify({ pending: true, until: Date.now() - 1, fallback: false, by: "haiku", prompt: lib.promptKey("あれはどうなった") }));
  assert.ok(quiet(call(guard, { ...base, hook_event_name: "Stop", last_assistant_message: "承知しました。" })));
  assert.equal(rowOf(sid).judge_by, "haiku_fallback");
  //   The answer of turn 1 comes late, after the gate removed the marks / ターン 1 の答えが、門が印を消した後に遅れて届く
  lib.state().write(JUDGE_FOLDER, lib.turnKey(base), JSON.stringify({ asked: true, by: "haiku", prompt: lib.promptKey("あれはどうなった") }));
  //   Turn 2 is a thanks only: the late mark is another prompt's, so the words decide and it passes / ターン 2 は礼だけ: 遅れた印は別の発言の物なので語で決め、通す
  call(note, { ...base, hook_event_name: "UserPromptSubmit", prompt: "ありがとう" });
  const r = call(guard, { ...base, hook_event_name: "Stop", last_assistant_message: "どういたしまして。" });
  assert.ok(quiet(r), r.out);
  assert.equal(rowOf(sid).rule, "not_asked"); assert.equal(rowOf(sid).judge_by, "word");
  assert.equal(lib.state().read(JUDGE_FOLDER, lib.turnKey(base)), null, "the stale mark is removed with the turn / 古い印もターンと一緒に消す");
  //   No word mark, only a judge mark (even one of the same prompt): idle, as before / 語の印が無く判定の印だけ（同じ発言の物でも）: これまでどおり何もしない
  const sid2 = "T-pj7", base2 = { session_id: sid2, transcript_path: join(wk, sid2 + ".jsonl"), cwd: wk };
  lib.state().write(JUDGE_FOLDER, lib.turnKey(base2), JSON.stringify({ asked: true, by: "haiku", prompt: lib.promptKey("進捗は？") }));
  const r2 = call(guard, { ...base2, hook_event_name: "Stop", last_assistant_message: "承知しました。" });
  assert.ok(quiet(r2), r2.out); assert.equal(rowOf(sid2).rule, "no_turn");
  //   A judge mark with no prompt (the old shape) is not used / 指紋の無い判定の印（古い形）は使わない
  const sid3 = "T-pj8", base3 = { session_id: sid3, transcript_path: join(wk, sid3 + ".jsonl"), cwd: wk };
  call(note, { ...base3, hook_event_name: "UserPromptSubmit", prompt: "ありがとう" });
  lib.state().write(JUDGE_FOLDER, lib.turnKey(base3), JSON.stringify({ asked: true, by: "haiku" }));
  assert.ok(quiet(call(guard, { ...base3, hook_event_name: "Stop", last_assistant_message: "承知しました。" })));
  assert.equal(rowOf(sid3).judge_by, "word");
});

//   The wait is capped at JUDGE_WAIT_MS (8 s) from now, whatever `until` says: the entry stops a gate at 10 seconds. A clock that moves
//   1 s per read shows the cap without waiting 8 s / 待ちは `until` が何を言っても今から JUDGE_WAIT_MS（8 秒）まで: 入口は門を 10 秒で止める。
//   読むたびに 1 秒進む時計で、8 秒待たずに上限を見る
test("**progress-guard: 決めている途中の判定の印は、until がもっと先でも 8 秒（JUDGE_WAIT_MS）までしか待たず、fallback で決める**", async () => {
  const { lib, mod: { JUDGE_FOLDER, JUDGE_WAIT_MS, judged } } = await judgeLib();
  assert.equal(JUDGE_WAIT_MS, 8_000);
  const base = { session_id: "T-pj9", transcript_path: join(wk, "T-pj9.jsonl"), cwd: wk };
  const pk = lib.promptKey("進捗は？");
  let t = 1_000_000, reads = 0;
  lib.state().write(JUDGE_FOLDER, lib.turnKey(base), JSON.stringify({ pending: true, until: t + 60_000, fallback: true, by: "haiku", prompt: pk }));
  const got = judged(base, pk, () => { reads++; return (t += 1_000); });
  assert.deepEqual(got, [true, "haiku_fallback"]);
  //   One read for the cap, then one per 100 ms sleep until 8 s have passed on the clock / 上限に 1 回、その後は時計で 8 秒たつまで眠りごとに 1 回
  assert.ok(reads >= 7 && reads <= 9, `the clock was read ${reads} times / 時計を ${reads} 回読んだ`);
});

//   No work, yet work left for itself (2026-12-20): a merge report said "いま実施している作業はありません" and "残っている仕事 3 つ。順に進めます"
//   and ended the turn; the session sat idle for an hour. Read on every Stop, asked or not /
//   作業なしなのに自分の残りの仕事を書く（2026-12-20）: 合流の報告が「いま実施している作業はありません」と「残っている仕事 3 つ。順に進めます」を
//   書いてターンを終え、1 時間止まった。聞かれたかに依らず、どの Stop でも読む
const IDLE_SAMPLE = "残りを自分の仕事と書いたなら、いま始めてください。始めないなら、待つ理由（オーナーの返事・走っている走行・再開の時刻）を書いてください。";
test("**progress-guard: 1 行目が「いま実施している作業はありません」なのに、自分がやる残りの仕事（残っている仕事・次にやる・順に進めます・これから〜します）を書き、待つ理由を書いていない返事は、聞かれていないターンでも 1 回止める**", () => {
  const bad = {
    //   The 2026-12-20 form: a merge report, not asked / 12-20 の形: 合流の報告。聞かれていない
    "merge-report": turn("合流してください", "いま実施している作業はありません。\n\nPR #77 を合流しました。\n\n残っている仕事 3 つ。順に進めます。\n1. 変異の的\n2. 文書\n3. TODO", "T-pi1"),
    "next": turn("ありがとう", "**いま実施している作業はありません。**\n\n次にやるのは TODO の本線の段 2 です。", "T-pi2"),
    "from-now": turn("合流は？", "いま実施している作業はありません。これから文書の直しを進めます。", "T-pi3"),
    //   Asked: the form is right, but the contradiction still stops / 聞かれたターン: 形は合っていても、食い違いは止める
    "asked": turn("進捗は？", "いま実施している作業はありません。残りの仕事は的の追加です。", "T-pi4"),
    //   No turn mark at all / ターンの印が無い
    "no-mark": turn("", "いま実施している作業はありません。残っている作業を順に進めます。", "T-pi5", {}, false),
    "english": turn("thanks", "No work is in progress. Remaining work: the docs. Next I will update them one by one.", "T-pi6"),
    //   One branch of the words each, so a target that takes out a branch turns this red (review F5) /
    //   語の枝 1 つずつに当たる形。枝を外す的がここを赤にする（査読 F5）
    "only-left": turn("ありがとう", "いま実施している作業はありません。\n\n残っている仕事が 2 つあります。", "T-pi19"),
    "only-in-order": turn("ありがとう", "いま実施している作業はありません。\n\nA と B を順に進めます。", "T-pi20"),
    "only-remaining-en": turn("thanks", "No work is in progress. Remaining work: the docs.", "T-pi21"),
    "only-next-en": turn("thanks", "No work is in progress. Next I will update the docs.", "T-pi22"),
    //   A reason to wait in another paragraph (the story of the merge) does not count (review F3) /
    //   別の段落（合流の経緯）の待つ理由の語では通さない（査読 F3）
    //   Words inside the items of a list are the content of the work, not a reason to wait (review G1) /
    //   列挙の項目の中の語は仕事の中身で、待つ理由ではない（査読 G1）
    "list-items": turn("合流してください", "いま実施している作業はありません。\n\n残っている仕事 4 つ。順に進めます。\n1. CI の段を軽くする\n2. 12:30 に見つけた穴\n3. idp が待っている門の直し\n4. 明日の公開の準備", "T-pi24"),
    "story-decision": turn("合流してください", "いま実施している作業はありません。\n\nA さんの決めのとおり PR #77 を合流しました。走行中に見つけた穴も直しました。\n\n残っている仕事 3 つ。順に進めます。", "T-pi23"),
    //   A word in an item is read with its own sentence, not the whole line: "CI" in the next sentence of the same item does not count (PRM-465) /
    //   項目の中の語は行でなく、その語のある文で読む。同じ項目の次の文の「CI」では通さない（PRM-465）
    //   Every item names a wait, but the sentence above the list does not: the paragraph without the items is read on its own (review G1) /
    //   どの項目にも待つ語があるが、列挙の上の文には無い: 番号・箇条の行を除いた段落を、それだけで読む（査読 G1）
    "list-items-all-wait": turn("ありがとう", "いま実施している作業はありません。\n\n残っている仕事 2 つ。順に進めます。\n1. CI の段を軽くする\n2. 明日の公開の準備", "T-pi60"),
    "item-sentence": turn("ありがとう", "いま実施している作業はありません。\n\n- 次にやる: 文書の直し。CI の段は昨日軽くしました。", "T-pi57"),
  };
  const miss = Object.entries(bad).filter(([, [r, rule]]) => !reason(r.out).includes(IDLE_SAMPLE) || rule !== "idle_with_work")
    .map(([k, [r, rule]]) => `${k}: ${r.out.slice(0, 120)} ${rule}`);
  assert.deepEqual(miss, [], "止めなかった・文が違う");
});

//   The name stays as recorded in the ledger (TST-2057). Since the 2026-12-20 review it also covers: negated words (ありません, 0 件, no remaining),
//   a question in either of the last two paragraphs, a reason to wait in the same paragraph (走っている, CI, a time, 明日), and a first line that is not no work /
//   名前は台帳（TST-2057）のまま。2026-12-20 の査読から、打ち消した語・最後の 2 段落の問い・同じ段落の待つ理由（走っている・CI・時刻・明日）・作業なしでない 1 行目も見る
test("**progress-guard: 作業なしで自分の残りの仕事を書いても、問いで終わる・背景の走行・オーナーの決めや返事を待つ・再開の時刻を書いた返事と、同じターンの 2 回目は止めない**", () => {
  const ok: Record<string, [ReturnType<typeof turn>, string]> = {
    "question": [turn("合流してください", "いま実施している作業はありません。\n\n残っている仕事は 2 つです。どちらから進めますか？", "T-pi7"), "not_asked"],
    "question-bold": [turn("合流してください", "いま実施している作業はありません。次にやるのは A か B です。\n\n**A でよいですか？**", "T-pi8"), "not_asked"],
    "background": [turn("合流してください", "いま実施している作業はありません。残っている仕事は、背景の走行が終わった後に進めます。", "T-pi9"), "not_asked"],
    "owner": [turn("合流してください", "いま実施している作業はありません。残っている仕事は 1 つで、オーナーの決めを待っています。", "T-pi10"), "not_asked"],
    "named-owner": [turn("合流してください", "いま実施している作業はありません。次にやる段は A さんの決めの後です。", "T-pi11"), "not_asked"],
    "reply": [turn("合流してください", "いま実施している作業はありません。残りの仕事は idp の返事を待ってから進めます。", "T-pi12"), "not_asked"],
    "time": [turn("合流してください", "いま実施している作業はありません。残りの仕事は 14 時から進めます（枠が空く時刻）。", "T-pi13"), "not_asked"],
    //   A negation right after the words is not work left (review F1) / 語の直後の打ち消しは残りと読まない（査読 F1）
    "neg-none": [turn("ありがとう", "いま実施している作業はありません。残っている仕事はありません。", "T-pi30"), "not_asked"],
    "neg-next": [turn("ありがとう", "いま実施している作業はありません。次にやることはありません。", "T-pi31"), "not_asked"],
    "neg-zero": [turn("ありがとう", "いま実施している作業はありません。残りの作業は 0 件です。", "T-pi32"), "not_asked"],
    "neg-nai": [turn("ありがとう", "いま実施している作業はありません。残りの仕事は無い。", "T-pi33"), "not_asked"],
    "neg-no-en": [turn("thanks", "No work is in progress. No remaining work.", "T-pi34"), "not_asked"],
    "neg-left-en": [turn("thanks", "No work is in progress. There is no work left.", "T-pi35"), "not_asked"],
    "neg-none-en": [turn("thanks", "No work is in progress. Remaining work: none.", "T-pi36"), "not_asked"],
    //   The words the block message suggests, and the usual ways to say a wait (review F2) / 止める文が勧める語と、ふだんの待ちの言い方（査読 F2）
    "running": [turn("ありがとう", "いま実施している作業はありません。残りの仕事は、走っている走行の後に進めます。", "T-pi37"), "not_asked"],
    "ci": [turn("ありがとう", "いま実施している作業はありません。残りの仕事は CI が終わったら進めます。", "T-pi38"), "not_asked"],
    "waiting": [turn("ありがとう", "いま実施している作業はありません。次にやる段は、検証の結果を待っています。", "T-pi39"), "not_asked"],
    "clock": [turn("ありがとう", "いま実施している作業はありません。残りの仕事は 13:59 のリセットの後に進めます。", "T-pi40"), "not_asked"],
    "tomorrow": [turn("ありがとう", "いま実施している作業はありません。残りの仕事は明日の朝に進めます。", "T-pi41"), "not_asked"],
    "bg-en": [turn("thanks", "No work is in progress. Remaining work runs in the background.", "T-pi42"), "not_asked"],
    "reply-en": [turn("thanks", "No work is in progress. Next I will start the docs once you reply.", "T-pi43"), "not_asked"],
    "pm-en": [turn("thanks", "No work is in progress. Remaining work: the docs, at 2 pm.", "T-pi44"), "not_asked"],
    "tomorrow-en": [turn("thanks", "No work is in progress. Next I will do the docs tomorrow.", "T-pi45"), "not_asked"],
    "waiting-en": [turn("thanks", "No work is in progress. Remaining work is waiting for the owner.", "T-pi46"), "not_asked"],
    //   Another person does it, and a question followed by a note (review F4) / 他の人が動く形と、問いの後の注（査読 F4）
    "owner-checks": [turn("ありがとう", "いま実施している作業はありません。これからオーナーが確認します。", "T-pi47"), "not_asked"],
    //   A negation anywhere in the same sentence, another session's action, and a wait written in the item itself (review G2) /
    //   同じ文の中の遠い打ち消し・他のセッションの動作・項目の中に書いた待つ理由（査読 G2）
    "neg-far": [turn("ありがとう", "いま実施している作業はありません。次にやる作業は、いまのところありません。", "T-pi50"), "not_asked"],
    "neg-ga": [turn("ありがとう", "いま実施している作業はありません。残りの仕事はありませんが、TODO の見出しは見直しました。", "T-pi51"), "not_asked"],
    "nothing-en": [turn("thanks", "No work is in progress. Nothing remaining; work left: 0.", "T-pi52"), "not_asked"],
    "neg-far-en": [turn("thanks", "No work is in progress. There is no real work left.", "T-pi56"), "not_asked"],
    "left-zero-en": [turn("thanks", "No work is in progress. Work left: 0.", "T-pi53"), "not_asked"],
    "session-checks": [turn("ありがとう", "いま実施している作業はありません。これから idp セッションが確認します。", "T-pi54"), "not_asked"],
    "item-wait": [turn("ありがとう", "いま実施している作業はありません。\n\n- 次にやる段は CI の後です。", "T-pi55"), "not_asked"],
    "question-note": [turn("ありがとう", "いま実施している作業はありません。\n\n残っている仕事は 2 つです。どちらから進めますか？\n\n（参考: PR #77）", "T-pi48"), "not_asked"],
    //   A word in an item, with a reason to wait in the paragraph without the items (PRM-466), and a question followed by a paragraph of
    //   choices: the question ends one of the last two paragraphs, not one of the last two items (PRM-466) /
    //   項目の中の語で、番号・箇条の行を除いた段落に待つ理由がある形（PRM-466）。問いの後に選択肢の段落が続く形: 問いは最後の 2 項目でなく、最後の
    //   2 段落のどちらかの終わり（PRM-466）
    "item-word-paragraph-wait": [turn("ありがとう", "いま実施している作業はありません。\n\n順に進めます。CI を待っています。\n1. 次にやる: 文書の直し", "T-pi58"), "not_asked"],
    "question-then-choices": [turn("ありがとう", "いま実施している作業はありません。\n\n残っている仕事は 2 つです。どちらから始めますか？\n\n1. 案 A: 試験を足す\n2. 案 B: 文書を直す", "T-pi59"), "not_asked"],
    "question-then-bullets": [turn("ありがとう", "いま実施している作業はありません。\n\n残っている仕事は 2 つです。どちらから進めますか？\n\n- A: 文書\n- B: 的", "T-pi61"), "not_asked"],
    "english-owner": [turn("thanks", "No work is in progress. Remaining work waits for the owner's decision.", "T-pi14"), "not_asked"],
    "plain-none": [turn("合流してください", "いま実施している作業はありません。PR #77 を合流しました。", "T-pi15"), "not_asked"],
    "asked-none": [turn("進捗は？", "いま実施している作業はありません。全部合流しました。", "T-pi16"), "no_work"],
    //   Not the no-work first line: the contradiction is not read / 作業なしの 1 行目でない: 食い違いは読まない
    "going": [turn("合流してください", "進めています。いまは CI を待っています（あと約 10 分）。次にやるのは文書です。", "T-pi17"), "not_asked"],
    "going-next": [turn("合流してください", "進めています。いまは文書を直しています。\n\n次にやるのは TODO の本線の段 2 です。", "T-pi49"), "not_asked"],
    "second": [turn("合流してください", "いま実施している作業はありません。残っている仕事を順に進めます。", "T-pi18", { stop_hook_active: true }), "second_stop"],
  };
  const bad = Object.entries(ok).filter(([, [[r, rule], want]]) => !quiet(r) || rule !== want)
    .map(([k, [[r, rule], want]]) => `${k}: ${String(r.threw)} ${r.out.slice(0, 100)} ${rule}≠${want}`);
  assert.deepEqual(bad, [], "止めた・判定の記録が違う");
});
