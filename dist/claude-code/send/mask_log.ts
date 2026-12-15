// Mask a gate decision log before it leaves this machine (plain node, no dependencies).
// 門の判定の記録を、この機械の外へ出す前に隠す（素の node だけ。依存なし）。
//
//     node packages/send/mask_log.ts IN OUT [--fields F] [--site S] [--salt P] [--day YYYY-MM-DD]
//
// This file stands alone: it is copied to other machines with fields.json only,
// so the state-dir rule from hooks/lib/gate.mts is repeated here (same order).
// この file は単独で動く（fields.json と 2 つだけを別の機械へ送るため）。
// 置き場の決め方は hooks/lib/gate.mts と同じ順で、ここに写してある。
//
// The same input always gives the same bytes, so a pseudonym (kind C) does not change
// from one run to the next. That is why JSON is read and written with fixed rules here
// (1.0 stays 1.0, big integers stay exact, NaN and Infinity are accepted, key order is kept).
// 同じ入力には、いつも同じ bytes を返す。仮名（C）が走らせるたびに変わらないように。
// そのため JSON は決まった規則で読み書きする（1.0 は 1.0 のまま、大きな整数は正確に、など）。
//
// ## How it works / 仕組み
//
// Only fields on an allowlist are written. A field that is not on the list is
// dropped, not blanked: it is never extracted in the first place.
// 名簿に載った欄だけを書く。名簿に無い欄は伏せるのでなく、はじめから抜き出さない。
//
// Each listed field has a kind / 欄ごとに種を 1 つ持つ:
//
//     time  a timestamp, cut to the minute; else dropped  時刻。分まで残す。時刻の形でなければ落とす
//     A     a fixed word; values off the list -> "other"   決まった語。名簿に無い値は "other"
//     B     a number (int, float, bool, null)           数。数でない値はその欄ごと落とす
//     C     an identifier -> salted hash (same in, same out; not reversible)
//                                                      識別子。塩つきの hash にする
//     ver   a gate version: a git commit (7 to 40 lower hex) or "v" + major.minor.patch;
//           written as is, else dropped (a public version tells nothing about this machine)
//                                                      門の版。commit の頭か "v0.65.129" の形だけ生のまま書く。ほかの形は落とす
//     D     free text: never written                    自由な文。書かない
//
// ## Two lists / 名簿は 2 つ
//
//     --fields  what the receiver accepts (the upper bound). Default: fields.json
//               受ける側が受け取る欄。送れる量の上限。既定は同じ置き場の fields.json
//     --site    this machine's own rules. They can only make the output smaller:
//               受け取る側と別に、この機械が足す決まり。出す量を減らす向きにしか効かない
//                 {"drop": ["tool"], "hash": ["rule"]}
//               drop: do not write these fields / この欄を書かない
//               hash: turn an A, B or ver field into C / A・B・ver の欄を仮名にする
//               Any other key stops the run (exit 2) and writes nothing.
//               ほかの鍵があれば、何も書かずに止める（書き間違いで送りすぎないように）
//               Default: $MAYNAE_SEND_CONFIG, else $XDG_CONFIG_HOME/maynae/send.json
//               (~/.config/maynae/send.json). A missing file means no extra rules.
//
// ## Salt / 塩
//
//     --salt    Default: <state dir>/send-salt, made on first use (32 random bytes
//               written as 64 hex characters, mode 600). The text itself (not the
//               decoded bytes) is the HMAC key. Never printed, never written to OUT.
//               表示しない・出力に書かない。鍵は hex の文字列そのもの
//     <state dir> = $MAYNAE_STATE_DIR, else $XDG_STATE_HOME/maynae, else ~/.local/state/maynae
//
// ## Output / 出力
//
// OUT gets the masked rows (JSON lines). stdout gets counts only, never values:
// rows read and written, lines that were not JSON, dropped field names with counts,
// values replaced by "other", values dropped because they were not numbers.
// OUT には隠した行。標準出力には数だけ（値は出さない）。
//
// --day matches the start of the `at` string as written (no time zone conversion).
// --day は `at` の文字列の先頭と比べる（時差の換算はしない）。

