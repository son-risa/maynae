// body-guard — **bind how each body uses its tools: the part a definition file cannot write.**
// body-guard —— **体ごとに、道具の使い方を縛る。定義ファイルでは書けない部分。**
//
//   `tools:` only decides which tools a body has, not what it points them at. The gatekeeper needs Read for stage 2, and with Read it
//   could open `~/.claude/projects/` (measured: 1,119 files globbed, one read). A body with no tools cannot be made (an empty `tools:`
//   gives every tool; only unknown names refuse to start). PreToolUse fires for subagents too and carries agent_type (measured), so the
//   binding is done here. **agent_id decides whether the call is a subagent's, not agent_type**: the type definition says so, and
//   agent_type is also set on the main thread of a session started with `claude --agent`.
//   `tools:` は「どの道具を持つか」しか決められず、何に向けて使うかは決められない。門番は段2 の検索に Read が要り、Read があれば
//   `~/.claude/projects/` を開ける（実測: 1,119 件を Glob し、1 件を Read できた）。道具ゼロの体は作れない（`tools:` を空にすると全部持ち、
//   無い名前だけだと起動を拒む）。PreToolUse は subagent の呼び出しにも発火して agent_type が付く（実測）ので、ここで縛る。
//   **subagent かどうかは agent_id で見る。agent_type では見ない**: 型定義に明記があり、agent_type は `claude --agent` で始めた
//   セッションの main thread にも付く。
//
//   What it binds / 縛っているもの:
//     1  every body of this set     no reading of the conversation records (`~/.claude/projects/` and the like)
//                                   この構成の体すべて: 会話の記録を読ませない
//     2  the blind and draft readers every tool call is refused (instead of having no tools)
//                                   目隠しの読み手と下書きの読み手: すべての道具呼び出しを拒否（道具ゼロの代わり）
//     4  any body                   past 250,000 tokens of context, the next call is refused once to make it write a letter
//                                   (2026-10-25; raised from 150,000 on 11-01)
//                                   どの体も: 文脈が 25 万を超えたら、次の呼び出しを 1 回だけ拒否して便に書かせる（2026-10-25。11-01 に 15 万から）
//   What it does not bind (stated) / 縛れていないもの（明記する）: the replicator's Bash can still write (commands are not parsed); a read
//   through Bash is matched by text only (`~/.claude/projects`, `$HOME/.claude/projects`, `/srv/x/.claude/projects` hit; a variable,
//   a split or base64 does not). It closes the plain paths, not every path.
//   追試者の Bash は書き換えを止められない（コマンドを解析しない）。Bash 越しの読み取りは文字列の一致でしか見ていない（変数・分割・
//   base64 は当たらない）。素直な経路を塞いでいるだけで、完全な封鎖ではない。
//
//   Moved from body-guard.py to TS on 2026-11-01 (the nineteenth gate of the move). The behavior did not change. Python was matched:
//   the rows keep the event "PreToolUse/body" and the agent_type, agent_id and tool fields (the payload's event is replaced before
//   recording, so lib/gate.mts's writer is used unchanged), os.path.expanduser and os.path.dirname/join, `[\w-]` with Unicode letters
//   and digits, the body's record read from the end with U+FFFD for broken bytes and split as str.splitlines() does, int() on the
//   usage fields (strings with digits, floats cut, true as 1), the reason a record could not be read written as Python's repr
//   (FileNotFoundError(2, 'No such file or directory'), ValueError("invalid literal for int() …")), slices by code point, and the crash
//   text for an agent_type that is not a string and a tool_input that is not an object.
//   Differences left on purpose, none reachable from what Claude Code sends or writes: an input that is not a JSON object or not JSON
//   at all (Python crashed, or left without a row; shared by every gate on lib/gate.mts), stdout written as compact JSON (the same
//   value), the crash wording for other errors, a record line with NaN or Infinity (Python read it and then failed in int()), integers
//   past 2^53 in usage, digits other than ASCII in a usage string (Python's int() read them), nesting deep enough for Python's RecursionError, `~user` names with characters other than letters, digits,
//   `.`, `_` and `-` (not looked up), a lone surrogate in the input (Python failed to write the row and dropped it; TS writes it), a crash on an input whose
//   hook_event_name is missing or false (Python read it as "PreToolUse" and denied; lib/gate.mts passes), a float such as 5.0 written
//   as an int in the crash text and the row, and a state directory with a symlink followed by `..` (node's join folds the path).
//   2026-11-01 に body-guard.py から TS に移した（門の移し替えの 19 本目）。ふるまいは変えていない。Python に合わせた: 判定の記録の行の
//   event は "PreToolUse/body" のまま、agent_type・agent_id・tool の欄も残す（記録の前に入力の行事名を差し替えるので、lib/gate.mts の
//   書き手をそのまま使う）、os.path.expanduser と os.path.dirname・join、`[\w-]` は Unicode の字と数字、体の記録は末尾から読み、壊れた
//   byte は U+FFFD にして str.splitlines() と同じ所で切る、usage の欄の int()（数字の文字列は読む・小数は切る・true は 1）、記録を
//   読めなかった理由は Python の repr（FileNotFoundError(2, 'No such file or directory')・ValueError("invalid literal for int() …")）、
//   切り取りは符号位置で、文字列でない agent_type と object でない tool_input で落ちたときの文。
//   わざと残した違い（どれも Claude Code が送る入力・書く記録からは届かない）: JSON の object でない入力・JSON でない入力（Python は
//   落ちるか、行を書かずに抜けた。lib/gate.mts を使う門すべてに共通）、標準出力は詰めた JSON（値は同じ）、ほかの落ち方の文、NaN・
//   Infinity を含む記録の行（Python は読んでから int() で落ちた）、usage の 2^53 を超える整数、usage の文字列の ASCII でない数字（Python の int() は
//   読んだ）、Python が RecursionError になるほど深い
//   入れ子、字・数字・`.`・`_`・`-` 以外を含む `~名前`（引かない）、入力の対になっていないサロゲート（Python は行を書けずに捨てた。TS は書く）、
//   hook_event_name が無いか偽の入力で落ちたとき（Python は "PreToolUse" と読んで拒否した。lib/gate.mts は通す）、5.0 のような小数を
//   落ちたときの文と行で int と書く、状態の置き場の道に symlink と `..` が並ぶとき（node の join は道を字のうえで畳む）。
//
// Found by: this side — a probe body without the warning text, checked by hand (tool_uses: 0 was no check at all) /
// 発見者: こちら —— 注意書きを持たない探り体を立てて自分で確認（tool_uses: 0 では検証にならなかった）
import { spawnSync } from "node:child_process";
import { closeSync, fstatSync, mkdirSync, openSync, readSync, statSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { dirname, join } from "node:path";
import { deny, falsy, isEntry, pyInt, recorder, run, stateDir, text, type Payload } from "./lib/gate.mts";

const HOOK = "body-guard";

export const DECISIONS = [
  "crash",   // the mechanism could not do its work / 機構が仕事をできなかった
  "deny",    // stopped / 止めた
  "idle",    // the premise does not hold / 前提が立たない
  "note",    // counted only (not judged) / 数えただけ（判定していない）
  "pass",    // judged and passed / 判定して通した
  "skip",    // out of scope (not judged) / 管轄外（判定しなかった）
] as const;

//   The branches of this gate (the `rule` field) / この門の枝（`rule` 欄）
export const RULES = [
  "blind",
  "context_full",
  "context_unread",
  "main_thread",
  "not_ours",
  "tool_ok",
  "transcript",
  "transcript_unbound",
  "undeclared",            // a spelling outside the declaration / 宣言に無い綴りが来たとき
  "decision_undeclared",   // every gate declares the cross-cutting branches / 横断する枝は、どの門も宣言する
  "hook_crashed",
] as const;

export const record = recorder(HOOK, DECISIONS, RULES);   // exported for the contract test / 契約試験が払い出すため

//   The bodies' namespace: MAYNAE_AGENT_NS (default maynae; the gate adds ":"), read on each call. A product that ships these bodies
//   under its own plugin name sets it / 体の名前空間: MAYNAE_AGENT_NS（既定は maynae。":" は門が足す）。呼ぶたびに読む。
//   この体を自分の plugin の名前で配る製品が設定する
const ns = (): string => (process.env.MAYNAE_AGENT_NS || "maynae") + ":";

const BLIND = "blind-reader";
const DRAFTER = "drafter";   // the draft reader has no tools either (its materials are in the task text; G4-4, 2026-10-12) / 下書きの読み手も道具ゼロ

//   Where the conversation itself is kept: **not to be read**. Matched on the absolute path and on the `~/` and `$HOME/` forms
//   (os.path.expanduser only expands a `~` at the very start, so a `~/.claude/projects` in the middle of a command was missed in a test)
//   会話のやりとりそのものが入っている場所。**読ませない**。絶対パスと、`~/` や `$HOME/` の形の両方に当てる（os.path.expanduser は
//   文字列の先頭の `~` しか展開しないので、コマンドの途中の `~/.claude/projects` を取り逃がした。試験で踏んだ）
const TRANSCRIPT_SUFFIXES = [
  ".claude/projects",
  ".claude/history.jsonl",
  ".claude/teams",
];

// ---- 4. **A body past 250,000 tokens of context is stopped once and made to write a letter** (2026-10-25, token inventory candidate 2) ----
//   One product's count (the week of 10-17): named workers (CI, tests, implementation) read 300,000 to 570,000 again in one call. Asking in
//   the task text gets forgotten, so **it applies to every body, inside the namespace or not**. **Once per body**: from the second call
//   it passes (a body kept stopped cannot write the letter). The body's record is `<session>/subagents/agent-<agent_id>.jsonl` next to
//   main's record (checked on the real thing). **A record that cannot be read does not stop**: this rule is for saving, and closing on
//   a failure would stop all of a body's work.
// ---- 4. **文脈が 25 万を超えた体は、1 回だけ止めて便に書かせる**（2026-10-25、トークンの棚卸しの候補 2）----
//   ある製品の集計（10-17 の週）: 名前付きの係（CI・試験・実装）が 1 回の呼び出しで 30〜57 万を読み直していた。
//   課題文で頼むだけでは頼み忘れるので、**名前空間の内外を問わず、どの体にも当てる。**
//   **1 体につき 1 回だけ止める。** 2 回目からは通す（止めたままだと便を書けない）。
//   体の記録は main の記録の隣の `<session>/subagents/agent-<agent_id>.jsonl`（実物で確かめた）。
//   **読めなくても止めない。** 節約のための条なので、落ちて閉じると体の仕事が全部止まる
const CONTEXT_LIMIT = 250_000;   // the context limit of a body (tokens). **Here only** (from 150,000 on 2026-11-01, matching the task-text limit) / 体の文脈の上限（トークン）。**ここ 1 か所**（2026-11-01 に 15 万から。課題文の上限と揃えた）
const TAIL_BYTES = 262_144;      // how much of the body's record is read from the end (doubled and read again when not found) / 体の記録を末尾から読む量（見つからなければ倍にして読み直す）
const TAIL_MAX = 8_388_608;      // the limit of reading again, so a large tool result after the last assistant line is still reached / 読み直す上限

/** Python's type name of a JSON value, for the crash text / JSON の値の Python の型の名（落ちたときの文に） */
const pyType = (v: unknown): string => Array.isArray(v) ? "list" : typeof v === "string" ? "str" : typeof v === "boolean" ? "bool"
  : typeof v === "number" ? (Number.isInteger(v) ? "int" : "float") : v === null ? "NoneType" : "dict";
/** An error that reads as Python's ("<name>: <message>" in the crash text, "<name>(<message>)" in a repr) / Python と同じに読める例外 */
function pyError(name: string, message: string): Error {
  const e = new TypeError(message);
  e.name = name;
  return e;
}
/** Python's `s[:n]` on a str: by code point / Python の str の `s[:n]`（符号位置で） */
const cut = (s: string, n: number): string => [...s].slice(0, n).join("");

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
//   Python's OSError subclasses for the errors that reading and writing meet (the same table as compact-note) / 読み書きで出会う OSError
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

/** `(x or "").split(":")[-1]`. A truthy value that is not a string fails as in Python / Python と同じく文字列でなければ落ちる */
function bare(x: unknown): string {
  if (falsy(x)) return "";
  if (typeof x !== "string") throw pyError("AttributeError", `'${pyType(x)}' object has no attribute 'split'`);
  return x.split(":").pop()!;
}

/** re.fullmatch(r"[\w-]+", x) for a str; another type fails as in Python / 文字列でなければ Python と同じく落ちる */
function isWord(x: unknown): boolean {
  if (typeof x !== "string") throw pyError("TypeError", `expected string or bytes-like object, got '${pyType(x)}'`);
  return /^[\p{L}\p{N}_-]+$/u.test(x);
}

/** os.path.dirname (posixpath) / os.path.dirname */
function pyDirname(p: unknown): string {
  if (typeof p !== "string") throw pyError("TypeError", `expected str, bytes or os.PathLike object, not ${pyType(p)}`);
  let head = p.slice(0, p.lastIndexOf("/") + 1);
  if (head && head !== "/".repeat(head.length)) head = head.replace(/\/+$/u, "");
  return head;
}

/** os.path.join for parts that never start with "/" / 「/」で始まらない部分の os.path.join */
const pyJoin = (a: string, ...rest: string[]): string => rest.reduce((s, b) => !s || s.endsWith("/") ? s + b : s + "/" + b, a);

/** os.path.expanduser: `~` and `~/…` take HOME (or the account's home), `~name` looks the name up; not found → unchanged (the same as
 *  branch-guard) / os.path.expanduser（branch-guard と同じ） */
function pyExpanduser(p: string): string {
  if (!p.startsWith("~")) return p;
  let i = p.indexOf("/", 1);
  if (i < 0) i = p.length;
  let home: string;
  if (i === 1) {
    home = "HOME" in process.env ? process.env.HOME! : homedir();
  } else {
    const name = p.slice(1, i);
    if (name === userInfo().username) home = userInfo().homedir;
    else {
      //   Only plain names are looked up, through the shell's own `~name`; `~-`, `~0` and the like are the shell's directory stack /
      //   引くのは素直な名前だけ。殻の `~名前` を使う。`~-`・`~0` などは殻の dir stack の書き方で名前ではない
      if (!/^[A-Za-z0-9._-]+$/u.test(name) || /^-?[0-9]*$/u.test(name)) return p;
      const r = spawnSync("/bin/sh", ["-c", `printf %s ~${name}`], { encoding: "utf8", timeout: 5000 });
      if (r.status !== 0 || !r.stdout || r.stdout.startsWith("~")) return p;
      home = r.stdout;
    }
  }
  home = home.replace(/\/+$/u, "");
  return (home + p.slice(i)) || "/";
}

/** str.splitlines(): every line boundary Python knows, no empty line at the end / str.splitlines()（Python の改行すべて） */
function splitLines(s: string): string[] {
  const xs = s.split(/\r\n|[\n\r\x0b\x0c\x1c\x1d\x1e\x85\u2028\u2029]/u);
  if (xs.length && xs[xs.length - 1] === "") xs.pop();
  return xs;
}

/** int(v) for a usage field (v is already truthy) / usage の欄の int(v)（v は真） */
function pyIntOf(v: unknown): number {
  if (typeof v === "boolean") return 1;
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw pyError("OverflowError", "cannot convert float infinity to integer");
    return Math.trunc(v);
  }
  if (typeof v === "string") {
    try {
      return pyInt(v);
    } catch {
      throw pyError("ValueError", `invalid literal for int() with base 10: ${cut(reprStr(v), 200)}`);
    }
  }
  throw pyError("TypeError", `int() argument must be a string, a bytes-like object or a real number, not '${pyType(v)}'`);
}

