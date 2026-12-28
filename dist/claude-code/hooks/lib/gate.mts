// gate — **the parts every gate shares**: the decision log row, the message table, closing on a crash, the entry check, reading a shell command.
// gate —— **門がみな使う部品**: 判定の記録の行・門の文の表・落ちたら閉じる仕掛け・入口の見分け・殻の命令の読み方。
//
//   Kept in one place so that a fix reaches every gate; a copy fixed in one gate only is how gates drift apart.
//   1 か所に置くのは、直しが全部の門に届くようにするため。門ごとに写すと、1 本だけ直した写しが残る。
//
//   Placed in hooks/lib/, outside the list of gates (hooks/*.mts).
//   門の一覧（hooks/*.mts）の外の hooks/lib/ に置く。
import { appendFileSync, closeSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMainThread, workerData } from "node:worker_threads";

//   **Started in a worker by dispatch.mts**: the entry passes the gate's path and the raw payload in workerData, so the gate reads
//   neither argv nor stdin. Outside a worker (tests, a gate started by hand) nothing changes
//   **dispatch.mts が worker で起こした門**。入口は門の道と生の入力を workerData で渡すので、門は argv も標準入力も読まない。
//   worker の外（試験・手で起こした門）では何も変わらない
//   **A gate must read its payload through this file, not from stdin itself**: a worker's stdin is empty, so a gate reading fd 0 directly
//   would judge an empty payload and stop nothing / **門は入力をこの file から読む。標準入力を自分で読まない**: worker の標準入力は空なので、
//   fd 0 を直に読む門は空の入力で判定し、何も止めない
const W: { gate: string; raw: string } | null =
  !isMainThread && workerData && typeof workerData === "object" && typeof (workerData as { gate?: unknown }).gate === "string"
    ? { gate: (workerData as { gate: string }).gate, raw: String((workerData as { raw?: unknown }).raw ?? "") } : null;

//   **The observe flag's value is an end date**; "1" (no date) is honoured for one minor version only (UNDATED_LAST), then read as expired.
//   The entry (dispatch.mts) reads the flag the same way
//   **観測の旗の値は終わりの日付**。日付の無い「1」は 1 つの版（UNDATED_LAST）の間だけ効き、その後は期限切れと読む。入口（dispatch.mts）も同じ読み方
export const UNDATED_LAST = "0.65";
export function observeMode(v: string | undefined = process.env.MAYNAE_OBSERVE, day?: string, ver: string | null | "" = ""): "off" | "on" | "undated" | "expired" {
  if (!v) return "off";
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const n = new Date();
    const today = day ?? `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
    return today <= v ? "on" : "expired";
  }
  if (v === "1") {
    if (ver === "") {
      try {
        const x = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", ".claude-plugin", "plugin.json"), "utf8")).version;
        ver = typeof x === "string" ? x : null;
      } catch { ver = null; }
    }
    return typeof ver === "string" && ver.startsWith(UNDATED_LAST + ".") ? "undated" : "expired";
  }
  return "off";
}
export const observing = (): boolean => { const m = observeMode(); return m === "on" || m === "undated"; };

/** The observe flag for named gates (MAYNAE_OBSERVE_GATES=END:gate,gate); the same reading as dispatch.mts observeGates. A named
 *  gate's rows carry observe: true until END, so its stops are not counted as stops / 名指しの門だけの観測の旗。dispatch.mts の observeGates と同じ読み方。
 *  名指しの門の行は日付まで observe: true になり、止めとして数えない */
export function observeGates(v: string | undefined = process.env.MAYNAE_OBSERVE_GATES, day?: string): { mode: "off" | "on" | "expired" | "bad"; gates: Set<string> } {
  if (!v) return { mode: "off", gates: new Set() };
  const m = /^([0-9]{4}-[0-9]{2}-[0-9]{2}):([a-z0-9-]+(?:,[a-z0-9-]+)*)$/u.exec(v);
  const n = new Date();
  const today = day ?? `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
  //   A real date no more than 31 days ahead (the same as dispatch.mts gatesDateOk) / 暦に在り 31 日より先でない日付（dispatch.mts の gatesDateOk と同じ）
  const t = m ? Date.parse(m[1] + "T00:00:00Z") : NaN, d = Date.parse(today + "T00:00:00Z");
  if (!m || Number.isNaN(t) || Number.isNaN(d) || new Date(t).toISOString().slice(0, 10) !== m[1] || t - d > 31 * 864e5) return { mode: "bad", gates: new Set() };
  return today <= m[1] ? { mode: "on", gates: new Set(m[2].split(",")) } : { mode: "expired", gates: new Set() };
}
const observingGate = (hook: string): boolean => observing() || observeGates().gates.has(hook);

export type Payload = Record<string, unknown>;
type Env = Record<string, string | undefined>;

const TABLE = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data", "gate_messages.json");
const TAIL = 4 * 1024 * 1024;

/** MAYNAE_LANG → LC_ALL・LC_MESSAGES・LANG → English / 門の文の言語 */
export function lang(env: Env = process.env): "ja" | "en" {
  for (const k of ["MAYNAE_LANG", "LC_ALL", "LC_MESSAGES", "LANG"]) {
    const v = (env[k] ?? "").trim().toLowerCase();
    if (v) return v.startsWith("ja") ? "ja" : "en";
  }
  return "en";
}

function fill(s: string, vals: Record<string, unknown>): string {
  for (const [k, v] of Object.entries(vals)) s = s.split("{{" + k + "}}").join(String(v));
  return s;
}

function entry(key: string): string | null {
  try {
    const m = JSON.parse(readFileSync(TABLE, "utf8"))[key];
    const v = m?.[lang()] || m?.ja;
    return typeof v === "string" ? v : null;
  } catch { return null; }
}

/** The message for key. When the table cannot be read, say so, so the run is not mistaken for a normal one /
 *  表の文。表が読めなければ、そう書く（ふつうの回と見分けが付くように） */
export function text(key: string, vals: Record<string, unknown> = {}): string {
  const s = entry(key);
  if (s !== null) return fill(s, vals);
  const broken = lang() === "en"
    ? "**Stopped.** (Could not read the message table data/gate_messages.json: {{_key}})"
    : "**止めました。**（止める文の表 data/gate_messages.json が読めませんでした: {{_key}}）";
  return fill(broken, { ...vals, _key: key });
}

/** The message for key, or the gate's own wording when the table cannot be read / 表が読めなければ門の元の文 */
export function textOr(fallback: string, key: string, vals: Record<string, unknown> = {}): string {
  return fill(entry(key) ?? fallback, vals);
}

/** The bodies' namespaces, from MAYNAE_AGENT_NS: names separated by commas, each returned with ":" at its end. The first is the one
 *  the gates write in their guidance. A value with no name in it counts as unset (maynae), so a slip never leaves the bodies unguarded.
 *  体の名前空間。MAYNAE_AGENT_NS をコンマで区切って読み、どれも末尾に ":" を付けて返す。先頭は門が案内の文に書く名。名が 1 つも無い値は、
 *  設定なし（maynae）と同じに読む。書き損じで体が守られなくなることは無い */
export function nsList(set: string): string[] {
  const names = set.split(",").map((s) => s.trim().replace(/[\s:]+$/u, "")).filter((s) => s !== "");
  return (names.length ? names : ["maynae"]).map((s) => s + ":");
}

/** Python's whitespace, the characters str.strip() and str.split() take: JS's \s lacks \x1c-\x1f and \x85 and has ﻿.
 *  For a character class (`[${PY_WS}]`) / Python の空白（str.strip・str.split の字）。JS の \s は \x1c〜\x1f・\x85 を持たず、﻿ を持つ。字の組に入れて使う */
