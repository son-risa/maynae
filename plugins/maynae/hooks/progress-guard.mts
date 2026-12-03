// progress-guard — **when the user asked how things are going, stop once a reply that is not in the shape of report-manners, and have it rewritten.**
// progress-guard —— **進み具合を聞かれたターンの返事が、報告の作法の形でなければ 1 回止めて書き直させる。**
//
//   Why. (2026-10-20, the user's choice) The note progress-note only puts in a word before the reply; it does not look at whether the reply
//   took that shape. A reply to "how is it going" whose first line does not start with "進めています。いまは", or that has no table of
//   the minutes left, leaves the user not knowing what to wait for. As hearsay-guard does, it stops once at Stop and has it rewritten.
//   なぜ。（2026-10-20、利用者の決め）先回り progress-note は返す前に一言差し込むだけで、返事がその形になったかは見ない。
//   進み具合を聞かれたのに、1 行目が「進めています。いまは」で始まらない返事や、残り分数の表の無い返事は、
//   利用者が何を待てばよいか分からない。hearsay-guard と同じく、Stop で 1 回だけ止めて書き直させる。
//
//   Stop
//       Reads the turn mark progress-note wrote at UserPromptSubmit (`<state>/progress-note/….json`). Only in a turn whose user's own
//       words had a word asking how things are going does it look at the last reply (last_assistant_message):
//         (a) the first non-empty line starts with "進めています。いまは" (in English, "In progress. Now waiting for")
//         (b) the table (lines starting with `|`) has a row with the "残り" header and a row with "分" (in English, Remaining and min)
//       When either is missing, it blocks with a one-line sample and the table header, and has the reply rewritten.
//       A reply where all the work is over (the first sentence of the first line is a finished form such as 合流しました・終わりました・
//       済みました, or every cell of the remaining column is 0 分 or 済み) is not stopped: nothing is left to wait for.
//       The mark is removed once read (so a later Stop with no new words is not stopped by an old mark).
//       **The second Stop of the same turn (stop_hook_active) is not stopped, only recorded.** When the inside fails, it does not stop.
//       progress-note が UserPromptSubmit で書いたターンの印（`<状態の置き場>/progress-note/…json`）を読む。
//       利用者自身の発言に進み具合の語が在ったターンだけ、最後の返事（last_assistant_message）を見る:
//         (a) 最初の空でない行が「進めています。いまは」で始まる（英語の文なら In progress. Now waiting for）
//         (b) 表（`|` で始まる行）に「残り」の見出しの行と「分」を含む行が在る（英語なら Remaining と min）
//       どちらかが欠けたら block で、書き直しの見本 1 行と表の見出しを添えて書き直させる。
//       ただし仕事が全部終わった返事（1 行目の最初の文が「合流しました」「終わりました」「済みました」などの完了の形か、
//       表の残りの欄がどれも 0 分か済み）は止めない。待つものが無いので、1 行目と表を求める理由が無い。
//       印は読んだらすぐ消す（判定の後に、新しい発言の無い次の Stop を古い印で止めないため）。
//       **同じターンの 2 回目（stop_hook_active）は止めず、記録だけ残す。** 中の処理が落ちても止めない。
//
//   Moved from progress-guard.py to TS on 2026-10-28 (the fourth gate of the move). The judging did not change. The turn mark's path comes
//   from lib/gate.mts (turnMark), the same formula progress-note writes with, so the writer and the reader cannot drift apart
//   (the TS port of progress-note once put an emoji in the path as "__" while this gate wrote "_")
//   2026-10-28 に progress-guard.py から TS に移した（門の移し替えの 4 本目）。判定は変えていない。ターンの印の道は部品 lib/gate.mts の
//   turnMark から取る。progress-note が書くのと同じ式なので、書く側と読む側がずれない（progress-note を TS に移したとき、
//   絵文字を書く側は "__"、こちらは "_" にしてずれた）
//   Differences left on purpose, none reachable from what Claude Code sends or progress-note writes (review, light 2): broken UTF-8 or
//   NaN in the payload or the mark (Python skipped or read them; here they are read as U+FFFD or as a broken input), a word that is not
//   a string (Python wrote True and ['a'], here true and a), integers past 2^53 (rounded here)
//   わざと残した違い。どれも Claude Code が送る入力と progress-note が書く印からは届かない（査読の軽 2）: 入力や印の壊れた UTF-8・NaN
//   （Python は判定を飛ばすか読めた。こちらは U+FFFD か壊れた入力として読む）、文字列でない語（Python は True・['a']、こちらは true・a）、
//   2^53 を超える整数（こちらは丸める）
//
// 発見者: 利用者 —— 2026-10-20 もう 1 台の機械の会話では、進み具合の表と残り分数が出なかった
import { readFileSync, rmSync } from "node:fs";
import { falsy, isEntry, PY_WS, recorder, run, text, turnMark, type Payload } from "./lib/gate.mts";

