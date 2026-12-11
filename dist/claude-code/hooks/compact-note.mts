// compact-note — write the state of the work to a letter before the conversation is compacted, and have it read again after. **Never stops.**
// compact-note —— 圧縮の前に仕事の状態を便に書き、圧縮の後にその便を読み直させる。**止めない。**
//
//   Why (2026-10-19, the day automatic compaction at 200k was set to save tokens). Compaction replaces the conversation with a summary, so
//   the details the user said, the files being touched and the letters being read are lost. The user cannot be asked to restart the terminal, so
//   it works through registry.json alone, without changing hooks.json (both PreCompact and SessionStart already go to dispatch).
//   なぜ（2026-10-19、トークン削減のため自動圧縮を 20 万で起こす設定を入れた）。圧縮は会話を要約に置き換えるので、利用者の言った細部・
//   触っていた file・読んでいた便が落ちる。利用者に端末での再起動は頼めないので、hooks.json は変えず registry.json の
//   配線だけで効く形にした（hooks.json は PreCompact・SessionStart とも受け口 dispatch に配線済み）。
//
//   PreCompact: write `<state>/compact/<session_id>.md`: the time, the trigger, cwd, the branch and HEAD, up to 10 of the user's own latest
//   words (600 characters each), up to 20 paths written lately, and up to 5 letters touched (`~/handoff/*.md`). **No failure stops the
//   compaction** (stdout stays empty). SessionStart (source=compact): put that file out as additionalContext within 2,000 characters,
//   with the path of the full text. Other sources: nothing.
//   PreCompact: `<状態の置き場>/compact/<session_id>.md` を書く。中身は時刻・trigger・cwd・枝と HEAD・直近の利用者自身の発言 10 件まで
//   （1 件 600 字で切る）・直近に書いた道 20 件まで・触れた便（`~/handoff/*.md`）5 件まで。**どんな失敗でも圧縮を止めない**（stdout は
//   空のまま）。SessionStart（source=compact）: その file を additionalContext として 2,000 字以内で出す（全文の道を添える）。ほかの
//   source では何もしない。
//
//   Only the user's own words count: tool results, system-reminders, task-notifications, cross-session-messages, hook and command output and
//   the compaction summary do not (the same shape as NOT_USER in the anchor gate's core, packages/core/src/anchor-gate.ts). **No secrets
//   are copied**: the name forms secret-guard stops are masked, and words holding what looks like a key's value are dropped. When the
//   masking cannot be loaded, no words are copied. The decision log gets only counts, never the words.
//   Split from peer-guard: the second of "when SessionStart gets one more job, split the gate" in peer-guard's idle_notice note.
//   利用者自身の発言だけを数える。道具の結果・system-reminder・task-notification・cross-session-message・hook や命令の出力・圧縮の要約は
//   数えない（形は錨の門の芯 `packages/core/src/anchor-gate.ts` の `NOT_USER` と同じ）。**機密を写さない。** secret-guard が止める名前の形は
//   伏せ、鍵の値らしい形が入った発言は落とす。伏せる器が読めなければ、発言は 1 件も写さない。判定の記録には数だけを書き、発言の文は書かない。
//   peer-guard から分けた門。peer-guard の `idle_notice` の註「SessionStart でやることがもう 1 つ増えたら、門を分ける」の 2 つ目。
//
//   Moved from compact-note.py to TS on 2026-10-31 (the sixteenth gate of the move, in the same branch as secret-guard, whose name check
//   it borrows). The behavior did not change. Python was matched: \s and str.strip() use Python's whitespace (PY_WS), \b and \S use
//   Unicode letters and digits, (?i:) also takes İ and ı for i, ſ for s and K (Kelvin) for k, lengths and cuts count code points, the
//   letter is read with Python's universal newlines ("\r\n" and "\r" become "\n"), the transcript tail is decoded with U+FFFD for bad
//   bytes, an error in reading the transcript is written as Python's repr (FileNotFoundError(2, 'No such file or directory')), and a
//   value that is not a string is written as Python's str().
//   Differences left on purpose, none reachable from what Claude Code sends: JSON with NaN or Infinity (in the payload or in a transcript
//   line; shared by every gate on lib/gate.mts), a transcript_path that is a number (Python opened it as a file descriptor), a value with
//   a lone surrogate, an object with integer-like keys in a tool input (the order in which letters are found), floats written by str()
//   (JSON does not keep 1.0 apart from 1), OSError numbers outside the table, the crash wording, and characters that are letters or
//   digits only in a newer Unicode than the Python's. Also, stdout is written as compact JSON (no spaces after , and :; the same
//   value, so Claude Code reads it the same).
//   2026-10-31 に compact-note.py から TS に移した（門の移し替えの 16 本目。名前の判定を借りる secret-guard と同じ枝で）。ふるまいは
//   変えていない。Python に合わせた: \s と str.strip() は Python の空白（PY_WS）、\b と \S は Unicode の字と数字、(?i:) は i に İ と ı、
//   s に ſ、k に K（ケルビン）も取る、長さと切り出しは符号位置で数える、便は Python の universal newlines で読む（「\r\n」と「\r」は「\n」）、
//   会話の記録の末尾は壊れた byte を U+FFFD にして読む、会話の記録を読めなかったときの文は Python の repr（FileNotFoundError(2, 'No such
//   file or directory')）、文字列でない値は Python の str() で書く。わざと残した違い（どれも Claude Code が送る入力からは届かない）:
//   NaN・Infinity を含む JSON（入力でも会話の記録の行でも。lib/gate.mts を使う門すべてに共通）、数の transcript_path（Python は
//   file descriptor として開いた）、対になっていない半分の文字（lone surrogate）を含む値、整数のような鍵を持つ道具の入力の object
//   （便を見つける順）、str() で書く小数（JSON は 1.0 と 1 を分けない）、表に無い OSError の番号、落ちたときの文、Python より新しい
//   Unicode でだけ字・数字になる字。ほかに、標準出力は詰めた JSON（, と : の後に空白が無い。値は同じなので Claude Code の読み方は変わらない）。
//
// Found by: the owner, who set automatic compaction at 200k on 2026-10-19 and wanted the details it drops kept in a letter and read again /
// 発見者: オーナー —— 2026-10-19 自動圧縮を 20 万で起こす設定を入れ、圧縮で落ちる細部を便に残して読み直させる
import { planDecisions } from "./lib/plans.mts";
import { spawnSync } from "node:child_process";
import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { emit, falsy, isEntry, PY_WS, recorder, run, state, stateDir, text, type Payload } from "./lib/gate.mts";