export const PY_WS = "\\t\\n\\x0b\\x0c\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";

/** Python's int() of a str: spaces around, a sign, "_" between digits. Anything else throws, with Python's words. Non-ASCII digits
 *  (Python's int() reads "８００") throw here, and integers past 2^53 lose digits /
 *  Python の int()。前後の空白・符号・数字の間の "_"。ほかは Python と同じ文で落ちる。ASCII でない数字（Python は「８００」を読む）は
 *  ここでは落ち、2^53 を超える整数は桁を失う */
export function pyInt(s: string): number {
  const t = s.replace(new RegExp(`^[${PY_WS}]+|[${PY_WS}]+$`, "gu"), "");
  if (!/^[+-]?\d+(?:_\d+)*$/u.test(t)) throw new Error(`invalid literal for int() with base 10: ${JSON.stringify(s)}`);
  return Number(t.replace(/_/gu, ""));
}

/** Strict UTF-8 that keeps a BOM, as Python's open(..., encoding="utf-8") reads / 厳密で BOM も残す（Python の encoding="utf-8" と同じ） */
export const UTF8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/** Python's truth: None, "", 0, False and empty lists and objects are false (`x or ""` and `bool(x)`) /
 *  Python の真偽: None・""・0・False・空の配列と object は偽（`x or ""` と `bool(x)`） */
export function falsy(v: unknown): boolean {
  if (v === null || v === undefined || v === "" || v === 0 || v === false) return true;
  if (Array.isArray(v)) return v.length === 0;
  return typeof v === "object" && Object.keys(v as object).length === 0;
}

/** Where the gates keep their decision log and marks: MAYNAE_STATE_DIR, else $XDG_STATE_HOME/maynae (~/.local/state/maynae) /
 *  門の判定の記録と印の置き場: MAYNAE_STATE_DIR、無ければ $XDG_STATE_HOME/maynae（~/.local/state/maynae） */
export function stateDir(env: Env = process.env): string {
  return env.MAYNAE_STATE_DIR || join(env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "maynae");
}

/** The name at the head of a notice ("maynae token-advice: …"): MAYNAE_BRAND, else "maynae". A product that takes the gates in shows
 *  its own name / 知らせの頭の名前（「maynae token-advice: …」）: MAYNAE_BRAND、無ければ "maynae"。門を取り込む製品は自分の名前を出す */
export function brand(env: Env = process.env): string {
  return env.MAYNAE_BRAND || "maynae";
}

/** The path of a per-turn mark under <state>/<folder>/ (session_id, transcript_path, agent_id; only letters, digits, - and _).
 *  A gate that writes a mark and a gate that reads it both take the path from here /
 *  ターンごとの印の道（<状態の置き場>/<folder>/。session_id・transcript_path・agent_id。字は英数・`-`・`_` だけ）。
 *  印を書く門と読む門が、どちらもここから道を取る */
export function turnMark(d: Payload, folder: string): string {
  //   A value that is not a string throws, as Python's "+" does (the caller records the failure) / 文字列でない値は落ちる（Python の + と同じ。呼び手が記録する）
  const part = (v: unknown): string => {
    if (falsy(v)) return "";
    if (typeof v !== "string") throw new TypeError(`${typeof v} in the turn key, not a string`);
    return v;
  };
  const key = part(d.session_id) + "|" + part(d.transcript_path) + "|" + part(d.agent_id);
  //   u: one "_" per code point, as Python's re.sub (without it an emoji becomes "__" and the reader looks elsewhere)
  //   u: 符号位置ごとに "_" を 1 つ（Python の re.sub と同じ。無いと絵文字が "__" になり、読む門が別の道を探す）
  return join(stateDir(), folder, safeKey(key) + ".json");
}

/** The key of the per-turn mark in its folder (the name turnMark puts under <state>/<folder>/) / ターンの印の、置き場の中の鍵 */
export function turnKey(d: Payload): string {
  return turnMark(d, "_").slice(join(stateDir(), "_").length + 1);
}

/** The prompt's fingerprint in turn marks: the first 32 hex characters of the sha256 of the payload's `prompt` (UTF-8, as it came, nothing
 *  taken out). A prompt that is not a string has none (""). progress-note writes it in the word mark and a product's judge writes it in its
 *  mark, so progress-guard can tell a judge mark of this turn from a late one of an earlier turn /
 *  ターンの印に入れる発言の指紋: 届いた `prompt` そのまま（何も外さない、UTF-8）の sha256 の 16 進の頭 32 字。文字列でない prompt は "" */
export function promptKey(prompt: unknown): string {
  return typeof prompt === "string" ? createHash("sha256").update(prompt, "utf8").digest("hex").slice(0, 32) : "";
}

/** A key with only letters, digits, - and _ (one "_" per code point) / 字を英数・`-`・`_` だけにした鍵 */
export function safeKey(key: string): string {
  return key.replace(/[^A-Za-z0-9_-]/gu, "_");
}

// ---- **Where the gates keep their state** (docs/design/harness-neutral.md, step 1, port 3). A gate reads and writes its marks and
//   per-turn state only through state(). The default keeps them as files under stateDir(), in the same places and with the same
//   contents as before. A harness whose instances share no files (AMATE runs as several) puts a store backed by its database with
//   useState(); update() is the read-modify-write a database can do in one transaction.
//   Outside the port, as files: the review records and the local CI stamp (tools outside the gates write them), Node's compile cache.
//   **門の状態の置き場**（設計の文書の段 1、口 3）。門は印とターンごとの状態を state() を通してだけ読み書きする。既定は stateDir() の下の
//   file で、置き場も中身も前と同じ。file を共有しない実体で動くハーネス（AMATE は複数で動く）は、データベースの置き場を useState() で置く。
//   update() は読んで書き戻す 1 手で、データベースなら 1 つの取引にできる。
//   口の外に file のまま残すもの: 査読の記録と手元 CI の印（門の外の道具が書く）、Node の compile cache
export type StateStore = {
  /** The text kept under folder/key, or null when there is none. Bytes that are not UTF-8 throw (a gate that read them strictly
   *  treated them as a crash) / folder/key の中身。無ければ null。UTF-8 でない字は例外（厳しく読んでいた門は落ちたとして扱った） */
  read(folder: string, key: string): string | null;
  /** Replace it whole: a reader sees the old text or the new, never a part or nothing / 丸ごと入れ替える。読み手に見えるのは古い中身か新しい中身で、途中や空は見えない */
  write(folder: string, key: string, text: string): void;
  /** Remove it; nothing to remove is not an error / 消す。無くても誤りにしない */
  remove(folder: string, key: string): void;
  /** Read, change and write back; fn returns null to remove / 読んで変えて書き戻す。fn が null なら消す */
  update(folder: string, key: string, fn: (old: string | null) => string | null): void;
  /** Add one line at the end / 末尾に 1 行足す */
  append(folder: string, key: string, line: string): void;
  /** Make it only if it is not there, in one step; true when this call made it, false when it was there. Any other failure throws /
   *  無いときだけ 1 手で作る。この呼び出しで作れたら true、在れば false。ほかの失敗は例外 */
  createOnce(folder: string, key: string, text: string): boolean;
  /** The keys in the folder / folder の中の鍵 */
  list(folder: string): string[];
  /** Add one row to the decision log / 判定の記録に 1 行足す */
  log(row: Record<string, unknown>): void;
};

/** The head of a file name still being written; no key starts with "." / 書きかけの file の名前の頭。鍵は「.」で始まらない */
const UNFINISHED = ".tmp-";