/** The context size of the body (the three fields of the usage of the last assistant line in its record): [size, why it could not be
 *  read]. **The reason is returned** (review, must-fix 1): without it, a change of where or how Claude Code keeps records would make the
 *  gate silently ineffective on every body, and that could not be told from "worked, 0 cases" /
 *  体の記録の最後の assistant の usage から文脈の大きさ（3 つの欄の和）。[大きさ, 読めなかった理由]。**読めなかったときは理由を返す**
 *  （査読の必ず直す 1）。理由を判定の記録に残さないと、Claude Code が記録の置き場や形を変えたとき、門が全部の体で黙って効かなくなり
 *  「働いて 0 件」と区別できない */
function bodyContext(d: Payload): [number | null, string | null] {
  const tp = falsy(d.transcript_path) ? "" : d.transcript_path;
  const sid = falsy(d.session_id) ? "" : d.session_id;
  const aid = falsy(d.agent_id) ? "" : d.agent_id;
  if (!(!falsy(tp) && isWord(sid) && isWord(aid))) return [null, "bad_id"];
  const p = pyJoin(pyDirname(tp), sid as string, "subagents", `agent-${aid as string}.jsonl`);
  try {
    statSync(p);
  } catch {
    return [null, "no_file"];
  }
  if (statSync(p).isDirectory()) throw Object.assign(new Error("Is a directory"), { code: "EISDIR" });
  const fd = openSync(p, "r");
  try {
    const size = fstatSync(fd).size;
    const dec = new TextDecoder("utf-8", { ignoreBOM: true });
    let n = TAIL_BYTES;
    for (;;) {
      const start = Math.max(0, size - n);
      const end = Math.max(start, fstatSync(fd).size);   // f.read() reads to the end as it is now / f.read() はいまの末尾まで読む
      const buf = Buffer.alloc(end - start);
      let got = 0;
      while (got < buf.length) {
        const k = readSync(fd, buf, got, buf.length - got, start + got);
        if (!k) break;
        got += k;
      }
      for (const raw of splitLines(dec.decode(buf.subarray(0, got))).reverse()) {
        let r: unknown;
        try {
          r = JSON.parse(raw);
        } catch {
          continue;
        }
        const m = r && typeof r === "object" && !Array.isArray(r) ? (r as Payload).message : undefined;
        const u = m && typeof m === "object" && !Array.isArray(m) && (m as Payload).role === "assistant" ? (m as Payload).usage : undefined;
        if (u && typeof u === "object" && !Array.isArray(u)) {
          let sum = 0;
          for (const k of ["input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"]) {
            const v = (u as Payload)[k];
            sum += falsy(v) ? 0 : pyIntOf(v);
          }
          return [sum, null];
        }
      }
      if (n >= size) return [null, "no_usage"];
      if (n >= TAIL_MAX) return [null, "tail_short"];
      n *= 2;
    }
  } finally {
    closeSync(fd);
  }
}