const HOOK = "progress-guard";

export const DECISIONS = [
  "crash",   // the mechanism could not do its work / 機構が仕事をできなかった
  "deny",    // stopped / 止めた
  "idle",    // the premise does not hold / 前提が立たない
  "note",    // counted only (not judged) / 数えただけ（判定していない）
  "pass",    // judged and passed / 判定して通した
  "skip",    // out of scope (not judged) / 管轄外（判定しなかった）
] as const;
export const RULES = [
  "off_form",         // asked how things are going, but the first line or the table of minutes left was missing, so it stopped / 進み具合を聞かれたのに、1 行目か残り分数の表が欠けていたので止めた
  "form_ok",          // asked, and the first line and the table were there / 進み具合を聞かれ、1 行目と残り分数の表が在った
  "done_reply",       // a reply where all the work is over (a finished first line, or every remaining cell 0 分 or 済み) / 仕事が全部終わった返事（完了の 1 行目か、残りがどれも 0 分・済み）
  "not_asked",        // the user did not ask this turn / このターンに利用者は進み具合を聞いていない
  "no_turn",          // no turn mark, or it cannot be read / ターンの印が無い・読めない
  "second_stop",      // the rewrite after a stop (not judged, only recorded) / 止めた後の書き直し（判定せず、記録だけ）
  "check_failed",     // the check failed (does not stop) / 確かめが落ちた（止めない）
  "not_applicable",   // another event / 行事が違う
  "undeclared",
  "decision_undeclared",
  "hook_crashed",
] as const;
export const record = recorder(HOOK, DECISIONS, RULES);   // exported for the contract test (undeclared names) / 契約試験が宣言に無い名前を払い出すため

export const HEAD = ["進めています。いまは", "In progress. Now waiting for"];   // the start of the first line (Japanese, English). **Here only** / 1 行目の頭（日本語・英語の文）。**ここ 1 か所**
const LEFT = ["残り", "remaining"];     // the header of the remaining column (English in any case) / 表の残りの見出し（英語は大小を問わない）
const MINUTES = ["分", "min"];          // the unit of the remaining column / 残りの欄の単位
//   iu: case-insensitive the way Python's re.I is on str (ſ is s, K is k). Python's re.I also takes İ and ı as i and JS's does not,
//   so foldI turns them into i before the test / Python の re.I と同じ大小の畳み方（ſ は s、K は k）。Python は İ・ı も i と読み、
//   JS は読まないので、foldI で i にしてから当てる
const foldI = (s: string): string => s.replace(/[\u0130\u0131]/gu, "i");
const DONE = /合流しました|終わりました|済みました|完了しました|merged|done|finished|completed/iu;   // the first sentence of a finished reply / 終わった返事の 1 文目
const ZERO = new RegExp(`^(?:約[${PY_WS}]*)?0[${PY_WS}]*(?:分|min)|済|^done$|^-$|^—$`, "iu");   // a remaining cell that says it is over / 残りの欄が終わったことを言う形
//   Python's str.splitlines() boundaries / Python の str.splitlines() の区切り
const LINES = /\r\n|[\n\r\x0b\x0c\x1c\x1d\x1e\x85\u2028\u2029]/u;
const STRIP = new RegExp(`^[${PY_WS}]+|[${PY_WS}]+$`, "gu");

/** The lines of msg, each stripped the way Python's str.strip() does / msg の行。どれも Python の str.strip() と同じに空白を外す */
function lines(msg: string): string[] {
  return msg.split(LINES).map((l) => l.replace(STRIP, ""));
}

const has = (s: string, words: string[]): boolean => words.some((w) => s.toLowerCase().includes(w));

/** What is missing ("head", "table"). Empty means the reply is in shape / 欠けているもの（"head"・"table"）の並び。空なら形どおり */
export function lacks(msg: string): string[] {
  const ls = lines(msg);
  const first = ls.find((l) => l) ?? "";
  const rows = ls.filter((l) => l.startsWith("|"));
  const out: string[] = [];
  if (!HEAD.some((h) => first.startsWith(h)))
    out.push("head");
  if (!(rows.some((r) => has(r, LEFT)) && rows.some((r) => has(r, MINUTES))))
    out.push("table");
  return out;
}

/** Whether all the work is over: the first sentence of the first line is a finished form, or every cell of the remaining column is
 *  0 分 or 済み. A finished reply has nothing to wait for, so it is not asked for the first line and the table (2026-10-20, review) /
 *  仕事が全部終わった返事か。1 行目の最初の文が完了の形か、表の残りの欄がどれも 0 分か済み。
 *  終わった返事には待つものが無いので、1 行目と表を求めない（2026-10-20、査読の指摘） */
