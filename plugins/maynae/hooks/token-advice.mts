// token-advice — **two notices to save tokens. It never stops.**
// token-advice —— **トークンを減らすための知らせを 2 つ出す。止めない。**
//
//   Why. (2026-10-19, to save tokens the recommended setting became auto-compact at 200K; the default is about 967K)
//   On a machine or conversation without the setting, the context grows far past 200K without compacting, and each call gets heavy.
//   The user cannot be asked to restart at the terminal, so hooks.json is not changed and only registry.json wires this in
//   (hooks.json already wires SessionStart and Stop to dispatch.py). Built the same way as compact-note.
//   なぜ。（2026-10-19、トークン削減のため自動圧縮を 20 万で起こす設定を推奨にした。既定は約 967K）
//   設定が入っていない機械・会話では、文脈が 20 万を大きく超えても圧縮されず、1 回の呼び出しが重くなる。
//   利用者に端末での再起動は頼めないので、hooks.json は変えず registry.json の配線だけで効く形にした
//   （hooks.json は SessionStart・Stop とも受け口 dispatch.py に配線済み）。作りは compact-note に合わせた。
//
//   SessionStart (source startup, resume or compact)
//       Read the auto-compact setting: the environment variable CLAUDE_CODE_AUTO_COMPACT_WINDOW, and `autoCompactWindow` and
//       `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW` in `~/.claude/settings.json` and the cwd's `.claude/settings.json` and
//       `.claude/settings.local.json` (a file that cannot be read is skipped). The value that counts is the first of
//       environment → local → cwd → home. Only when there is none, or it is over RECOMMENDED, the recommended value and how to write it go
//       out both as systemMessage (for the user) and additionalContext (for the model). **The setting is not changed.**
//       It checks after a compact too (2026-10-21, the user: "often"; in a long conversation the start notice is far behind).
//       自動圧縮の設定を読む: 環境変数 CLAUDE_CODE_AUTO_COMPACT_WINDOW、`~/.claude/settings.json`、
//       cwd の `.claude/settings.json`・`.claude/settings.local.json` の `autoCompactWindow` と
//       `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW`（読めない file は飛ばす）。効く値は 環境変数 → local → cwd → 家 の順で最初の 1 つ。
//       どれも無いか、効く値が RECOMMENDED を超えるときだけ、推奨の値と書き方を systemMessage（利用者向け）と
//       additionalContext（モデル向け）の両方で出す。**設定は変えない。**
//       圧縮の後（compact）も確かめる（2026-10-21、利用者「頻繁に」。長い会話では起動の知らせが遠くなる）。
//   Stop
//       From message.usage of the last assistant line of the transcript (transcript_path), the context size
//       = input_tokens + cache_read_input_tokens + cache_creation_input_tokens (read from the end).
//       Over THRESHOLD, one systemMessage. Once per stage (250K, 350K, 450K… in STEP) per session; the stages are kept in
//       `<state>/token-advice/<session_id>.json`. When the auto-compact setting is missing or over RECOMMENDED, the recommended value is
//       added in a word (not when it is set; 2026-10-21).
//       **It never stops** (no decision block). When the inside fails, it prints nothing.
//       会話の記録（transcript_path）の最後の assistant の行の message.usage から、文脈の大きさ
//       = input_tokens + cache_read_input_tokens + cache_creation_input_tokens を出す（末尾から読む）。
//       THRESHOLD を超えたら systemMessage で 1 回知らせる。段（25 万・35 万・45 万…と STEP 刻み）ごとに、
//       同じ session では 1 回まで。段の記録は `<状態の置き場>/token-advice/<session_id>.json`。
//       知らせるとき、自動圧縮の設定が無いか RECOMMENDED を超えていれば、推奨の値を一言添える（設定があれば添えない。2026-10-21）。
//       **決して止めない**（decision block を出さない）。中の処理が落ちても何も出さない。
//
//   Moved from token-advice.py to TS on 2026-10-28 (the sixth gate of the move). The judging did not change.
//   Differences left on purpose, none reachable from what Claude Code sends: a number written as a float (1.0, 1e5) in a setting or a
//   usage field (Python's int() did not read it; JS cannot tell it from an integer), NaN or Infinity in a settings file, the stage file
//   or a transcript line, the way the stage file is written back (0.0 as 0, a non-ASCII string unescaped, object keys that are numbers
//   reordered, 1e400 as null; review, light 2), a non-ASCII digit or an integer past 2^53 in a setting or a usage field (review, light 1),
//   a session_id that is a float, a list or an object (the stage file's name), a transcript_path that is a number (Python's open() took
//   it as a file descriptor; here it fails as context_failed), and the wording of the why in a crash row
//   2026-10-28 に token-advice.py から TS に移した（門の移し替えの 6 本目）。判定は変えていない。
//   わざと残した違い。どれも Claude Code が送る入力からは届かない: 設定や usage の欄の小数の書き方の数（1.0・1e5。Python の int() は
//   読まなかった。JS では整数と区別できない）、設定の file・段の記録・会話の記録の行の NaN・Infinity、段の記録を書き戻す形（0.0 が 0 に・
//   ASCII でない文字列を逃がさない・数の名前の鍵の並び・1e400 が null に。査読の軽 2）、設定や usage の欄の ASCII でない数字と 2^53 を
//   超える整数（査読の軽 1）、小数・配列・object の session_id（段の記録の名前）、数の transcript_path（Python の open() は file の番号
//   として開いた。こちらは context_failed で落ちる）、落ちた行の why の文面
//
// 発見者: 利用者 —— 2026-10-19 自動圧縮を 20 万で起こす設定を推奨にし、設定の無い会話と大きくなった文脈を知らせる
import { closeSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { brand, falsy, isEntry, pyDumps, pyInt, recorder, run, stateDir, text, UTF8, type Payload } from "./lib/gate.mts";

const HOOK = "token-advice";

export const DECISIONS = [
  "crash",   // the mechanism could not do its work / 機構が仕事をできなかった
  "deny",    // stopped (this mechanism does not use it; the six words are shared by every hook) / 止めた（この機構は使わない。6 語は全フック共通）
  "idle",    // the premise does not hold / 前提が立たない
  "note",    // counted only (not judged) / 数えただけ（判定していない）
  "pass",    // judged and passed / 判定して通した
  "skip",    // out of scope (not judged) / 管轄外（判定しなかった）
] as const;
export const RULES = [
  "advised",          // at start, the auto-compact setting was recommended / 起動時に、自動圧縮の設定を勧めた
  "setting_ok",       // at start, the setting was at most the recommended value / 起動時に、設定が推奨の値以下だった
  "setting_failed",   // the check at start failed (prints nothing) / 起動時の確かめが落ちた（何も出さない）
  "not_start",        // SessionStart, but not a start, resume or compact / SessionStart だが起動・再開・圧縮の後ではない
  "context_noted",    // the context size was noticed / 文脈の大きさを知らせた
  "context_small",    // the context is at most the threshold / 文脈が閾値以下
  "context_seen",     // this stage was already noticed / 同じ段はもう知らせた
  "no_usage",         // the transcript has no usage, or cannot be read / 会話の記録に usage が無い・読めない
  "context_failed",   // the context check failed (prints nothing) / 文脈の確かめが落ちた（何も出さない）
  "not_applicable",   // another event / 行事が違う
  "undeclared",
  "decision_undeclared",
  "hook_crashed",
] as const;
export const record = recorder(HOOK, DECISIONS, RULES);   // exported for the contract test (undeclared names) / 契約試験が宣言に無い名前を払い出すため

export const RECOMMENDED = 300_000;   // the recommended auto-compact window (tokens). **Here only** (2026-10-25, 200K to 300K) / 推奨の自動圧縮の窓（トークン）。**ここ 1 か所**（2026-10-25、20 万から 30 万へ）
export const THRESHOLD = 250_000;     // where the context notice starts (tokens). **Here only** (2026-10-25, 150K to 250K) / 文脈の大きさを知らせ始める値（トークン）。**ここ 1 か所**（2026-10-25、15 万から 25 万へ）
const STEP = 100_000;                 // the stage step (250K, 350K, 450K…) / 段の刻み（25 万・35 万・45 万…）
const ENV_KEY = "CLAUDE_CODE_AUTO_COMPACT_WINDOW";
const CHUNK = 256 * 1024;             // one read of the transcript from the end / 会話の記録を後ろから読む 1 回の大きさ
const TAIL_MAX = 8_000_000;           // how far it reads from the end (within the 10 seconds dispatch gives each hook) / 後ろから読む上限（受け口が本体ごとに切る 10 秒に収める）
const SOURCES = ["startup", "resume", "compact"];
const USAGE = ["input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Python's ValueError, for what Python raised outside the OSError it caught / Python が OSError の外で上げた ValueError */
function valueError(message: string): Error {
  const e = new Error(message);
  e.name = "ValueError";
  return e;
}

// ---- ア: the setting check at start / 起動時の設定の確かめ ---------------------------------------------
/** An int when it reads as one, else null (the Python gate's _int: a bool is not one) / 整数に読めれば数、読めなければ null */
function int(v: unknown): number | null {
  if (typeof v === "boolean") return null;
  if (typeof v === "number") return Number.isInteger(v) ? v : null;
  if (typeof v !== "string") return null;
  try { return pyInt(v); } catch { return null; }
}

/** Python's os.path.join for relative parts: no "/" is added after one that ends with "/", and nothing is normalized /
 *  Python の os.path.join（相対の部分だけ）。"/" で終わる部分の後には足さず、道を正規化しない */
const pyJoin = (a: string, ...parts: string[]): string => parts.reduce((p, b) => p + (p.endsWith("/") ? "" : "/") + b, a);

/** [the value that counts, where it came from], or [null, null] when there is none. Order: environment → local → cwd → home (a file that
 *  cannot be read is skipped). A cwd that is not a string throws, as Python's os.path.join did /
 *  (効く値, 出所)。どこにも無ければ (null, null)。順は 環境変数 → local → cwd → 家（読めない file は飛ばす）。
 *  文字列でない cwd は落ちる（Python の os.path.join と同じ） */
export function setting(cwd: unknown): [number | null, string | null] {
  let n = int(process.env[ENV_KEY]);
  if (n !== null) return [n, "env " + ENV_KEY];
  if (typeof cwd !== "string") throw new TypeError(`expected str, bytes or os.PathLike object, not ${typeof cwd}`);
  const home = process.env.HOME || homedir();
  const files = [pyJoin(cwd, ".claude", "settings.local.json"), pyJoin(cwd, ".claude", "settings.json"), pyJoin(home, ".claude", "settings.json")];
  for (const p of files) {
    let raw: string;
    try { raw = UTF8.decode(readFileSync(p)); } catch { continue; }
    let s: unknown;
    try { s = JSON.parse(raw); } catch { continue; }
    if (!isObject(s)) continue;
    n = int(s.autoCompactWindow);
    if (n !== null) return [n, p + " autoCompactWindow"];
    const env = s.env;
    n = isObject(env) ? int(env[ENV_KEY]) : null;
    if (n !== null) return [n, p + " env." + ENV_KEY];
  }
  return [null, null];
}

// ---- イ: the context size notice / 文脈の大きさの知らせ ---------------------------------------------
/** Byte lines of a buffer split at "\n" / バッファを "\n" で切った行 */
function splitLines(b: Buffer): Buffer[] {
  const out: Buffer[] = [];
  let at = 0;
  for (let i = b.indexOf(10); i !== -1; i = b.indexOf(10, at)) {
    out.push(b.subarray(at, i));
    at = i + 1;
  }
  out.push(b.subarray(at));
  return out;
}

/** The context size from the usage of the last assistant line of the transcript, or null when there is none or it cannot be read.
 *  **Read from the end** / 会話の記録の最後の assistant の行の usage から、文脈の大きさ。無い・読めなければ null。**末尾から読む** */
export function lastUsage(path: unknown): number | null {
  if (typeof path !== "string") throw new TypeError(`expected str, bytes or os.PathLike object, not ${typeof path}`);
  if (path.includes("\0")) throw valueError("embedded null byte");
  let fd: number;
  try {
    fd = openSync(path, "r");
  } catch { return null; }
  try {
    const st = fstatSync(fd);
    if (st.isDirectory()) return null;   // Python's open() of a folder is an OSError / Python は folder を開けず OSError
    const end = st.size;
    let pos = end;
    let buf: Buffer = Buffer.alloc(0);
    while (pos > 0 && end - pos < TAIL_MAX) {
      const step = Math.min(CHUNK, pos);
      pos -= step;
      const chunk = Buffer.alloc(step);
      readSync(fd, chunk, 0, step, pos);
      let lines = splitLines(Buffer.concat([chunk, buf]));
      //   The first line may be cut, so it waits for the next round (read when the head of the file is reached)
      //   頭の 1 行は途中から読んだかもしれないので、次の回へ持ち越す（file の頭まで来たら読む）
      if (pos > 0) [buf, lines] = [lines[0], lines.slice(1)];
      else buf = Buffer.alloc(0);
      for (const raw of lines.toReversed()) {
        if (!raw.includes('"assistant"')) continue;
        let d: unknown;
        try { d = JSON.parse(raw.toString("utf-8")); } catch { continue; }
        if (!isObject(d) || d.type !== "assistant" || !falsy(d.isSidechain)) continue;
        //   Python's `(d.get("message") or {}).get("usage")`: a true message that is not an object throws (context_failed)
        //   Python と同じ読み方。真で object でない message は落ちる（context_failed）
        const m = falsy(d.message) ? {} : d.message;
        if (!isObject(m)) {
          const e = new Error(`'${Array.isArray(m) ? "list" : typeof m === "string" ? "str" : typeof m === "boolean" ? "bool" : Number.isInteger(m) ? "int" : "float"}' object has no attribute 'get'`);
          e.name = "AttributeError";
          throw e;
        }
        const u = m.usage;
        if (!isObject(u)) continue;
        return USAGE.reduce((a, k) => a + (int(u[k]) ?? 0), 0);
      }
    }
    return null;
  } finally {
    closeSync(fd);
  }
}

/** The stage number (0 is 250K, 1 is 350K…), or null at most the threshold / 段の番号（0 が 25 万、1 が 35 万…）。閾値以下なら null */
export function stageOf(n: number | null): number | null {
  if (n === null || n <= THRESHOLD) return null;
  return Math.floor((n - THRESHOLD) / STEP);
}

/** str() of a session_id, as far as it matters for the file name (a float, a list or an object is the difference left) /
 *  session_id の str()（file の名前に効く範囲。小数・配列・object は残した違い） */
const pyStr = (v: unknown): string => typeof v === "boolean" ? (v ? "True" : "False") : typeof v === "string" ? v : JSON.stringify(v) ?? "";

/** The stage file. Only letters, digits, `-` and `_` of the session_id are kept (the path cannot leave the folder) /
 *  段の記録の道。session_id の字は英数・`-`・`_` だけ残す（道の外へ出さない） */
export function seenPath(d: Payload): string {
  const sid = (falsy(d.session_id) ? "" : pyStr(d.session_id)).replace(/[^A-Za-z0-9_-]/gu, "") || "unknown";
  return join(stateDir(), "token-advice", sid + ".json");
}

/** Python's round(): halves go to the even side / Python の round()。ちょうど半分は偶数の側へ */
function pyRound(x: number): number {
  const f = Math.floor(x);
  const r = x - f;
  return r > 0.5 || (r === 0.5 && f % 2 !== 0) ? f + 1 : f;
}

function main(d: Payload): void {
  //   Read only inside the try that needs it, as Python did: process.cwd() throws when the folder it runs in is gone, and outside a try
  //   that would close the event (a block at Stop; review, medium 1)
  //   使う try の中でだけ読む（Python と同じ）。走る場所の folder が消えていると process.cwd() は落ち、try の外だと閉じる（Stop で block。査読の中 1）
  const cwdOf = (): unknown => (falsy(d.cwd) ? process.cwd() : d.cwd);
  if (d.hook_event_name === "SessionStart") {
    if (!SOURCES.includes(d.source as string)) {
      record(d, "skip", "not_start", { source: d.source ?? null });
      return;
    }
    let value: number | null = null;
    let where: string | null = null;
    let out = "";
    try {
      [value, where] = setting(cwdOf());
      if (value !== null && value <= RECOMMENDED) {
        record(d, "pass", "setting_ok", { value, where });
        return;
      }
      const found = value === null ? text("token-advice.found_none") : text("token-advice.found_value", { value, where });
      out = JSON.stringify({ systemMessage: text("token-advice.setting_user", { brand: brand(), found, rec: RECOMMENDED }),
        hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: text("token-advice.setting_model", { brand: brand(), found, rec: RECOMMENDED }) } });
    } catch (e) {
      record(d, "crash", "setting_failed", { why: (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, 200) });
      return;
    }
    record(d, "note", "advised", { value, where });
    process.stdout.write(out + "\n");
    return;
  }

  if (d.hook_event_name !== "Stop") {
    record(d, "skip", "not_applicable");
    return;
  }

  //   **It never stops at Stop.** The only output is systemMessage. When the inside fails, it prints nothing
  //   **Stop では決して止めない。** 出すのは systemMessage だけ。中の処理が落ちても何も出さない
  let n: number | null = null;
  let st: number | null = null;
  let value: number | null = null;
  let msg = "";
  try {
    n = lastUsage(falsy(d.transcript_path) ? "" : d.transcript_path);
    if (n === null) {
      record(d, "idle", "no_usage");
      return;
    }
    st = stageOf(n);
    if (st === null) {
      record(d, "pass", "context_small", { tokens: n });
      return;
    }
    const p = seenPath(d);
    let seen: unknown[];
    try {
      const v: unknown = JSON.parse(UTF8.decode(readFileSync(p)));
      seen = Array.isArray(v) ? v : [];
    } catch { seen = []; }
    const at = st;
    //   Python's `in`: True and False equal 1 and 0 / Python の in と同じ（True・False は 1・0 と等しい）
    if (seen.some((v) => v === at || (typeof v === "boolean" && Number(v) === at))) {
      record(d, "pass", "context_seen", { tokens: n, stage: st });
      return;
    }
    msg = text("token-advice.context", { brand: brand(), man: pyRound(n / 10000), tokens: n });
    //   Add a word when there is no setting or it is over the recommended value; nothing when it is set
    //   設定が無いか推奨より大きければ一言添える。設定があれば何も足さない
    [value] = setting(cwdOf());
    if (value === null || value > RECOMMENDED) msg += text("token-advice.context_setting", { rec: RECOMMENDED });
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, pyDumps([...seen, st]));
  } catch (e) {
    record(d, "crash", "context_failed", { why: (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, 200) });
    return;
  }
  record(d, "note", "context_noted", { tokens: n, stage: st, setting: value });
  process.stdout.write(JSON.stringify({ systemMessage: msg }) + "\n");
}

export { main };
if (isEntry(import.meta.url)) await run(HOOK, main);
