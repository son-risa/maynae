// review-recorder — **counts the starts of a review in the decision log. It does not stop anything; it only counts.**
// review-recorder —— **審査の起動を判定の記録に残す。止めない。数えるだけ。**
//
//   Why (2026-08-29, agreed with another session). Reviews were being run, but in 5 or more spellings, and none of them left "what was reviewed" or
//   "which result landed". Measured: the starts were somewhere between 45 (the floor, counting fixed forms only) and 303 (the ceiling,
//   counting by words), a band 6.7 times wide. skillUsage counted only 31 and missed the Agent form.
//   なぜ（2026-08-29、別のセッションと合意して作った）。審査は行われているが、綴りが 5 通り以上あり、どれも「何を審査したか」
//   「その結果どれが載ったか」を残していない。実測: 起動は 45（形式を限った下限）〜 303（語で拾った上限）の 6.7 倍の帯。
//   skillUsage は 31 しか数えず、Agent 形式が入らない。
//
//   The spelling decided: a review is started with Agent(code-reviewer) or /code-review. Others are counted as review_unnamed.
//   **It does not stop.** A crash still closes: dying silently makes "0 reviews" read as "nothing happened" (family I-23). The crash
//   wording is this gate's own (review-recorder.crashed in the table; lib/gate.mts takes "<gate>.crashed" when the table has it).
//   決めた綴り: 審査は Agent(code-reviewer) か /code-review で起こす。それ以外は review_unnamed として数える。**止めない。**
//   落ちたときは閉じる: 黙って死ねば「審査 0 件」が「起きなかった」と読まれる（族 I-23）。落ちたときの文はこの門のもの
//   （表の review-recorder.crashed。lib/gate.mts は表に「<門>.crashed」が在ればそれを使う）。
//
//   The fingerprint: the same counting as contentKey in scripts/ci_local.mts and packages/core/src/content-key.ts (git ls-files -z,
//   each name and the sha256 of its contents). A copy, since an installed plugin has no packages/core; the contract test compares the
//   three on the same trees. Not cut: a key of another length in the decision log reads as another key.
//   指紋: scripts/ci_local.mts の contentKey・packages/core/src/content-key.ts と同じ数え方（git ls-files -z の順に、名前と中身の sha256）。
//   入れた plugin の置き場には packages/core が無いので写しで持つ。契約試験が同じ木で 3 つを比べる。切らない（長さの違う指紋が
//   判定の記録に混ざると読み違える）。
//
//   Moved from review-recorder.py to TS on 2026-10-31 (the twelfth gate of the move). The counting did not change. Python's re on str
//   was matched: \w is Unicode letters, digits and "_", \s is Python's whitespace (PY_WS), IGNORECASE also takes İ and the dotless ı
//   for i, and the slash pattern is applied to one line without the m flag (JS's ^ and $ with m also take \r, U+2028 and U+2029,
//   Python's take only \n). Cuts count code points.
//   Differences left on purpose, none reachable from what Claude Code sends: a payload that is not an object (Python fell with a
//   traceback before its crash hook, rc 1; here it is an empty input), JSON with NaN or Infinity (shared by every gate on lib/gate.mts),
//   the crash wording when the message table cannot be read (Python fell back to its own Japanese text; here it is the shared one),
//   characters that are letters or digits only in a newer Unicode than the Python's, a tool input value that is a list, an object or a
//   float is written as JSON, not as Python's str(), a value with a lone surrogate (Python failed to write the row and lost it; here it
//   is written), and a tracked file whose name is not UTF-8 (Python fell while making the key and closed; here the name is read as
//   bytes, as packages/core/src/content-key.ts does)
//   2026-10-31 に review-recorder.py から TS に移した（門の移し替えの 12 本目）。数え方は変えていない。Python の str に対する re に
//   合わせた: \w は Unicode の字・数字と「_」、\s は Python の空白（PY_WS）、IGNORECASE は i に İ と点の無い ı も取る、
//   slash の型は 1 行に m 無しで当てる（JS の m 付きの ^ と $ は \r・U+2028・U+2029 でも効くが、Python は \n だけ）。切り出しは符号位置で数える。
//   わざと残した違い（どれも Claude Code が送る入力からは届かない）: object でない入力（Python は落ちる仕掛けの前に traceback で
//   落ちて rc 1、こちらは空の入力）、NaN・Infinity を含む JSON（lib/gate.mts を使う門すべてに共通）、止める文の表が読めないときの
//   落ちた文（Python は自前の日本語、こちらは共有の文）、Python より新しい Unicode でだけ字・数字になる字、道具の入力の値が list・object・小数のときは Python の str() でなく JSON で書く、対になっていない半分の文字（lone
//   surrogate）を含む値（Python は行を書けずに失った。こちらは書く）、名前が UTF-8 でない追跡中の file（Python は鍵を作る途中で
//   落ちて閉じた。こちらは packages/core/src/content-key.ts と同じく名前を bytes のまま読む）
// Found by: another session (measured that the starts could not be narrowed below a 6.7-times band) + skill (measured that loose words caught 372 of
// 695 starts, and fixed the spellings) / 発見者: 別のセッション（起動が 6.7 倍の帯で狭められないと測った）＋ skill（緩い語の照合で 372/695 件を拾うと
// 実測し、綴りを限った）
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { falsy, isEntry, PY_WS, recorder, run, type Payload } from "./lib/gate.mts";