const HOOK = "compact-note";

export const DECISIONS = [
  "crash",   // the mechanism could not do its work / 機構が仕事をできなかった
  "deny",    // stopped (this gate never does; the six words are shared by every gate) / 止めた（この門は使わない。6 語は全フック共通）
  "idle",    // the premise does not hold / 前提が立たない
  "note",    // counted only (not judged) / 数えただけ（判定していない）
  "pass",    // judged and passed / 判定して通した
  "skip",    // out of scope (not judged) / 管轄外（判定しなかった）
] as const;

//   The branches of this gate (the `rule` field) / この門の枝（`rule` 欄）
export const RULES = [
  "wrote",            // wrote the letter before compaction / 圧縮の前に便を書いた
  "write_failed",     // could not write it (compaction is not stopped) / 便を書けなかった（圧縮は止めない）
  "injected",         // had it read again after compaction / 圧縮の後に便を読み直させた
  "no_note",          // after compaction, but no letter or an unreadable one / 圧縮の後だが、便が無い・読めない
  "not_compact",      // SessionStart, but not after compaction / SessionStart だが圧縮の後ではない
  "not_applicable",   // another event / 行事が違う
  "undeclared",            // a spelling outside the declaration / 宣言に無い綴りが来たとき
  "decision_undeclared",   // every gate declares the cross-cutting branches / 横断する枝は、どの門も宣言する
  "hook_crashed",
] as const;
export const record = recorder(HOOK, DECISIONS, RULES);   // exported for the contract test / 契約試験が払い出すため

const MAX_USER = 10;            // the user's words / 利用者の発言の件数
const USER_CHARS = 600;         // characters per one / 1 件の字数
const MAX_EDITS = 20;           // paths written / 書いた道の件数
const MAX_HANDOFF = 5;          // letters touched / 触れた便の件数
const PLAN_CHARS = 600;         // characters of one plan's decisions / 1 つの計画の決めの字数
const INJECT_CHARS = 2000;      // characters put out after compaction / 圧縮の後に出す字数
const TAIL_BYTES = 8_000_000;   // read this much from the end of the transcript (within dispatch's 10 seconds per gate) / 会話の記録は後ろからこれだけ読む