import * as fs from "node:fs";
import * as os from "node:os";
import { createHmac, randomBytes } from "node:crypto";

const KINDS = ["time", "A", "B", "C", "ver", "D"];
const SITE_KEYS = ["drop", "hash"];
// Python's `$` also matches before one final newline; `\d` is any Unicode digit.
// Python の `$` は最後の改行 1 つの手前でも当たる。`\d` は Unicode の数字全部。
const NAME = /^[A-Za-z0-9_]{1,40}\n?$/;
const TIME = /^\p{Nd}{4}-\p{Nd}\p{Nd}-\p{Nd}\p{Nd}T\p{Nd}\p{Nd}:\p{Nd}\p{Nd}/u;
//   A gate version, matched whole (no final newline): a commit's hex, or "v" and a plugin version (2026-12-15)
//   門の版。全体で合わせる（最後の改行も許さない）: commit の 16 進か、"v" と plugin の版
//   Digits only, 7 to 40 long (a phone number, a date), also pass as hex. Today's gate_version rows hold only 12 hex or vX.Y.Z
//   (checked on 300 rows on 2026-12-15) / 数字だけの 7〜40 字（電話番号や日付）も 16 進の形として通る。いまの gate_version の行は 12 字の 16 進か vX.Y.Z だけ（12-15 に 300 行で確かめた）
const VERSION = /^(?:[0-9a-f]{7,40}|v[0-9]+\.[0-9]+\.[0-9]+)$/;
const DAY = /^\p{Nd}{4}-\p{Nd}\p{Nd}-\p{Nd}\p{Nd}\n?$/u;
const PROG = "mask_log.ts";

class Refused extends Error {}

// ---- JSON values with Python's types / Python の型のままの JSON ----

class PyInt {
  v: bigint;
  constructor(v: bigint) { this.v = v; }
}
class PyFloat {
  v: number;
  constructor(v: number) { this.v = v; }
}
type PyVal = null | boolean | string | PyInt | PyFloat | PyVal[] | Map<string, PyVal>;

class JSONError extends Error {}

const INT_MAX_DIGITS = 4300; // Python's int max str digits / Python の int 変換の桁の上限