const HOOK = "review-recorder";

export const DECISIONS = [
  "crash",   // the mechanism could not do its work / 機構が仕事をできなかった
  "deny",    // stopped / 止めた
  "idle",    // the premise does not hold / 前提が立たない（まだ主張が無い）
  "note",    // counted only (not judged) / 数えただけ（判定していない）
  "pass",    // judged and passed / 判定して通した
  "skip",    // out of scope (not judged) / 管轄外（判定しなかった）
] as const;

//   The branches of this gate (the `rule` field) / この門の枝（`rule` 欄）
export const RULES = [
  "review_recorded",
  "review_unnamed",
  "undeclared",            // a spelling outside the declaration / 宣言に無い綴りが来たとき
  "decision_undeclared",   // every gate declares the cross-cutting branches / 横断する枝は、どの門も宣言する
  "hook_crashed",
] as const;
export const record = recorder(HOOK, DECISIONS, RULES);   // exported for the contract test / 契約試験が払い出すため

const W = "\\p{L}\\p{N}_";   // Python's \w on str, inside a class / Python の str の \w（文字の組の中）

//   [iİı]: Python's IGNORECASE also takes İ and the dotless ı for i / Python の IGNORECASE は i に İ と点の無い ı も取る
const NAMED_AGENT = /code-rev[iİı]ew/iu;
const NAMED_SKILL = ["code-review"];
const UNNAMED_SKILL = ["ultrareview"];
//   **Loose words were dropped** (2026-08-29, measured by skill over all 2,603 files: 372 of 695 Agent starts matched the words, 296 of
//   them the gatekeeper, which judges whether a review may start and is not a review). Only these names count as unnamed reviews
//   **緩い語の照合をやめた**（2026-08-29、skill が 2,603 file 全数で測った: Agent の起動 695 件のうち語で拾われるのが 372 件、
//   うち 296 件は審査を起動してよいかを判定する門番で、審査そのものではない）。綴り違いの審査として数えるのはこの名前だけ
//   MAYNAE_REVIEW_UNNAMED_AGENTS (comma-separated; default peer,maynae:peer), read on each call. A product that ships the reviewer under
//   other names sets them / MAYNAE_REVIEW_UNNAMED_AGENTS（コンマ区切り。既定は peer,maynae:peer）。呼ぶたびに読む。査読の体を別の名前でも配る製品が設定する
const unnamedAgents = (): string[] =>
  (process.env.MAYNAE_REVIEW_UNNAMED_AGENTS || "peer,maynae:peer").split(",").map((s) => s.trim()).filter((s) => s !== "");