const S = `[${PY_WS}]`;
const W = "[\\p{L}\\p{N}_]";
//   Text that shows in the user's role but is not the user's own words (the same shape as NOT_USER in the anchor gate's core) /
//   会話の記録では利用者の役で載るが、利用者自身の言葉ではない文（錨の門の芯 `NOT_USER` と同じ形）
const NOT_USER = new RegExp(`^${S}*(?:<cross-session-message|<task-notification|<system-reminder|<command-|<local-command`
  + `|Caveat:|This session is being continued|\\[Request interrupted)`, "u");
//   A notice inside the words (system-reminder) is taken out of them / 利用者の発言の中に添えられた知らせは、発言から外す
const REMINDER = /<system-reminder>[\s\S]*?<\/system-reminder>/gu;
//   Python's (?i:) on these letters: i also takes İ and ı, s takes ſ, k takes K (Kelvin) / Python の (?i:)。i に İ・ı、s に ſ、k に K も取る
const ci = (w: string): string => Array.from(w).map((c) => ({ i: "[iIİı]", s: "[sSſ]", k: "[kKK]" } as Record<string, string>)[c]
  ?? `[${c}${c.toUpperCase()}]`).join("");
//   What looks like a key's value: words holding it are not copied (the key forms among
//   a skill checker's PII_PATTERNS) / 鍵の値らしい形。入っていれば、その発言は写さない（check_skill.py の PII_PATTERNS のうち鍵の形）
const SECRET_VALUE = new RegExp(`(?<!${W})(?:sk|pk|ghp|gho|ghs|github_pat|xox[baprs])[-_][A-Za-z0-9_-]{16,}`
  + `|(?<!${W})AKIA[0-9A-Z]{16}(?!${W})`
  + `|-----BEGIN [A-Z ]*PRIVATE KEY-----`
  + `|(?:${ci("api")}[_-]?${ci("key")}|${ci("secret")}|${ci("password")}|${ci("passwd")}|${ci("token")})${S}*[:=]${S}*['"]?[^'"${PY_WS}]{8,}`, "u");
const WORD = new RegExp(`[^${PY_WS}]+`, "gu");
const STRIP = new RegExp(`^${S}+|${S}+$`, "gu");
const strip = (s: string): string => s.replace(STRIP, "");
const RSTRIP = new RegExp(`${S}+$`, "u");
const cpLen = (s: string): number => Array.from(s).length;
const cp = (s: string, n: number): string => Array.from(s).slice(0, n).join("");   // Python's s[:n] / Python の s[:n]

/** An error that reads as Python's in the crash text ("<name>: <message>") / 落ちたときの文で Python と同じに読める例外 */
function pyError(name: string, message: string): Error {
  const e = new TypeError(message);
  e.name = name;
  return e;
}
const pyType = (v: unknown): string => Array.isArray(v) ? "list" : typeof v === "string" ? "str" : typeof v === "boolean" ? "bool"
  : typeof v === "number" ? (Number.isInteger(v) ? "int" : "float") : v === null || v === undefined ? "NoneType" : "dict";

/** Python's repr() of a str / Python の str の repr() */
function reprStr(s: string): string {
  const q = s.includes("'") && !s.includes("\"") ? "\"" : "'";
  let out = q;
  for (const c of s) {
    if (c === "\\" || c === q) out += "\\" + c;
    else if (c === "\n") out += "\\n";
    else if (c === "\r") out += "\\r";
    else if (c === "\t") out += "\\t";
    else if (c !== " " && /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{Zs}]/u.test(c)) {
      const n = c.codePointAt(0)!;
      out += n < 0x100 ? "\\x" + n.toString(16).padStart(2, "0") : n < 0x10000 ? "\\u" + n.toString(16).padStart(4, "0")
        : "\\U" + n.toString(16).padStart(8, "0");
    } else out += c;
  }
  return out + q;
}
/** Python's repr() of a JSON value / JSON の値の Python の repr() */
function pyRepr(v: unknown): string {
  if (v === null || v === undefined) return "None";
  if (typeof v === "boolean") return v ? "True" : "False";
  if (typeof v === "number") return String(v);
  if (typeof v === "string") return reprStr(v);
  if (Array.isArray(v)) return "[" + v.map(pyRepr).join(", ") + "]";
  return "{" + Object.entries(v as Payload).map(([k, x]) => reprStr(k) + ": " + pyRepr(x)).join(", ") + "}";
}
/** Python's str() of a JSON value / JSON の値の Python の str() */
const pyStr = (v: unknown): string => typeof v === "string" ? v : pyRepr(v);