/** The default store: files under stateDir(), the decision log at logPath() / 既定の置き場: stateDir() の下の file、判定の記録は logPath() */
export const fileState: StateStore = {
  read(folder, key) {
    let raw: Buffer;
    try { raw = readFileSync(join(stateDir(), folder, key)); } catch { return null; }
    return new TextDecoder("utf-8", { fatal: true }).decode(raw);
  },
  write(folder, key, text) {
    const dir = join(stateDir(), folder);
    mkdirSync(dir, { recursive: true });
    //   Written beside it, then renamed over it: written in place, the file is empty for a moment, and a gate that reads it then takes the
    //   mark for missing (2026-12-26) / 隣に書いてから名前を替えて入れ替える。その場で書くと一瞬空になり、そのとき読んだ門が「印なし」と取る
    const tmp = join(dir, UNFINISHED + randomUUID());
    try {
      writeFileSync(tmp, text);
      renameSync(tmp, join(dir, key));
    } catch (e) {
      rmSync(tmp, { force: true });
      throw e;
    }
  },
  remove(folder, key) {
    rmSync(join(stateDir(), folder, key), { force: true });
  },
  update(folder, key, fn) {
    const v = fn(this.read(folder, key));
    if (v === null) this.remove(folder, key);
    else this.write(folder, key, v);
  },
  append(folder, key, line) {
    mkdirSync(join(stateDir(), folder), { recursive: true });
    appendFileSync(join(stateDir(), folder, key), line + "\n");
  },
  createOnce(folder, key, text) {
    mkdirSync(join(stateDir(), folder), { recursive: true });
    try { closeSync(openSync(join(stateDir(), folder, key), "wx")); } catch (e) {
      if ((e as { code?: unknown })?.code === "EEXIST") return false;
      throw e;
    }
    if (text) writeFileSync(join(stateDir(), folder, key), text);
    return true;
  },
  list(folder) {
    try { return readdirSync(join(stateDir(), folder)).filter((n) => !n.startsWith(UNFINISHED)).sort(); } catch { return []; }
  },
  log(row) {
    const p = logPath();
    mkdirSync(dirname(p), { recursive: true });
    appendFileSync(p, pyDumps(row) + "\n");
  },
};
let store: StateStore = fileState;
export function state(): StateStore { return store; }
/** Put a store in place; returns the one it replaced / 置き場を差し替える。前の置き場を返す */
export function useState(s: StateStore): StateStore { const old = store; store = s; return old; }

// ---- **The tools the gates know** (docs/design/harness-neutral.md, step 1, port 4). The gates take Claude Code's payload shape:
//   tool_name is one of these names, and they read only these fields of tool_input and tool_response. Another harness translates its
//   own tool calls into these names and fields before it calls a gate (its adapter keeps the translation table); the core does not
//   learn other names. registry.json's matchers and the names the gates compare are held to this table by a test (test_smoke v5).
//   Gates that also read Claude Code's transcript file (lang-guard, stall-watch, compact-note, body-guard, lib/turn.mts) need the record
//   reader too, not only this table.
//   **門が分かる道具**（設計の文書の段 1、口 4）。門は Claude Code の payload の形を受け取る: tool_name はここの名前の 1 つで、tool_input と
//   tool_response はここの欄だけを読む。ほかのハーネスは、門を呼ぶ前に自分の道具の呼び出しをこの名前と欄に言い換える（言い換えの表は
//   そのハーネスの口が持つ）。芯はほかの名前を覚えない。registry.json の matcher と門が比べる名前は、試験（test_smoke の v5）でこの表に縛る。
//   Claude Code の会話の記録の file も読む門（lang-guard・stall-watch・compact-note・body-guard・lib/turn.mts）は、この表のほかに記録の読み口も要る
export const TOOLS: Readonly<Record<string, { input: readonly string[]; response: readonly string[] }>> = {
  Bash: { input: ["command", "description", "run_in_background", "timeout"], response: ["stdout", "output"] },
  BashOutput: { input: [], response: ["stdout", "output"] },
  Read: { input: ["file_path", "limit", "offset"], response: [] },
  Write: { input: ["file_path", "content"], response: [] },
  Edit: { input: ["file_path", "old_string", "new_string", "replace_all"], response: [] },
  NotebookEdit: { input: ["notebook_path", "file_path"], response: [] },
  Grep: { input: ["pattern", "path", "glob", "type", "output_mode", "head_limit", "offset"],
    response: ["totalFiles", "numFiles", "appliedLimit"] },
  Glob: { input: ["pattern", "path"], response: ["totalMatches", "numFiles", "countIsComplete", "truncated"] },
  WebFetch: { input: ["url"], response: [] },
  WebSearch: { input: ["query"], response: [] },
  Agent: { input: ["subagent_type", "prompt", "description", "name", "run_in_background"], response: ["content", "outputFile"] },
  Skill: { input: ["skill", "args"], response: [] },
  SendMessage: { input: ["to", "message"], response: [] },
  AskUserQuestion: { input: ["questions"], response: ["answers", "questions"] },
};

export function logPath(env: Env = process.env): string {
  return env.MAYNAE_GUARD_LOG || join(stateDir(env), "guard.jsonl");
}

/** "%Y-%m-%dT%H:%M:%S%z" in local time / 地方時の「%Y-%m-%dT%H:%M:%S%z」 */
export function stamp(d = new Date()): string {
  const p = (n: number) => String(Math.abs(n)).padStart(2, "0");
  const off = -d.getTimezoneOffset();
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
    + `${off >= 0 ? "+" : "-"}${p(Math.trunc(off / 60))}${p(off % 60)}`;
}

/** JSON written the way Python's json.dumps writes it (", " and ": "), so a reader that searches the decision log by text finds every row /
 *  Python の json.dumps と同じ区切り（", " と ": "）の JSON。判定の記録を字で探す読み手が、どの行も見つけられるように */
export function pyDumps(v: unknown): string {
  if (Array.isArray(v)) return "[" + v.map(pyDumps).join(", ") + "]";
  if (v && typeof v === "object") return "{" + Object.entries(v).map(([k, x]) => JSON.stringify(k) + ": " + pyDumps(x)).join(", ") + "}";
  return JSON.stringify(v) ?? "null";
}

/** Append one line to a JSONL file, making its folder. Throws when it cannot (the caller decides) / JSONL に 1 行足す。書けなければ例外 */
export function appendJsonl(path: string, row: Record<string, unknown>): void {
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, pyDumps(row) + "\n");
}

//   Python's (?i:) on these letters: i also takes İ and ı, s takes ſ, k takes K (Kelvin) / Python の (?i:)。i に İ・ı、s に ſ、k に K も取る
const ci = (w: string): string => Array.from(w).map((c) => ({ i: "[iIİı]", s: "[sSſ]", k: "[kKK]" } as Record<string, string>)[c]
  ?? `[${c}${c.toUpperCase()}]`).join("");
const LW = "[\\p{L}\\p{N}_]";
const LS = `[${PY_WS}]`;
//   What looks like a key's value: text holding it is not copied (the key forms among a skill checker's PII_PATTERNS) /
//   鍵の値らしい形。入っていれば、その文は写さない（check_skill.py の PII_PATTERNS のうち鍵の形）
const SECRET_VALUE = new RegExp(`(?<!${LW})(?:sk|pk|ghp|gho|ghs|github_pat|xox[baprs])[-_][A-Za-z0-9_-]{16,}`
  + `|(?<!${LW})AKIA[0-9A-Z]{16}(?!${LW})`
  + `|-----BEGIN [A-Z ]*PRIVATE KEY-----`
  + `|(?:${ci("api")}[_-]?${ci("key")}|${ci("secret")}|${ci("password")}|${ci("passwd")}|${ci("token")})${LS}*[:=]${LS}*['"]?[^'"${PY_WS}]{8,}`, "u");
const WORD = new RegExp(`[^${PY_WS}]+`, "gu");
export const HIDDEN = "〔伏せた〕";