const CMD = new RegExp(`<command-name>/?([${W}:-]+)</command-name>`, "gu");
//   **The typed command itself** (2026-09-01): arguments are the normal case (`/code-review high` once counted 0 rows), a quote is not a
//   start, so only the first line is looked at (a quote at the head once counted as 1 start), and \r is allowed at the end (CRLF once
//   counted 0). Applied to one line, so no m flag
//   **打った命令そのもの**（2026-09-01）: 引数付きが常態（`/code-review high` が 0 行だった）、引用の中は起動ではないので
//   1 行目だけを見る（先頭に来た引用を 1 件と数えた）、末尾の \r を許す（CRLF で 0 行に戻った）。1 行に当てるので m は付けない
const HEAD_LINES = 1;
const SLASH = new RegExp(`^[ \\t]*/([${W}:-]+)(?:[ \\t]+[^${PY_WS}][^\\r\\n]*)?[ \\t\\r]*$`, "u");
//   **A preamble is stripped**, but `<command-name>` is the command itself and stays (2026-09-01: stripping it dropped that form to 0)
//   **前置きは剥がす。** ただし `<command-name>` は命令そのものなので残す（2026-09-01。剥がして 0 行に落ちた）
const PREFIX = new RegExp(`^[${PY_WS}]*(?:<(?!command-name)[a-z-]+>[\\s\\S]*?</[a-z-]+>[${PY_WS}]*)+`, "u");
const LEAD_WS = new RegExp(`^[${PY_WS}]+`, "u");

/** Python's str() of a value, for `str(x or "")` (a list, an object or a float is written as JSON: a difference noted above) /
 *  `str(x or "")` の Python の str()（list・object・小数は JSON で書く。上の註の違い） */
const pyStr = (v: unknown): string =>
  falsy(v) ? "" : typeof v === "boolean" ? (v ? "True" : "False") : typeof v === "string" ? v : JSON.stringify(v) ?? "";
/** The first n code points, as Python's s[:n] / 先頭 n 符号位置（Python の s[:n]） */
const cut = (s: string, n: number): string => Array.from(s).slice(0, n).join("");

/** Python's `ti.get(...)` on `d.get("tool_input") or {}`: a truthy value that is not an object throws /
 *  `d.get("tool_input") or {}` に対する `ti.get(...)`。真で object でない値は落ちる */
function toolInput(d: Payload): Payload {
  const ti = d.tool_input;
  if (falsy(ti)) return {};
  if (typeof ti !== "object" || Array.isArray(ti)) throw pyError("AttributeError", `'${pyType(ti)}' object has no attribute 'get'`);
  return ti as Payload;
}

/** Python's type name of a JSON value, for the crash text / JSON の値の Python の型の名（落ちたときの文に） */
const pyType = (v: unknown): string => Array.isArray(v) ? "list" : typeof v === "string" ? "str" : typeof v === "boolean" ? "bool"
  : typeof v === "number" ? (Number.isInteger(v) ? "int" : "float") : v === null ? "NoneType" : "dict";
/** An error that reads as Python's in the crash text ("<name>: <message>") / 落ちたときの文で Python と同じに読める例外 */
function pyError(name: string, message: string): Error {
  const e = new TypeError(message);
  e.name = name;
  return e;
}

/** The fingerprint of the tree at root (sha256 in hex), or null when git is unavailable or nothing is tracked. Not cut /
 *  root の木の指紋（sha256 の 16 進）。git が使えない・追跡下の file が 0 なら null。切らない */
export function contentKey(root: string): string | null {
  let out: Buffer;
  try {
    out = execFileSync("git", ["ls-files", "-z"], { cwd: root, timeout: 20_000, stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 28 });
  } catch {
    return null;
  }
  if (out.length === 0) return null;
  const h = createHash("sha256");
  let start = 0;
  for (let i = 0; i <= out.length; i++) {
    if (i < out.length && out[i] !== 0) continue;
    const name = out.subarray(start, i);
    start = i + 1;
    if (name.length === 0) continue;
    h.update(name);
    try {
      h.update(createHash("sha256").update(readFileSync(Buffer.concat([Buffer.from(join(root, "/")), name]))).digest());
    } catch {
      h.update("?");
    }
  }
  return h.digest("hex");
}