function pyLoads(s: string): PyVal {
  let i = 0;
  const ws = () => { while (i < s.length && " \t\n\r".includes(s[i])) i++; };
  const fail = (what: string): never => { throw new JSONError(`${what} at char ${i}`); };
  const NUM = /-?(?:0|[1-9][0-9]*)(\.[0-9]+)?([eE][-+]?[0-9]+)?/y;

  function str(): string {
    i++; // opening quote
    let out = "";
    for (;;) {
      if (i >= s.length) fail("Unterminated string");
      const c = s.charCodeAt(i);
      if (c === 0x22) { i++; return out; }
      if (c < 0x20) fail("Invalid control character");
      if (c !== 0x5c) { out += s[i++]; continue; }
      const e = s[i + 1];
      i += 2;
      switch (e) {
        case '"': out += '"'; break;
        case "\\": out += "\\"; break;
        case "/": out += "/"; break;
        case "b": out += "\b"; break;
        case "f": out += "\f"; break;
        case "n": out += "\n"; break;
        case "r": out += "\r"; break;
        case "t": out += "\t"; break;
        case "u": {
          const h = s.slice(i, i + 4);
          if (!/^[0-9a-fA-F]{4}$/.test(h)) fail("Invalid \\uXXXX escape");
          out += String.fromCharCode(parseInt(h, 16)); // a pair of escapes joins by itself
          i += 4;
          break;
        }
        default: fail("Invalid \\escape");
      }
    }
  }

  function value(): PyVal {
    const c = s[i];
    if (c === '"') return str();
    if (c === "{") {
      i++;
      const m = new Map<string, PyVal>();
      ws();
      if (s[i] === "}") { i++; return m; }
      for (;;) {
        if (s[i] !== '"') fail("Expecting property name");
        const k = str();
        ws();
        if (s[i] !== ":") fail("Expecting ':' delimiter");
        i++;
        ws();
        m.set(k, value()); // a repeated key keeps its first place, last value (as a Python dict)
        ws();
        if (s[i] === "}") { i++; return m; }
        if (s[i] !== ",") fail("Expecting ',' delimiter");
        i++;
        ws();
      }
    }
    if (c === "[") {
      i++;
      const a: PyVal[] = [];
      ws();
      if (s[i] === "]") { i++; return a; }
      for (;;) {
        ws();
        a.push(value());
        ws();
        if (s[i] === "]") { i++; return a; }
        if (s[i] !== ",") fail("Expecting ',' delimiter");
        i++;
      }
    }
    if (s.startsWith("null", i)) { i += 4; return null; }
    if (s.startsWith("true", i)) { i += 4; return true; }
    if (s.startsWith("false", i)) { i += 5; return false; }
    if (s.startsWith("NaN", i)) { i += 3; return new PyFloat(NaN); }
    if (s.startsWith("Infinity", i)) { i += 8; return new PyFloat(Infinity); }
    if (s.startsWith("-Infinity", i)) { i += 9; return new PyFloat(-Infinity); }
    NUM.lastIndex = i;
    const m = NUM.exec(s);
    if (!m) fail("Expecting value");
    const tok = m![0];
    i += tok.length;
    if (m![1] !== undefined || m![2] !== undefined) return new PyFloat(Number(tok));
    if (tok.replace("-", "").length > INT_MAX_DIGITS) fail("Exceeds the limit for integer string conversion");
    return new PyInt(BigInt(tok));
  }

  ws();
  const v = value();
  ws();
  if (i !== s.length) fail("Extra data");
  return v;
}

// repr(float) in Python: shortest digits, exponent below 1e-4 or from 1e16.
function pyFloatRepr(x: number): string {
  if (Number.isNaN(x)) return "NaN";
  if (x === Infinity) return "Infinity";
  if (x === -Infinity) return "-Infinity";
  if (x === 0) return Object.is(x, -0) ? "-0.0" : "0.0";
  const sign = x < 0 ? "-" : "";
  const [mant, e] = Math.abs(x).toExponential().split("e");
  const digits = mant.replace(".", "");
  const exp = Number(e);
  if (exp < -4 || exp >= 16) {
    const m = digits.length > 1 ? digits[0] + "." + digits.slice(1) : digits;
    return `${sign}${m}e${exp < 0 ? "-" : "+"}${String(Math.abs(exp)).padStart(2, "0")}`;
  }
  if (exp < 0) return `${sign}0.${"0".repeat(-exp - 1)}${digits}`;
  if (digits.length <= exp + 1) return `${sign}${digits}${"0".repeat(exp + 1 - digits.length)}.0`;
  return `${sign}${digits.slice(0, exp + 1)}.${digits.slice(exp + 1)}`;
}

function dumpStr(s: string): string {
  // Python cannot encode a lone surrogate to UTF-8 and stops; do the same.
  // Python は片割れのサロゲートを UTF-8 にできず落ちる。同じく止める
  if (!s.isWellFormed()) throw new Error("'utf-8' codec can't encode a surrogate: surrogates not allowed");
  return JSON.stringify(s); // same escapes as json.dumps(ensure_ascii=False)
}

// json.dumps(v, ensure_ascii=False): separators ", " and ": ", keys in insertion order.
function pyDumps(v: PyVal): string {
  if (v === null) return "null";
  if (v === true) return "true";
  if (v === false) return "false";
  if (typeof v === "string") return dumpStr(v);
  if (v instanceof PyInt) return v.v.toString();
  if (v instanceof PyFloat) return pyFloatRepr(v.v);
  if (Array.isArray(v)) return "[" + v.map(pyDumps).join(", ") + "]";
  return "{" + [...v].map(([k, x]) => `${dumpStr(k)}: ${pyDumps(x)}`).join(", ") + "}";
}