/** Whether the values touch the conversation records: **the same test inside and outside the namespace** /
 *  会話の記録に触っているか。**名前空間の内外を問わず同じ判定を使う** */
function touchesTranscript(vals: string[]): string | null {
  for (const v of vals) {
    const exp = pyExpanduser(v);
    for (const t of TRANSCRIPT_SUFFIXES) {
      if (exp.includes(t) || v.includes(t)) return v;
    }
  }
  return null;
}

/** The paths and words a call points at (file_path, path, pattern, glob; and a Bash command) / 呼び出しが向けた道と語 */
function candidates(ti: unknown, tool: unknown): string[] {
  if (typeof ti !== "object" || ti === null || Array.isArray(ti)) throw pyError("AttributeError", `'${pyType(ti)}' object has no attribute 'get'`);
  const out: string[] = [];
  for (const k of ["file_path", "path", "pattern", "glob"]) {
    const v = (ti as Payload)[k];
    if (typeof v === "string") out.push(v);
  }
  if (tool === "Bash") {
    const v = (ti as Payload).command;
    if (typeof v === "string") out.push(v);
  }
  return out;
}

/** The body fields every row carries (the payload's; extra may replace them, as row.update did) / どの行にも残す体の欄 */
function body(d: Payload, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { agent_type: d.agent_type ?? null, agent_id: d.agent_id ?? null, tool: d.tool_name ?? null, ...extra };
}