//   Python's OSError subclasses for the errors that reading and writing meet / 読み書きで出会う OSError を Python の名と文で
const OS_ERRORS: Record<string, [string, number, string]> = {
  ENOENT: ["FileNotFoundError", 2, "No such file or directory"],
  EACCES: ["PermissionError", 13, "Permission denied"],
  EPERM: ["PermissionError", 1, "Operation not permitted"],
  EEXIST: ["FileExistsError", 17, "File exists"],
  ENOTDIR: ["NotADirectoryError", 20, "Not a directory"],
  EISDIR: ["IsADirectoryError", 21, "Is a directory"],
  ELOOP: ["OSError", 62, "Too many levels of symbolic links"],
  ENAMETOOLONG: ["OSError", 63, "File name too long"],
  EBADF: ["OSError", 9, "Bad file descriptor"],
};
/** Python's repr() of an exception / 例外の Python の repr() */
function reprError(e: unknown): string {
  const code = (e as { code?: unknown })?.code;
  if (typeof code === "string" && OS_ERRORS[code]) {
    const [name, n, msg] = OS_ERRORS[code];
    return `${name}(${n}, ${reprStr(msg)})`;
  }
  if (e instanceof Error) return `${e.name}(${reprStr(e.message)})`;
  return reprStr(String(e));
}

/** The letter's path. Only letters, digits, "-" and "_" are kept from session_id (it never leaves the folder) /
 *  便の道。session_id の字は英数・`-`・`_` だけ残す（道の外へ出さない） */
function noteKey(d: Payload): string {
  const sid = pyStr(falsy(d.session_id) ? "" : d.session_id).replace(/[^A-Za-z0-9_-]/gu, "") || "unknown";
  return sid + ".md";
}
//   The letter lives in the state store (lib/gate.mts state(): files by default). The path shown to the agent is the file's place under
//   the default store; a harness with another store shows its own way to read it again /
//   便は状態の置き場に（既定は file）。体に見せる道は既定の置き場の file の場所。別の置き場のハーネスは、読み直す道を自分で見せる
const FOLDER = "compact";
const notePath = (d: Payload): string => join(stateDir(), FOLDER, noteKey(d));

/** secret-guard's name check, or null when it cannot be loaded (then no words are copied) /
 *  secret-guard の名前の判定を借りる。読めなければ null（発言を写さない側へ倒す） */
async function secretChecker(): Promise<((t: string) => boolean) | null> {
  try {
    //   secret-guard is maynae's file taken in under vendor/ since 2026-12-03 / 2026-12-03 から vendor/ の取り込み
    const m = await import("./secret-guard.mts");
    return typeof m.isSecretPath === "function" ? m.isSecretPath : null;
  } catch {
    return null;
  }
}

/** The words with secrets masked, or null when they hold what looks like a key's value (then they are dropped) /
 *  機密を伏せた文。鍵の値らしい形があれば null（その発言は落とす） */
function scrub(s: string, isSecret: (t: string) => boolean): string | null {
  if (SECRET_VALUE.test(s)) return null;
  return s.replace(WORD, (w) => isSecret(w) ? "〔伏せた〕" : w);
}

/** The last TAIL_BYTES of the transcript, split into lines (the first line, read from its middle, is dropped) /
 *  会話の記録の後ろ TAIL_BYTES を行に割る（途中から読んだ頭の 1 行は捨てる） */