function pyRepr(v: PyVal): string {
  if (v === null) return "None";
  if (v === true) return "True";
  if (v === false) return "False";
  if (typeof v === "string") {
    const q = v.includes("'") && !v.includes('"') ? '"' : "'";
    let out = q;
    for (const ch of v) {
      const cp = ch.codePointAt(0)!;
      if (ch === q || ch === "\\") out += "\\" + ch;
      else if (ch === "\n") out += "\\n";
      else if (ch === "\r") out += "\\r";
      else if (ch === "\t") out += "\\t";
      else if (ch !== " " && /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{Zs}]/u.test(ch)) {
        out += cp < 0x100 ? "\\x" + cp.toString(16).padStart(2, "0")
          : cp < 0x10000 ? "\\u" + cp.toString(16).padStart(4, "0")
          : "\\U" + cp.toString(16).padStart(8, "0");
      } else out += ch;
    }
    return out + q;
  }
  if (v instanceof PyInt) return v.v.toString();
  if (v instanceof PyFloat) {
    const r = pyFloatRepr(v.v);
    return r === "NaN" ? "nan" : r === "Infinity" ? "inf" : r === "-Infinity" ? "-inf" : r;
  }
  if (Array.isArray(v)) return "[" + v.map(pyRepr).join(", ") + "]";
  return "{" + [...v].map(([k, x]) => `${pyRepr(k)}: ${pyRepr(x)}`).join(", ") + "}";
}

function pyFalsy(v: PyVal): boolean {
  if (v === null || v === false || v === "") return true;
  if (v instanceof PyInt) return v.v === 0n;
  if (v instanceof PyFloat) return v.v === 0;
  if (Array.isArray(v)) return v.length === 0;
  if (v instanceof Map) return v.size === 0;
  return false;
}

// Code point order, as Python sorts str. / Python の str の並び（code point の順）
function cmpCP(a: string, b: string): number {
  const x = [...a], y = [...b];
  for (let k = 0; k < Math.min(x.length, y.length); k++) {
    const d = x[k].codePointAt(0)! - y[k].codePointAt(0)!;
    if (d) return d;
  }
  return x.length - y.length;
}

// ---- text and paths with Python's rules / 文字と道（Python の決まり） ----

const PY_SPACE = new Set([0x9, 0xa, 0xb, 0xc, 0xd, 0x1c, 0x1d, 0x1e, 0x1f, 0x20, 0x85, 0xa0, 0x1680,
  0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a,
  0x2028, 0x2029, 0x202f, 0x205f, 0x3000]);

function pyStrip(s: string): string { // str.strip(): str.isspace() characters, not
  let a = 0, b = s.length;
  while (a < b && PY_SPACE.has(s.charCodeAt(a))) a++;
  while (b > a && PY_SPACE.has(s.charCodeAt(b - 1))) b--;
  return s.slice(a, b);
}

// Text mode in Python: UTF-8 (a BOM is kept), \r\n and \r read as \n.
// Python の text mode と同じ: BOM は残す、\r\n と \r は \n として読む
// Small files only (fields, site, salt). The decision log is read in chunks by eachLine().
// 小さい file だけ（fields・site・塩）。判定の記録は eachLine() で塊ごとに読む
function readText(path: string, fatal: boolean): string {
  const t = new TextDecoder("utf-8", { fatal, ignoreBOM: true }).decode(fs.readFileSync(path));
  return t.replace(/\r\n?/g, "\n");
}