/** The words with secrets masked, or null when they hold what looks like a key's value (then they are dropped).
 *  Moved from compact-note on 2026-12-20 so the decision log can use it too (unchanged: the home folder is put as "~" by deniedInput) /
 *  機密を伏せた文。鍵の値らしい形があれば null（その文は落とす）。
 *  2026-12-20 に compact-note から移した（判定の記録でも使うため。振る舞いは同じ。家の道を「~」にするのは deniedInput の側） */
export function scrub(s: string, isSecret: (t: string) => boolean): string | null {
  if (SECRET_VALUE.test(s)) return null;
  return s.replace(WORD, (w) => isSecret(w) ? HIDDEN : w);
}

//   secret-guard's name check, loaded once by runOn() before a tool event's gate runs (recorder() is synchronous and cannot load it).
//   undefined: not loaded yet; null: could not be loaded. Either way a deny row's input is written as HIDDEN /
//   secret-guard の名前の判定。道具のイベントで門を走らせる前に runOn() が 1 回だけ読む（recorder() は同期で読めない）。
//   undefined は未読、null は読めなかった。どちらも deny の行の input は HIDDEN にする
let secretCheck: ((t: string) => boolean) | null | undefined;
/** Put the name check in place (secret-guard does, as the entry, so runOn() does not import it mid-evaluation) /
 *  名前の判定を置く（入口の secret-guard が置く。runOn() が評価中の secret-guard を import しないように） */
export function useSecretCheck(f: ((t: string) => boolean) | null): void { secretCheck = f; }
export async function loadSecretCheck(): Promise<((t: string) => boolean) | null> {
  if (secretCheck !== undefined) return secretCheck;
  try {
    const m = await import("../secret-guard.mts");
    secretCheck = typeof m.isSecretPath === "function" ? m.isSecretPath : null;
  } catch {
    secretCheck = null;
  }
  return secretCheck;
}

export const INPUT_CHARS = 500;

//   **The closed vocabulary of a command's shape** (2026-12-20: with words taken from the command, values leaked through four rounds of
//   review of vicara's replay tool; the same lists as its gate_replay_pre.mts). A program is shown by its name only when it is a key here,
//   else as "?"; its very next word only when it is in the program's list, else as "?". Add names, never a pattern /
//   **命令の形の閉じた語彙**（2026-12-20: 命令から取り出した語を出す形では、vicara の再生の道具の査読で値の漏れが 4 巡続いた。一覧は
//   その gate_replay_pre.mts と同じ）。プログラムはここの鍵にあれば名、無ければ「?」。すぐ次の語は、そのプログラムの一覧にあれば名、
//   無ければ「?」。足すのは名だけで、形（正規表現）は足さない
const listOf = (s: string): readonly string[] => s.split(" ");
const PROGRAMS = new Map<string, readonly string[]>([
  ["git", listOf("status diff log show add commit push pull fetch checkout switch branch merge rebase reset restore stash tag remote clone init worktree rev-parse ls-files grep blame cherry-pick config describe clean apply mv rm submodule bisect revert shortlog reflog archive")],
  ["gh", listOf("pr issue run api repo release workflow auth secret search gist browse label cache")],
  ["npm", listOf("install ci run test exec init publish view ls list update uninstall audit outdated pack version")],
  ["pnpm", listOf("install add remove run test exec")], ["yarn", listOf("install add remove run test exec")],
  ["docker", listOf("run build ps images exec logs pull push compose stop rm rmi inspect")],
  ["brew", listOf("install upgrade update list info search uninstall services doctor")],
  ["cargo", listOf("build test run check fmt clippy install add doc")], ["go", listOf("build test run mod get vet fmt install")],
  ["kubectl", listOf("get describe apply delete logs exec")], ["launchctl", listOf("list load unload bootstrap bootout kickstart print")],
  ["systemctl", listOf("status start stop restart enable disable")], ["apt", listOf("install update upgrade remove")], ["apt-get", listOf("install update upgrade remove")],
  ["pip", listOf("install uninstall list show freeze")], ["pip3", listOf("install uninstall list show freeze")], ["uv", listOf("pip run sync add")],
  ["security", listOf("find-generic-password add-generic-password delete-generic-password find-internet-password list-keychains")],
  ["defaults", listOf("read write delete")], ["claude", listOf("mcp config plugin doctor update")],
  ...listOf("npx node tsc python python3 bash sh zsh cat grep rg sed awk head tail wc sort uniq cut tr ls cd pwd mkdir rm cp mv ln touch chmod "
    + "find xargs echo printf test diff jq curl wget ssh scp rsync tar gzip unzip zip open env sudo time timeout sleep kill pgrep ps lsof date which make "
    + "sshpass htpasswd mysql psql sqlite3 base64 tee mktemp basename dirname realpath stat du df file less").map((p) => [p, []] as [string, readonly string[]]),
]);
const STEP_SEPARATORS = new Set([";", "&&", "||", "|", "|&", "&"]);
const REDIRECTS = ["<<<", "<<", ">>", ">", "<"] as const;
const CUT = "…";
/** Every word a command's shape can hold: the programs, their subcommands, "?", the marks, "…" and HIDDEN /
 *  命令の形に出うる語のすべて: プログラム・サブコマンド・「?」・印・「…」・HIDDEN */
export const SHAPE_WORDS: ReadonlySet<string> = new Set(["?", "-c", ...REDIRECTS, ...STEP_SEPARATORS, CUT, HIDDEN,
  ...PROGRAMS.keys(), ...[...PROGRAMS.values()].flat()]);

/** The command without its heredoc bodies, line by line: after a line with "<<" (not "<<<"), lines are dropped up to the one that is
 *  the end word (`<<EOF`, `<<'EOF'`, `<<"EOF"`, `<<\EOF`, `<<-EOF`). When the end word cannot be read, every later line is dropped /
 *  heredoc の本文を行ごとに外した命令。「<<」（「<<<」でない）のある行の後は、区切りの語だけの行まで外す。区切りの語が読めなければ後の行を全部外す */