function lines(path: unknown): string[] {
  if (typeof path !== "string") {
    if (typeof path === "number" && Number.isInteger(path)) throw Object.assign(new Error("Bad file descriptor"), { code: "EBADF" });
    throw pyError("TypeError", `expected str, bytes or os.PathLike object, not ${pyType(path)}`);
  }
  if (path.includes("\0")) throw pyError("ValueError", "embedded null byte");
  const fd = openSync(path, "r");
  try {
    const size = fstatSync(fd).size;
    const start = Math.max(0, size - TAIL_BYTES);
    const buf = Buffer.alloc(size - start);
    let got = 0;
    while (got < buf.length) {
      const n = readSync(fd, buf, got, buf.length - got, start + got);
      if (n <= 0) break;
      got += n;
    }
    const ls = new TextDecoder("utf-8", { ignoreBOM: true }).decode(buf.subarray(0, got)).split("\n");
    return size > TAIL_BYTES ? ls.slice(1) : ls;
  } finally {
    closeSync(fd);
  }
}

/** Python's `(x or {}).get(k)`: a truthy value that is not an object throws AttributeError / 真で object でない値は Python と同じく落ちる */
function get(x: unknown, k: string): unknown {
  if (falsy(x)) return undefined;
  if (typeof x !== "object" || Array.isArray(x)) throw pyError("AttributeError", `'${pyType(x)}' object has no attribute 'get'`);
  return (x as Payload)[k];
}
const isDict = (x: unknown): x is Payload => !!x && typeof x === "object" && !Array.isArray(x);

function contentText(c: unknown): string {
  if (typeof c === "string") return c;
  if (Array.isArray(c)) return c.filter((x) => isDict(x) && x.type === "text").map((x) => pyStr(falsy(x.text) ? "" : x.text)).join("\n");
  return "";
}

/** The user's own words, or null when the line is not theirs / 利用者自身の発言の文。利用者のものでなければ null */
function userText(d: Payload): string | null {
  if (d.type !== "user" || !falsy(d.isSidechain) || "toolUseResult" in d || !falsy(d.isCompactSummary)) return null;
  const c = get(d.message, "content");
  if (Array.isArray(c) && c.length && c.every((x) => isDict(x) && x.type === "tool_result")) return null;
  const origin = d.origin;
  if (isDict(origin) || (d.turnOrigin !== undefined && d.turnOrigin !== null)) {
    const who = isDict(origin) ? origin.kind : d.turnOrigin;
    if (who !== "human" || !falsy(d.isMeta)) return null;
  } else if (!falsy(d.isMeta)) return null;
  let t = contentText(c);
  if (NOT_USER.test(t)) return null;
  t = strip(t.replace(REMINDER, ""));
  return t || null;
}

/** Python's reversed() over a JSON value: a list's items, an object's keys, a string's characters; anything else throws /
 *  JSON の値を Python の reversed() と同じに回す */