// The decision log can be hundreds of MB, past node's string limit and what
// a machine with little memory can hold, so it is read in fixed chunks and handed out line by line,
// as Python's text mode does: UTF-8 with errors="replace" (a character split
// across chunks is joined first), BOM kept, \r\n and \r read as \n, and a last
// line without a newline still counts. MAYNAE_MASK_CHUNK sets the chunk size
// in bytes; it exists for tests only.
// 判定の記録は数百 MB になりうる（node の文字列の上限や、記憶の少ない機械が持てる量を超える）。塊ごとに読み、
// 行ごとに渡す。塊の境で割れた字は次の塊とつないでから読む。MAYNAE_MASK_CHUNK は試験用
function* eachLine(path: string): Generator<string> {
  const size = Math.max(1, Number(process.env.MAYNAE_MASK_CHUNK) || 1 << 20);
  const dec = new TextDecoder("utf-8", { fatal: false, ignoreBOM: true });
  const buf = Buffer.alloc(size);
  const fd = fs.openSync(path, "r");
  let pending = "";
  try {
    for (;;) {
      const got = fs.readSync(fd, buf, 0, size, null);
      const eof = got === 0;
      let s = pending + (eof ? dec.decode() : dec.decode(buf.subarray(0, got), { stream: true }));
      // A \r at the end may be the first half of \r\n: keep it for the next chunk.
      // 末尾の \r は \r\n の前半かもしれない。次の塊まで持ち越す
      const held = !eof && s.endsWith("\r") ? "\r" : "";
      if (held) s = s.slice(0, -1);
      const parts = s.replace(/\r\n?/g, "\n").split("\n");
      pending = (eof ? "" : parts.pop()!) + held;
      yield* parts;
      if (eof) return;
    }
  } finally {
    fs.closeSync(fd);
  }
}

function pyJoin(a: string, ...rest: string[]): string {
  let p = a;
  for (const b of rest) {
    if (b.startsWith("/")) p = b;
    else if (!p || p.endsWith("/")) p += b;
    else p += "/" + b;
  }
  return p;
}

function pyDirname(p: string): string {
  const i = p.lastIndexOf("/") + 1;
  let head = p.slice(0, i);
  if (head && head !== "/".repeat(head.length)) head = head.replace(/\/+$/, "");
  return head;
}

function pyAbspath(p: string): string {
  if (!p.startsWith("/")) p = pyJoin(process.cwd(), p);
  let initial = p.startsWith("/") ? 1 : 0;
  if (initial && p.startsWith("//") && !p.startsWith("///")) initial = 2;
  const kept: string[] = [];
  for (const c of p.split("/")) {
    if (c === "" || c === ".") continue;
    if (c !== ".." || (!initial && !kept.length) || (kept.length && kept[kept.length - 1] === "..")) kept.push(c);
    else if (kept.length) kept.pop();
  }
  return ("/".repeat(initial) + kept.join("/")) || ".";
}

function home(): string {
  const h = process.env.HOME !== undefined ? process.env.HOME : os.userInfo().homedir;
  return h.replace(/\/+$/, "");
}
function expandUser(rest: string): string { return (home() + rest) || "/"; } // expanduser("~" + rest)

// Same as hooks/lib/gate.mts stateDir(). / hooks/lib/gate.mts の stateDir() と同じ
function stateDir(): string {
  return process.env.MAYNAE_STATE_DIR || pyJoin(process.env.XDG_STATE_HOME || expandUser("/.local/state"), "maynae");
}

function sitePath(): string {
  return process.env.MAYNAE_SEND_CONFIG || pyJoin(process.env.XDG_CONFIG_HOME || expandUser("/.config"), "maynae", "send.json");
}

function osErr(e: unknown, path: string): string {
  const code = (e as { code?: string }).code;
  const known: Record<string, string> = { ENOENT: "[Errno 2] No such file or directory",
    EACCES: "[Errno 13] Permission denied", EISDIR: "[Errno 21] Is a directory" };
  if (code && known[code]) return `${known[code]}: ${pyRepr(path)}`;
  return (e as Error).message;
}

function readJson(path: string, who: string): PyVal {
  try {
    return pyLoads(readText(path, true));
  } catch (e) {
    throw new Refused(`${who}: cannot read ${path}: ${osErr(e, path)}`);
  }
}

// ---- the lists / 名簿 ----

type Spec = Map<string, PyVal>;