function main(d: Payload): void {
  const ev = d.hook_event_name;
  let target: string | null = null;
  //   **One row per spelling** (2026-09-01, §3: both /code-review and /ultrareview once fell into 1 row, the last one winning)
  //   **綴りごとに 1 行**（2026-09-01、§3。/code-review と /ultrareview の両方が在ると 1 行に潰れ、最後のほうが勝った）
  const multi: [string, "review_recorded" | "review_unnamed"][] = [];

  if (ev === "PreToolUse") {
    const tool = d.tool_name;
    if (tool === "Agent") {
      const st = pyStr(toolInput(d).subagent_type);
      if (NAMED_AGENT.test(st)) multi.push(["Agent:" + cut(st, 40), "review_recorded"]);
      else if (unnamedAgents().includes(st)) multi.push(["Agent:" + cut(st, 40), "review_unnamed"]);
      if (multi.length) target = cut(pyStr(toolInput(d).description), 80);
    } else if (tool === "Skill") {
      const sk = pyStr(toolInput(d).skill);
      if (NAMED_SKILL.includes(sk)) multi.push(["Skill:" + sk, "review_recorded"]);
      else if (UNNAMED_SKILL.includes(sk)) multi.push(["Skill:" + sk, "review_unnamed"]);
      if (multi.length) target = cut(pyStr(toolInput(d).args), 80);
    }
  } else if (ev === "UserPromptSubmit") {
    let p = d.prompt;
    if (falsy(p)) p = "";
    if (typeof p !== "string") throw pyError("TypeError", `expected string or bytes-like object, got '${pyType(p)}'`);
    p = p.replace(PREFIX, "");
    //   **Only the first HEAD_LINES lines are read as a command**, leading blank lines dropped (2026-09-01: "\n/code-review high" counted
    //   0), and a code fence is not a command (a quoted line in a fence once counted as a start)
    //   **先頭 HEAD_LINES 行だけを命令として見る。** 先頭の空行は落とす（2026-09-01: "\n/code-review high" が 0 行だった）。
    //   コードブロックの中は命令ではない（その中の単独行を起動と数えた）
    const lines: string[] = [];
    let fence = false;
    for (const l of (p as string).replace(/^[\r\n \t]+/, "").split("\n").slice(0, HEAD_LINES)) {
      if (l.replace(LEAD_WS, "").startsWith("```")) { fence = !fence; continue; }
      if (!fence) lines.push(l);
    }
    const head = lines.join("\n");
    //   **Two spellings** (2026-09-01, stepped on): `<command-name>/code-review</command-name>` (started as a skill) and a bare
    //   `/code-review` (the built-in command). Only the first was read, and a review started the second way left 0 rows (candidate N-40)
    //   **綴りが 2 通りある**（2026-09-01、実測で踏んだ）: `<command-name>/code-review</command-name>`（スキルとして起こした形）と
    //   素の `/code-review`（組み込みの命令）。前者しか見ておらず、後者で起こした審査が 0 行だった（候補 N-40）
    const slash = SLASH.exec(head);
    for (const x of [...Array.from((p as string).matchAll(CMD), (m) => m[1]), ...(slash ? [slash[1]] : [])]) {
      if (x === "code-review") multi.push(["slash:code-review", "review_recorded"]);
      else if (x === "ultrareview") multi.push(["slash:ultrareview", "review_unnamed"]);
    }
  }

  if (!multi.length) return;
  const root = falsy(d.cwd) ? process.cwd() : d.cwd;
  let top = "";
  try {
    top = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: root as string, timeout: 10_000, stdio: ["ignore", "pipe", "ignore"] })
      .toString("utf-8").replace(new RegExp(`^[${PY_WS}]+|[${PY_WS}]+$`, "gu"), "");
  } catch { top = ""; }
  const repo = top ? basename(top) : null;
  const key = top ? contentKey(top) : null;
  for (const [form, rule] of multi) {
    if (rule === "review_recorded") record(d, "note", "review_recorded", { form, target, repo, key });
    else record(d, "note", "review_unnamed", { form, target, repo, key });
  }
}

//   Exported on its own line for a test that calls it in its own process. The contract test finds `function main(` at the start of a line
//   to break the gate on purpose, so the declaration stays as it is
//   同じ process の中で呼ぶ試験のために、別の行で export する。契約試験は門をわざと落とすために行頭の `function main(` を探すので、宣言はそのまま
export { main };

if (isEntry(import.meta.url)) await run(HOOK, main);
