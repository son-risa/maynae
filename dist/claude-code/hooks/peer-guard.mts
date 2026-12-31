// peer-guard — **stop review-type bodies at the call site: the part a definition file cannot prevent.**
// peer-guard —— **査読型の体の起動を、呼び出し側で止める。定義ファイルでは防げない部分。**
//
//   Moved from peer-guard.py on 2026-11-05 (the 30th gate moved to TS). The rules and the order of the checks are the same; the long
//   history of each rule stays in git (peer-guard.py up to 0.65.x) and in the project the gate came from.
//   2026-11-05 に peer-guard.py から移した（門の移し替えの 30 本目）。規則と検査の順は同じ。規則ごとの長い経緯は git（0.65.x までの
//   peer-guard.py）と、この門の出どころの project に残る。
//
//   A rule written down is not kept (a long-running leader broke its own rule 8 times, 2026-08-16). **A hook does not reread; it is
//   there every time.** / 規約に書いても守られない。**フックは読み直さない。毎回そこに居る。**
//
//   条1 (PreToolUse)  **no `name`** for a body that declares `tools:`. A named subagent is put on other agents' rosters and its output is
//                     not returned; and **`name` alone switches `tools:` off** (a read-only body got Bash, Write and Agent; measured).
//                     名前を渡させない。名前つきの体は名簿に載り、出力が返らず、`tools:` の制限が外れる（実測）。
//   条2 (Pre + Post)  **no launch the gatekeeper has not passed.** PostToolUse reads the gatekeeper's verdict and ties it to the hash of the
//                     task text (`<<<TASK … TASK>>>`); PreToolUse stops a body with no LAUNCH for that hash. Changing one character of the
//                     task changes the hash. Cut by cost (`cost_kt` in the body's file), not by a list of exemptions (an outside review, 2026-08-18).
//                     門番を通していない起動を止める。課題文のハッシュに結びつける。費用で切る（免除の一覧は持たない）。
//   条3 (Post + Stop) **no merging by yourself**: two or more bodies done on the same hash with no clusterer stop the turn.
//                     突き合わせを自分でさせない（同じハッシュで 2 体以上が未処理なら止める）。
//   条4〜条6          two bodies at most; the gatekeeper twice; verdicts expire (GATE_TTL). / 2 体まで・門番は 2 回・判定は時間で切れる。
//   条7               material carries the task's hash (`<<<FOUND hash=…`); foreign material is stopped. / 材料の札が違えば止める。
//   条8 (Post + Stop) a report that claims observations with no tool call in the decision log stops the turn. / 裏づけの無い申告を止める。
//   条9               the clusterer gets the bodies' text, not a summary (the tail must be there). / 要約だけを渡させない（尾で見る）。
//   条10 (Start+Stop) heavy runtimes started and left running stop the turn (`allow VM` passes). / 起こした実行系を止めずに終わらせない。
//   条11              a review round goes on only when the round counter says continue (`FOLLOWS:`). Past the advice: the user's word
//                     (`allow ROUND`, `ROUND off`), or a written reason (`ANOTHER ROUND:`), which the user is told. /
//                     査読の巡は助言を見て続ける。助言を越えるのは、利用者の語か、理由の行（利用者に知らせる）。
//   条12              a change review names the files to read first (`FIRST:`), pastes no diff and stays short. / 変更の査読の課題文の形。
//   条13              before the gatekeeper runs, the records are searched by machine; the lines found are handed over when it starts. / 記録を探して置き、門番が始まるときに渡す。
//
//   Fail closed: **a crash closes** under the event name the Python gate used (an empty event name reads as PreToolUse; Stop and
//   SubagentStop block unless stop_hook_active). / 失敗方針は閉じる（行事名が空なら PreToolUse と読む）。
//
//   **Python's regular expressions, kept in JS** (the same as the other TS gates): `\w`, `\b` → `[\p{L}\p{N}_]` and look-arounds; `\s`,
//   `\S` → PY_WS; `\d` → `\p{Nd}`; `.` → `[^\n]`; `^`/`$` of re.M → look-arounds on "\n" only; re.I's `i` also takes "ı" and "İ";
//   lengths in code points. / **Python の正規表現を JS で保つ**（ほかの TS の門と同じ）。
// 発見者: 別セッション —— すべて外部の指摘（別の査読のセッション）。いずれも実測で確定
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, statSync, unlinkSync, writeFileSync, appendFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { emit, close, deny, falsy, isEntry, noteCrash, nsList, observing, pyDumps, pyInt, PY_WS, recorder, run, stamp, stateDir, text, UTF8, type Payload } from "./lib/gate.mts";
import { isDict, pyError, pyExists, pyExpanduser, pyGet, pyIsdir, pyIsfile, pyIter, pyJoin, pyJsonParse, pyRound1, pyFixed1, pyStr, pyStrip, pyType } from "./push-guard.mts";

const HOOK = "peer-guard";
const W = "\\p{L}\\p{N}_";
const NB = `(?<![${W}])`;               // Python's \b before a word character / 語の字の前の \b
const NA = `(?![${W}])`;                // Python's \b after a word character / 語の字の後の \b
const S = `[${PY_WS}]`;                  // Python's \s / Python の \s
const D = "\\p{Nd}";                     // Python's \d (any decimal digit) / Python の \d（どの十進数字も）
const LS = "(?<![^\\n])";                // ^ of re.M: the start or after "\n" only / re.M の ^（先頭か "\n" の後だけ）
const LE = "(?![^\\n])";                 // $ of re.M: the end or before "\n" only / re.M の $（末尾か "\n" の前だけ）
const I = "[iIıİ]";                       // re.I's "i" (Python also takes ı and İ) / re.I の i（Python は ı・İ も取る）

// ---- small Python pieces / Python の小さな部品 ----
const cps = (s: string): string[] => Array.from(s);
const cpLen = (s: string): number => cps(s).length;
const cut = (s: string, n: number): string => cps(s).slice(0, n).join("");
/** `v[:n]` of a JSON value (a str by code points, a list by items) / JSON の値の `v[:n]` */
function pySlice(v: unknown, n: number): unknown {
  if (typeof v === "string") return cut(v, n);
  if (Array.isArray(v)) return v.slice(0, n);
  throw pyError("TypeError", `'${pyType(v)}' object is not subscriptable`);
}
/** len(v) / len(v) */
function pyLen(v: unknown): number {
  if (typeof v === "string") return cpLen(v);
  if (Array.isArray(v)) return v.length;
  if (isDict(v)) return Object.keys(v).length;
  throw pyError("TypeError", `object of type '${pyType(v)}' has no len()`);
}
/** Python's `==` of two JSON values (1 == 1.0 == True) / Python の `==`（1 == 1.0 == True） */
function pyEq(a: unknown, b: unknown): boolean {
  const num = (x: unknown): number | null => (typeof x === "number" ? x : typeof x === "boolean" ? Number(x) : null);
  const na = num(a), nb = num(b);
  if (na !== null || nb !== null) return na !== null && nb !== null && na === nb;
  if (a === null || b === null || typeof a === "string" || typeof b === "string") return a === b;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => pyEq(x, b[i]));
  if (isDict(a) && isDict(b)) {
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && pyEq(a[k], b[k]));
  }
  return false;
}
/** `x in <set of str>`: an unhashable value fails, as in Python / str の集合への `in`（ハッシュできない値は落ちる） */
function inSet(set: Set<string>, v: unknown): boolean {
  if (Array.isArray(v) || isDict(v)) throw pyError("TypeError", `unhashable type: '${pyType(v)}'`);
  return typeof v === "string" && set.has(v);
}
/** The text a regular expression may search: Python fails on a value that is not a str / 正規表現にかける字（str でなければ落ちる） */
function reText(v: unknown): string {
  if (typeof v !== "string") throw pyError("TypeError", `expected string or bytes-like object, got '${pyType(v)}'`);
  return v;
}
/** `sep.join(xs)`: every item must be a str / `sep.join(xs)`（どれも str でなければ落ちる） */
function pyJoinStr(sep: string, xs: unknown): string {
  const it = pyIter(xs);
  it.forEach((x, i) => { if (typeof x !== "string") throw pyError("TypeError", `sequence item ${i}: expected str instance, ${pyType(x)} found`); });
  return (it as string[]).join(sep);
}
/** sorted() of strs: by code point / code point の順 */
function pySorted(xs: Iterable<string>): string[] {
  return [...xs].sort((a, b) => {
    const x = Array.from(a, (c) => c.codePointAt(0)!), y = Array.from(b, (c) => c.codePointAt(0)!);
    for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] - y[i];
    return x.length - y.length;
  });
}
/** str.encode("utf-8"): a lone surrogate fails, as in Python / 対の無いサロゲートは落ちる */
function utf8(s: string): Buffer {
  if (/\p{Cs}/u.test(s)) throw pyError("UnicodeEncodeError", "'utf-8' codec can't encode character: surrogates not allowed");
  return Buffer.from(s, "utf8");
}
const sha16 = (s: string): string => createHash("sha256").update(utf8(s)).digest("hex").slice(0, 16);
/** float() of an env value (spaces, "_" between digits, inf, nan) / 環境変数の float() */
function pyFloat(v: string): number {
  const t = pyStrip(v).replace(/(?<=\d)_(?=\d)/gu, "");
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/u.test(t)) return Number(t);
  if (/^[+-]?(?:inf|infinity)$/iu.test(t)) return t.startsWith("-") ? -Infinity : Infinity;
  if (/^[+-]?nan$/iu.test(t)) return NaN;
  throw pyError("ValueError", `could not convert string to float: '${v}'`);
}
/** int(x) of a JSON value or a float (truncates) / JSON の値・float の int() */
function pyIntOf(v: unknown): number {
  if (typeof v === "boolean") return Number(v);
  if (typeof v === "number") {
    if (Number.isNaN(v)) throw pyError("ValueError", "cannot convert float NaN to integer");
    if (!Number.isFinite(v)) throw pyError("OverflowError", "cannot convert float infinity to integer");
    return Math.trunc(v);
  }
  if (typeof v === "string") return pyInt(v);
  throw pyError("TypeError", `int() argument must be a string, a bytes-like object or a real number, not '${pyType(v)}'`);
}
/** `a - b` where both are numbers (bool counts as int) / 数の引き算（bool は int） */
function pyNum(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return Number(v);
  throw pyError("TypeError", `unsupported operand type(s) for -: 'float' and '${pyType(v)}'`);
}
const now = (): number => Date.now() / 1000;
/** An OSError from node's fs (kept apart from a decoding error, which Python does not catch as OSError) /
 *  node の fs の失敗を OSError として包む（Python が OSError で捕らえない字の誤りと分ける） */
function osErr(e: unknown): never {
  const code = (e as { code?: string }).code ?? "";
  throw pyError(code === "ENOENT" ? "FileNotFoundError" : "OSError", e instanceof Error ? e.message : String(e), "os");
}
const isOs = (e: unknown): boolean => (e as { kind?: string }).kind === "os";
/** Universal newlines of Python's text mode / Python の文字の読みの改行の直し */
const uni = (s: string): string => s.replace(/\r\n?/gu, "\n");
/** io.open(path, encoding="utf-8").read() / 全体を読む（字の誤りは落ちる） */
function readText(p: string): string {
  let b: Buffer;
  try { b = readFileSync(p); } catch (e) { osErr(e); }
  try { return uni(UTF8.decode(b!)); } catch { throw pyError("UnicodeDecodeError", "'utf-8' codec can't decode bytes"); }
}
/** f.read(n) of io.open(path, encoding="utf-8"): read in 8192-byte pieces until n characters, as Python's text layer does /
 *  先頭 n 字（Python の文字の層と同じく 8192 byte ずつ読む） */