function loadFields(path: string): Map<string, Spec> {
  const doc = readJson(path, "fields");
  if (!(doc instanceof Map)) throw new Error(`'${doc === null ? "NoneType" : typeof doc}' object has no attribute 'get'`);
  const fields = doc.get("fields");
  if (!(fields instanceof Map) || !fields.size) throw new Refused('fields: no "fields" object');
  for (const [name, spec] of fields) {
    let kind: PyVal = null;
    if (!pyFalsy(spec)) {
      if (!(spec instanceof Map)) throw new Error("spec object has no attribute 'get'");
      kind = spec.has("kind") ? spec.get("kind")! : null;
    }
    if (typeof kind !== "string" || !KINDS.includes(kind)) throw new Refused(`fields: ${name}: unknown kind ${pyRepr(kind)}`);
    if (kind === "A" && !Array.isArray((spec as Spec).get("values"))) throw new Refused(`fields: ${name}: kind A needs a "values" list`);
  }
  return fields as Map<string, Spec>;
}

function loadSite(path: string, fields: Map<string, Spec>): [Map<string, Spec>, Record<string, string[]>] {
  if (!fs.existsSync(path)) return [fields, { drop: [], hash: [] }];
  const site = readJson(path, "site");
  if (!(site instanceof Map)) throw new Refused("site: not an object");
  const extra = [...site.keys()].filter((k) => !SITE_KEYS.includes(k) && !k.startsWith("_")).sort(cmpCP);
  if (extra.length) throw new Refused(`site: unknown keys ${pyRepr(extra)} (only ${pyRepr(SITE_KEYS)} narrow the output)`);
  const out = new Map(fields);
  const used: Record<string, string[]> = { drop: [], hash: [] };
  for (const key of SITE_KEYS) {
    const names = site.has(key) ? site.get(key)! : [];
    if (!Array.isArray(names) || !names.every((n) => typeof n === "string")) {
      throw new Refused(`site: ${key} must be a list of field names`);
    }
    for (const n of names as string[]) {
      if (!out.has(n)) continue; // 名簿に無い欄は、もとから書かない
      if (key === "drop") out.delete(n);
      else if (["A", "B", "ver"].includes(out.get(n)!.get("kind") as string)) out.set(n, new Map([["kind", "C"]]));
      used[key].push(n);
    }
  }
  return [out, used];
}

function loadSalt(path: string): Buffer {
  if (!fs.existsSync(path)) {
    fs.mkdirSync(pyDirname(path) || ".", { recursive: true });
    const fd = fs.openSync(path, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL, 0o600);
    try { fs.writeSync(fd, randomBytes(32).toString("hex")); } finally { fs.closeSync(fd); }
  }
  const salt = pyStrip(readText(path, true));
  if ([...salt].length < 32) throw new Refused(`salt: ${path} is shorter than 32 characters`);
  return Buffer.from(salt, "utf8");
}

function pseudonym(salt: Buffer, value: PyVal): string {
  return createHmac("sha256", salt).update(Buffer.from(pyDumps(value), "utf8")).digest("hex").slice(0, 16);
}

type Counts = { read: number; written: number; not_json: number; other_day: number;
  dropped: Map<string, number>; other: Map<string, number>; not_number: Map<string, number>; not_time: Map<string, number>;
  not_version: Map<string, number> };

function bump(m: Map<string, number>, k: string, by = 1): void { m.set(k, (m.get(k) || 0) + by); }