export function finished(msg: string): boolean {
  const ls = lines(msg);
  const first = ls.find((l) => l) ?? "";
  if (DONE.test(foldI(first.split(/[。.!！]/u)[0])))
    return true;
  const rows = ls.filter((l) => l.startsWith("|")).map((l) => l.replace(/^\|+|\|+$/gu, "").split("|").map((c) => c.replace(STRIP, "")));
  const head = rows.findIndex((r) => r.some((c) => has(c, LEFT)));
  if (head < 0) return false;
  const col = rows[head].findIndex((c) => has(c, LEFT));
  const body = rows.slice(head + 1).filter((r) => !r.filter((c) => c).every((c) => /^:?-+:?$/u.test(c)));
  return body.length > 0 && body.every((r) => r.length > col && ZERO.test(foldI(r[col])));
}

/** Remove the turn mark, so an old mark does not stop the next Stop (a Stop with no new words has no mark and passes) /
 *  ターンの印を消す。判定の後に古い印で次の Stop を止めないため（新しい発言の無い Stop は印が無いので通す） */
const turnPath = (d: Payload): string => turnMark(d, "progress-note");   // the folder progress-note writes in / progress-note が書く置き場

function forget(d: Payload): void {
  try { rmSync(turnPath(d)); } catch { /* no mark to remove / 消す印が無い */ }
}

/** Python's len(): a string counts code points; a number or a boolean throws, as len(5) did / Python の len()。数・真偽は落ちる */
function pyLen(v: unknown): number {
  if (typeof v === "string") return [...v].length;
  if (Array.isArray(v)) return v.length;
  if (v && typeof v === "object") return Object.keys(v).length;
  throw new TypeError(`object of type ${typeof v} has no len()`);
}

/** The reply as Python read it (`last_assistant_message or ""`): a value that is not a string throws (the caller writes check_failed) /
 *  Python と同じ読み方の返事。文字列でない値は落ちる（呼ぶ側が check_failed を残す） */
function reply(d: Payload): string {
  const m = falsy(d.last_assistant_message) ? "" : d.last_assistant_message;
  if (typeof m !== "string") throw new TypeError(`last_assistant_message is ${Array.isArray(m) ? "array" : typeof m}, not a string`);
  return m;
}

function main(d: Payload): void {
  if (d.hook_event_name !== "Stop") {
    record(d, "skip", "not_applicable");
    return;
  }
  //   **The rewrite after a stop is not judged (so it does not stop forever). Passing without judging is recorded** (as hearsay-guard)
  //   **止めた後の書き直しは判定しない（止め続けないため）。判定せずに通したことは記録に残す**（hearsay-guard と同じ）
  const stopActive = !falsy(d.stop_hook_active);
  if (stopActive) {
    record(d, "skip", "second_stop", { msg_len: pyLen(falsy(d.last_assistant_message) ? "" : d.last_assistant_message) });
    return;
  }
  let word: unknown;
  let miss: string[];
  let reason: string;
  try {
    const tp = turnPath(d);
    let turn: unknown = null;
    try {
      turn = JSON.parse(readFileSync(tp, "utf-8"));
    } catch { /* no mark, or it cannot be read / 印が無い・読めない */ }
    if (!turn || typeof turn !== "object" || Array.isArray(turn)) {
      record(d, "idle", "no_turn");
      return;
    }
    forget(d);
    const t = turn as Record<string, unknown>;
    word = t.word ?? null;
    if (falsy(t.asked)) {
      record(d, "skip", "not_asked");
      return;
    }
    if (finished(reply(d))) {
      record(d, "pass", "done_reply", { word });
      return;
    }
    miss = lacks(reply(d));
    if (!miss.length) {
      record(d, "pass", "form_ok", { word });
      return;
    }
    reason = text("progress-guard.rewrite", {
      word: falsy(word) ? "" : word,
      missing: miss.map((m) => text(m === "head" ? "progress-guard.miss_head" : "progress-guard.miss_table")).join("・"),
    });
  } catch (e) {
    const why = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    record(d, "crash", "check_failed", { why: why.slice(0, 200) });
    return;
  }
  record(d, "deny", "off_form", { word, missing: miss });
  process.stdout.write(JSON.stringify({ decision: "block", reason }) + "\n");
}

//   Exported on its own line for test_gate_progress.ts, which calls it in its own process. The contract test finds `function main(` at the
//   start of a line to break the gate on purpose, so the declaration stays as it is
//   test_gate_progress.ts が同じ process の中で呼ぶので、別の行で export する。契約試験は門をわざと落とすために行頭の `function main(` を探すので、宣言はそのまま
export { main };

if (isEntry(import.meta.url)) await run(HOOK, main);