/** Rule 4: stop a body past the context limit once. Returns whether it stopped. (A function of its own, so no deny follows the note
 *  rows before the next return; evals/outcome_of.py reads the source that way) /
 *  条 4: 文脈の上限を超えた体を 1 回だけ止める。止めたかを返す。（関数に分けて、note の行の後、次の return までに deny が来ない形にする。
 *  evals/outcome_of.py がそう読む） */
function contextFull(d: Payload, at: string): boolean {
  let ctx: number | null;
  let why: string | null;
  try {
    [ctx, why] = bodyContext(d);
  } catch (e) {                          // a record that cannot be read does not stop / 読めなくても止めない
    [ctx, why] = [null, cut(reprError(e), 200)];
  }
  if (ctx === null) {
    record(d, "note", "context_unread", body(d, { why }));
    return false;
  }
  if (ctx <= CONTEXT_LIMIT) return false;
  //   The mark's name is made from the checked agent_id (with ctx there, aid matched [\w-]+; checked again here; review, optional 5)
  //   印の名は確かめた agent_id から作る（ctx が在れば aid は [\w-]+ に合っている。ここでも当て直す。査読の任意 5）
  const aid = falsy(d.agent_id) ? "" : d.agent_id;
  const mark = typeof aid === "string" && isWord(aid) ? join(stateDir(), "body-context", `${aid}.done`) : null;
  let first = false;
  try {
    if (mark === null) throw pyError("OSError", "bad agent_id");
    mkdirSync(dirname(mark), { recursive: true });
    //   Checking and creating are one operation (calls side by side stop no more than one; review, must-fix 2)
    //   確かめと作成を 1 回の操作にする（並んだ呼び出しで 2 つ以上止めない。査読の必ず直す 2）
    closeSync(openSync(mark, "wx"));
    first = true;
  } catch (e) {
    //   From the second call it passes; a mark that cannot be written would stop the second call too, so it does not stop
    //   2 回目からは通す。印を書けないと 2 回目も止めてしまうので、止めない
    if ((e as { code?: unknown })?.code !== "EEXIST") record(d, "note", "context_unread", body(d, { why: cut(reprError(e), 200), tokens: ctx }));
  }
  if (!first) return false;
  record(d, "deny", "context_full", body(d, { tokens: ctx, agent_type: cut(at, 80) }));
  deny(text("body-guard.context_full", { tokens: ctx, limit: CONTEXT_LIMIT }));
  return true;
}