function maskRow(row: Map<string, PyVal>, fields: Map<string, Spec>, salt: Buffer, n: Counts): Map<string, PyVal> {
  const out = new Map<string, PyVal>();
  for (const [name, value] of row) {
    const spec = fields.get(name);
    const kind = spec ? spec.get("kind") : null;
    if (kind === null || kind === "D") {
      // A listed name is shown as is; an unlisted one only if it looks like an identifier
      // (a key can carry data too). / 名簿に無い欄の名前は、識別子の形のときだけ表示する（鍵にも中身が入りうる）
      bump(n.dropped, spec || NAME.test(name) ? name : "(unlisted, not an identifier)");
    } else if (kind === "time") {
      // Only a real timestamp is kept; anything else is dropped and counted.
      // 時刻の形のものだけ残す。ほかの値は先頭を切っても秘密が残りうるので、欄ごと落として数える
      if (typeof value === "string" && TIME.test(value)) out.set(name, [...value].slice(0, 16).join(""));
      else bump(n.not_time, name);
    } else if (kind === "A") {
      const ok = spec!.get("values") as PyVal[];
      const listed = (v: PyVal) => typeof v === "string" && ok.includes(v);
      if (value === null) out.set(name, null);
      else if (Array.isArray(value)) {
        const kept = value.map((v) => (listed(v) ? v : "other"));
        const others = kept.filter((v) => v === "other").length;
        if (others) bump(n.other, name, others);
        out.set(name, kept);
      } else if (listed(value)) out.set(name, value);
      else { bump(n.other, name); out.set(name, "other"); }
    } else if (kind === "B") {
      if (value === null || typeof value === "boolean" || value instanceof PyInt || value instanceof PyFloat) out.set(name, value);
      else bump(n.not_number, name);
    } else if (kind === "C") {
      out.set(name, value === null ? null : pseudonym(salt, value));
    } else if (kind === "ver") {
      // Only a version's shape is kept; anything else is dropped and counted (as time)
      // 版の形だけ残す。ほかの値は欄ごと落として数える（時刻と同じ）
      if (value === null || (typeof value === "string" && VERSION.test(value))) out.set(name, value);
      else bump(n.not_version, name);
    }
  }
  return out;
}

// ---- arguments (as argparse) / 引数（argparse と同じ形） ----

const USAGE = `usage: ${PROG} [-h] [--fields FIELDS] [--site SITE] [--salt SALT] [--day DAY] src dst\n`;
const HELP = USAGE + `
Mask a gate decision log before sending it.

positional arguments:
  src
  dst

options:
  -h, --help       show this help message and exit
  --fields FIELDS
  --site SITE
  --salt SALT
  --day DAY        only rows whose \`at\` starts with YYYY-MM-DD
`;

class Usage extends Error {}

type Args = { src: string; dst: string; fields: string | null; site: string | null; salt: string | null; day: string | null };

function parseArgs(argv: string[]): Args | null {
  const opts: Record<string, string | null> = { fields: null, site: null, salt: null, day: null };
  const names = ["help", ...Object.keys(opts)];
  const pos: string[] = [];
  const extras: string[] = [];
  const negNum = /^-\d+$|^-\d*\.\d+$/;
  let rest = false;
  for (let k = 0; k < argv.length; k++) {
    const a = argv[k];
    if (rest || a === "-" || !a.startsWith("-") || negNum.test(a)) { (pos.length < 2 ? pos : extras).push(a); continue; }
    if (a === "--") { rest = true; continue; }
    if (a === "-h") return null;
    if (!a.startsWith("--")) { extras.push(a); continue; }
    const eq = a.indexOf("=");
    const given = eq < 0 ? a.slice(2) : a.slice(2, eq);
    const hits = names.includes(given) ? [given] : names.filter((x) => x.startsWith(given));
    if (hits.length > 1) throw new Usage(`ambiguous option: --${given} could match ${hits.map((x) => "--" + x).join(", ")}`);
    if (!hits.length) { extras.push(a); continue; }
    const opt = hits[0];
    if (opt === "help") return null;
    let val: string;
    if (eq >= 0) val = a.slice(eq + 1);
    else {
      const nx = argv[k + 1];
      if (nx === undefined || (nx.startsWith("-") && nx !== "-" && !negNum.test(nx))) {
        throw new Usage(`argument --${opt}: expected one argument`);
      }
      val = nx;
      k++;
    }
    opts[opt] = val;
  }
  if (pos.length < 2) throw new Usage(`the following arguments are required: ${["src", "dst"].slice(pos.length).join(", ")}`);
  if (extras.length) throw new Usage(`unrecognized arguments: ${extras.join(" ")}`);
  return { src: pos[0], dst: pos[1], fields: opts.fields, site: opts.site, salt: opts.salt, day: opts.day };
}

// ---- main ----