function dropHeredocBodies(cmd: string): string {
  const kept: string[] = [];
  let until: string | null = null;
  for (const line of cmd.split("\n")) {
    if (until !== null) { if (line.trim() === until) until = null; continue; }
    kept.push(line);
    if (!/(?<!<)<<(?!<)/u.test(line)) continue;
    const doc = /(?<!<)<<(?!<)-?\s*\\?(['"]?)([^\s'"<>;|&()]+)\1/u.exec(line);
    until = doc ? doc[2] : "\0";
  }
  return kept.join("\n");
}

/** The shape of a command, with no argument's value (owner's decision, 2026-12-20). **Every word is in SHAPE_WORDS**: per step the
 *  program's name (the last part of its path) when it is in PROGRAMS, else "?"; for a program with subcommands its very next word when
 *  it is in the program's list, else "?"; the marks "<<" (heredoc), "<<<", "-c", "<", ">", ">>" and the separators between steps.
 *  A leading NAME=value is dropped; heredoc bodies are dropped; a command that cannot be read is HIDDEN. Past INPUT_CHARS whole words
 *  are dropped and "…" put. However a command is misread, only "?" comes out /
 *  命令の形。引数の値は残さない（オーナーの決め、2026-12-20）。**出す語はみな SHAPE_WORDS の中**: 段ごとにプログラムの名（道の最後の部分）が
 *  PROGRAMS にあればその名、無ければ「?」。サブコマンドを持つプログラムなら、すぐ次の語がその一覧にあれば名、無ければ「?」。印「<<」（heredoc）・
 *  「<<<」・「-c」・「<」・「>」・「>>」と段の区切り。前置きの NAME=値 と heredoc の本文は落とす。読めない命令は HIDDEN。INPUT_CHARS を超えれば
 *  語ごと落として「…」。読み損ねても「?」が出るだけ */
export function commandShape(cmd: string): string {
  const toks = pyShlexPunct(dropHeredocBodies(cmd).replace(/(?<!\\)((?:\\\\)*)\\\n/gu, "$1 "), { newline: true });
  if (toks === null) return HIDDEN;
  const out: string[] = [];
  let prog = "", sub = "", marks: string[] = [], words = 0, skip = false, pending = "";
  const mark = (m: string): void => { if (!marks.includes(m)) marks.push(m); };
  const close = (): void => {
    if (prog || marks.length) {
      if (out.length) out.push(pending || ";");
      out.push(prog || "?", ...(sub ? [sub] : []), ...marks);
      pending = "";
    }
    prog = ""; sub = ""; marks = []; words = 0; skip = false;
  };
  for (const t of toks) {
    if (t === NL_WORD) { close(); continue; }
    if (t && Array.from(t).every((c) => PUNCT.includes(c))) {
      if (STEP_SEPARATORS.has(t)) { close(); pending = t; continue; }
      if (/[<>]/u.test(t)) {
        mark(REDIRECTS.find((r) => t.includes(r)) ?? ">");
        skip = true;   // the next word is the target, the end word or the string / 次の語は宛先・区切りの語・文字列
        continue;
      }
      close();         // "(", ")", "`": a step inside or after starts anew / 入れ子の印。その中と後は新しい段
      continue;
    }
    if (skip) { skip = false; continue; }
    if (!prog) {
      if (/^[A-Za-z_][A-Za-z0-9_]*=/u.test(t)) continue;   // a leading NAME=value / 前置きの NAME=値
      const base = t.split("/").pop() || t;
      prog = PROGRAMS.has(base) ? base : "?";
      continue;
    }
    words += 1;
    if (t === "-c") mark("-c");
    const subs = PROGRAMS.get(prog);
    if (words === 1 && subs && subs.length) sub = subs.includes(t) ? t : "?";
  }
  close();
  //   Cut on whole words, so no piece of a name is left / 語ごとに切る（名の欠片を残さない）
  let cut = false;
  while (out.length && Array.from([...out, ...(cut ? [CUT] : [])].join(" ")).length > INPUT_CHARS) { out.pop(); cut = true; }
  return [...out, ...(cut ? [CUT] : [])].join(" ");
}

/** What a denied tool call asked for, for the decision log: for Bash the command's shape (commandShape: names and marks only, never an
 *  argument's value), else the tool's name and the file's path (never what it writes). A path is cut at INPUT_CHARS on a word's end,
 *  masked by scrub() and its home folder put as "~"; HIDDEN when it holds a key's value or the masking could not be loaded.
 *  undefined when there is no tool. Only deny rows carry it (guard.jsonl is already large) /
 *  止めた道具の呼び出しの中身（判定の記録用）: Bash は命令の形（commandShape: 名と印だけで、引数の値は残さない）、ほかは道具の名と file の道
 *  （書く中身は載せない）。道は語の終わりで INPUT_CHARS に切り、scrub() で伏せ、家の道を「~」にする。鍵の値らしい物があるか伏せる器が
 *  読めなければ HIDDEN。道具が無ければ undefined。deny の行だけに載せる（guard.jsonl はもう大きい） */
export function deniedInput(d: Payload): string | undefined {
  const tool = d.tool_name;
  if (typeof tool !== "string" || !tool) return undefined;
  const ti = d.tool_input && typeof d.tool_input === "object" && !Array.isArray(d.tool_input) ? d.tool_input as Payload : {};
  const str = (v: unknown): string => typeof v === "string" ? v : "";
  if (tool === "Bash") return commandShape(str(ti.command));
  //   What a tool writes (content, new_string) is never kept: gates whose rows keep counts only (list-guard, compact-note) stay so /
  //   書く中身（content・new_string）は残さない。数だけを残す門（list-guard・compact-note）の約束をそのまま保つ
  const path = str(ti.file_path) || str(ti.notebook_path) || str(ti.path);
  let raw = path ? `${tool} ${path}` : tool;
  //   Cut first, on a word's end, so a key's value is either whole (and seen by scrub) or gone: a cut through it would leave a piece
  //   scrub does not know / 先に語の終わりで切る。鍵の値は丸ごと残るか（scrub が見る）消えるかのどちらか。途中で切ると scrub の知らない欠片が残る
  //   A cut text ends in "…", and the whole stays within INPUT_CHARS / 切った文は「…」で終え、全体で INPUT_CHARS に収める
  const room = INPUT_CHARS - 1;
  const cps = Array.from(raw);
  const cut = cps.length > INPUT_CHARS;
  if (cut) {
    let end = room;
    if (!/\s/u.test(cps[end])) while (end > 0 && !/\s/u.test(cps[end - 1])) end -= 1;
    raw = cps.slice(0, end).join("");
  }
  if (!secretCheck) return HIDDEN;
  const s = scrub(raw, secretCheck);
  if (s === null) return HIDDEN;
  //   The home folder after scrub, so a secret file's name under it stays hidden (compact-note's scrub keeps the home folder) /
  //   家の道は scrub の後で「~」に（その下の秘密の file の名は伏せたまま。compact-note の scrub は家の道を変えない）
  //   The own home first as written (a name with a space, a home elsewhere), then any user's home, then root's /
  //   先に自分の家を字のまま（空白のある名・ほかの場所の家）、次にだれかの家、最後に root の家
  //   Each only at the head of a path (the start, or after a space, quote, = : or "(") and up to a "/", a space, a quote or the end /
  //   どれも道の頭（文の頭、または空白・引用符・= : ( の後）から、/・空白・引用符・文の終わりまで
  const home = homedir();
  const own = home.length > 1
    ? new RegExp(`(?<=^|[\\s'"\`=:(])${home.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}(?=[/\\s'"\`]|$)`, "gu") : null;
  const h = (own ? s.replace(own, "~") : s)
    .replace(/\/(?:Users|home)\/[^/\s'"`]+/gu, "~")
    .replace(/(?<=^|[\s'"`=:(])(?:\/private)?\/(?:var\/)?root(?=[/\s'"`]|$)/gu, "~");
  const out = Array.from(h);
  return out.length > (cut ? room : INPUT_CHARS) ? out.slice(0, room).join("") + "…" : h + (cut ? "…" : "");
}

/** The decision log writer of one gate. A spelling outside the declaration is kept as decision_undeclared, not written as is.
 *  The decision log never stops a gate. /
 *  門 1 本の判定の記録の書き手。宣言に無い綴りは、そのまま書かずに decision_undeclared として残す。判定の記録のために門を止めない */
export const RESERVED = ["at", "event", "session", "hook", "decision", "rule", "observe"];

export function recorder(hook: string, decisions: readonly string[], rules: readonly string[]) {
  return (d: Payload, decision: string, rule: string, extra: Record<string, unknown> = {}): void => {
    if (!decisions.includes(decision) || !rules.includes(rule)) {
      extra = { ...extra, undeclared: decision, undeclared_rule: rule };
      decision = "decision_undeclared";
      rule = "undeclared";
    }
    //   The reserved keys cannot be overwritten by extra (an extra "at" would put the row's time out of order). The writer keeps them
    //   under "x_" instead: dropping them would lose the value without anyone noticing
    //   予約語は extra で上書きさせない（extra の "at" で行の時刻が狂う）。書き手が `x_` を付けて残す。捨てると値が誰にも気づかれずに消える
    const rest = Object.fromEntries(Object.entries(extra).map(([k, v]) => [RESERVED.includes(k) ? "x_" + k : k, v]));
    try {
      //   Only deny rows carry what was stopped, masked (2026-12-20: 227 denies a day could not be sorted into false alarms or not) /
      //   止めた中身は deny の行だけに、伏せて載せる（2026-12-20: 1 日 227 件の deny を誤検知かどうかに分けられなかった）
      if (decision === "deny") { const input = deniedInput(d); if (input !== undefined) rest.input = input; }
      state().log({ at: stamp(), event: d.hook_event_name ?? null, session: d.session_id ?? null, hook,
        decision, rule, ...rest, observe: observingGate(hook) });
    } catch { /* never stop for the decision log / 判定の記録のために止めない */ }
  };
}

/** The crash row, written without the gate's own recorder (the recorder may be what failed) /
 *  落ちたことの行。門の書き手を通さない（書き手が落ちた原因でありうる） */
export function noteCrash(hook: string, d: Payload, why: string): void {
  try {
    state().log({ at: stamp(), event: d.hook_event_name ?? null, hook, session: d.session_id ?? null,
      decision: "crash", rule: "hook_crashed", why, observe: observingGate(hook) });
  } catch { /* never stop for the decision log / 判定の記録のために止めない */ }
}

/** How each event closes when a gate crashes. Other events pass: they have no form that stops /
 *  落ちたときの閉じ方はイベント名で決まる。ほかのイベントは通す（止める形が無い） */
export const CLOSE_ON: Record<string, "deny" | "block"> = {
  PreToolUse: "deny",
  Stop: "block",
  SubagentStop: "block",
  UserPromptSubmit: "block",
};

const CRASHED: Record<string, string> = {
  "base.crashed_deny": "**この層のフックが落ちた。** 強制する層は、落ちたら拒否する。\n\n{{tail}}\n\n**フックを直してから起動すること。**",
  "base.crashed_block": "**この層のフックが落ちた。** 落ちたフックは通したフックと区別が付かないので、通さずに差し戻す。"
    + "\n\n{{tail}}\n\n**フックを直してから続けること。**",
};

/** **What a gate decides, in a form no harness owns.** Every gate says its verdict through `emit` and nothing else; only `toClaudeCode`
 *  knows Claude Code's JSON. Another harness gets its own renderer and the gates stay as they are (docs/design/harness-neutral.md, step 1).
 *  Fields, at most the ones a gate uses together today:
 *    deny     stop the tool about to run, with the reason (before a tool)
 *    block    send the agent back, with the reason (end of turn, the person's message, ...)
 *    note     a note for the agent, under the event it answers
 *    tell     a message for the person, not the agent
 *    rewrite  the tool's input, replaced (before a tool)
 *    plain    text printed as is, with no line end (a harness that reads plain text shows it)
 *  **門が決めたことを、どのハーネスにも属さない形で表す。** 門は判定を `emit` だけで出す。Claude Code の JSON を知っているのは `toClaudeCode` だけ。
 *  ほかのハーネスには別の書き出しを足せば、門はそのまま使える（docs/design/harness-neutral_ja.md の段 1）。
 *    deny 走る前の道具を止める（理由つき）／ block エージェントを差し戻す（理由つき）／ note エージェントへの一言（答える行事の名前つき）／
 *    tell 利用者への知らせ／ rewrite 道具への入力の差し替え／ plain そのまま出す文（行末なし） */
export type Verdict = {
  deny?: string;
  block?: string;
  note?: { event: string; text: string };
  tell?: string;
  rewrite?: { event: string; input: Record<string, unknown> };
  plain?: string;
};

/** The verdict as Claude Code reads it: the same bytes the gates printed before the verdict existed (the key order too) /
 *  Claude Code が読む形。判定の形を入れる前に門が出していたのと同じ文字列（鍵の順も） */
export function toClaudeCode(v: Verdict): string {
  if (v.plain !== undefined) return v.plain;
  if (v.deny !== undefined) return JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: v.deny } });
  if (v.block !== undefined) return JSON.stringify({ decision: "block", reason: v.block });
  const o: Record<string, unknown> = {};
  if (v.tell !== undefined) o.systemMessage = v.tell;
  if (v.rewrite) o.hookSpecificOutput = { hookEventName: v.rewrite.event, updatedInput: v.rewrite.input };
  else if (v.note) o.hookSpecificOutput = { hookEventName: v.note.event, additionalContext: v.note.text };
  return JSON.stringify(o);
}

//   **Where verdicts go** (docs/design/harness-neutral.md, step 2). By default to stdout in Claude Code's form. A harness that calls a gate
//   as a function (evaluate.mts) puts a sink here and gets the verdicts themselves /
//   **判定の行き先**（設計の文書の段 2）。既定は Claude Code の形で標準出力へ。門を関数で呼ぶハーネス（evaluate.mts）は受け口を置き、判定そのものを受け取る
export type Sink = (v: Verdict) => void;
const toStdout: Sink = (v) => { process.stdout.write(toClaudeCode(v) + (v.plain !== undefined ? "" : "\n")); };
let sink: Sink = toStdout;
/** Put a sink in place; returns the one it replaced / 受け口を差し替える。前の受け口を返す */
export function useOutput(f: Sink): Sink { const old = sink; sink = f; return old; }

/** Say the verdict: the only place a gate's verdict leaves it / 判定を出す。門の判定が出ていくのはここだけ */
export function emit(v: Verdict): void {
  sink(v);
}

export function deny(reason: string): void {
  emit({ deny: reason });
}

/** Close in the form the event takes. Returns whether it printed anything /
 *  イベント名に合った形で閉じる。何か出したかを返す */
export function close(event: string, why: string, hook: string, stopActive: boolean): boolean {
  const kind = CLOSE_ON[event];
  if (!kind) return false;
  if (kind === "block" && stopActive) return false;   // re-entry: stopping here would never end / 再入。ここで止めると終われない
  const tail = hook ? `  ${hook}: ${why}` : `  ${why}`;
  //   A gate with its own wording keeps it: "<gate>.crashed" in the table, with {{hook}} and {{why}}. Only the wording: the form is
  //   still chosen here / 自前の文を持つ門はそれを使う: 表の「<門>.crashed」（{{hook}} と {{why}}）。変えるのは文だけで、形はここで選ぶ
  const own = hook ? entry(`${hook}.crashed`) : null;
  if (own !== null) {
    const reason = fill(own, { hook, why });
    if (kind === "deny") deny(reason);
    else emit({ block: reason });
    return true;
  }
  if (kind === "deny") deny(textOr(CRASHED["base.crashed_deny"], "base.crashed_deny", { tail }));
  else emit({ block: textOr(CRASHED["base.crashed_block"], "base.crashed_block", { tail }) });
  return true;
}

/** The last lines of the transcript (at most 4 MB from the end). No transcript: no lines / 会話の記録の末尾の行（末尾 4 MB まで） */
export function tailLines(path: unknown): string[] {
  if (typeof path !== "string" || !path) return [];
  try {
    const size = statSync(path).size;
    const n = Math.min(size, TAIL);
    const fd = openSync(path, "r");
    const buf = Buffer.alloc(n);
    readSync(fd, buf, 0, n, size - n);
    closeSync(fd);
    const lines = buf.toString("utf-8").split("\n");
    if (size > n) lines.shift();   // the first line may be cut / 先頭の行は途中で切れうる
    return lines;
  } catch { return []; }
}

/** Whether the module at metaUrl is the program node was started with, compared by the real path: a path through a symlink
 *  (macOS's /var → /private/var, a linked plugin folder) must still run /
 *  metaUrl の module が node の入口か。実の道で比べる: symlink を通る道（macOS の /var → /private/var、つないだ plugin の置き場）でも走らせるため */
export function isEntry(metaUrl: string): boolean {
  try {
    if (W) return realpathSync(W.gate) === realpathSync(fileURLToPath(metaUrl));
    return !!process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href === pathToFileURL(realpathSync(fileURLToPath(metaUrl))).href;
  } catch { return false; }
}

/** The path the gate was started by: in a worker, the path dispatch.mts gave (node resolved the entry's links, so this is the real path);
 *  else argv[1] (links kept). Empty when unknown /
 *  門が起こされたときの道。worker では dispatch.mts が渡した道（node が入口の link を解くので実の道）、それ以外は argv[1]（link は解かない）。分からなければ空 */
export function startedAs(): string { return W ? W.gate : (process.argv[1] ?? ""); }

/** Read the payload on stdin and run the gate. **A crash closes** in the form the event takes, and the crash is written to the decision log
 *  (a failed gate looks the same as a gate that passed) /
 *  標準入力の payload を読んで門を走らせる。**落ちたら閉じる**（イベント名に合った形で）。落ちたことは判定の記録に書く
 *  （落ちた門は通した門と区別が付かない） */
export async function run(hook: string, main: (d: Payload) => void | Promise<void>): Promise<void> {
  let d: Payload = {};
  try {
    const v = JSON.parse((W ? W.raw : readFileSync(0, "utf8")) || "{}");
    if (v && typeof v === "object" && !Array.isArray(v)) d = v as Payload;
  } catch { /* a broken payload is an empty one / 壊れた入力は空として読む */ }
  await runOn(hook, main, d);
}

/** Run the gate on a payload already read. **A crash closes** as in run() / 読み終えた入力で門を走らせる。**落ちたら閉じる**のは run() と同じ */
export async function runOn(hook: string, main: (d: Payload) => void | Promise<void>, d: Payload): Promise<void> {
  try {
    //   A tool event may end in a deny row, which needs the masking loaded (about 5 ms, measured 2026-12-20) / 道具のイベントは deny の行に伏せる器が要る
    if (typeof d.tool_name === "string") await loadSecretCheck();
    await main(d);
  } catch (e) {
    const why = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    noteCrash(hook, d, why.slice(0, 300));
    //   Read the event name without calling anything on it: a payload whose event is not a string must not fail here too
    //   行事名は何も呼ばずに読む（行事名が文字列でない入力で、ここでもう一度落ちないように）
    //   Python's bool(): an empty object or list is false (with `!!` an empty object would read as re-entry and pass)
    //   Python の bool()。空の object・list は偽（`!!` では空の object を再入と読んで通してしまう）
    close(typeof d.hook_event_name === "string" ? d.hook_event_name : "", why, hook, !falsy(d.stop_hook_active));
  }
}

/** Python's shlex.split(s) (posix, no comments): the words, or null where Python raises ValueError (an open quote, a trailing "\").
 *  Only " ", \t, \r and \n split words, as shlex's whitespace /
 *  Python の shlex.split(s)（posix・註なし）。語の並び。Python が ValueError を投げる所（閉じない引用符・末尾の「\」）は null。
 *  語を割るのは shlex の空白（" "・\t・\r・\n）だけ */
export function pyShlexSplit(s: string): string[] | null {
  const WS = " \t\r\n", Q = "'\"";
  const out: string[] = [];
  let state: string | null = " ", token = "", quoted = false, esc = " ";
  const chars = Array.from(s);
  let i = 0;
  for (;;) {
    const c = i < chars.length ? chars[i++] : "";
    if (state === null) break;
    if (state === " ") {
      if (!c) { state = null; }
      else if (WS.includes(c)) { if (token || quoted) { out.push(token); token = ""; quoted = false; } continue; }
      else if (c === "\\") { esc = "a"; state = c; }
      else if (Q.includes(c)) { state = c; }
      else { token = c; state = "a"; }
    } else if (Q.includes(state)) {
      quoted = true;
      if (!c) return null;                                  // No closing quotation
      if (c === state) state = "a";
      else if (c === "\\" && state === "\"") { esc = state; state = c; }
      else token += c;
    } else if (state === "\\") {
      if (!c) return null;                                  // No escaped character
      if (Q.includes(esc) && c !== state && c !== esc) token += state;
      token += c; state = esc;
    } else {   // "a"
      if (!c) { state = null; }
      else if (WS.includes(c)) { state = " "; if (token || quoted) { out.push(token); token = ""; quoted = false; } continue; }
      else if (Q.includes(c)) { state = c; }
      else if (c === "\\") { esc = "a"; state = c; }
      else token += c;
    }
    if (state === null) { if (token || quoted) out.push(token); break; }
  }
  return out;
}

//   The heredoc body, with the rest of the marker line ("s" for a body over several lines, "d" for the body's place) /
//   ヒアドキュメントの本体と、区切り行の残り（複数行の本体は「s」、本体の位置は「d」で取る）
export const HEREDOC = new RegExp(`<<-?[${PY_WS}]*'?"?([A-Za-z_][A-Za-z0-9_]*)'?"?([^\\n]*)\\n(.*?)\\n\\1`, "gsdu");
//   A body that can run: piped to a shell. After "sh", the next character is not a word character /
//   本体が実行されうる形: 殻に渡る。「sh」の次の字は語の字でない
export const PIPED_SH = new RegExp(`\\|[${PY_WS}]*(?:ba|z|k)?sh(?![\\p{L}\\p{N}_])`, "u");
//   The only head that just takes the body as data / 本体をデータとして受け取るだけの器
export const DATA_SINKS = new Set(["cat"]);

/** The first word of the step before "<<", or "" / 「<<」の手前の段の先頭語。取れなければ "" */
export function heredocHead(cmd: string, at: number): string {
  let seg = cmd.slice(0, at);
  for (const sep of ["\n", ";", "&&", "||", "|", "&"]) {
    const k = seg.lastIndexOf(sep);
    if (k >= 0) seg = seg.slice(k + sep.length);
  }
  const toks = pyShlexSplit(seg);
  if (toks === null) return "";
  for (const t of toks) {
    if (/^[A-Za-z_][A-Za-z0-9_]*=[^\n]*$/u.test(t)) continue;   // a leading NAME=value is not the head / 前置きの環境変数は頭ではない
    return (t.split("/").pop() || t).toLowerCase();
  }
  return "";
}

/** The command with only the heredoc bodies blanked, one space per code point. strict: blank only when the head is a data sink and
 *  the body is not piped to a shell /
 *  ヒアドキュメントの本体だけを伏せた写し。符号位置 1 つにつき空白 1 つ。strict: 頭がデータを受けるだけの器で、本体が殻に渡らないときだけ伏せる */
export function maskHeredoc(cmd: string, strict = false): string {
  let out = cmd, shift = 0;   // a pair of surrogates becomes one space, so later places move by shift / 対の代用符号は空白 1 つになるので、後ろの位置は shift だけ動く
  for (const h of cmd.matchAll(HEREDOC)) {
    if (strict) {
      if (!DATA_SINKS.has(heredocHead(cmd, h.index!)) || PIPED_SH.test(h[2])) continue;
    } else if (PIPED_SH.test(h[2])) continue;
    const [a, b] = h.indices![3]!;
    const n = Array.from(cmd.slice(a, b)).length;
    out = out.slice(0, a + shift) + " ".repeat(n) + out.slice(b + shift);
    shift += n - (b - a);
  }
  return out;
}

//   The shell's separators that may stick to a word / 語に貼りついた殻の区切り
const PUNCT = "();<>|&`";
const PUNCT_BASE = PUNCT;
//   The word pyShlexPunct's newline option puts for a newline outside quotes. A NUL cannot stand in a shell word, so no real word
//   equals it / pyShlexPunct の newline が引用の外の改行に置く語。殻の語に NUL は入らないので、本物の語とは重ならない
export const NL_WORD = "\u0000\n";

/** Python's list(shlex.shlex(s, posix=True, punctuation_chars=PUNCT)) with whitespace_split = True: the words, or null where Python
 *  raises ValueError (an open quote, a trailing "\"). Unlike shlex.split, "#" starts a comment up to the end of the line.
 *  opts: other shlex settings (punctuation, whitespace, no comments) for a gate that needs them /
 *  Python の shlex.shlex（posix・区切り記号つき・whitespace_split）を回した語の並び。Python が ValueError を投げる所は null。
 *  shlex.split と違い、「#」から行末までは註として読み飛ばす。opts: 別の shlex の設定（区切り・空白・註なし）が要る門のため */
export function pyShlexPunct(s: string, opts: { punct?: string; ws?: string; comments?: boolean; newline?: boolean } = {}): string[] | null {
  //   newline: a "\n" outside quotes becomes the word NL_WORD of its own (not whitespace, never stuck to another mark; a quoted "\n"
  //   stays text), and a comment ends before it. Not in Python's shlex /
  //   newline: 引用の外の「\n」を、空白でなく、ほかの記号とも貼りつかない 1 語 NL_WORD にする（引用の中の「\n」は文のまま）。
  //   註もその手前で終える。Python の shlex には無い
  const NL = opts.newline ?? false;
  const PUNCT = opts.punct ?? PUNCT_BASE, WS = opts.ws ?? (NL ? " \t\r" : " \t\r\n"), Q = "'\"", CMT = opts.comments ?? true;
  const chars = Array.from(s);
  const back: string[] = [];   // _pushback_chars (popped from the end) / 先読みで戻した字（末尾から取る）
  const out: string[] = [];
  let i = 0;
  let state: string | null = " ";
  const readline = (): void => {   // StringIO.readline(): up to and including the next "\n" / 次の「\n」まで（含む）
    if (NL) { while (i < chars.length && chars[i] !== "\n") i++; return; }   // newline: stop before it / newline: その手前で止める
    while (i < chars.length && chars[i++] !== "\n") { /* skip */ }
  };
  for (;;) {   // one read_token per round / 1 周で read_token 1 回
    let token = "", quoted = false, esc = " ";
    for (;;) {
      const c = back.length ? back.pop()! : i < chars.length ? chars[i++] : "";
      if (state === null) { token = ""; break; }
      if (state === " ") {
        if (!c) { state = null; break; }
        else if (NL && c === "\n") { out.push(NL_WORD); continue; }
        else if (WS.includes(c)) { if (token || quoted) break; continue; }
        else if (CMT && c === "#") readline();
        else if (c === "\\") { esc = "a"; state = c; }
        else if (PUNCT.includes(c)) { token = c; state = "c"; }
        else if (Q.includes(c)) state = c;
        else { token = c; state = "a"; }
      } else if (Q.includes(state)) {
        quoted = true;
        if (!c) return null;                                  // No closing quotation
        if (c === state) state = "a";
        else if (c === "\\" && state === "\"") { esc = state; state = c; }
        else token += c;
      } else if (state === "\\") {
        if (!c) return null;                                  // No escaped character
        if (Q.includes(esc) && c !== state && c !== esc) token += state;
        token += c;
        state = esc;
      } else {   // "a" or "c"
        if (!c) { state = null; break; }
        else if (NL && c === "\n") { back.push(c); state = " "; if (token || quoted) break; continue; }
        else if (WS.includes(c)) { state = " "; if (token || quoted) break; continue; }
        else if (CMT && c === "#") {
          readline();
          state = " ";
          if (token || quoted) break;
          continue;
        } else if (state === "c") {
          if (PUNCT.includes(c)) token += c;
          else { back.push(c); state = " "; break; }       // c is not whitespace here / ここで c は空白でない
        } else if (Q.includes(c)) state = c;
        else if (c === "\\") { esc = "a"; state = c; }
        else if (!PUNCT.includes(c)) token += c;
        else {
          back.push(c);
          state = " ";
          if (token || quoted) break;
          continue;
        }
      }
    }
    if (!quoted && token === "") return out;                   // eof (None) ends the iteration / None で回るのが終わる
    out.push(token);
  }
}

/** The steps of a command, each a list of words, or null when it cannot be read. Heredoc bodies are masked, "\" + newline is folded,
 *  and only the control operators at depth 0 split: "(", ")" and "`" count the depth and are dropped, redirections stay as words /
 *  命令を段に割る。読めなければ null。heredoc の本文は伏せ、「\」＋改行は畳み、深さ 0 の制御演算子だけで割る。
 *  「(」「)」「`」は深さを数えて捨て、リダイレクトは語として残す */
//   seps: when given, filled with the mark that ends each step, one per step ("\n" for a newline, ";" for the end of the command), so a
//   reader can tell `a && b` (b runs only when a succeeds) from `a; b` (2026-12-21) /
//   seps: 渡せば、段ごとに段を終えた記号を 1 つずつ入れる（改行は "\n"、命令の終わりは ";"）。`a && b`（a が成り立つときだけ b が走る）と
//   `a; b` を読み分けるため（2026-12-21）
export function segments(cmd: string, opts: { newline?: boolean; nested?: boolean; seps?: string[] } = {}): string[][] | null {
  //   newline: a newline outside quotes also splits at depth 0, like ";" (inside "(" it is dropped, as ";" there does not split either).
  //   Without it, "echo …⏎grep … <file>" reads as one echo step
  //   newline: 引用の外の改行も、深さ 0 では「;」と同じく割る（「(」の中では捨てる。そこでは「;」も割らないので同じ扱い）。
  //   無いと「echo …⏎grep … <file>」を echo の 1 段と読む
  //   nested: split inside "(" too (";", "&&", "|", "&" and, with newline, a newline). Without it, "(echo a; grep … <file>)" reads as
  //   one echo step / nested: 「(」の中でも割る（「;」「&&」「|」「&」と、newline なら改行）。無いと「(echo a; grep … <file>)」を echo の 1 段と読む
  const NEST = opts.nested ?? false;
  //   Fold "\" + newline only when the "\" is not itself escaped, that is after an odd run of "\" (otherwise "echo a\\⏎cat <file>"
  //   folds into one echo step) / 「\」＋改行を畳むのは、その「\」が逃がされていないとき、つまり「\」が奇数個続いた後だけ
  //   （でないと「echo a\\⏎cat <file>」を echo の 1 段に畳む）
  const toks = pyShlexPunct(maskHeredoc(cmd).replace(/(?<!\\)((?:\\\\)*)\\\n/gu, "$1 "), { newline: opts.newline ?? false });
  if (toks === null) return null;
  const segs: string[][] = [];
  let cur: string[] = [], depth = 0, bt = false;
  for (const t of [...toks, ";"]) {
    if (t === NL_WORD) {
      if ((depth === 0 || NEST) && cur.length) opts.seps?.push("\n");
      if ((depth === 0 || NEST) && cur.length) { segs.push(cur); cur = []; }
      continue;
    }
    const cs = Array.from(t);
    if (t && cs.every((c) => PUNCT.includes(c))) {
      if (t.includes("`")) {
        bt = !bt;
        depth += bt ? 1 : -1;
      }
      depth = Math.max(0, depth + cs.filter((c) => c === "(").length - cs.filter((c) => c === ")").length);
      if (cs.every((c) => "()`".includes(c))) continue;      // nesting marks, not words / 入れ子の印。語ではない
      if ((depth === 0 || NEST) && cs.every((c) => ";|&".includes(c))) {
        if (cur.length) { segs.push(cur); opts.seps?.push(t); }
        cur = [];
        continue;
      }
    }
    cur.push(t);
  }
  return segs;
}