function main(input: Payload): void {
  //   The rows keep the event the Python gate wrote by hand; lib/gate.mts's writer takes it from the payload /
  //   判定の記録の行の event は Python の門が手で書いた値のまま。lib/gate.mts の書き手は入力から取る
  const d: Payload = { ...input, hook_event_name: "PreToolUse/body" };

  //   **Whether this is really a subagent is told by agent_id** (the type definition: "Use this field (not agent_type) to distinguish
  //   subagent calls from main-thread calls."). agent_type is also set on the main thread of `claude --agent <name>`; judging by it
  //   alone **binds main** (with the blind reader, every main call would be refused)
  //   **`agent_id` の有無で「本当に subagent か」を見る。** agent_type は `claude --agent <名前>` で始めたセッションの main thread にも付く。
  //   agent_type だけで判定すると **main を縛ってしまう**（目隠しの読み手なら、main の道具呼び出しが全部拒否される）
  if (falsy(d.agent_id)) {
    //   **The passing step is recorded too** (2026-08-23): otherwise the denominator of "0 cases" is not in the decision log. In arm B of
    //   registration 21 this gate was wired to `*` and left no row / **通した段も残す。** 残さないと「0件」の分母が判定の記録に無い。
    //   登録21 の腕Bで、この機構は `*` に配線されているのに 1 行も残していなかった
    record(d, "skip", "main_thread", body(d));
    return;   // the main thread: **not bound** / main thread。**縛らない**
  }

  const at = falsy(d.agent_type) ? "" : d.agent_type;
  const tool = falsy(d.tool_name) ? "" : d.tool_name;
  const ti = falsy(d.tool_input) ? {} : d.tool_input;

  //   Not for bodies that cannot use tools (blind, draft): told to write a letter, they could not (review, optional 4)
  //   道具を使えない体（目隠し・下書き）には当てない。便を書けと言っても書けない（査読の任意 4）
  if (bare(at) !== BLIND && bare(at) !== DRAFTER && contextFull(d, at as string)) return;

  //   **Which rules should hit bodies outside the namespace was split** (2026-08-26; pointed out by another session; measured, 42 of 42 passed, all
  //   `general-purpose`). `deny_blind` is right only inside the namespace; `deny_transcript` was a hole: no body of any type may read the
  //   conversation records. **It does not stop yet** (family I-26): bodies may be used to analyze records, and the reach of a false
  //   stop is unknown, so first count how often it happens.
  //   **名前空間の外の体に、どの規則が当たるべきかを分けた。**（2026-08-26。指摘は別のセッション。実測 42/42 が素通り、すべて `general-purpose`）
  //   `deny_blind` は名前空間の中で正しい。`deny_transcript` は穴だった（どの体でも会話の記録を読ませてはいけない）。**いまは止めない。**
  //   （族 I-26）記録の分析そのものに体を使いうる。誤爆の幅が読めないので、まず何回起きるかを数える。
  const cand = candidates(ti, tool);

  if (!(at as string).startsWith(ns())) {
    const hit = touchesTranscript(cand);
    if (hit) record(d, "pass", "transcript_unbound", body(d, { agent_type: cut(at as string, 80), target: cut(hit, 200) }));
    record(d, "skip", "not_ours", body(d, { agent_type: cut(at as string, 80) }));
    return;   // **not a body of this set: do nothing** / **この構成の体でなければ、何もしない**
  }

  // ---- 2. The blind reader and the draft reader **may use no tool at all** / 目隠しの読み手と下書きの読み手は、**道具を1つも使わせない** ----
  if (bare(at) === BLIND || bare(at) === DRAFTER) {
    record(d, "deny", "blind", body(d, { tool }));
    deny(bare(at) === BLIND ? text("body-guard.blind") : text("body-guard.drafter"));
    return;
  }

  // ---- 1. No reading of the conversation records: no body may work holding the leader's view / 会話履歴を読ませない ----
  const v = touchesTranscript(cand);
  if (v) {
    record(d, "deny", "transcript", body(d, { target: cut(v, 200) }));
    deny(text("body-guard.transcript", { target: cut(v, 200) }));
    return;
  }

  // ---- 3. **A passed call is recorded too** / **通した呼び出しも記録する** ----
  //   Bodies report three things on their own (did not read the records, the range searched, how many times observed) and none could
  //   be checked: no record of what they did. Per agent_id, the tool and its targets are kept short: **the material for checking**
  //   (nothing checks the reports against it yet; **first make the material**). Short, because whole targets would pour the materials'
  //   contents into the decision log; what is needed is **where it looked**. **Both the search words and the places**: with only one, "the range
  //   searched" cannot be checked (cand[0] alone first dropped Grep's search words).
  //   体は「会話履歴は読まなかった」「探した範囲」「観測回数」を自己申告するが、照合する材料が無かった。`agent_id` ごとに、道具と対象を短く
  //   残す。**これが照合の材料になる**（申告と突き合わせる機構はまだ無い。**まず材料を作る**）。短くするのは、丸ごと残すと資料の中身が
  //   記録に流れ込むから。要るのは**どこを見たか**。**検索語と場所の両方を残す**（最初は cand[0] だけにして、Grep の検索語を落としていた）
  const t = cand.slice(0, 3).map((x) => cut(x, 80)).join(" | ");
  record(d, "pass", "tool_ok", body(d, { tool, target: cut(t, 200) }));
}

export { main };

//   Run only as the entry (lib/gate.mts compares the real paths). A crash closes (lib/gate.mts run)
//   入口のときだけ走る（実の道で比べるのは lib/gate.mts）。落ちたら閉じる（lib/gate.mts の run）
if (isEntry(import.meta.url)) await run(HOOK, main);