function main(argv: string[]): number {
  let a: Args | null;
  try {
    a = parseArgs(argv);
  } catch (e) {
    if (!(e instanceof Usage)) throw e;
    process.stderr.write(`${USAGE}${PROG}: error: ${e.message}\n`);
    return 2;
  }
  if (a === null) { process.stdout.write(HELP); return 0; }
  const here = pyDirname(pyAbspath(process.argv[1]));
  let fields: Map<string, Spec>, used: Record<string, string[]>, salt: Buffer;
  try {
    if (a.day !== null && !DAY.test(a.day)) throw new Refused(`--day must be YYYY-MM-DD, got ${pyRepr(a.day)}`);
    if (pyAbspath(a.src) === pyAbspath(a.dst)) throw new Refused("dst is the same file as src");
    fields = loadFields(a.fields ?? pyJoin(here, "fields.json"));
    [fields, used] = loadSite(a.site || sitePath(), fields);
    salt = loadSalt(a.salt || pyJoin(stateDir(), "send-salt"));
  } catch (e) {
    if (!(e instanceof Refused)) throw e;
    process.stderr.write(`mask_log: refused: ${e.message}\n`);
    return 2;
  }
  const n: Counts = { read: 0, written: 0, not_json: 0, other_day: 0,
    dropped: new Map(), other: new Map(), not_number: new Map(), not_time: new Map(), not_version: new Map() };
  const lines = eachLine(a.src); // invalid UTF-8 -> U+FFFD (errors="replace")
  const first = lines.next(); // opens src before tmp, as Python does / src を tmp より先に開く
  const tmp = a.dst + ".part";
  const fd = fs.openSync(tmp, "w");
  let out: string[] = [], outLen = 0;
  const flush = () => { if (out.length) { fs.writeSync(fd, out.join("")); out = []; outLen = 0; } };
  try {
    for (let r = first; !r.done; r = lines.next()) {
      const line = r.value;
      if (!pyStrip(line)) continue;
      n.read++;
      let row: PyVal;
      try {
        row = pyLoads(line);
      } catch (e) {
        if (!(e instanceof JSONError)) throw e;
        n.not_json++;
        continue;
      }
      if (!(row instanceof Map)) { n.not_json++; continue; }
      const at = row.get("at");
      // 1 日分ずつ送る。ほかの日の行は書かずに数える
      // str(at) of a number, list or bool can never start with YYYY-MM-DD, so only a string can match.
      if (a.day && !(typeof at === "string" && at.startsWith(a.day))) { n.other_day++; continue; }
      const o = pyDumps(maskRow(row, fields, salt, n)) + "\n";
      out.push(o);
      outLen += o.length;
      if (outLen >= 1 << 20) flush();
      n.written++;
    }
  } finally {
    flush(); // rows done before a crash stay in .part, as with Python / 落ちる前の行は .part に残る
    fs.closeSync(fd);
    lines.return(undefined);
  }
  fs.renameSync(tmp, a.dst);
  const counter = (m: Map<string, number>) =>
    "{" + [...m.keys()].sort(cmpCP).map((k) => `${dumpStr(k)}: ${m.get(k)}`).join(", ") + "}";
  const list = (xs: string[]) => "[" + xs.map(dumpStr).join(", ") + "]";
  // json.dumps(..., sort_keys=True): the keys below are already in sorted order.
  process.stdout.write("{" + [
    `"dropped": ${counter(n.dropped)}`, `"not_json": ${n.not_json}`, `"not_number": ${counter(n.not_number)}`,
    `"not_time": ${counter(n.not_time)}`, `"not_version": ${counter(n.not_version)}`, `"other": ${counter(n.other)}`, `"other_day": ${n.other_day}`,
    `"read": ${n.read}`, `"site": {"drop": ${list(used.drop)}, "hash": ${list(used.hash)}}`,
    `"written": ${n.written}`,
  ].join(", ") + "}\n");
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (e) {
  process.stderr.write(`mask_log: error: ${(e as Error).message}\n`);
  process.exitCode = 1;
}