function readHead(p: string, n: number): string {
  let fd: number;
  try { fd = openSync(p, "r"); } catch (e) { osErr(e); }
  const dec = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let out = "";
  try {
    const buf = Buffer.alloc(8192);
    for (;;) {
      let got: number;
      try { got = readSync(fd!, buf, 0, 8192, null); } catch (e) { osErr(e); }
      try { out += got! ? dec.decode(buf.subarray(0, got!), { stream: true }) : dec.decode(); } catch (e) {
        if (isOs(e)) throw e;
        throw pyError("UnicodeDecodeError", "'utf-8' codec can't decode bytes");
      }
      if (!got! || cpLen(uni(out)) >= n) break;
    }
  } finally { closeSync(fd!); }
  return cut(uni(out), n);
}
const loadJson = (p: string): unknown => pyJsonParse(readText(p));
function writeJson(p: string, v: unknown): void { writeFileSync(p, pyDumps(v)); }
/** glob.glob(dir + "/*" + suffix): the names that do not start with "." / ドットで始まらない名前（Python の glob） */
function globIn(dir: string, suffix: string, dirsOnly = false): string[] {
  let names: string[];
  try { names = readdirSync(dir); } catch { return []; }
  return names.filter((x) => !x.startsWith(".") && x.endsWith(suffix) && (suffix ? x.length >= suffix.length : true))
    .map((x) => join(dir, x)).filter((x) => !dirsOnly || pyIsdir(x));
}
const lexists = (p: string): boolean => { try { statSync(p, { throwIfNoEntry: true }); return true; } catch { try { readdirSync(dirname(p)); return readdirSync(dirname(p)).includes(basename(p)); } catch { return false; } } };

// ---- the settings, read when the gate starts (a broken value crashes and closes, as in Python) /
//      設定（門の始めに読む。壊れた値は Python と同じく落ちて閉じる） ----
type Cfg = { state: string; LOG: string; TAIL_HOURS: number; TAIL_MAX: number; GATE_DIR: string; GATE_TTL: number; TASK_MAX_CHARS: number;
  REVIEW_DIR: string; GATE_COST_KT: number; PENDING: string; RELAY: string; UNBACKED_DIR: string };
let C: Cfg;
const envInt = (k: string, dflt: number): number => (k in process.env ? pyInt(process.env[k]!) : dflt);
export function settings(): Cfg {
  const state = stateDir();
  const LOG = process.env.MAYNAE_GUARD_LOG ?? join(state, "guard.jsonl");
  //   **Do not read the decision log from the top** (2026-09-30): from the end, by text, until TAIL_HOURS old (the limit is a guard rail) /
  //   **判定の記録を頭から全部読まない。** 後ろから字で絞り、TAIL_HOURS より古い行に届いたら「無い」と決める（上限は安全柵）
  const TAIL_HOURS = pyFloat(process.env.MAYNAE_PEER_TAIL_HOURS ?? "6");
  const TAIL_MAX = pyInt(process.env.MAYNAE_PEER_TAIL_MAX ?? String(1024 * 1024 * 1024));
  const GATE_DIR = process.env.MAYNAE_GATE_DIR ?? join(state, "gate");
  //   **Verdicts expire by time**: the task text does not change when the material does / 判定は時間で切る（資料が変わっても課題文は同じ）
  const GATE_TTL = envInt("MAYNAE_GATE_TTL_SEC", 6 * 3600);
  const TASK_MAX_CHARS = envInt("MAYNAE_TASK_MAX_CHARS", 4000);
  const REVIEW_DIR = process.env.MAYNAE_REVIEW_DIR ?? join(state, "review");
  //   **条2 is cut by cost, not by who** (an outside review, 2026-08-18: a rule that needs a list of exemptions names the wrong target) /
  //   条2 は身元ではなく費用で切る。宣言が無ければ課す
  const GATE_COST_KT = envInt("MAYNAE_GATE_COST_KT", 100);
  return { state, LOG, TAIL_HOURS, TAIL_MAX, GATE_DIR, GATE_TTL, TASK_MAX_CHARS, REVIEW_DIR, GATE_COST_KT,
    PENDING: join(state, "pending"), RELAY: join(state, "relay"),
    //   Tied to the decision log file (next to it), so a test or an arm with its own decision log has its own too / 判定の記録の隣（判定の記録を分けると一緒に分かれる）
    UNBACKED_DIR: LOG + ".unbacked" };
}

//   **A few old lines in a row decide** (a review): one old line near the end must not decide "0" / 古い行が続いたら決める
export const OLD_RUN = 3;
//   **With or without the space after the colon** (2026-11-29): the dispatcher writes its rows with JSON.stringify ("at":"…"), the other
//   gates with a space. 1,088 of 1,438,040 rows of this Mac's decision log had no space and were not read as times /
//   **コロンの後の空白は有っても無くても読む**（2026-11-29）: 振り分け役は JSON.stringify で書き（"at":"…"）、ほかの門は空白を入れる。
//   この Mac の判定の記録 1,438,040 行のうち 1,088 行が空白なしで、時刻として読まれていなかった
const AT_RE = /"at": ?"([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})([+-])([0-9]{2})([0-9]{2})"/u;
const MDAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
/** The time of one decision log line (UNIX seconds), or null (strptime's checks) / 判定の記録の 1 行の時刻（読めなければ null） */
export function atEpoch(raw: string): number | null {
  const m = AT_RE.exec(raw);
  if (!m) return null;
  const [y, mo, dd, hh, mi, ss, sg, zh, zm] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]), m[7], Number(m[8]), Number(m[9])];
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  if (y < 1 || mo < 1 || mo > 12 || dd < 1 || dd > (mo === 2 && leap ? 29 : MDAYS[mo - 1]) || hh > 23 || mi > 59 || ss > 61 || zm > 59) return null;
  if (ss > 59) return null;
  const off = (sg === "-" ? -1 : 1) * (zh * 3600 + zm * 60);
  if (Math.abs(off) >= 86400) return null;
  const t = new Date(0);
  t.setUTCFullYear(y, mo - 1, dd);
  t.setUTCHours(hh, mi, ss, 0);
  return t.getTime() / 1000 - off;
}

/** The unbacked claims of a session, a small file per session (Stop reads it without reading the decision log) / セッションごとの小さい file */
export function unbackedPath(session: unknown): string {
  return join(C.UNBACKED_DIR, pyStr(session).replace(/[^A-Za-z0-9_.-]/gu, "_") + ".jsonl");
}

/** Read the decision log **from the end** for one line holding `needle` and passing `pred`. A line older than `since` (OLD_RUN in a row)
 *  decides **none (false)**; the top reached: false. **The guard rail reached before `since`: null** (cannot tell) /
 *  判定の記録を**後ろから**読み、needle を含み pred に合う行を 1 つ返す。since より古い行に届いたら**無い（false）**。安全柵まで読んで since に
 *  届かなければ null（判じられない） */
export function tailFind(logPath: string, needle: string, pred: (r: unknown) => boolean, maxBytes: number | null = null,
  since: number | null = null): unknown {
  const max = maxBytes === null ? C.TAIL_MAX : maxBytes;
  let fd: number;
  try { fd = openSync(logPath, "r"); } catch { return false; }
  try {
    let size: number;
    try { size = statSync(logPath).size; } catch { return false; }
    if (statSync(logPath).isDirectory()) return false;
    const nd = Buffer.from(needle, "latin1");
    let pos = size, carry = Buffer.alloc(0), read = 0, old = 0;
    while (pos > 0) {
      if (read >= max) return null;
      const step = Math.min(1 << 20, pos);
      pos -= step;
      const buf = Buffer.alloc(step);
      readSync(fd!, buf, 0, step, pos);
      const all = Buffer.concat([buf, carry]);
      const lines: Buffer[] = [];
      let at = 0;
      for (;;) {
        const k = all.indexOf(0x0a, at);
        if (k < 0) { lines.push(all.subarray(at)); break; }
        lines.push(all.subarray(at, k));
        at = k + 1;
      }
      read += step;
      carry = pos > 0 ? Buffer.from(lines[0]) : Buffer.alloc(0);
      const scan = pos > 0 ? lines.slice(1) : lines;
      for (let i = scan.length - 1; i >= 0; i--) {
        const raw = scan[i];
        if (since !== null) {
          const t = raw.subarray(0, 40).includes('"at"') ? atEpoch(raw.toString("latin1")) : null;
          if (t !== null) old = t < since ? old + 1 : 0;
          if (old >= OLD_RUN) return false;
        }
        if (!raw.includes(nd)) continue;
        let r: unknown;
        try { r = pyJsonParse(raw.toString("utf8")); } catch { continue; }
        if (pred(r)) return r;
      }
    }
    return false;
  } finally { closeSync(fd!); }
}