function pyReversed(v: unknown): unknown[] {
  if (Array.isArray(v)) return [...v].reverse();
  if (typeof v === "string") return Array.from(v).reverse();
  if (isDict(v)) return Object.keys(v).reverse();
  throw pyError("TypeError", `'${pyType(v)}' object is not reversible`);
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
//   Python's os.path.expanduser("~"): HOME without its trailing "/" (or "/") / Python の os.path.expanduser("~")
const home = (): string => (process.env.HOME ?? homedir()).replace(/\/+$/u, "") || "/";

/** From the transcript: (words, paths written, letters touched), each newest first / 会話の記録から (発言, 書いた道, 触れた便)。どれも新しい順 */
function gather(path: unknown, handoffDir: string): [string[], string[], string[]] {
  const users: string[] = [], edits: string[] = [], handoffs: string[] = [];
  //   `~/handoff/`, `$HOME/handoff/`, the absolute home path, and HANDOFF_DIR when the place is changed. Glob words (`*.md`) do not count
  //   `~/handoff/`・`$HOME/handoff/`・家の絶対の道、と `HANDOFF_DIR`（置き場を差し替えたとき）。glob の語（`*.md`）は数えない
  const h = home();
  const word = `/[^${PY_WS}'"\`<>|;&()*?\\[\\]{}$]+?\\.md`;
  const roots = [`(?:~|\\$HOME|${escapeRe(h)})/handoff`];
  if (resolve(handoffDir) !== (h === "/" ? "/handoff" : h + "/handoff")) roots.push(escapeRe(resolve(handoffDir)));
  const hd = new RegExp("(?:" + roots.join("|") + ")" + word, "gu");
  for (const line of lines(path).reverse()) {
    if (!strip(line)) continue;
    let d: unknown;
    try { d = JSON.parse(line); } catch { continue; }
    if (!isDict(d)) continue;
    if (users.length < MAX_USER) {
      const t = userText(d);
      if (t !== null) users.push(t);
    }
    if (d.type !== "assistant" || !falsy(d.isSidechain)) continue;
    const content = get(d.message, "content");
    for (const x of pyReversed(falsy(content) ? [] : content)) {
      if (!isDict(x) || x.type !== "tool_use") continue;
      const inp = falsy(x.input) ? {} : x.input;
      if (x.name === "Write" || x.name === "Edit" || x.name === "NotebookEdit") {
        const fp = get(inp, "file_path");
        const p = falsy(fp) ? get(inp, "notebook_path") : fp;
        if (typeof p === "string" && p && !edits.includes(p) && edits.length < MAX_EDITS) edits.push(p);
      }
      if (handoffs.length < MAX_HANDOFF) {
        for (const m of JSON.stringify(inp).matchAll(hd)) {
          const r = m[0].replaceAll("$HOME", h);
          const p = r.startsWith("~/") ? h.replace(/\/$/u, "") + r.slice(1) : r;
          if (!handoffs.includes(p) && handoffs.length < MAX_HANDOFF) handoffs.push(p);
        }
      }
    }
  }
  return [users, edits, handoffs];
}

/** (branch, short HEAD), or null without git / (枝, HEAD の頭)。git が無ければ null */
function gitState(cwd: unknown): [string, string] | null {
  if (typeof cwd !== "string") return null;   // Python's subprocess fails on it, inside the try / Python の subprocess がそこで落ちる（try の中）
  try {
    const go = (...a: string[]) => spawnSync("git", ["-C", cwd, "rev-parse", ...a], { encoding: "utf8", timeout: 3000 });
    const b = go("--abbrev-ref", "HEAD");
    const hd = go("--short", "HEAD");
    if (b.error || hd.error || b.status !== 0 || hd.status !== 0) return null;
    return [strip(b.stdout), strip(hd.stdout)];
  } catch {
    return null;
  }
}

/** The letter and the counts for the decision log / 便の本文と、判定の記録に書く数 */
async function build(d: Payload): Promise<[string, Record<string, number>]> {
  const cwd = falsy(d.cwd) ? process.cwd() : d.cwd;
  const tp = falsy(d.transcript_path) ? "" : d.transcript_path;
  let users: string[] = [], edits: string[] = [], handoffs: string[] = [], why: string | null = null;
  try {
    [users, edits, handoffs] = gather(tp, process.env.HANDOFF_DIR || (home() === "/" ? "/handoff" : home() + "/handoff"));
  } catch (e) {
    why = cp(reprError(e), 200);
  }
  const isSecret = await secretChecker();
  let dropped = 0;
  if (isSecret === null) {
    dropped = users.length;
    users = [];
  } else {
    const kept: string[] = [];
    for (const u of users) {
      const s = scrub(u, isSecret);
      if (s === null) dropped += 1;
      else kept.push(cpLen(s) <= USER_CHARS ? s : cp(s, USER_CHARS) + "…");
    }
    users = kept;
  }
  //   Paths go through the masking too (review C1: Write and Edit paths went into the letter as they were, including paths secret-guard stopped)
  //   道も伏せる側に通す（査読 C1: Write・Edit の道は字のまま便と注記に出ていた。secret-guard が止めた書き込みの道も載る）
  edits = edits.filter((p) => isSecret !== null && !isSecret(p));
  handoffs = handoffs.filter((p) => isSecret !== null && !isSecret(p));
  const now = new Date();
  const p2 = (n: number) => String(Math.abs(n)).padStart(2, "0");
  const off = -now.getTimezoneOffset();
  const at = `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())} ${p2(now.getHours())}:${p2(now.getMinutes())}:${p2(now.getSeconds())} `
    + `${off >= 0 ? "+" : "-"}${p2(Math.trunc(off / 60))}${p2(off % 60)}`;
  const out = [text("compact-note.title"), "",
    `- ${text("compact-note.at")}: ${at}`,
    `- trigger: ${falsy(d.trigger) ? "?" : pyStr(d.trigger)}`,
    `- cwd: ${pyStr(cwd)}`];
  const g = gitState(cwd);
  if (g) out.push(`- ${text("compact-note.branch")}: ${g[0]} @ ${g[1]}`);
  if (why) out.push(`- ${text("compact-note.unreadable", { why })}`);
  //   The decisions of the plans in progress (lib/plans.mts), near the head: the note put in after compaction is cut at INJECT_CHARS
  //   (2026-12-11, a decision that lived only in a letter was forgotten after compaction)
  //   進行中の計画の決め（lib/plans.mts）。頭の近くに置く: 圧縮の後に差し込む便は INJECT_CHARS で切れる（2026-12-11、便にしか無い決めが圧縮の後に忘れられた）
  let plans = 0;
  try {
    const ps = planDecisions(typeof cwd === "string" ? cwd : "");
    if (ps.length) out.push("", "## " + text("compact-note.plans"));
    for (const p of ps) {
      const t = p.text === null ? `(${p.why})` : isSecret === null ? null : scrub(p.text, isSecret);
      if (t === null) continue;
      out.push("", `### ${p.name}`, p.source, cpLen(t) <= PLAN_CHARS ? t : cp(t, PLAN_CHARS) + "…");
      plans += 1;
    }
  } catch (e) {
    out.push("", "## " + text("compact-note.plans"), text("compact-note.plans_unreadable", { why: cp(reprError(e), 200) }));
  }
  const none = text("compact-note.none");
  out.push("", "## " + text("compact-note.handoffs"), ...(handoffs.length ? handoffs.map((p) => `- ${p}`) : [none]));
  out.push("", "## " + text("compact-note.edits"), ...(edits.length ? edits.map((p) => `- ${p}`) : [none]));
  out.push("", "## " + text("compact-note.users"));
  if (dropped) out.push(text("compact-note.dropped", { n: dropped }));
  users.forEach((u, i) => out.push("", `### ${i + 1}`, u));
  if (!users.length) out.push(none);
  return [out.join("\n") + "\n", { users: users.length, dropped, edits: edits.length, handoffs: handoffs.length, plans }];
}

async function main(d: Payload): Promise<void> {
  const event = falsy(d.hook_event_name) ? "" : d.hook_event_name;
  if (event === "PreCompact") {
    //   **No failure stops the compaction.** Nothing is printed here / **どんな失敗でも圧縮を止めない。** ここでは何も出さない
    let body: string, counts: Record<string, number>;
    try {
      [body, counts] = await build(d);
      state().write(FOLDER, noteKey(d), body);
    } catch (e) {
      record(d, "crash", "write_failed", { why: cp(reprError(e), 200) });
      return;
    }
    record(d, "note", "wrote", { ...counts, trigger: d.trigger ?? null, chars: cpLen(body) });
    return;
  }
  if (event !== "SessionStart") {
    record(d, "skip", "not_applicable");
    return;
  }
  if (d.source !== "compact") {
    record(d, "skip", "not_compact", { source: d.source ?? null });
    return;
  }
  const p = notePath(d);
  //   Bytes that are not UTF-8 are a crash, as Python's strict text mode was (read() throws on them) /
  //   UTF-8 でない字は落ちる（Python の厳しい text mode と同じ。read() が例外を出す）
  const raw = state().read(FOLDER, noteKey(d));
  if (raw === null) {
    record(d, "idle", "no_note");
    return;
  }
  //   Python's text mode: strict UTF-8 (a bad byte is a crash) and universal newlines / Python の text mode。厳しい UTF-8 と universal newlines
  const body = raw.replace(/\r\n?/gu, "\n");
  const head = text("compact-note.inject_head", { path: p }) + "\n\n";
  const more = "\n\n" + text("compact-note.inject_more", { path: p });
  const room = INJECT_CHARS - cpLen(head);
  const t = head + (cpLen(body) <= room ? body : cp(body, Math.max(0, room - cpLen(more))).replace(RSTRIP, "") + more);
  record(d, "note", "injected", { chars: cpLen(t), cut: cpLen(body) > room });
  emit({ note: { event: "SessionStart", text: t } });
}
export { main };

//   Run only as the entry (lib/gate.mts compares the real paths). A crash closes (lib/gate.mts run)
//   入口のときだけ走る（実の道で比べるのは lib/gate.mts）。落ちたら閉じる（lib/gate.mts の run）
if (isEntry(import.meta.url)) await run(HOOK, main);