export const ALLOW_VM = new RegExp(`${NB}allow${S}+VM${NA}`, "u");
//   条11: `FOLLOWS:` names the previous round's review record. **Unreadable FOLLOWS lines are not skipped** (2026-10-18, another project) /
//   条11: `FOLLOWS:` の行は前の巡の査読の記録の鍵。**読めない FOLLOWS の行を黙って飛ばさない**
export const FOLLOWS_RE = new RegExp(`${LS}[${PY_WS}>*\\-\`]*FOLLOWS[:：]${S}*([0-9a-f]{12,64})${S}*\`?${S}*${LE}`, "giu");
export const FOLLOWS_LINE = new RegExp(`${LS}[${PY_WS}>*\\-\`]*FOLLOWS[:：][^\\n]*${LE}`, "giu");
//   条11: `CAUSE: ci` says this round was started by CI going red after a round closed with 0 findings (2026-12-05, from a product's PR) /
//   条11: `CAUSE: ci` は、指摘 0 で閉じた巡の後に CI の赤から始まった巡だという印
export const CAUSE_CI_RE = new RegExp(`${LS}[${PY_WS}>*\\-\`]*CAUSE[:：]${S}*\`?ci\`?${S}*${LE}`, "iu");
//   条11: `ANOTHER ROUND: <why>` goes past the advice, and the user is told (2026-12-31, the owner). The two words keep a round number
//   (`ROUND: 2`) from reading as a reason / 条11: `ANOTHER ROUND: <なぜもう 1 巡要るか>` は助言を越えて進み、利用者に知らせる（2026-12-31、オーナー）。
//   2 語にしたのは、巡の番号（`ROUND: 2`）を理由と読まないため
//   **Read narrowly, because a hit lifts a stop**: only a line that begins with the words, outside a code fence. A quoted, indented or
//   backquoted line is an example or someone else's text. A `<…>` left from the gate's own form is not a reason, and only letters and digits count /
//   **当たると止めが外れるので、狭く読む**: 行の頭から書いた、コードの柵の外の行だけ。引用・字下げ・逆引用符の行は、例かほかの人の文。
//   門の文の形のままの `<…>` は理由と数えず、字と数字だけを数える
export const ANOTHER_RE = /^ANOTHER ROUND[:：](.*)$/u;
export const ANOTHER_MIN = 10;
export function anotherWhy(task: string): string {
  let fence = "";
  for (const line of task.split(/\r?\n/u)) {
    const mark = /^[ \t]*(`{3,}|~{3,})(.*)$/u.exec(line);
    if (fence) {
      if (mark && mark[1].startsWith(fence) && !mark[2].trim()) fence = "";
      continue;
    }
    if (mark) { fence = mark[1]; continue; }
    const why = (ANOTHER_RE.exec(line)?.[1] ?? "").replace(/<[^<>]*>/gu, "");
    if ((why.match(/[\p{L}\p{N}]/gu) ?? []).length >= ANOTHER_MIN) return why.trim();
  }
  return "";
}
//   The tree under review (2026-10-18, another project): looked up only when the cwd does not hold the record's sha / 査読の対象の木
export const TREE_RE = new RegExp(`${LS}[${PY_WS}>*\\-\`]*TREE[:：]${S}*\`?([^\`${PY_WS}]+)\`?${S}*${LE}`, "u");
//   条12: the mark of a change review, the FIRST line (capitals only), a pasted diff, the length / 条12: 変更の査読の印・FIRST の行・diff・字数
export const SCOPE_LINE = new RegExp(`${LS}[${PY_WS}>*\\-\`]*(?:SCOPE|FOLLOWS)[:：]`, "iu");
export const FIRST_LINE = new RegExp(`${LS}[${PY_WS}>*\\-\`]*FIRST[:：][ \\t]*([^\\n]*)${LE}`, "gu");
export const DIFF_RE = new RegExp(`${LS}[${PY_WS}>*\\-]*(?:diff --(?:git|cc) |@@@? -${D}+(?:,${D}+)? (?:-${D}+(?:,${D}+)? )?\\+${D}+|--- a/|\\+\\+\\+ b/)`, "u");
export const FIRST_MAX = 10;
//   The bodies' namespaces: MAYNAE_AGENT_NS (comma-separated; default maynae; the gate adds ":"), read at each call. A product that ships
//   the bodies under its own plugin name passes that name. Every name is guarded; the gate's texts name the bodies by the first one.
//   nsList drops the ":" added here; the line keeps its form because a mutation target points at it
//   体の名前空間: MAYNAE_AGENT_NS（コンマ区切り。既定 maynae。":" は門が足す）。呼ぶたびに読む。守るのは全部の名。門の文は先頭の名で体を呼ぶ。
//   ここで足す ":" は nsList が落とす。変異の的がこの行を指すので、形を残す
const nsAll = (env: NodeJS.ProcessEnv = process.env): string[] => {
  const set = (env.MAYNAE_AGENT_NS || "maynae") + ":";
  return nsList(set);
};
export const ns = (env: NodeJS.ProcessEnv = process.env): string => nsAll(env)[0];

export const GATE = "gatekeeper";
export const MERGE = "clusterer";
//   **Not counted by 条3**: they give no verdict to merge (the drafter neither, G4-4) / 条3 で数えない体（判定を出さない）
export const NOT_COUNTED = ["gatekeeper", "blind-reader", "clusterer", "drafter"];
//   條9: how much of a body's text is its tail (short ones match by chance, long ones break on formatting) / 尾として見る長さ
export const TAIL_N = 60;
//   The task text is between the marks, **the same block in both launches** / 課題文を囲む印（両方の起動で同じ塊を挟む）
export const TASK_RE = new RegExp(`<<<TASK${S}*([\\s\\S]*?)${S}*TASK>>>`, "u");
//   The tag on material: **which question it was taken for** / 材料に付ける札（どの問いのために取られたか）
export const FOUND_RE = new RegExp(`<<<FOUND${S}+hash=([0-9a-f]{6,64})`, "giu");
//   The gatekeeper's verdict line. **No prose is parsed**; emphasis and list marks are allowed (`**VERDICT: NO_LAUNCH**` was missed) /
//   門番の判定の行。**散文を解析しない。** 強調記法・箇条書きの印は許す
export const VERDICT_RE = new RegExp(`${LS}[${PY_WS}>*#\\-\`|]*VERD${I}CT[:：]${S}*\\**${S}*(LAUNCH|NO_LAUNCH)${NA}([^\\n]*)${LE}`, "iu");
//   The type on the verdict line (not a count of bodies; the count is always 2) / 判定行に載る型（体数ではない。体数は常に 2）
export const AXES: Record<string, string> = {
  causal: "走らせる体 / 読む体",
  existence: "反例を作る体 / 保証を探す体",
  identity: "一致を数える体 / 差分を数える体",
  coverage: "探索の様式を変えた2体",
};
export const AXIS_RE = new RegExp(`ax${I}s${S}*[=:＝]${S}*\\**${S}*([a-zıİ_]+)`, "iu");
//   **An async gatekeeper returns no verdict in tool_response**: the path to its record is kept and read later (2026-08-29: 8 days of
//   gate_unparsed only) / **非同期の門番は判定を返さない。** 記録への道を控えて後で読む
export const OUTFILE_RE = new RegExp(`output_f${I}le:${S}*([^${PY_WS}]+)`, "iu");
export const DEFAULT_AXIS = "causal";
export const BODIES = 2;   // **always 2** / **常に 2**

export const pluginRoot = (): string => process.env.CLAUDE_PLUGIN_ROOT || dirname(dirname(fileURLToPath(import.meta.url)));

/** The guarded names from the `name:` of agents/*.md. **Not written by hand.** Unreadable: null (the caller denies); **empty is
 *  unreadable** (glob gives [] for a missing folder; read as "0 bodies" it would pass) /
 *  agents/*.md の `name:` から守備範囲を作る。読めなければ null（呼び出し側で止める）。**空は「読めていない」** */
export function guardedNames(root: string): Set<string> | null {
  const paths = globIn(pyJoin(root, "agents"), ".md");
  if (!paths.length) return null;
  const names = new Set<string>();
  for (const p of paths) {
    let head: string;
    try { head = readHead(p, 2048); } catch (e) { if (isOs(e)) return null; throw e; }
    const m = new RegExp(`${LS}name:${S}*([^${PY_WS}]+)${S}*${LE}`, "u").exec(head);
    names.add(m ? m[1] : basename(p).replace(/\.[^.]*$/u, (x) => (x === basename(p) ? x : "")));
  }
  return names;
}

//   **A body that declares `tools:` may not be given `name`, wherever it lives** (2026-08-30, an outside review: an outside code-reviewer wrote a file
//   with a Write it did not declare). Tests may add roots; they cannot take any away /
//   **`tools:` を宣言した体は、置き場を問わず `name` を渡させない。** 試験は置き場を足せる。減らせない
export const DECL_ROOTS_ENV = "MAYNAE_AGENT_ROOTS";

/** The names of bodies that **declare `tools:`**, across the plugin's agents/, ~/.claude/agents/, <cwd>/.claude/agents/ and other plugins.
 *  The harness's own bodies (Explore) have no .md and are not seen / `tools:` を宣言している体の名前（組み込みの体は見えない） */
export function declaredNames(root: string, cwd: unknown = null): Set<string> {
  const roots = [pyJoin(root, "agents"), pyExpanduser("~/.claude/agents")];
  if (!falsy(cwd)) roots.push(pyJoin(cwd, ".claude", "agents"));
  const plugins = pyExpanduser("~/.claude/plugins");
  for (const a of globIn(plugins, "", true)) for (const b of globIn(a, "", true)) {
    const ag = join(b, "agents");
    if (lexists(ag)) roots.push(ag);
    for (const c of globIn(b, "", true)) { const ag3 = join(c, "agents"); if (lexists(ag3)) roots.push(ag3); }
  }
  const extra = process.env[DECL_ROOTS_ENV];
  if (extra) roots.push(...extra.split(":").filter((x) => x));
  const out = new Set<string>();
  for (const d of roots) {
    for (const p of globIn(d, ".md")) {
      let head: string;
      try { head = readHead(p, 2048); } catch (e) { if (isOs(e)) continue; throw e; }
      const fm = head.startsWith("---") ? head.split("---")[1] : head;
      const m = new RegExp(`${LS}tools:${S}*([^\\n]+)${LE}`, "u").exec(fm);
      if (!m || ["*", '"*"', "'*'"].includes(pyStrip(m[1]))) continue;   // **not declared: out of scope** / 宣言していない体は対象外
      const n = new RegExp(`${LS}name:${S}*([^${PY_WS}]+)${S}*${LE}`, "u").exec(fm);
      out.add(n ? n[1] : basename(p).replace(/\.[^.]*$/u, (x) => (x === basename(p) ? x : "")));
    }
  }
  return out;
}

/** The cost a body declares (thousand tokens). **Unreadable: null = 条2 applies** / 体が宣言した費用（読めなければ null = 条2 を課す） */
export function bodyCost(root: string, name: string): number | null {
  let head: string;
  try { head = readHead(pyJoin(root, "agents", name + ".md"), 2048); } catch (e) { if (isOs(e)) return null; throw e; }
  const m = new RegExp(`${LS}cost_kt:${S}*(${D}+)`, "u").exec(head);
  return m ? Number(m[1].replace(/\p{Nd}/gu, (c) => String(digitOf(c)))) : null;
}
function digitOf(c: string): number {
  const cp = c.codePointAt(0)!;
  for (let z = cp; z >= cp - 9; z--) if (!/\p{Nd}/u.test(String.fromCodePoint(z - 1)) || z - 1 < 0) return cp - z;
  return cp % 10;
}

/** `(st or "").split(":")[-1]` / 名前空間を外した体の名前 */
export function bare(st: unknown): string {
  const s = falsy(st) ? "" : st;
  if (typeof s !== "string") throw pyError("AttributeError", `'${pyType(s)}' object has no attribute 'split'`);
  return s.split(":").pop()!;
}
/** The text without spaces and newlines (**so formatting does not break the tail**) / 空白と改行を落とした本文 */
export function squeeze(t: unknown): string {
  return reText(falsy(t) ? "" : t).replace(new RegExp(`${S}+`, "gu"), "");
}
/** The **tail** of an output / 出力の尾 */
export function tailOf(t: unknown): string {
  const z = cps(squeeze(t));
  return (z.length >= TAIL_N ? z.slice(-TAIL_N) : z).join("");
}
export const relayPath = (h: string): string => join(C.RELAY, h + ".json");

/** Keep the tail of a body's output, **one per tail, not per body** (two `peer` bodies would collapse into one and one could be cut;
 *  found by breaking it on purpose, 2026-08-21) / 体が返した出力の尾を残す（体ごとでなく尾ごと） */
export function rememberTail(h: string | null, who: string, t: string): void {
  const tl = tailOf(t);
  if (!h || !tl) return;
  try {
    mkdirSync(C.RELAY, { recursive: true });
    const pth = relayPath(h);
    let cur: unknown[] = [];
    if (pyExists(pth)) {
      const got = loadJson(pth);
      cur = Array.isArray(got) ? got : [];
    }
    if (!cur.some((x) => pyEq(pyGet(x, "tail"), tl))) cur.push({ tail: tl, who, len: cpLen(squeeze(t)), at: stamp() });
    writeJson(pth, cur);
  } catch { /* never stop for it / 止めない */ }
}

/** The bodies whose tail is missing from the text given to the clusterer / 突き合わせに渡す文の中で、尾が落ちている体 */
export function missingTails(h: string | null, prompt: unknown): unknown[] {
  if (!h) return [];
  let cur: unknown;
  try { cur = loadJson(relayPath(h)); } catch { return []; }
  if (!Array.isArray(cur)) return [];
  const z = squeeze(prompt);
  return cur.filter((x) => {
    const t = pyGet(x, "tail");
    if (typeof t !== "string") throw pyError("TypeError", `'in <string>' requires string as left operand, not ${pyType(t)}`);
    return !z.includes(t);
  }).map((x) => { const w = pyGet(x, "who"); return falsy(w) ? "?" : w; });
}

/** The hash of the task text between the marks, or null / 印の間の課題文のハッシュ（無ければ null） */
export function taskHash(prompt: unknown): string | null {
  const m = TASK_RE.exec(reText(falsy(prompt) ? "" : prompt));
  if (!m || !pyStrip(m[1])) return null;
  return sha16(pyStrip(m[1]));
}

/** The round counter (TS core) entry, named by settings: MAYNAE_ROUNDS_CORE_PROJECT (a path from CLAUDE_PROJECT_DIR, the target
 *  repo's side) first, then MAYNAE_ROUNDS_CORE (a path from the plugin folder, the one that holds hooks/, or an absolute one). Neither
 *  set or neither a file: null (the rules that need it pass and record core_missing) /
 *  巡を数える道具の入口を設定で指す: MAYNAE_ROUNDS_CORE_PROJECT（CLAUDE_PROJECT_DIR からの道）を先に、次に MAYNAE_ROUNDS_CORE（plugin の
 *  置き場＝hooks/ の上からの道か絶対の道）。どちらも無い・file でないなら null（使う規則は止めずに通し core_missing を残す） */
export function roundsCore(env: NodeJS.ProcessEnv = process.env): string | null {
  const proj = env.CLAUDE_PROJECT_DIR || "", rel = env.MAYNAE_ROUNDS_CORE_PROJECT || "";
  if (proj && rel && pyIsfile(pyJoin(proj, rel))) return pyJoin(proj, rel);
  const own = env.MAYNAE_ROUNDS_CORE || "";
  if (own) {
    const p = resolve(dirname(dirname(fileURLToPath(import.meta.url))), own);
    if (pyIsfile(p)) return p;
  }
  return null;
}

type Ran = { status: number | null; stdout: string; stderr: string };
/** subprocess.run(argv, capture_output=True, text=True, timeout=…): Python's words for the failures / Python の文で落ちる */
function runText(argv: unknown[], timeoutSec: number, input: string | null = null, env: NodeJS.ProcessEnv = process.env, cwd?: string): Ran {
  for (const a of argv) if (typeof a !== "string") throw pyError("TypeError", `expected str, bytes or os.PathLike object, not ${pyType(a)}`);
  const r = spawnSync(argv[0] as string, argv.slice(1) as string[], { timeout: timeoutSec * 1000, killSignal: "SIGKILL", env, ...(cwd ? { cwd } : {}),
    stdio: [input === null ? "ignore" : "pipe", "pipe", "pipe"], ...(input === null ? {} : { input: utf8(input) }), maxBuffer: 1 << 30 });
  if (r.error) {
    const code = (r.error as { code?: string }).code;
    if (code === "ETIMEDOUT") throw pyError("TimeoutExpired", `Command '[${argv.map((a) => `'${a}'`).join(", ")}]' timed out after ${timeoutSec} seconds`);
    if (code === "ENOENT") throw pyError("FileNotFoundError", `[Errno 2] No such file or directory: '${argv[0]}'`);
    throw r.error;
  }
  return { status: r.status, stdout: uni(UTF8.decode(r.stdout)), stderr: uni(UTF8.decode(r.stderr)) };
}
const why = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** 条13: search the records by machine before the gatekeeper (2026-10-24). Gives [result, contents]: added, no_keys, core_missing, crash.
 *  **Never stops** (only adds candidates; the gatekeeper can search itself) / 門番の前に記録を機械で探す。**落ちても止めない** */
export function presearch(prompt: string, cwd: unknown): [string, unknown] {
  const rounds = roundsCore();
  const core = rounds ? join(dirname(rounds), "gate-presearch.ts") : "";
  if (!(core && pyIsfile(core))) return ["core_missing", null];
  let r: Ran, out: unknown;
  try {
    //   **Waits 4 s** (dispatch cuts each gate at 10 s; 400 letters and records took 0.2 s) / **待ちは 4 秒**
    r = runText(["node", core, "--review", C.REVIEW_DIR, ...(falsy(cwd) ? [] : ["--repo", cwd])], 4, prompt);
    out = pyJsonParse(r.stdout || "{}");
  } catch (e) {
    return ["crash", cut(why(e), 200)];
  }
  //   **Look at the shape first** (#198 review, optional 1) / **形を見てから読む**
  if (r.status !== 0 || !isDict(out) || typeof pyGet(out, "block") !== "string") return ["crash", cut(pyStrip(r.stderr || `rc=${r.status}`), 200)];
  if (!(out as Payload).block) return ["no_keys", out];
  return ["added", out];
}

//   **The block is handed over when the gatekeeper starts, not written into its prompt** (2026-12-30): auto mode checks the start before the
//   gates run, so a prompt a gate had changed was refused as "a hook changed this call's input" (15 of 175 starts in one conversation) /
//   **塊は課題文に書き込まず、門番が始まるときに渡す。** auto mode は門より先に起動を調べるので、門が変えた課題文は「中身が変わった」と断られた
//   （1 つの会話で 175 回のうち 15 回）
/** How long a kept block waits for its gatekeeper to start (seconds): the person may approve the start by hand / 塊が門番の始まりを待つ長さ（秒） */
const BLOCK_TTL = 600;
const blockPrefix = (session: unknown): string => sha16(typeof session === "string" ? session : "") + ".";
/** Keep the block 条13 found, under the beginning of its task; the same start sent again writes the same file /
 *  条13 が見つけた塊を、課題文の始めを見出しにして置く。同じ起動の打ち直しは同じ file に書く */
function keepBlock(session: unknown, prompt: string, block: string): boolean {
  const mark = prompt.indexOf("<<<TASK");
  const task = cut(pyStrip(prompt.slice(mark < 0 ? 0 : mark + 7).replace(/[\s<>]+/gu, " ")), 200);
  const path = join(C.GATE_DIR, blockPrefix(session) + sha16(prompt) + ".presearch");
  try {
    mkdirSync(C.GATE_DIR, { recursive: true });
    //   Another gatekeeper may be reading it now / 別の門番が読んでいる最中かもしれない
    writeFileSync(`${path}.${process.pid}`, `TASK: ${task}\n${block}\n`);
    renameSync(`${path}.${process.pid}`, path);
    return true;
  } catch { return false; }
}

//   A body starts: hand the gatekeeper the block kept in its session. **Never stops.** The payload does not say which start this is, so when
//   several wait, it gets their beginnings and paths and reads its own. A block stays until it is old: the same task may be started twice at once /
//   体が始まる: 門番に、その会話で置いてある塊を渡す。**止めない。** どの起動の体かは入力に無いので、いくつか待っているときは課題文の始めと道を
//   渡し、自分の分を読ませる。塊は古くなるまで残す（同じ課題文の門番が 2 体同時に始まることがある）
function subagentStart(d: Payload): void {
  const st = pyGet(d, "agent_type");
  if (bare(st) !== GATE) return;
  const own = blockPrefix(pyGet(d, "session_id"));
  const kept: { path: string; body: string }[] = [];
  for (const path of listSorted(C.GATE_DIR, (n) => n.endsWith(".presearch"))) {
    try {
      if (now() - statSync(path).mtimeMs / 1000 > BLOCK_TTL) unlinkSync(path);
      else if (basename(path).startsWith(own)) kept.push({ path, body: readFileSync(path, "utf-8") });
    } catch { /* gone or unreadable: the gatekeeper can search itself / 消えたか読めない。門番は自分でも探せる */ }
  }
  if (!kept.length) return;
  record(d, "note", "presearch_given", { blocks: kept.length }, {}, st);
  emit({ note: { event: "SubagentStart", text: kept.length === 1 ? text("peer-guard.presearch_one", { body: kept[0].body })
    : text("peer-guard.presearch_many", { list: kept.map((k) => `- ${k.path}\n  ${k.body.split("\n", 1)[0]}`).join("\n") }) } });
}

function adviceIn(out: unknown): boolean {
  if (isDict(out)) return Object.hasOwn(out, "advice");
  if (Array.isArray(out) || typeof out === "string") return out.includes("advice");
  throw pyError("TypeError", `argument of type '${pyType(out)}' is not iterable`);
}

type Round = [string, unknown, unknown?, unknown?, { advice: unknown; sha: string; repo: unknown }?];
/** 条11: run the previous round's record through the round counter: continue, advice, problems, no_record, other_tree, crash,
 *  core_missing. With advice, the user's own `allow ROUND` text (third) and `ROUND off` (fourth). **The tool's rc is not the verdict**
 *  (a record with errors gives rc 0; problems decides). **git looks in the working tree**; a sha not in it stops /
 *  条11: 前の巡の記録を道具に通す。**git は作業の木で引く。** 記録の sha がその木に無ければ止める */
export function reviewRound(key: string, cwd: unknown, tree: string | null = null, transcript: unknown = ""): Round {
  const core = roundsCore();
  if (!core) return ["core_missing", ""];
  let rec: unknown;
  try { rec = loadJson(join(C.REVIEW_DIR, key + ".json")); } catch { return ["no_record", key]; }
  const s0 = pyGet(rec, "sha");
  const sha = pyStr(falsy(s0) ? "" : s0);
  const has = (r: unknown): boolean => {
    try {
      return !!sha && runText(["git", "-C", r, "cat-file", "-e", sha + "^{commit}"], 10).status === 0;
    } catch { return false; }
  };
  let repo: unknown = falsy(cwd) ? process.cwd() : cwd;
  if (!has(repo)) {
    //   Not in the cwd: the task's `TREE:` (absolute paths only) / cwd に無ければ課題文の `TREE:` の木で引く（絶対の道だけ）
    const t = pyExpanduser(tree || "");
    if (!(t && t.startsWith("/") && pyIsdir(t) && has(t))) return ["other_tree", `${cut(sha, 12) || "?"} / ${pyStr(repo)}${tree ? " / TREE " + tree : ""}`];
    repo = t;
  }
  let r: Ran, out: unknown;
  try {
    //   **Waits 5 s** (dispatch cuts each gate at 10 s and a cut gate passes) / **待ちは 5 秒**
    r = runText(["node", core, "--key", key, "--repo", repo, "--json", ...(falsy(transcript) ? [] : ["--transcript", transcript])], 5, null,
      { ...process.env, MAYNAE_REVIEW_DIR: C.REVIEW_DIR });
    out = pyJsonParse(r.stdout || "{}");
  } catch (e) {
    return ["crash", cut(why(e), 200)];
  }
  //   **A failed core is not advice**; rc is read on its own line (a target for the rc half that does not eat the advice half) /
  //   **芯が落ちたら助言と読まない。** rc は別の行で読む
  const failed = r.status !== 0;
  if (failed || !adviceIn(out)) return ["crash", cut(pyStrip(r.stderr || `rc=${r.status}`), 200)];
  if (!falsy(pyGet(out, "problems"))) return ["problems", pyJoinStr(", ", pyGet(out, "problems"))];
  if (pyEq(pyGet(out, "advice"), "continue")) return ["continue", ""];
  const f0 = pyGet(out, "findings");
  const fs = pyIter(falsy(f0) ? [] : f0).map((x) => `${pyStr(pyGet(x, "id"))} ${pyStr(pyGet(x, "kind"))} ${pyStr(pyGet(x, "place"))}`).join("; ");
  return ["advice", `round ${pyStr(pyGet(out, "round"))} / advice ${pyStr(pyGet(out, "advice"))} / findings: ${fs || "0"}`, pyGet(out, "owner_allow"),
    pyGet(out, "owner_mode"), { advice: pyGet(out, "advice"), sha, repo }];
}

/** 条11 `CAUSE: ci`: did a CI run on the closed record's commit, or on a later commit that holds it, conclude failure? Gives
 *  ["red", run] or [reason, detail]. **Anything it cannot check is not red** (the gate then stops) /
 *  閉じた記録の commit か、それを含む後の commit の CI が failure で終わったか。**確かめられなければ赤と読まない**（門は止める） */
export function ciRedSince(sha: string, repo: unknown): [string, string] {
  if (!sha) return ["no_sha", ""];
  let r: Ran, out: unknown;
  try {
    //   **Waits 3 s** (the round counter may already have used 5 of dispatch's 10 s) / **待ちは 3 秒**
    r = runText(["gh", "run", "list", "--limit", "40", "--json", "databaseId,headSha,conclusion"], 3, null,
      { ...process.env, GH_PROMPT_DISABLED: "1" }, pyStr(repo));
    out = pyJsonParse(r.stdout || "null");
  } catch (e) {
    return ["gh_failed", cut(why(e), 200)];
  }
  if (r.status !== 0 || !Array.isArray(out)) return ["gh_failed", cut(pyStrip(r.stderr || `rc=${r.status}`), 200)];
  for (const run of out) {
    if (!isDict(run) || pyGet(run, "conclusion") !== "failure") continue;
    const head = pyGet(run, "headSha");
    if (typeof head !== "string" || !/^[0-9a-f]{7,64}$/.test(head)) continue;
    //   The run's commit is the record's commit or comes after it / run の commit が記録の commit そのものか、その後
    let after = false;
    try { after = runText(["git", "-C", repo, "merge-base", "--is-ancestor", sha, head], 2).status === 0; } catch { after = false; }
    if (after) return ["red", `${pyStr(pyGet(run, "databaseId"))} @ ${head.slice(0, 12)}`];
  }
  return ["no_red", `${out.length} runs`];
}

type Match = RegExpExecArray;
/** Add one verdict. **Earlier verdicts are kept** (条5 compares with the second) / 判定を 1 つ書き足す（過去の判定を残す） */
export function gateStore(h: string, m: Match, session: unknown, ts: unknown = null, via = "output"): boolean {
  try {
    mkdirSync(C.GATE_DIR, { recursive: true });
    const p = join(C.GATE_DIR, h + ".json");
    let prev: unknown = [];
    if (pyExists(p)) {
      try {
        const v = pyGet(loadJson(p), "verdicts");
        prev = falsy(v) ? [] : v;
      } catch { prev = []; }
    }
    const na = AXIS_RE.exec(m[2] || "");
    //   **The time of the verdict is when the gatekeeper answered**, not when it was picked up (it would make old verdicts young) /
    //   **判定の時刻は門番が答えた時刻**（拾い直した時刻を書くと古い判定が若返る）
    const t = pyIntOf(falsy(ts) ? now() : ts);
    if (!Array.isArray(prev)) throw pyError("AttributeError", `'${pyType(prev)}' object has no attribute 'append'`);
    const at = stamp(new Date(t * 1000));
    const verdict = m[1].toUpperCase();   // `VERDICT: launch` is a LAUNCH / 小文字の launch も LAUNCH
    prev.push({ verdict, axis: na ? na[1].toLowerCase() : null, detail: pyStrip(m[2]),
      //   **where it came from** (one source only cannot be told from none when it breaks) / どこから拾ったか
      via, at, ts: t,
      //   **whose session** (two sessions on one question would use each other's verdicts) / どのセッションの判定か
      session });
    writeJson(p, { verdict, detail: pyStrip(m[2]), verdicts: prev, at, session });
    return true;
  } catch { return false; }
}

/** **One per body** (the gatekeeper runs twice on one task, 条5) / 体ごとに 1 つ */
export const asyncPath = (h: string, out: unknown): string => {
  if (typeof out !== "string") throw pyError("AttributeError", `'${pyType(out)}' object has no attribute 'encode'`);
  return join(C.GATE_DIR, `${h}.${createHash("sha256").update(utf8(out)).digest("hex").slice(0, 8)}.async`);
};
function listSorted(dir: string, keep: (n: string) => boolean): string[] {
  try { return pySorted(readdirSync(dir).filter(keep).map((n) => join(dir, n))); } catch { return []; }
}
export const asyncPending = (h: string): string[] => listSorted(C.GATE_DIR, (n) => n.startsWith(h + ".") && n.endsWith(".async"));
/** **All of them**: SubagentStop's payload does not say which body ended, so a verdict is tied only when there is one /
 *  全部の保留（SubagentStop はどの体が終わったかを持たないので、1 つに絞れるときだけ結ぶ） */
export const allPending = (): string[] => listSorted(C.GATE_DIR, (n) => n.endsWith(".async"));

/** **Note it on the mark; no verdict file** (SubagentStop rings many times per body; adding verdicts here would pass 条5 with one
 *  gatekeeper) / **印に控えるだけ。判定ファイルは作らない** */
export function noteVerdict(p: string, m: RegExpExecArray): boolean {
  let a: unknown;
  try { a = loadJson(p); } catch { return false; }
  if (!isDict(a)) throw pyError("TypeError", `'${pyType(a)}' object does not support item assignment`);
  a.verdict_line = pyStrip(m[0]);
  a.noted_ts = Math.floor(now());
  try { writeJson(p, a); return true; } catch { return false; }
}

/** **Launched only**: where to read and whose launch it is / **起動しただけ。** 読む場所と誰の起動かを控える */
export function gateNoteAsync(h: string, out: unknown, session: unknown): boolean {
  try {
    mkdirSync(C.GATE_DIR, { recursive: true });
    writeJson(asyncPath(h, out), { out, session, ts: Math.floor(now()) });
    return true;
  } catch { return false; }
}

/** The tool a background body hands its report back with: the report is in `message`, and the body may write no text at all /
 *  背景の体が報告を渡す道具。報告は `message` に入り、体が地の文を何も書かないことがある */
const HANDBACK_TOOL = "SubagentHandback";

//   What follows the first word on a line that lists the choices (`VERDICT: LAUNCH|NO_LAUNCH`): only marks or a joining word between the
//   two, and after the second nothing but marks or an axis. "LAUNCH, NO_LAUNCH does not apply" goes on with a reason and stays LAUNCH.
//   The line read as LAUNCH until 2026-12-24 / 1 行に選択肢を並べた形の、最初の語の後ろ。2 つの間は記号かつなぎの語だけで、2 つ目の後ろは
//   記号か axis だけ。「LAUNCH、NO_LAUNCH にする理由は無い」は理由が続くので LAUNCH のまま。2026-12-24 まで並びも LAUNCH と読んでいた
const MARKS = "[^\\p{L}\\p{N}_]*";
const LISTED = new RegExp(`^${MARKS}(?:(?:or|and|または|か|と)${MARKS})?NO_LAUNCH${NA}${MARKS}(?:axis${MARKS}=.*)?$`, "iu");
/** The verdict of one text. **A text that says both LAUNCH and NO_LAUNCH counts as NO_LAUNCH**: one of the two is a quote, which one cannot
 *  be told, and leaving no verdict would let two earlier LAUNCH verdicts stand (2026-12-24) /
 *  1 つの文の判定。**LAUNCH と NO_LAUNCH の両方があれば NO_LAUNCH と読む。** 片方は引用で、どちらが自分の判定かは分からない。
 *  判定なしにすると、先に記録した LAUNCH 2 つで通る（2026-12-24） */
export const verdictIn = (t: string): RegExpExecArray | null => {
  const all = [...t.matchAll(new RegExp(VERDICT_RE.source, "giu"))] as RegExpExecArray[];
  for (const m of all) if (LISTED.test(m[2])) m[1] = "NO_LAUNCH";   // both on one line / 1 行に両方
  return all.find((m) => m[1].toUpperCase() === "NO_LAUNCH") ?? all[0] ?? null;
};

/** The verdict from a body's record: **only what the assistant itself wrote**, its text and the report it hands back (the task text may
 *  hold `VERDICT:` too: the reviewed side would write the answer; other tools' inputs may quote it); the last text with a verdict counts /
 *  体の記録から判定を読む。**assistant 自身が書いた物だけ**（地の文と、渡した報告。課題文の `VERDICT:` は審査される側が書ける。ほかの道具の入力は
 *  写しかもしれない）。判定のある最後の文を採る */
export function verdictFromOutput(p: unknown): RegExpExecArray | null {
  try {
    if (falsy(p) || typeof p !== "string" || !pyExists(p)) return null;
    if (statSync(p).size > 16 * 1024 * 1024) return null;
    let found: RegExpExecArray | null = null;
    const body = uni(readFileSync(p).toString("utf8"));
    const lines = body.split(/(?<=\n)/u);
    for (const line of lines) {
      let j: unknown;
      try { j = pyJsonParse(line); } catch { continue; }
      if (!pyEq(pyGet(j, "type"), "assistant")) continue;
      const msg = pyGet(j, "message");
      const c0 = pyGet(falsy(msg) ? {} : msg, "content");
      for (const b of pyIter(falsy(c0) ? [] : c0)) {
        if (!isDict(b)) continue;
        let tx: unknown = null;
        if (pyEq(pyGet(b, "type"), "text")) tx = pyGet(b, "text");
        else if (pyEq(pyGet(b, "type"), "tool_use") && pyEq(pyGet(b, "name"), HANDBACK_TOOL)) {
          const inp = pyGet(b, "input");
          tx = isDict(inp) ? pyGet(inp, "message") : null;
          if (typeof tx !== "string") continue;
        }
        const mm = verdictIn(reText(falsy(tx) ? "" : tx));
        if (mm) found = mm;
      }
    }
    return found;
  } catch { return null; }
}

/** **Pick up the pending gatekeepers from the bodies' records** (an async verdict is not in tool_response; without this 条2 never passes:
 *  8 days of 0). The source is the gatekeeper's own text; **adding never loosens the pass** /
 *  **保留の門番を体の記録から拾い直す。** 出どころは門番自身の本文。書き足しても通す条件は緩めない */
export function gateResolveAsync(h: string): string[] | null {
  const got: string[] = [];
  for (const p of asyncPending(h)) {
    let a: unknown;
    try { a = loadJson(p); } catch { continue; }
    const o0 = pyGet(a, "out");
    const out = falsy(o0) ? "" : o0;
    let m = verdictFromOutput(out);
    let via = "output";
    if (!m && !falsy(pyGet(a, "verdict_line"))) {
      //   **The second source**: noted by SubagentStop (found even when the body's record cannot be read) / 第二の出どころ
      m = verdictIn(reText(pyGet(a, "verdict_line")));
      via = "subagent_stop";
    }
    if (!m) continue;   // **still running**: kept / まだ走っている
    let ts: number;
    if (typeof out !== "string") throw pyError("TypeError", `stat: path should be string, bytes, os.PathLike or integer, not ${pyType(out)}`);
    try {
      ts = Number(statSync(out, { bigint: true }).mtimeNs / 1000000000n);
    } catch {
      const n0 = pyGet(a, "noted_ts"), t0 = pyGet(a, "ts");
      ts = pyIntOf(!falsy(n0) ? n0 : !falsy(t0) ? t0 : now());
    }
    if (!gateStore(h, m, pyGet(a, "session"), ts, via)) continue;
    got.push(m[1]);
    try { unlinkSync(p); } catch { /* gone / 消えていた */ }
  }
  return got.length ? got : null;
}

//   The decisions this gate can give: six words shared by every gate (2026-08-31; evals/tally5.py's five plus deny) /
//   この機構が出しうる決定名（全フック共通の 6 語）
export const DECISIONS = [
  "crash",   // the gate could not do its work / 機構が仕事をできなかった
  "deny",    // stopped / 止めた
  "idle",    // the premise does not hold yet / 前提が立たない（まだ主張が無い）
  "note",    // counted only / 数えただけ
  "pass",    // judged and passed / 判定して通した
  "skip",    // out of scope / 管轄外
] as const;

//   The branches of this gate (the `rule` field; unique within the gate) / この機構が持つ枝（`rule` 欄に入る）
export const RULES = [
  "allow_round",
  "allow_vm",
  "round_off",
  "round_cause_ci",
  "round_cause_unverified",
  "axis_split_defaulted",
  "cheap",
  "presearch_added",
  "presearch_failed",
  "presearch_given",
  "presearch_no_keys",
  "foreign_material",
  "gate_async_pending",
  "gate_recorded",
  "gate_recorded_async",
  "gate_sub_ambiguous",
  "gate_sub_note_failed",
  "gate_sub_noted",
  "gate_unparsed",
  "name",
  "need_second",
  "no_launch",
  "no_marker",
  "no_pending_dir",
  "no_verdict",
  "nothing_pending",
  "over_bodies",
  "pending_bump",
  "pending_cleared",
  "relay_truncated",
  "report_unbacked",
  "round_advice",
  "round_continue",
  "round_core_missing",
  "round_crash",
  "round_no_record",
  "round_malformed",
  "task_diff_pasted",
  "task_no_first",
  "task_too_long",
  "round_other_tree",
  "round_problems",
  "round_reported",
  "trace_undecidable",
  "self_merged",
  "stale",
  "unbacked_report",
  "unknown_agent",
  "unreadable",
  "verdict",
  "vm_baseline",
  "vm_left",
  "vm_none",
  "vm_undecidable",
  "undeclared",   // a spelling outside the declaration / 宣言に無い綴りが来たとき
  //   **Every gate gives the cross-cutting branches** (2026-08-31) / 横断する枝は全部の門が出す
  "decision_undeclared",
  "hook_crashed",
] as const;

const rec = recorder(HOOK, DECISIONS, RULES);
/** **Only the calls in scope**, outside the plugin; the body's type and the name given ride on every row /
 *  **対象の呼び出しだけ**を配布物の外に残す。体の型と渡された名前を全行に写す */
export function record(d: Payload, decision: string, rule: string, extra: Record<string, unknown> = {}, ti: unknown = {}, st: unknown = null): void {
  let name: unknown = null;
  try { name = pyGet(falsy(ti) ? {} : ti, "name"); } catch { return; }
  rec(d, decision, rule, { subagent_type: st, name, ...extra });
}

/** The Stop and SubagentStop form of stopping / Stop の止め方 */
function block(reason: string): void {
  emit({ block: reason });
}

/** This session's key, **the key that splits the piles by session** (2026-08-21, an outside review: another session's pile stopped this one and was
 *  cleared) / このセッションの識別子（山をセッションで分ける鍵） */
function sid(d: Payload): string {
  const s0 = pyGet(d, "session_id");
  const s = reText(falsy(s0) ? "" : s0).replace(/[^0-9A-Za-z_-]/gu, "");
  return s.slice(0, 40) || "nosession";
}
export const pendingPath = (d: Payload, h: string): string => join(C.PENDING, sid(d) + "--" + h + ".json");

/** Count the bodies done on one task; **the clusterer clears the pile** / 同じ課題文で完了した体を数える（突き合わせの体なら山を消す） */
export function bump(d: Payload, h: string, who: string): void {
  try {
    mkdirSync(C.PENDING, { recursive: true });
    const p = pendingPath(d, h);
    if (who === MERGE) {
      if (pyExists(p)) unlinkSync(p);
      return;
    }
    let cur: unknown = [];
    if (pyExists(p)) cur = loadJson(p);
    if (!Array.isArray(cur)) throw pyError("AttributeError", `'${pyType(cur)}' object has no attribute 'append'`);
    cur.push({ who, at: stamp() });
    writeJson(p, cur);
  } catch { /* never stop for it / 止めない */ }
}

// ---- 条10: what was started is not left running (K-30, 2026-08-24) / 起こしたものを止めずに終わらせない ----
//   At the exit, not the entrance (an outside review): `allow VM` at the entrance is written by the one who wants to start it / 入口ではなく出口に置く
export const HEAVY = ["qemu-system", "vfkit", "colima", "podman", "OrbStack", "com.docker", "VirtualBox", "VBoxHeadless"];

/** The heavy runtimes running now, **by spelling** (not complete). `MAYNAE_VM_FAKE` **only adds** (CI has no VM; a way to remove would
 *  be this gate's escape) / いま走っている重い実行系（綴りで挙げる。網羅ではない: `HEAVY` に無いものは見えない。`MAYNAE_VM_FAKE` は足すだけ） */
export function heavyRunning(): string[] | null {
  let out: string;
  try {
    out = runText(["ps", "-Ao", "comm"], 10).stdout || "";
  } catch { return null; }
  const found = new Set<string>();
  for (const line of out.split("\n")) for (const h of HEAVY) if (line.includes(h)) found.add(h);
  for (const x0 of (process.env.MAYNAE_VM_FAKE || "").split(",")) {
    const x = pyStrip(x0);
    if (x) found.add(x);
  }
  return pySorted(found);
}

export function vmSnap(d: Payload): string {
  const a = pyGet(d, "session_id"), b = pyGet(d, "agent_id");
  const s = falsy(a) ? "" : a, g = falsy(b) ? "" : b;
  if (typeof s !== "string" || typeof g !== "string") throw pyError("TypeError", `can only concatenate str (not "${pyType(typeof s !== "string" ? s : g)}") to str`);
  return join(stateDir(), "vm", (s + "|" + g).replace(/[^A-Za-z0-9_-]/gu, "_") + ".json");
}

/** **The names that grew since the start**; none grew: empty; cannot tell: null (passes) / 始めより増えた名前（判定できなければ null） */
export function vmCheck(d: Payload): string[] | null {
  const nowRun = heavyRunning();
  if (nowRun === null) return null;
  const p = vmSnap(d);
  let prev: unknown = null;
  try { if (pyExists(p)) prev = loadJson(p); } catch { prev = null; }
  try {
    mkdirSync(dirname(p), { recursive: true });
    writeJson(p, nowRun);
  } catch { /* the baseline is best effort / 基準は書ければよい */ }
  if (prev === null) return [];   // **the first turn only sets the baseline** / 最初のターンは基準を置くだけ
  const had = new Set<string>();
  for (const x of pyIter(prev)) {
    if (Array.isArray(x) || isDict(x)) throw pyError("TypeError", `unhashable type: '${pyType(x)}'`);
    if (typeof x === "string") had.add(x);
  }
  return pySorted(new Set(nowRun.filter((x) => !had.has(x))));
}

// ---- 条8: a claim of observations with no tool call (PostToolUse records, Stop stops) / 裏づけの無い申告（Post で記録し Stop で止める） ----
export const UNBACKED_RE = new RegExp(`観測回数\\**${S}*[:：|]?${S}*\\**${S}*([1-9]${D}*)${S}*回`
  + `|(?:${LS}[${PY_WS}>*\\-|]*\\**(?i:observat${I}ons?)\\**${S}*[:：|]${S}*\\**${S}*([1-9]${D}*)${NA})`
  + `|(?:(?<![\\s\\S])|${S})(?:wc${S}+-l|grep${S}|rg${S})`, "u");
//   **Bodies right to use no tools are out of scope** / 道具を使わないのが正しい体は対象外
export const NO_TOOLS_OK = ["blind-reader", "drafter"];

/** Whether the body **actually called a tool** (1 when one is found); none: 0; **cannot tell: null** / 体が実際に道具を呼んだか */
export function traceCount(logPath: string, session: unknown, agentType: string): number | null {
  const r = tailFind(logPath, "tool_ok", (x) => {
    if (!pyEq(pyGet(x, "rule"), "tool_ok") || !pyEq(pyGet(x, "hook"), "body-guard") || !pyEq(pyGet(x, "session"), session)) return false;
    const at = pyGet(x, "agent_type");
    const s = falsy(at) ? "" : at;
    if (typeof s !== "string") throw pyError("AttributeError", `'${pyType(s)}' object has no attribute 'endswith'`);
    return s.endsWith(agentType);
  }, null, now() - C.TAIL_HOURS * 3600);
  return r === null ? null : r ? 1 : 0;
}

/** The text blocks of a tool_response / tool_response の文の塊 */
function respText(resp: unknown): string {
  const c0 = pyGet(resp, "content");
  return pyJoinStr("\n", pyIter(falsy(c0) ? [] : c0).filter((b) => isDict(b)).map((b) => (Object.hasOwn(b as Payload, "text") ? (b as Payload).text : "")));
}

// ---- the gate / 門 ----
function main(d: Payload): void {
  const event = falsy(d.hook_event_name) ? "PreToolUse" : d.hook_event_name;
  try {
    gate(d);
  } catch (e) {
    //   **A crash closes** under the event the Python gate used (an empty name reads as PreToolUse) / 落ちたら閉じる（空の行事名は PreToolUse）
    const w = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    noteCrash(HOOK, d, w.slice(0, 300));
    close(typeof event === "string" ? event : "", w, HOOK, !falsy(d.stop_hook_active));
  }
}

function gate(d: Payload): void {
  C = settings();
  const t0 = pyGet(d, "tool_input");
  const ti = (falsy(t0) ? {} : t0) as Payload;
  const s0 = pyGet(ti, "subagent_type");
  const st: unknown = falsy(s0) ? "" : s0;
  const event = pyGet(d, "hook_event_name");
  const names = guardedNames(pluginRoot());
  if (event === "SubagentStop") return subagentStop(d);
  if (event === "SubagentStart") return subagentStart(d);
  if (event === "SessionStart") return sessionStart(d);
  if (event === "Stop") return stop(d);
  if (event === "PostToolUse") return postTool(d, ti, st, names);
  return preTool(d, ti, st, names);
}

//   The body is about to end: **the gatekeeper's verdict arrives here in `last_assistant_message`** (the second source, and the decision log's
//   gap filled). **Never stops**; writes only when it moved (SubagentStop rings for every body) /
//   体が終わろうとしている。**門番の判定は本文でここに届く**（第二の出どころ）。**止めない。** 動いたときだけ書く
function subagentStop(d: Payload): void {
  if (!falsy(pyGet(d, "stop_hook_active"))) return;
  const pend = allPending();
  if (!pend.length) return;   // no gatekeeper waiting: **out of scope** / 待っている門番が無い。管轄外
  const lm = pyGet(d, "last_assistant_message");
  const m = verdictIn(reText(falsy(lm) ? "" : lm));
  if (!m) return;             // **this body is not a gatekeeper** / この体は門番ではない
  if (pend.length !== 1) {
    //   **No guessing**: the payload does not say which body ended / **推測しない**
    record(d, "note", "gate_sub_ambiguous", { pending: pend.length, verdict: m[1] }, {}, ns() + GATE);
    return;
  }
  const p = pend[0];
  //   The result and the rule are chosen apart (a name passed in a variable is hidden from the checks) / 結果と規則を別々に選ぶ
  const noted = noteVerdict(p, m);
  const ex = { task_hash: basename(p).split(".")[0], verdict: m[1] };
  if (noted) record(d, "note", "gate_sub_noted", ex, {}, ns() + GATE);
  else record(d, "crash", "gate_sub_note_failed", ex, {}, ns() + GATE);
}

//   **条10's baseline at the start of the conversation** (2026-09-29): otherwise what the first turn started was in the baseline.
//   **Compact keeps the baseline it has** (it happens mid-turn); startup, resume and clear overwrite it /
//   **条10 の基準を会話の始めに置く。** 要約の回だけは在る基準を残す
function sessionStart(d: Payload): void {
  const s0 = pyGet(d, "source");
  const src = falsy(s0) ? "" : s0;
  const nowRun = heavyRunning();
  if (nowRun === null) {
    record(d, "skip", "vm_undecidable", { source: src }, {}, "(start)");
    return;
  }
  const p = vmSnap(d);
  const kept = src === "compact" && pyExists(p);
  if (!kept) {
    try {
      mkdirSync(dirname(p), { recursive: true });
      writeJson(p, nowRun);
    } catch { /* best effort / 書ければよい */ }
  }
  record(d, "note", "vm_baseline", { source: src, kept, running: nowRun }, {}, "(start)");
}

function stop(d: Payload): void {
  if (!falsy(pyGet(d, "stop_hook_active"))) return;
  //   条10 — **what was started is not left running** / 起こしたものを止めずに終わらせない
  const grew = vmCheck(d);
  if (grew === null) {
    record(d, "skip", "vm_undecidable", {}, {}, "(stop)");
  } else if (grew.length) {
    const lm = pyGet(d, "last_assistant_message");
    if (ALLOW_VM.test(reText(falsy(lm) ? "" : lm))) {
      record(d, "pass", "allow_vm", { grew }, {}, "(stop)");
    } else {
      record(d, "deny", "vm_left", { grew }, {}, "(stop)");
      block(text("peer-guard.vm_left", { grew: grew.join(", ") }));
      return;
    }
  } else {
    //   **The denominator, with the names** (2026-08-24: a leftover ran 2 h 47 m unseen) / 分母。増えなかったことも名前ごと残す
    record(d, "pass", "vm_none", { running: heavyRunning() || [] }, {}, "(stop)");
  }

  //   条8 (Stop side) — **a turn with an unbacked claim stops**; the small per-session file, not the decision log (2026-09-30) /
  //   条8（Stop 側）— 裏づけの無い申告があったターンを止める（判定の記録でなくセッションごとの小さい file を読む）
  const unb: unknown[] = [];
  let body: string | null = null;
  try { body = readText(unbackedPath(pyGet(d, "session_id"))); } catch (e) { if (!isOs(e)) throw e; }
  if (body !== null) {
    for (const line of body.split(/(?<=\n)/u)) {
      try { unb.push(pyJsonParse(line)); } catch { continue; }
    }
  }
  if (unb.length) {
    const last = unb[unb.length - 1];
    const cl = pyGet(last, "claim");
    //   **The stop is recorded too** (2026-08-23: "found" was countable, "stopped" was not) / 止めたことを残す
    record(d, "deny", "unbacked_report", { subagent_type: pyGet(last, "subagent_type"), claim: pySlice(falsy(cl) ? "" : cl, 60), seen: unb.length },
      {}, "(stop)");
    block(text("peer-guard.unbacked_report", { agent: pyStr(pyGet(last, "subagent_type")), claim: pyStr(pyGet(last, "claim")), log: C.LOG }));
    return;
  }

  //   **The passing steps are recorded too** (2026-08-23: "0" read two ways) / 通した段も残す
  let files: string[];
  try { files = readdirSync(C.PENDING); } catch {
    record(d, "skip", "no_pending_dir", {}, {}, "(stop)");
    return;
  }
  const hot: [string, string, unknown[]][] = [];
  const mine = sid(d) + "--";   // **only this session's piles** / 自分の山だけ見る
  for (const fn of files) {
    if (!fn.endsWith(".json") || !fn.startsWith(mine)) continue;
    let rows: unknown;
    try { rows = loadJson(join(C.PENDING, fn)); } catch { continue; }
    if (pyLen(rows) >= 2) hot.push([fn.slice(mine.length, -5), fn, pyIter(rows).map((r) => pyGet(r, "who"))]);
  }
  if (!hot.length) {
    record(d, "skip", "nothing_pending", { files: files.length }, {}, "(stop)");
    return;
  }
  for (const [, fn] of hot) {   // **stop once** / 1 回だけ止める
    try { unlinkSync(join(C.PENDING, fn)); } catch { /* gone / 消えていた */ }
  }
  //   **Named by what it is** (2026-08-23; before that `deny_unmerged`, not mixed in counts) / 中身に合わせた名前
  record(d, "deny", "self_merged", { hashes: hot.map(([h]) => h), bodies: Object.fromEntries(hot.map(([h, , w]) => [h, w])) }, {}, "(stop)");
  const listed = hot.map(([h, , w]) => text("peer-guard.merged_line", { h, n: w.length, who: pyJoinStr(", ", w) })).join("\n");
  block(text("peer-guard.self_merged", { listed, ns: ns(), merge: MERGE }));
}

//   The gatekeeper returned: **its verdict is read and recorded here only** / 門番が返った。判定を読んで記録する（ここでしか書かれない）
function postTool(d: Payload, ti: Payload, st: unknown, names: Set<string> | null): void {
  //   条8 (PostToolUse side) — **the claim against the record** (an outside review, 2026-08-18: a broken tool's "result" written by hand) /
  //   条8（PostToolUse 側）— 申告と記録を突き合わせる
  if (names && names.size && names.has(bare(st)) && !NO_TOOLS_OK.includes(bare(st))) {
    const r0 = pyGet(d, "tool_response");
    const txt = respText(falsy(r0) ? {} : r0);
    const m = UNBACKED_RE.exec(txt);
    if (m) {
      const n = traceCount(C.LOG, pyGet(d, "session_id"), bare(st));
      if (n === null) {
        record(d, "skip", "trace_undecidable", { claim: cut(m[0], 60), max_bytes: C.TAIL_MAX }, ti, st);
      } else if (n === 0) {
        record(d, "note", "report_unbacked", { claim: cut(m[0], 60), tool_calls: 0 }, ti, st);
        try {
          mkdirSync(C.UNBACKED_DIR, { recursive: true });
          appendFileSync(unbackedPath(pyGet(d, "session_id")), pyDumps({ subagent_type: st, claim: cut(m[0], 60) }) + "\n");
        } catch (e) { if (!isOs(e) && !(e as { code?: string }).code) throw e; }
      }
    }
  }
  if (names && names.size && names.has(bare(st)) && !NOT_COUNTED.includes(bare(st))) {
    const h = taskHash(pyGet(ti, "prompt"));
    if (h) {
      bump(d, h, bare(st));
      //   條9 (P12) — **keep the tail of the text that came back** / 返ってきた本文の尾を残す
      const r0 = pyGet(d, "tool_response");
      const out = respText(falsy(r0) ? {} : r0);
      rememberTail(h, bare(st), out);
      record(d, "note", "pending_bump", { task_hash: h }, ti, st);
    }
  }
  //   The clusterer returned: its pile is cleared / 突き合わせが返ったら、その山を消す
  if (names && names.size && bare(st) === MERGE) {
    const h = taskHash(pyGet(ti, "prompt"));
    if (h) {
      bump(d, h, MERGE);
      try { unlinkSync(relayPath(h)); } catch { /* gone / 無かった */ }
      record(d, "note", "pending_cleared", { task_hash: h }, ti, st);
    }
  }
  if (names && names.size && bare(st) === GATE) {
    const r0 = pyGet(d, "tool_response");
    const resp = falsy(r0) ? {} : r0;
    const tx = respText(resp);
    const h = taskHash(pyGet(ti, "prompt"));
    const m = verdictIn(tx);
    if (h && m) {
      gateStore(h, m, pyGet(d, "session_id"));
      record(d, "note", "gate_recorded", { task_hash: h, verdict: m[1] }, ti, st);
    } else {
      //   **Async launch**: no verdict yet; **only where to read is kept**. The field first, the text as the fallback (2026-08-29: the async
      //   tool_response has no `content`) / **非同期起動。** 読む場所だけ控える。欄を先に見る。字面は控え
      let out: unknown = isDict(resp) ? pyGet(resp, "outputFile") : null;
      if (falsy(out)) {
        const om = OUTFILE_RE.exec(tx);
        out = om ? om[1] : null;
      }
      if (h && !falsy(out)) {
        gateNoteAsync(h, out, pyGet(d, "session_id"));
        record(d, "note", "gate_async_pending", { task_hash: h, out }, ti, st);
      } else {
        //   **What was seen is kept** (otherwise the next time says only "not picked up": 8 days of it) / 何を見たかを残す
        record(d, "crash", "gate_unparsed", { task_hash: h, verdict: null, saw: cut(tx, 400),
          keys: isDict(resp) ? pySorted(Object.keys(resp)) : String(typeof resp) }, ti, st);
      }
    }
  }
}

function preTool(d: Payload, ti: Payload, st: unknown, names: Set<string> | null): void {
  if (names === null) {
    if (!falsy(pyGet(ti, "name"))) {
      record(d, "deny", "unreadable", {}, ti, st);
      deny(text("peer-guard.unreadable", { root: pluginRoot() }));
    }
    return;
  }

  //   **A body that declares `tools:` is guarded wherever it lives** (2026-08-30) / `tools:` を宣言した体は置き場を問わず守備範囲に入れる
  const decl = declaredNames(pluginRoot(), pyGet(d, "cwd"));
  const guarded = inSet(names, st) || names.has(bare(st)) || nsAll().some((n) => (st as string).startsWith(n)) || inSet(decl, st) || decl.has(bare(st));

  //   **A name given to a body that cannot be checked is counted, not stopped** (2026-08-30, plan C: the harness's own bodies have no .md;
  //   stopping general-purpose too would make the escape habitual) / 確かめられない体に名前が付いたら、止めずに数える
  if (!guarded && !falsy(pyGet(ti, "name"))) record(d, "note", "unknown_agent", { x_name: cut(pyStr(pyGet(ti, "name")), 40) }, ti, st);
  //   **Out of scope is not recorded** (2026-08-23: the spec forbids collecting every Agent call of a session) / 管轄外は記録しない
  if (!guarded) return;

  //   条1 — no name / name を渡させない
  if (!falsy(pyGet(ti, "name"))) {
    record(d, "deny", "name", {}, ti, st);
    deny(text("peer-guard.name", { agent: pyStr(st), names: pySorted(names).join(", ") }));
    return;
  }

  //   条7 — **material carries a tag**; material of another origin is not given to the gatekeeper (an outside review, 2026-08-18) / 材料には札を付ける
  const prompt = pyGet(ti, "prompt");
  const taskH = taskHash(prompt);
  const ptext = reText(falsy(prompt) ? "" : prompt);

  //   条9 (P12) — **no summaries to the clusterer**: by the tail (2026-08-21: inputs cut at [:70], noticed by the clusterer) /
  //   条9（P12）— 要約だけを渡させない（尾で見る）
  if (bare(st) === MERGE) {
    const miss = missingTails(taskH, prompt);
    if (miss.length) {
      record(d, "deny", "relay_truncated", { task_hash: taskH, missing: miss }, ti, st);
      deny(text("peer-guard.relay_truncated", { missing: pyJoinStr(", ", miss) }));
      return;
    }
  }

  const found = [...ptext.matchAll(FOUND_RE)].map((x) => x[1]);
  const badF = found.filter((x) => x !== (taskH || ""));
  if (badF.length) {
    record(d, "deny", "foreign_material", { task_hash: taskH, material: badF.slice(0, 3) }, ti, st);
    deny(text("peer-guard.foreign_material", { material: badF[0], task: taskH || text("peer-guard.none") }));
    return;
  }

  //   条12 — **a change review names the files to read first, pastes no diff, stays short** (2026-10-22, another project; the user approved). 条11's
  //   line shape (an unreadable FOLLOWS line) is looked at first (otherwise one more round trip) /
  //   条12 — 変更の査読の課題文は最初に見る file を名指し、diff を貼らず、短く書かせる。条11 の行の形を先に見る
  if (bare(st) === GATE) {
    const fk = [...ptext.matchAll(FOLLOWS_RE)].map((x) => x[1]);
    const fl = [...ptext.matchAll(FOLLOWS_LINE)].map((x) => x[0]);
    if (fl.length > fk.length) {
      const one = new RegExp(FOLLOWS_RE.source, "iu");
      const bad1 = fl.find((x) => { const mm = one.exec(x); return !(mm && mm.index === 0); });
      if (bad1 === undefined) throw pyError("StopIteration", "");
      record(d, "deny", "round_malformed", { lines: fl.length, keys: fk.length }, ti, st);
      deny(text("peer-guard.round_malformed", { n: fl.length, ok: fk.length, line: cut(pyStrip(bad1), 120) }));
      return;
    }
  }
  if (bare(st) !== MERGE && SCOPE_LINE.test(ptext)) {
    const first = [...ptext.matchAll(FIRST_LINE)].flatMap((ln) => ln[1].replaceAll("`", "").split(new RegExp(`[,、${PY_WS}]+`, "u")))
      .filter((x) => x.includes(".") || x.includes("/"));
    if (!(1 <= first.length && first.length <= FIRST_MAX)) {
      record(d, "deny", "task_no_first", { first: first.length }, ti, st);
      deny(text("peer-guard.task_no_first", { n: first.length, max: FIRST_MAX }));
      return;
    }
    const dm = DIFF_RE.exec(ptext);
    if (dm) {
      record(d, "deny", "task_diff_pasted", { line: cut(pyStrip(dm[0]), 40) }, ti, st);
      deny(text("peer-guard.task_diff_pasted", { line: cut(pyStrip(dm[0]), 40) }));
      return;
    }
    if (cpLen(ptext) > C.TASK_MAX_CHARS) {
      const chars = cpLen(ptext);
      record(d, "deny", "task_too_long", { chars, max: C.TASK_MAX_CHARS }, ti, st);
      deny(text("peer-guard.task_too_long", { n: chars, max: C.TASK_MAX_CHARS }));
      return;
    }
  }

  //   条11 — **a review round does not go on without reading the advice** (2026-10-11; one PR in another project took 7 rounds). **Past
  //   the advice**: `allow ROUND` or `ROUND off` in the user's own words, read by the tool from the transcript (2026-10-22, the user), or a
  //   reason in the task (`ANOTHER ROUND:`), told to the user when the launch passes (2026-12-31, the owner).
  //   **Only when the gatekeeper is launched**, before the cost exit below (otherwise it never runs) /
  //   条11 — 査読の巡を、助言を見ずに続けさせない。**助言を越えるのは、利用者の語か、課題文の理由の行（起動が通るときに利用者に知らせる）。**
  //   門番の起動のときだけ、費用の出口より前で見る
  let told: string | null = null;
  if (bare(st) === GATE) {
    const fk = [...ptext.matchAll(FOLLOWS_RE)].map((x) => x[1]);
    if (fk.length) {
      const tr = TREE_RE.exec(ptext);
      const tp = pyGet(d, "transcript_path");
      const rv = fk.map((k) => reviewRound(k, pyGet(d, "cwd"), tr ? tr[1] : null, falsy(tp) ? "" : tp));
      const badR = rv.filter((x) => x[0] !== "continue");
      const ownHit = badR.find((x) => x[0] === "advice");
      const own = ownHit === undefined ? null : ownHit[2];
      const offs = badR.filter((x) => x[0] === "advice").map((x) => x[3]);
      const off = offs.length && offs.every((o) => !falsy(o)) ? offs[0] : null;
      const allAdvice = badR.every((x) => x[0] === "advice");
      const again = anotherWhy(ptext);
      if (badR.length && badR.some((x) => x[0] === "core_missing")) {
        record(d, "note", "round_core_missing", { follows: fk, core: "missing" }, ti, st);
      //   allow ROUND passes only a stop by advice; the others say how to fix / allow ROUND で通すのは助言で止めたときだけ
      } else if (badR.length && own !== null && own !== undefined && allAdvice) {
        record(d, "pass", "allow_round", { follows: fk, why: pySlice(own, 300), by: "user", advice: badR.map((x) => x[1]) }, ti, st);
      //   `ROUND off` in the user's own words skips the advice stop across turns (2026-10-22, the user); read each time from the transcript /
      //   利用者自身の `ROUND off` の枝では、助言の止めを飛ばす（毎回会話の記録から読む）
      } else if (badR.length && !falsy(off) && allAdvice) {
        record(d, "pass", "round_off", { follows: fk, target: pyGet(off, "target"), by: "user", advice: badR.map((x) => x[1]) }, ti, st);
      //   `CAUSE: ci` passes only a round closed with 0 findings, and only when gh shows a failed CI run on that commit or a later one
      //   (2026-12-05, from a product's PR). Other advice is unchanged; anything unchecked stops /
      //   `CAUSE: ci` で通すのは「指摘 0 で閉じた」巡だけ。その commit か後の commit の CI が failure だと gh で確かめられたときだけ。確かめられなければ止める
      } else if (badR.length && allAdvice && CAUSE_CI_RE.test(ptext) && badR.every((x) => pyEq(pyGet(x[4], "advice"), "closed"))) {
        const ci = badR.map((x) => ciRedSince(x[4]!.sha, x[4]!.repo));
        const miss = ci.find((x) => x[0] !== "red");
        if (miss !== undefined) {
          record(d, "deny", "round_cause_unverified", { follows: fk, why: miss[0], detail: miss[1] }, ti, st);
          deny(text("peer-guard.round_cause_unverified", { why: miss[0], detail: miss[1] || "-" }));
          return;
        }
        record(d, "pass", "round_cause_ci", { follows: fk, runs: ci.map((x) => x[1]) }, ti, st);
      } else if (badR.length && allAdvice && again) {
        record(d, "pass", "round_reported", { follows: fk, why: pySlice(again, 300), by: "ai", advice: badR.map((x) => x[1]) }, ti, st);
        told = text("peer-guard.round_reported", { why: cut(again, 300), detail: pyJoinStr("\n  ", badR.map((x) => x[1])) });
      } else if (badR.length) {
        //   The names are written as literals (the checks cannot read a built name) / 名前は字面で書く
        //   A stop the reason line cannot lift is shown first / 理由の行で越えられない止めを先に見せる
        const i0 = rv.findIndex((x) => x[0] !== "continue" && (allAdvice || x[0] !== "advice"));
        const k0 = fk[i0], info = rv[i0];
        const ex = { follows: fk, detail: info[1] };
        if (info[0] === "advice") {
          record(d, "deny", "round_advice", ex, ti, st);
          deny(text("peer-guard.round_advice", { rec: k0.slice(0, 12), detail: info[1] }));
          return;
        } else if (info[0] === "problems") {
          record(d, "deny", "round_problems", ex, ti, st);
          deny(text("peer-guard.round_problems", { rec: k0.slice(0, 12), detail: info[1] }));
          return;
        } else if (info[0] === "no_record") {
          record(d, "deny", "round_no_record", ex, ti, st);
          deny(text("peer-guard.round_no_record", { detail: info[1] }));
          return;
        } else if (info[0] === "other_tree") {
          record(d, "deny", "round_other_tree", ex, ti, st);
          deny(text("peer-guard.round_other_tree", { rec: k0.slice(0, 12), detail: info[1] }));
          return;
        } else {
          record(d, "deny", "round_crash", ex, ti, st);
          deny(text("peer-guard.round_crash", { rec: k0.slice(0, 12), detail: info[1] }));
          return;
        }
      } else {
        record(d, "pass", "round_continue", { follows: fk }, ti, st);
      }
    }
  }

  //   条13 — **the records are searched by machine before the gatekeeper runs**; what is found is kept here and handed over when it starts
  //   (subagentStart). The start itself is not changed. **Never stops.** Searched only when the gatekeeper passes the cost exit below (#198
  //   review, optional 2) / 条13 — 門番が起きる前に記録を機械で探し、見つけた物を置いて、始まるときに渡す。起動の中身は変えない。**止めない**
  const cost = bodyCost(pluginRoot(), bare(st));
  if (bare(st) === GATE && !(cost !== null && cost < C.GATE_COST_KT)) {
    record(d, "note", "presearch_failed", { why: "not_cheap", detail: cost }, ti, st);
  } else if (bare(st) === GATE) {
    const ps = presearch(ptext, pyGet(d, "cwd"));
    if (ps[0] === "added") {
      const o = ps[1] as Payload;
      if (keepBlock(pyGet(d, "session_id"), ptext, String(o.block)))
        record(d, "note", "presearch_added", { keys: pyGet(o, "keys"), hits: pyGet(o, "hits"), total: pyGet(o, "total") }, ti, st);
      else record(d, "note", "presearch_failed", { why: "not_kept" }, ti, st);
    } else if (ps[0] === "no_keys") {
      record(d, "note", "presearch_no_keys", {}, ti, st);
    } else {
      record(d, "note", "presearch_failed", { why: ps[0], detail: ps[1] }, ti, st);
    }
  }

  //   条2 is **cut by cost** (cost was read before 条13) / 条2 は費用で切る
  if (cost !== null && cost < C.GATE_COST_KT) {
    record(d, "pass", "cheap", { cost_kt: cost, task_hash: taskH, material: found.length }, ti, st);
    if (told !== null) emit({ tell: told });
    return;
  }

  //   条2 — no launch the gatekeeper has not passed / 門番を通していない起動を止める
  const h = taskHash(prompt);
  if (h === null) {
    record(d, "deny", "no_marker", {}, ti, st);
    deny(text("peer-guard.no_marker", { ns: ns().replace(/:+$/u, ""), gate: GATE }));
    return;
  }

  //   **Pick up async gatekeepers here**, even when a verdict file exists (条5 waits for the second) / 非同期の門番をここで拾い直す
  const av = gateResolveAsync(h);
  if (av) record(d, "note", "gate_recorded_async", { task_hash: h, verdict: av }, ti, st);

  const path = join(C.GATE_DIR, h + ".json");
  if (!pyExists(path)) {
    record(d, "deny", "no_verdict", { task_hash: h }, ti, st);
    deny(text("peer-guard.no_verdict", { hash: h, ns: ns().replace(/:+$/u, ""), gate: GATE }));
    return;
  }
  let v: unknown;
  try { v = loadJson(path); } catch { v = {}; }
  if (!pyEq(pyGet(v, "verdict"), "LAUNCH")) {
    record(d, "deny", "no_launch", { task_hash: h, verdict: pyGet(v, "verdict") }, ti, st);
    const vv = pyGet(v, "verdict"), dt = pyGet(v, "detail");
    deny(text("peer-guard.no_launch", { verdict: pyStr(falsy(vv) ? text("peer-guard.unreadable_verdict") : vv), hash: h,
      detail: pyStr(falsy(dt) ? text("peer-guard.none_paren") : dt) }));
    return;
  }

  //   条4 — two bodies at most (a constant; not the gatekeeper's verdict, type or axis). 条6 — **no old verdicts** (the material changes,
  //   the task does not) / 条4 — 2 体で打ち切る。条6 — 古い判定を使わせない
  const vs0 = pyGet(v, "verdicts");
  const vs = pyIter(falsy(vs0) ? [] : vs0);
  const fresh = vs.filter((x) => { const t = pyGet(x, "ts"); return !falsy(t) && (now() - pyNum(t)) <= C.GATE_TTL; });
  if (vs.length && !fresh.length) {
    let old: number | null = null;
    for (const x of vs) { const t = pyGet(x, "ts"); const n = pyNum(falsy(t) ? 0 : t); if (old === null || n > old) old = n; }
    record(d, "deny", "stale", { task_hash: h, age_h: pyRound1((now() - old!) / 3600) }, ti, st);
    deny(text("peer-guard.stale", { hours: pyFixed1((now() - old!) / 3600), ns: ns().replace(/:+$/u, ""), gate: GATE }));
    return;
  }

  //   **One NO_LAUNCH among the verdicts still in time stops it**, whatever came after (2026-12-24: asking again until two LAUNCH came let
  //   the launch through) / **期限内の判定に NO_LAUNCH が 1 つでもあれば止める。** 後の LAUNCH では消えない（2026-12-24: LAUNCH が 2 つ出るまで
  //   聞き直すと通った）
  const refused = fresh.find((x) => !pyEq(pyGet(x, "verdict"), "LAUNCH"));
  if (refused !== undefined) {
    record(d, "deny", "no_launch", { task_hash: h, verdict: pyGet(refused, "verdict"), earlier: true }, ti, st);
    //   when it was said, and its own words / いつの判定かと、その付記
    const said = pyGet(refused, "detail");
    deny(text("peer-guard.no_launch", { verdict: pyStr(pyGet(refused, "verdict")), hash: h,
      detail: `${pyStr(pyGet(refused, "at"))} ${pyStr(falsy(said) ? text("peer-guard.none_paren") : said)}` }));
    return;
  }

  //   **The axis refines; the setup holds without it** (an outside review's counterexample: deterministic is not correct) / 軸は精緻化。無くても成立する
  const dt = pyGet(v, "detail");
  const na = AXIS_RE.exec(reText(falsy(dt) ? "" : dt));
  const axis = na && Object.hasOwn(AXES, na[1].toLowerCase()) ? na[1].toLowerCase() : DEFAULT_AXIS;
  const limit = BODIES;   // **always 2** / 常に 2

  //   条5 — **the gatekeeper once more before launching** (2/5 cases that should fail passed; 20–30k against 400k) / 門番をもう一度通す
  const ok = fresh.filter((x) => pyEq(pyGet(x, "verdict"), "LAUNCH"));
  if (ok.length < 2) {
    record(d, "deny", "need_second", { task_hash: h, axis, verdicts: ok.length }, ti, st);
    deny(text("peer-guard.need_second", { ns: ns().replace(/:+$/u, ""), gate: GATE }));
    return;
  }

  //   **A split axis does not stop**; recorded (falls to the default) / 軸が割れても止めない。記録だけ残す
  const axes = ok.slice(-2).map((x) => pyGet(x, "axis"));
  if (!pyEq(axes[0], axes[1])) record(d, "note", "axis_split_defaulted", { task_hash: h, axes, used: DEFAULT_AXIS }, ti, st);

  const l0 = pyGet(v, "launched");
  const launched = falsy(l0) ? [] : l0;
  if (pyLen(launched) >= limit) {
    const already = pyIter(launched).map((r) => pyGet(r, "who"));
    record(d, "deny", "over_bodies", { task_hash: h, limit, already }, ti, st);
    deny(text("peer-guard.over_bodies", { limit: String(limit), launched: String(pyLen(launched)),
      who: pyJoinStr(text("peer-guard.sep"), pyIter(launched).map((r) => { const w = pyGet(r, "who"); return falsy(w) ? "?" : w; })) }));
    return;
  }

  try {
    const vd = v as Payload;
    if (!Object.hasOwn(vd, "launched")) vd.launched = [];
    const cur = vd.launched;
    if (!Array.isArray(cur)) throw pyError("AttributeError", `'${pyType(cur)}' object has no attribute 'append'`);
    cur.push({ who: bare(st), at: stamp() });
    writeJson(path, vd);
  } catch { /* the count is best effort / 数えは書ければよい */ }

  const l1 = pyGet(v, "launched");
  record(d, "pass", "verdict", { task_hash: h, bodies: limit, nth: pyLen(falsy(l1) ? [] : l1) }, ti, st);
  if (told !== null) emit({ tell: told });
}

export { main };
if (isEntry(import.meta.url)) await run(HOOK, main);
