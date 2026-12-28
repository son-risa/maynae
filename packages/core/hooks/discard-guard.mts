// discard-guard — **stop git from throwing away work that is not committed.**
// discard-guard —— **未コミットの作業を、git で消すのを止める。**
//
//   Why. We stepped on the same form twice, and both times we threw the work away ourselves: 2026-08-22 `git reset --hard` (work in
//   progress and one check were lost and had to be made again), 2026-08-23 `git checkout -q docs/notes.md` (meant
//   to undo a trial change, it also undid the uncommitted edits in the same file). Both times we meant "put it back", and did not look at the
//   uncommitted work sitting in the same place. `git checkout -- <path>`, `git restore` and `git reset --hard` throw it away without asking
//   and print nothing, so downstream, "thrown away" cannot be told from "never there".
//   なぜ。同じ形で 2 回踏んだ。どちらもこちらが自分で消した: 2026-08-22 `git reset --hard`（直しかけの作業と検査 1 件が消え、作り直した）、
//   2026-08-23 `git checkout -q docs/notes.md`（試しに入れた変更を戻すつもりで、同じ file の未コミットの編集も戻した）。2 回とも
//   「元に戻す」つもりで、同じ場所に未コミットの本編が乗っていることを見ていない。`git checkout -- <path>`・`git restore`・`git reset --hard`
//   は確認を出さずに黙って消すので、下流から見て、消したことと最初から無かったことは区別が付かない。
//
//   What it looks at. Before a destructive git command, count with `git status --porcelain` whether it really throws something away:
//   something there → stop and show every name; nothing → pass (do not stop work for nothing). A command scoped to paths looks only at
//   those paths. The way out: write `allow DISCARD` in the same command; it passes, and the decision log keeps that it was written.
//   A command that runs in another folder (`cd <dir> && git …`, `git -C <dir> …`) is counted there too (2026-12-27: this gate looked only at the
//   session's folder, and in a week 492 of 506 such commands ran elsewhere). Many of those put a trial copy back on purpose, so only a pattern
//   (`*`, `?`, `[`) stops there; the rest leaves a row (`elsewhere`).
//   Limits: `git stash` is not stopped (it keeps the work, so it can be taken back). A command built by shell expansion (`$(...)`,
//   variables) cannot be read and is passed (no stopping on a guess). `rm` is not looked at: only git.
//   何を見るか。破壊的な git を出そうとしたとき、その操作が実際に何かを捨てるかを `git status --porcelain` で先に数える。捨てるものが在る
//   → 止めて、名前を全部見せる。何も無い → 通す（空振りで作業を止めない）。範囲を絞ったコマンドは、その範囲だけを見る。逃げ道: 同じコマンドに
//   `allow DISCARD` を書く。書けば通り、書いた事実は判定の記録に残る。限界: `git stash` は止めない（退避なので取り戻せる）。殻の展開（`$(...)`・
//   変数）で組み立てたコマンドは読めないので通す（推測で止めない）。`rm` は見ない（git の操作だけが対象）。
//   別の folder で走る命令（`cd <dir> && git …`・`git -C <dir> …`）は、そこでも数える（2026-12-27: この門は会話の folder しか見ておらず、1 週間の
//   506 件中 492 件がよそで走っていた）。試しの写しをわざと戻す物が多いので、そこで止めるのは型（`*`・`?`・`[`）だけ。ほかは行を残す（`elsewhere`）。
//
//   Moved from discard-guard.py to TS on 2026-10-31 . The judging did not change. Python's re on str was
//   matched: \s and str.split() are Python's whitespace (PY_WS), \w and \b use Unicode letters and digits. subprocess's text mode was
//   matched too: git's output is read as strict UTF-8 (undecodable output is "git could not be read") and "\r\n" and "\r" become "\n".
//   os.path.realpath was brought over as it is in Python: a path that does not exist (a deleted file being restored) is still resolved as
//   far as it goes, where node's realpathSync throws.
//   Differences left on purpose, none reachable from what Claude Code sends: a payload that is not an object (Python fell with a traceback
//   before its crash hook, rc 1; here it is an empty input), JSON with NaN or Infinity (shared by every gate on lib/gate.mts), the type
//   name in the crash text, and characters that are letters or digits only in a newer Unicode than the Python's. Two more, from the review:
//   the realpath walk is the one of Python 3.12 and before, and after a symlink loop it stops resolving where Python 3.13 and later goes
//   on (git itself refuses such a path as "beyond a symbolic link"); and git's stderr is not read, where Python fell to "unknown" when
//   stderr was not UTF-8 (macOS's file system does not make such names).
//   2026-10-31 に discard-guard.py から TS に移した。判定は変えていない。Python の str に対する re に合わせた: \s と
//   str.split() は Python の空白（PY_WS）、\w と \b は Unicode の字と数字。subprocess の text の読み方にも合わせた: git の出力は厳密な
//   UTF-8 で読み（読めなければ「git が読めない」）、「\r\n」と「\r」は「\n」にする。os.path.realpath は Python のまま移した: 無い道（戻そうと
//   している消した file）も、在る所まで解いて返す（node の realpathSync は例外を投げる）。わざと残した違い（どれも Claude Code が送る入力からは
//   届かない）: object でない入力（Python は落ちる仕掛けの前に traceback で落ちて rc 1、こちらは空の入力）、NaN・Infinity を含む JSON
//   （lib/gate.mts を使う門すべてに共通）、落ちたときの文の型の名、Python より新しい Unicode でだけ字・数字になる字。査読で見つかった 2 つも
//   残す: realpath の歩き方は Python 3.12 までのもので、symlink の輪の後ろを Python 3.13 以降は解き続けるが、ここはそこで止める（git 自身が
//   そうした道を「beyond a symbolic link」で拒む）。git の stderr は読まない（Python は stderr が UTF-8 でなければ unknown に倒れた。macOS の
//   file system はそうした名前を作らせない）
//
// 発見者: こちら —— 2 回とも自分で消した（2026-08-22 reset --hard ／ 2026-08-23 checkout --）
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readlinkSync, statSync, type Stats } from "node:fs";
import { deny, falsy, isEntry, PY_WS, recorder, run, text, UTF8, type Payload } from "./lib/gate.mts";

const HOOK = "discard-guard";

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
  "allow_discard",
  "elsewhere",
  "not_applicable",
  "not_bash",
  "not_destructive",
  "nothing",
  "uncommitted",
  "unknown",
  "undeclared",            // a spelling outside the declaration / 宣言に無い綴りが来たとき
  "decision_undeclared",   // every gate declares the cross-cutting branches / 横断する枝は、どの門も宣言する
  "hook_crashed",
] as const;
export const record = recorder(HOOK, DECISIONS, RULES);   // exported for the contract test / 契約試験が払い出すため

const S = `[${PY_WS}]`;
const NS = `[^${PY_WS}]`;
const NW = "(?![\\p{L}\\p{N}_])";    // Python's \b after a word character / 字の後ろの Python の \b
//   A newline also separates (branch-guard stepped on it, 2026-08-21: `^` is the start of the text, not of a line) /
//   改行も区切りに数える（branch-guard が 2026-08-21 に踏んだ形。`^` は文字列の先頭であって行頭ではない）
const SEP = `(?:^|[\\n;&|]${S}*)`;
const GIT = `git${S}+(?:-C${S}+${NS}+${S}+)?`;
//   The four forms that throw away. `git stash` is not one (it keeps the work) / 捨てる 4 形。`git stash` は入れない（退避であって破棄ではない）
const RESET_HARD = new RegExp(`${SEP}${GIT}reset${NW}[^\\n;&|]*--hard${NW}`, "u");
const CHECKOUT_P = new RegExp(`${SEP}${GIT}(?:checkout|restore)${NW}`, "u");
//   `git rm -f` deletes a changed file without asking (without -f git refuses it itself; --cached keeps the file) /
//   `git rm -f` は変更の在る file を確認なしに消す（-f が無ければ git 自身が断る。--cached は file を残す）
const RM_F = new RegExp(`${SEP}${GIT}rm${NW}(?![^\\n;&|]*--cached${NW})[^\\n;&|]*${S}(?:-[a-zA-Z]*f[a-zA-Z]*|--force)${NW}`, "u");
const CLEAN_F = new RegExp(`${SEP}${GIT}clean${NW}[^\\n;&|]*-[a-zA-Z]*f`, "u");

const ALLOW = new RegExp(`(?<![\\p{L}\\p{N}_])allow${S}+DISCARD${NW}`, "u");
const SHELL_BREAK = /[|&;<>()\n]/u;
const SPLIT_WS = new RegExp(`${S}+`, "u");
const STRIP = new RegExp(`^${S}+|${S}+$`, "gu");

const words = (s: string): string[] => s.split(SPLIT_WS).filter(Boolean);   // Python's str.split() / Python の str.split()

/** Python's type name of a JSON value, for the crash text / JSON の値の Python の型の名（落ちたときの文に） */
const pyType = (v: unknown): string => Array.isArray(v) ? "list" : typeof v === "string" ? "str" : typeof v === "boolean" ? "bool"
  : typeof v === "number" ? (Number.isInteger(v) ? "int" : "float") : v === null ? "NoneType" : "dict";
/** An error that reads as Python's in the crash text ("<name>: <message>") / 落ちたときの文で Python と同じに読める例外 */
function pyError(name: string, message: string): Error {
  const e = new TypeError(message);
  e.name = name;
  return e;
}

/** git's stdout when it ends with 0, else null; any failure is null (the same as the Python gate's git()) /
 *  git の標準出力（rc 0 のとき）。どんな失敗も null（Python の門の git() と同じ） */
export function git(cwd: unknown, ...args: string[]): string | null {
  if (typeof cwd !== "string") return null;   // Python's subprocess fails on it and the gate reads None / Python は subprocess で落ちて None
  try {
    const out = execFileSync("git", ["-C", cwd, ...args], { stdio: ["ignore", "pipe", "pipe"], timeout: 5000, maxBuffer: 1 << 30 });
    return UTF8.decode(out).replace(/\r\n?/gu, "\n");   // text=True: strict UTF-8 and universal newlines / text=True と同じ
  } catch { return null; }
}

/** The range of `git checkout -- a b` / `git restore a`. Words are read after cutting at the shell's separators (the `git push 2>&1 | tail`
 *  read as a branch on 2026-08-21 is not repeated). Making or switching a branch is not a range: null /
 *  `git checkout -- a b` / `git restore a` の範囲を読む。殻の区切りで切ってから読む（`git push 2>&1 | tail` を枝と読んだ 2026-08-21 の形を
 *  繰り返さない）。枝の切り替え（`-b` / 枝名だけ）は範囲ではないので null */
export function pathsOf(cmd: string, verb: string, cwd: unknown): string[] | null {
  for (const seg of cmd.split(SHELL_BREAK)) {
    const w = words(seg);
    for (let i = 0; i < w.length; i++) {
      if (w[i] !== verb) continue;
      if (!(i && (w[i - 1] === "git" || (i >= 3 && w[i - 3] === "git" && w[i - 2] === "-C")))) continue;
      const rest = w.slice(i + 1);
      //   Making or switching a branch is not a range: reading `newbranch` as a path stopped it wrongly when a file of the same name was
      //   dirty / 枝を作る・切り替えるものは範囲ではない（`newbranch` を経路として読み、同名の file が汚れていたら誤って止めた）
      if (rest.some((o) => ["-b", "-B", "--orphan", "--detach"].includes(o))) return null;
      if (rest.includes("--")) return rest.slice(rest.indexOf("--") + 1).filter((y) => !y.startsWith("-"));
      const bare = rest.filter((y) => !y.startsWith("-"));
      if (verb === "rm") return bare.length ? bare : null;
      if (verb === "restore") return bare.length ? bare : null;
      if (bare.length === 1 && git(cwd, "rev-parse", "--verify", "-q", bare[0]) !== null) return null;   // a branch or commit / 枝・コミット
      return bare.length ? bare : null;
    }
  }
  return null;
}

//   Python's posixpath, for os.path.realpath (strict=False) / os.path.realpath（strict=False）のための Python の posixpath
function pyJoin(a: string, b: string): string {
  if (b.startsWith("/")) return b;
  return a === "" || a.endsWith("/") ? a + b : a + "/" + b;
}
function pySplit(p: string): [string, string] {
  const i = p.lastIndexOf("/") + 1;
  let head = p.slice(0, i);
  if (head && head !== "/".repeat(head.length)) head = head.replace(/\/+$/u, "");
  return [head, p.slice(i)];
}
function pyNormpath(p: string): string {
  if (!p) return ".";
  let initial = p.startsWith("/") ? 1 : 0;
  if (initial && p.startsWith("//") && !p.startsWith("///")) initial = 2;
  const out: string[] = [];
  for (const c of p.split("/")) {
    if (c === "" || c === ".") continue;
    if (c !== ".." || (!initial && !out.length) || (out.length && out[out.length - 1] === "..")) out.push(c);
    else if (out.length) out.pop();
  }
  return ("/".repeat(initial) + out.join("/")) || ".";
}
function isLink(p: string): boolean {
  //   Python's os.lstat raises ValueError (not OSError) on a NUL, and the gate falls / NUL では Python は ValueError で落ちる
  if (p.includes("\0")) throw pyError("ValueError", "lstat: embedded null character in path");
  try { return lstatSync(p).isSymbolicLink(); } catch { return false; }
}
function joinReal(path: string, rest: string, seen: Map<string, string | null>): [string, boolean] {
  if (rest.startsWith("/")) { rest = rest.slice(1); path = "/"; }
  while (rest) {
    const k = rest.indexOf("/");
    const name = k < 0 ? rest : rest.slice(0, k);
    rest = k < 0 ? "" : rest.slice(k + 1);
    if (!name || name === ".") continue;
    if (name === "..") {
      if (path) {
        const [h, t] = pySplit(path);
        path = t === ".." ? pyJoin(pyJoin(h, ".."), "..") : h;
      } else path = "..";
      continue;
    }
    const next = pyJoin(path, name);
    if (!isLink(next)) { path = next; continue; }
    if (seen.has(next)) {
      const got = seen.get(next)!;
      if (got !== null) { path = got; continue; }
      return [pyJoin(next, rest), false];   // a loop / 輪
    }
    //   A link that cannot be read is read as not a link, as Python 3.14 does (it can only happen in a race with a delete; review, light 2)
    //   読めない link は link でないとして続ける（Python 3.14 と同じ。消すのと同時に起きる競合だけ。査読の軽 2）
    let target: string;
    try { target = readlinkSync(next, "utf8"); } catch { path = next; continue; }
    seen.set(next, null);
    let ok: boolean;
    [path, ok] = joinReal(path, target, seen);
    if (!ok) return [pyJoin(path, rest), false];
    seen.set(next, path);
  }
  return [path, true];
}
/** Python's os.path.realpath(p) with strict=False: a part that does not exist is kept as it is / 無い所はそのまま残す */
export function pyRealpath(p: string): string {
  const [path] = joinReal("", p, new Map());
  return pyNormpath(path.startsWith("/") ? path : pyJoin(process.cwd(), path));
}

const GLOB = /[*?[]/u;
const QUOTED = /^(["'])(.*)\1$/u;
const EXCLUDE = /^:(?:[!^]|\(exclude\))/u;
const MANY = 2000;
/** One part of a pattern as a regular expression: `*`, `?`, `[abc]`, `[!abc]` / 型の 1 つの部分を正規表現に */
function partOf(p: string): RegExp | null {
  let re = "";
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === "*") { if (p[i - 1] !== "*") re += ".*"; continue; }
    if (c === "?") { re += "."; continue; }
    const m = c === "[" ? /^\[([!^]?)(\]?[^\]]*)\]/u.exec(p.slice(i)) : null;
    if (m) { re += `[${m[1] ? "^" : ""}${m[2].replace(/[\\[\]^&~]/gu, "\\$&")}]`; i += m[0].length - 1; continue; }
    re += c.replace(/[\\^$.*+?()[\]{}|/]/u, "\\$&");
  }
  try { return new RegExp(`^${re}$`, "su"); } catch { return null; }
}
/** The words a shell would hand to git for one path of the command. A pattern that matches nothing where the command runs is handed over as
 *  it is (bash; zsh with no_nomatch), and then **git itself matches it, in every folder below** (2026-12-27: `git checkout -- *.log` with no
 *  .log here threw away sub/a.log, and this gate looked for a file named `*.log`). The pattern is opened folder by folder, as a shell does. A
 *  word with `**`, a backslash or too many files goes to git too, which matches the same files or more /
 *  殻が git に渡す語。ここに合う file が無い型は字のまま渡り（bash。zsh では no_nomatch のとき）、**git 自身が下の階層まで当てる**（2026-12-27:
 *  ここに .log が無い所の `git checkout -- *.log` が sub/a.log を捨て、この門は `*.log` という名の file を探していた）。型は殻と同じに、
 *  階層ごとに開く。`**`・逆斜線の在る語と、開く file が多すぎる語は git にも渡す（git は同じ物か、それより広く当てる） */
function handed(cwd: string, word: string): string[] {
  const q = QUOTED.exec(word);
  if (q) return [q[2]];   // quoted: the shell does not match it / 引用の中は殻が当てない
  if (!GLOB.test(word) || word.startsWith(":") || word.includes("\\")) return [word];
  //   zsh also reads **/ as no folder at all, git does not / zsh の **/ は 0 階層にも当たるが、git は当てない
  if (word.includes("**/")) return [word, ...handed(cwd, word.replaceAll("**/", ""))];
  let got = [""];
  for (const part of word.split(/(?<=\/)/u)) {
    const name = part.replace(/\/$/u, ""), tail = part.slice(name.length);
    if (!GLOB.test(name)) { got = got.map((g) => g + part); continue; }
    const re = partOf(name);
    if (re === null) return [word];
    got = got.flatMap((g) => {
      try {
        return readdirSync(pyJoin(cwd, g || "."), { withFileTypes: true })
          .filter((e) => re.test(e.name) && (name.startsWith(".") || !e.name.startsWith(".")) && (!tail || e.isDirectory() || e.isSymbolicLink())).map((e) => g + e.name + tail);
      } catch { return []; }
    });
    if (got.length > MANY) return [word];
  }
  if (word.split("/").some((p) => GLOB.test(p)) && !GLOB.test(word.slice(word.lastIndexOf("/") + 1))) got = got.filter((g) => existsSync(pyJoin(cwd, g)));
  return got.length ? got : [word];
}

/** Count what would be thrown away; every name, not cut. null when git cannot be read. `removes`: the paths are those of `git rm`, which
 *  leaves what git does not track /
 *  捨てられるものを数える。名前を全部返す（切らない）。git が読めなければ null。`removes` は道が `git rm` の物のとき（追跡していない file は残る） */
export function dirty(cwd: string, scope: string[] | null, removes = false): [string, string, string?][] | null {
  if (!scope?.length) return count(cwd, null);
  const plain = scope.filter((s) => !GLOB.test(s) && !EXCLUDE.test(QUOTED.exec(s)?.[2] ?? s)).map((s) => QUOTED.exec(s)?.[2] ?? s);
  //   git reads its own patterns and what they leave out; it does not touch a file that it does not track /
  //   型も、除く道も、git 自身に読ませる。追跡していない file に、git は触れない
  const some = plain.length === scope.length && !removes ? [] : tracked(cwd, scope);
  const rest = plain.length && !removes ? count(cwd, plain) : [];
  if (some === null || rest === null) return null;
  if (removes) return some.filter(([, n, st]) => !gitHas(cwd, n, st));
  return plain.length === scope.length ? [...some, ...rest] : [...some, ...rest.filter(([k]) => k === "追跡外")];
}
/** The tracked changes that the words match. git refuses all of them when one is outside the repository (a word of a comment, another path of
 *  the line: 2026-12-28, `git checkout -- a.log # see /tmp/*.log` passed), so then each is asked alone; null only when none can be read /
 *  語が当たる、追跡している file の変更。repo の外の語が 1 つ在ると git は全部を断る（注釈の語や、並んだ別の道。2026-12-28:
 *  `git checkout -- a.log # see /tmp/*.log` を通した）ので、そのときは 1 語ずつ聞く。1 つも読めないときだけ null */
function tracked(cwd: string, scope: string[]): [string, string, string][] | null {
  const ask = (words: string[]) => count(cwd, null, [KNOWN, "--", ...words.flatMap((s) => handed(cwd, s))]);
  const got = ask(scope);
  if (got !== null) return got;
  const each = eachWord(scope, ask);
  return each.length ? [...new Map(each.flat().map((x) => [x[1], x])).values()] : null;
}
/** Each word asked alone, with what the command leaves out; what git still refuses is dropped /
 *  1 語ずつ、除く道を添えて聞く。それでも git が断る語は落とす */
function eachWord<T>(words: string[], ask: (ws: string[]) => T | null): T[] {
  const not = words.filter((s) => EXCLUDE.test(QUOTED.exec(s)?.[2] ?? s));
  return words.filter((s) => !not.includes(s)).map((s) => ask([s, ...not]) ?? ask([s])).filter((x) => x !== null);
}
/** Is there nothing for `git rm -f` to lose: the file is gone already, or, in a conflict where one side deleted it, it is still the other
 *  side's committed version / `git rm -f` で失う物が無いか: file がもう無い。片方が消した衝突では、もう片方の commit 済みの中身のまま */
function gitHas(cwd: string, name: string, st: string): boolean {
  if (st === " D" || st === "D ") return true;
  if (!/^(?:DU|UD|DD)$/u.test(st)) return false;
  const top = (git(cwd, "rev-parse", "--show-toplevel") ?? "").replace(STRIP, "") || cwd;
  if (!existsSync(pyJoin(top, name))) return true;
  const now = (git(top, "hash-object", "--", name) ?? "").trim(), sides = git(top, "ls-files", "-u", "--", `:(literal)${name}`) ?? "";
  return now !== "" && sides.split("\n").some((l) => /^\d+ \S+ [23]\t/u.test(l) && l.split(" ")[1] === now);
}
function count(cwd: string, scope: string[] | null, only: string[] = []): [string, string, string][] | null {
  //   -z: names as they are. Without it a name with a space or a letter outside ASCII comes in quotes and matches nothing /
  //   -z は名をそのまま返す。無いと、空白や日本語の名が引用符つきで来て、どれとも合わない
  const out = git(cwd, "status", "--porcelain", "-z", ...only);
  if (out === null) return null;   // cannot judge / 判定できない
  let rows: [string, string, string][] = [];
  const parts = out.split("\0");
  for (let i = 0; i < parts.length; i++) {
    const st = parts[i].slice(0, 2), name = parts[i].slice(3);
    if (/[RC]/u.test(st)) i++;   // the old name of a rename follows / 改名は、次に前の名が来る
    if (!name) continue;
    let kind: string;
    if (st === "??") kind = "追跡外";
    else if (/[MADR]/u.test(st)) kind = "変更";
    else continue;
    rows.push([kind, name, st]);
  }
  if (scope && scope.length) {
    //   Put both on the same base: porcelain names are from the repository's root, the command's paths from where it runs. Compared
    //   without it, nothing matched and it fell to passing (2026-08-23: `git checkout -- registry.json` went through) /
    //   基準を揃える。porcelain の名前はリポジトリの根から、コマンドの経路はいま居る場所からの相対。揃えずに比べると当たらずに通す側へ倒れた
    //   （2026-08-23 の探りで実測。`git checkout -- registry.json` が素通り）
    const top = (git(cwd, "rev-parse", "--show-toplevel") ?? "").replace(STRIP, "") || cwd;
    const want = scope.map((s) => pyRealpath(pyJoin(cwd, s)));
    rows = rows.filter(([, n]) => {
      const full = pyRealpath(pyJoin(top, n));
      return want.some((w) => full === w || full.startsWith(w + "/"));
    });
  }
  return rows;
}

type Read = { kinds: string[]; scope: string[] | null; gone: string[] };
/** The discards in a command, and the paths they are given / 命令の中の、捨てる操作と、渡された道 */
function read(cmd: string, cwd: unknown): Read {
  const kinds: string[] = [];
  let scope: string[] | null = null, gone: string[] = [];   // gone: the paths of git rm -f / git rm -f の道
  if (RESET_HARD.test(cmd)) kinds.push("git reset --hard");
  if (CHECKOUT_P.test(cmd)) {
    const a = pathsOf(cmd, "checkout", cwd);
    const p = a && a.length ? a : pathsOf(cmd, "restore", cwd);
    if (p && p.length) { kinds.push("git checkout/restore <path>"); scope = p; }
  }
  if (RM_F.test(cmd)) {
    const p = pathsOf(cmd, "rm", cwd);
    if (p?.length) { kinds.push("git rm -f"); gone = p; }
  }
  if (CLEAN_F.test(cmd)) kinds.push("git clean -f");
  //   Beside one that takes the whole tree, the paths of another do not narrow what is counted /
  //   木の全体に効く操作が並んでいたら、もう 1 つの操作の道で範囲を狭めない
  if (kinds.includes("git reset --hard") || kinds.includes("git clean -f")) { scope = null; gone = []; }
  return { kinds, scope, gone };
}
/** The changes they would lose where they run; null when git cannot be read / それが走る場所で失われる変更。git が読めなければ null */
function lost(cwd: string, { scope, gone }: Read): [string, string, string?][] | null {
  const thrown = scope || !gone.length ? dirty(cwd, scope) : [], removed = gone.length ? dirty(cwd, gone, true) : [];
  const all = [...new Map([...thrown ?? [], ...removed ?? []].map((x) => [x[1], x])).values()];
  return all.length || (thrown && removed) ? all : null;   // what one of the two could not read does not hide the other / 片方が読めなくても、もう片方は見る
}
type Word = { v: string; glob: boolean };   // glob: a pattern the shell opens (not quoted) / 殻が開く型（引用なし）
type Call = { place: string; shell: string | null; args: Word[] };
/** The git calls of a command that do not simply run in the session's folder (`cd <dir>`, `git -C <dir>`): `shell` is where the shell stands (it
 *  opens the patterns), `place` is where git reads. Quotes, comments, here-documents and git's own options are read as a shell and git read them.
 *  A folder that the command does not tell (`$(…)`, a name set elsewhere) or that is not there yet is left out /
 *  命令のうち、会話の folder でただ走るのではない git（`cd <dir>`・`git -C <dir>`）。`shell` は殻の居る所（型を開く所）、`place` は git が読む所。
 *  引用・注釈・ヒアドキュメント・git の全体の指定は、殻と git が読むとおりに読む。命令から分からない folder（`$(…)`・よそで決めた名）と、
 *  まだ無い folder は入れない。`own`: the calls in the session's folder instead / 会話の folder で走る物の方を返す */
function elsewhere(cmd: string, cwd: string, own = false): Call[] {
  const from = pyRealpath(cwd), out: Call[] = [], back: (string | null)[] = [], pushed: (string | null)[] = [], docs: string[] = [];
  const names = new Map<string, string>([["HOME", process.env.HOME ?? "$"]]);
  let here: string | null = from, prev: string | null = null, ws: Word[] = [], w: Word | null = null, redir = "";
  const go = (base: string | null, x: string): string | null => {
    const t = x.replace(/^~(?=\/|$)/u, process.env.HOME ?? "~");
    if (!t || /[$\0]|^~/u.test(t) || (base === null && !t.startsWith("/"))) return null;
    const to = pyRealpath(pyJoin(base ?? "", t));
    try { return statSync(to).isDirectory() ? to : null; } catch { return null; }
  };
  const word = (): void => {
    if (w && redir) { if (redir === "<<") docs.push(w.v.replace(/^-/u, "")); redir = ""; } else if (w) ws.push(w);
    w = null;
  };
  const put = (v: string, glob = false): void => { w ??= { v: "", glob: false }; w.v += v; w.glob ||= glob; };
  const run = (): void => {
    word(); redir = ""; let tree: string | null = null;   // GIT_WORK_TREE in front of this one git / この git 1 つに前置きした物
    while (ws.length && /^(?:[{}!]|if|then|elif|else|do|while|until|time|timeout|\d+[smh]?|command|env|export|local|readonly|declare|typeset|\w+=.*)$/su.test(ws[0].v)) {
      const m = /^(\w+)=(.*)$/su.exec(ws.shift()!.v);
      if (m) names.set(m[1], m[2]); if (m?.[1] === "GIT_WORK_TREE") tree = go(here, m[2]);
    }
    const [cmd0, ...a] = ws, to = a.find((x) => x.v === "-" || !x.v.startsWith("-"))?.v;
    ws = [];
    if (cmd0?.v === "cd" || cmd0?.v === "pushd") {
      const old = here;
      if (cmd0.v === "pushd") pushed.push(here);
      here = to === "-" ? prev : go(here, to ?? "~");
      prev = old;
    } else if (cmd0?.v === "popd") here = pushed.pop() ?? null;
    else if (cmd0?.v === "git") {
      let at = here, i = 0;
      for (; a[i]?.v.startsWith("-"); i++) {
        if (a[i].v === "-C") at = go(at, a[++i]?.v ?? "");
        else if (a[i].v === "-c") i++;
        else if (/^--(?:git-dir|work-tree)/u.test(a[i].v)) return;
      }
      if (at !== null && !(own && tree !== null && !`${tree}/`.startsWith(`${from}/`) && !`${from}/`.startsWith(`${tree}/`)) && (at !== from || here !== from) !== own) out.push({ place: at, shell: here, args: a.slice(i) });
    }
  };
  //   `$name` as this command set it; anything else that the shell works out becomes `$`, which no folder is read from /
  //   `$name` はこの命令の中で決めた値に。殻が計算するほかの物は `$` にする（そこから folder は読まない）
  const dollar = (k: number): number => {
    if (cmd[k + 1] === "(") { put("$"); return skip(k + 1); }
    const m = /^\$(?:\{(\w+)\}|\{[^}]*\}|([A-Za-z_]\w*)|[^"'\s;&|)]?)/su.exec(cmd.slice(k, k + 200))!, n = m[1] ?? m[2];
    put(n === "PWD" ? here ?? "$" : names.get(n ?? "") ?? "$");
    return k + m[0].length - 1;
  };
  const skip = (k: number): number => { for (let n = 0; k < cmd.length; k++) if (cmd[k] === "(") n++; else if (cmd[k] === ")" && --n === 0) break; return k; };
  const tick = (k: number): number => { put("$"); const e = cmd.indexOf("`", k + 1); return e < 0 ? cmd.length : e; };
  for (let k = 0; k < cmd.length; k++) {
    const c = cmd[k];
    if (c === "\\") { if (cmd[k + 1] !== "\n") put(cmd[k + 1] ?? ""); k++; }
    else if (c === "'") { const e = cmd.indexOf("'", k + 1), to = e < 0 ? cmd.length : e; put(cmd.slice(k + 1, to)); k = to; }
    else if (c === '"') {
      put("");
      for (k++; k < cmd.length && cmd[k] !== '"'; k++) {
        if (cmd[k] === "\\" && /["\\$`]/u.test(cmd[k + 1] ?? "")) put(cmd[++k]);
        else if (cmd[k] === "$") k = dollar(k);
        else if (cmd[k] === "`") k = tick(k);
        else put(cmd[k]);
      }
    } else if (c === "$") k = dollar(k);
    else if (c === "`") k = tick(k);
    else if (c === "#" && !w) { const e = cmd.indexOf("\n", k); k = (e < 0 ? cmd.length : e) - 1; }
    else if (c === "<" || c === ">" || (c === "&" && cmd[k + 1] === ">")) {
      if (w && /^\d+$/u.test((w as Word).v)) w = null;
      word();
      redir = /^(?:<<<|[<>&|]+)/u.exec(cmd.slice(k, k + 4))![0];
      k += redir.length - 1;
    } else if (c === "(" && (w as Word | null)?.v.endsWith("=")) k = skip(k);
    else if (c === "(") { run(); back.push(here); }
    else if (c === ")") { run(); if (back.length) here = back.pop()!; }
    else if (/[\n;&|]/u.test(c)) {
      run();
      if (c === "\n") for (const end of docs.splice(0)) {   // the body of a here-document is not a command / ヒアドキュメントの本文は命令ではない
        for (let line: string | null = null; k < cmd.length && line !== end;) { const e = cmd.indexOf("\n", k + 1), to = e < 0 ? cmd.length : e; line = cmd.slice(k + 1, to).replace(/^\t+/u, ""); k = to; }
      }
    } else if (/\s/u.test(c)) word();
    else put(c, GLOB.test(c));
  }
  run();
  return out;
}
const KNOWN = "--untracked-files=no";   // only files that git tracks / 追跡している file だけ
/** The commit that a word names, or null: `-` is the branch before, `A...B` where the two part /
 *  語が指す commit。無ければ null。`-` は 1 つ前の枝、`A...B` は 2 つの分かれ目 */
function commitOf(place: string, name: string): string | null {
  const two = /^(.*)\.\.\.(.*)$/su.exec(name);
  const got = two ? git(place, "merge-base", two[1] || "HEAD", two[2] || "HEAD") : git(place, "rev-parse", "--verify", "-q", name === "-" ? "@{-1}" : name);
  return got?.trim() || null;
}
/** The files that git does not track and a checkout from `tree` writes over: in the commit, not in the index, and here with other content. An
 *  ignored file counts too, since git writes over it without a word (2026-12-28: a name with `[` in it was read as a pattern, and a pattern
 *  counted tracked files only) / 追跡していない file のうち、`tree` からの checkout が上書きする物。その commit に在り、index に無く、手元に別の中身で
 *  在る。無視される file も黙って上書きされるので数える（2026-12-28: `[` の在る名は型と読まれ、型は追跡している file だけを数えていた） */
function over(place: string, tree: string, words: string[]): [string, string, string?][] {
  const from = commitOf(place, tree);
  //   git refuses the whole checkout when a path is outside the repository, so nothing is lost then / 道が repo の外なら git は checkout ごと断り、何も失わない
  const got = from === null ? "" : git(place, "diff-index", "--cached", "--no-renames", "--no-abbrev", "--diff-filter=D", "-z", from, "--", ...words) ?? "";
  if (!got) return [];
  const top = (git(place, "rev-parse", "--show-toplevel") ?? "").replace(STRIP, "") || place;
  const seen = new Map<string, Stats | null>();
  const look = (n: string): Stats | null => {
    if (!seen.has(n)) { let st: Stats | null = null; try { st = lstatSync(pyJoin(top, n)); } catch { /* not here / 無い */ } seen.set(n, st); }
    return seen.get(n)!;
  };
  //   What stands in the way of each name: the file itself, or a file or a link where the commit has a folder /
  //   それぞれの名の場所に在る物。その file か、commit では folder の所に在る file・リンク
  const here = new Map<string, { st: Stats; sha: string }>();
  for (const [, sha, n] of got.matchAll(/:\d+ \d+ (\w+) \w+ D\0([^\0]+)\0/gu)) {
    const parts = n.split("/");
    for (let i = 1; i <= parts.length; i++) {
      const p = parts.slice(0, i).join("/"), st = look(p);
      if (st?.isDirectory()) continue;
      if (st) here.set(p, { st, sha: i === parts.length ? sha : "" });
      break;
    }
  }
  if (!here.size) return [];
  //   A tracked file can stand there too: a name that differs in case only, or a file where the commit has a folder. Only its change is lost /
  //   追跡している file が在ることもある（大文字と小文字だけが違う名、commit では folder の所の file）。失うのはその変更だけ
  const known = new Map<string, string[]>();
  for (const n of (git(top, "ls-files", "-z") ?? "").split("\0")) { const k = n.toLowerCase(); known.set(k, [...known.get(k) ?? [], n]); }
  const loose: [string, { st: Stats; sha: string }][] = [], ours: string[] = [];
  for (const [n, x] of here) {
    const t = known.get(n.toLowerCase())?.find((k) => { const st = look(k); return st?.ino === x.st.ino && st.dev === x.st.dev; });
    if (t === undefined) loose.push([n, x]); else ours.push(`:(literal)${t}`);
  }
  //   The same content is not lost. Past MANY it is not compared / 中身が同じなら失わない。MANY を越えたら比べない
  const files = loose.filter(([, x]) => x.sha && x.st.isFile()).map(([n]) => n);
  const now = files.length && files.length <= MANY ? (git(top, "hash-object", "--", ...files) ?? "").split("\n") : [];
  const same = ([n, { st, sha }]: [string, { st: Stats; sha: string }]): boolean => {
    if (!st.isSymbolicLink()) return now[files.indexOf(n)] === sha;
    const to = readlinkSync(pyJoin(top, n), { encoding: "buffer" });
    return createHash(sha.length === 64 ? "sha256" : "sha1").update(`blob ${to.length}\0`).update(to).digest("hex") === sha;
  };
  return [...loose.filter((x) => !same(x)).map(([n]): [string, string] => ["追跡外", n]), ...(ours.length ? count(top, null, [KNOWN, "--", ...ours]) ?? [] : [])];
}
type Discard = { kind: string; paths: string[]; pattern: boolean; rows: () => [string, string, string?][] };
/** What one git call elsewhere throws away, or null when it is not a discard / 別の folder の git 1 つが捨てる物。捨てる操作でなければ null */
function discardOf({ place, shell, args }: Call): Discard | null {
  const verb = args[0]?.v, cut = args.findIndex((x) => x.v === "--"), opts: string[] = [], bare: Word[] = [], left: string[] = [];
  const takes = /^(?:-[a-zA-Z]*e|--exclude)$/u;
  for (let i = 1; i < (cut < 0 ? args.length : cut); i++) {
    const v = args[i].v;
    if (!v.startsWith("-") || v === "-") { bare.push(args[i]); continue; }
    //   `-Ws o`, `-SWso`, `--sourc=o`: short options written together, a long one cut short / まとめて書いた短い指定と、縮めた長い指定
    const from = verb === "restore" ? /^-([a-rt-zA-Z]*)s(.*)$/su.exec(v) ?? /^--so(?:u|ur|urc|urce)?()(?:=(.*))?$/su.exec(v) : null;
    if (from) { if (from[1]) opts.push(`-${from[1]}`); left.push(from[2] || (args[++i]?.v ?? "")); continue; }
    opts.push(v);
    if (verb === "clean" && takes.test(v)) left.push(args[++i]?.v ?? ""); else if (v.startsWith("--exclude=")) left.push(v.slice(10));
  }
  const has = (short: string, long: string): boolean => opts.some((o) => o.split("=")[0] === long || (short !== "" && /^-[a-zA-Z]/u.test(o) && o.includes(short)));
  let given = [...(verb === "checkout" && cut >= 0 ? [] : bare), ...(cut < 0 ? [] : args.slice(cut + 1))];
  const words = (): string[] => given.flatMap((g) => g.glob && shell !== null ? handed(shell, g.v) : [g.v]);
  const all = (kind: string, rows: (ws: string[]) => [string, string, string?][]): Discard =>
    ({ kind, paths: given.map((g) => g.v), pattern: given.some((g) => GLOB.test(g.v)), rows: () => rows(words()) });
  const known = (ws: string[]): [string, string, string][] => count(place, null, [KNOWN, "--", ...ws]) ?? [];
  if (verb === "reset" && has("", "--hard")) { given = []; return all("git reset --hard", () => count(place, null, [KNOWN]) ?? []); }
  if (verb === "clean" && has("f", "--force") && !has("n", "--dry-run") && !has("X", "")) return all("git clean -f", (ws) => {
    //   Only what git does not track goes; without -d and without a path, a whole folder of such files stays /
    //   消えるのは追跡していない file だけ。-d も道も無ければ、そうした file だけの folder は残る
    const got = git(place, "ls-files", "-z", "--others", "--exclude-standard", ...(ws.length ? [] : ["--directory"]), ...left.map((e) => `--exclude=${e}`), "--", ...ws) ?? "";
    return got.split("\0").filter((n) => n && (ws.length || has("d", "") || !n.endsWith("/"))).map((n) => ["追跡外", n]);
  });
  if (verb === "rm" && given.length && has("f", "--force") && !has("n", "--dry-run") && !has("", "--cached")) return all("git rm -f", (ws) => known(ws).filter(([, n, st]) => !gitHas(place, n, st)));
  if (verb === "restore" && has("S", "--staged") && !has("W", "--worktree")) return null;   // the file itself is left / file そのものは残る
  if (verb === "checkout" && opts.some((o) => /^(?:-[a-zA-Z]*[bBd]|--orphan|--detach)/u.test(o))) return null;
  if ((verb !== "restore" && verb !== "checkout") || !given.length) return null;
  let tree = verb === "restore" ? left.at(-1) ?? (has("S", "--staged") ? "HEAD" : "") : cut >= 0 ? bare[0]?.v ?? "" : "";
  if (verb === "checkout" && cut < 0 && !GLOB.test(given[0].v) && commitOf(place, given[0].v) !== null) {
    tree = given[0].v; given = given.slice(1);
    if (!given.length) return null;   // a branch or commit / 枝・コミット
  }
  //   Without a commit the files come back from the index, so what is staged and not changed since is kept /
  //   commit を指さなければ index から戻るので、add した後に変えていない物は残る
  const wipes = tree ? () => over(place, tree, words()) : undefined;
  return all("git checkout/restore <path>", (ws) => [...new Map([...known(ws).filter(([, , st]) => tree || st[1] !== " "), ...(wipes?.() ?? [])].map((x) => [x[1], x])).values()]);
}

function main(d: Payload): void {
  if (d.hook_event_name !== "PreToolUse") { record(d, "skip", "not_applicable"); return; }
  if (d.tool_name !== "Bash") { record(d, "skip", "not_bash"); return; }
  //   Python's `(d.get("tool_input") or {}).get("command") or ""`: a value that is not an object, or a command that is not a string,
  //   fails there and closes / Python の式と同じ。object でない tool_input・文字列でない command はそこで落ちて閉じる
  const ti = falsy(d.tool_input) ? {} : d.tool_input;
  if (typeof ti !== "object" || ti === null || Array.isArray(ti)) throw pyError("AttributeError", `'${pyType(ti)}' object has no attribute 'get'`);
  const c = (ti as Payload).command;
  if (!falsy(c) && typeof c !== "string") throw pyError("TypeError", `expected string or bytes-like object, got '${pyType(c)}'`);
  const cmd = falsy(c) ? "" : (c as string);
  const cwd = falsy(d.cwd) ? process.cwd() : d.cwd;

  const { kinds, scope: scoped, gone } = read(cmd, cwd);
  let scope = scoped;
  //   What runs in another folder, first: a pattern there stops, the rest is only counted (2026-12-27) /
  //   別の folder で走る物を先に見る。そこの型は止め、ほかは数えるだけ（2026-12-27）
  const away = new Map<string, Discard & { place: string }>();
  if (!ALLOW.test(cmd) && typeof cwd === "string") for (const c of elsewhere(cmd, cwd)) {
    const r = discardOf(c);
    if (r) away.set(JSON.stringify(c), { ...r, place: c.place });
  }
  for (const { place, kind, paths, pattern, rows: find } of [...[...away.values()].filter((x) => x.pattern), ...[...away.values()].filter((x) => !x.pattern).slice(0, 4)]) {   // a few git calls at most / git を呼ぶのは数回まで
    const rows = find();
    if (!rows.length) continue;
    record(d, pattern ? "deny" : "note", pattern ? "uncommitted" : "elsewhere", { kinds: [kind], scope: paths, count: rows.length, files: rows.map(([, n]) => n), place });
    if (!pattern) continue;
    const listing = rows.map(([k, n]) => `  ${k}  ${n}  (${place})`).join("\n");
    deny(text("discard-guard.uncommitted", { count: rows.length, kinds: kind, listing })); return;
  }
  //   Each checkout, restore and rm that runs in the session's folder, read one by one: the words above stop at the first one, and a branch switch
  //   in front hid the discard behind it (2026-12-28) /
  //   会話の folder で走る checkout・restore・rm を 1 つずつ読む。上の読みは最初の 1 つまでで、前に枝の切り替えが在ると後ろの破棄が隠れた（2026-12-28）
  const own = typeof cwd !== "string" ? [] : elsewhere(cmd, cwd, true).filter((c) => /^(?:checkout|restore|rm)$/u.test(c.args[0]?.v ?? "")).flatMap((c) => discardOf(c) ?? []);
  if (!kinds.length && !own.length) {
    //   Passing is recorded too (2026-08-23): Bash ran 39 times in a trial run and this gate left no row /
    //   通した段も残す（2026-08-23）。ある試しの走行で Bash が 39 回走ったのに、この門は 1 行も残していなかった
    record(d, "skip", "not_destructive");
    return;
  }
  if (ALLOW.test(cmd)) { record(d, "pass", "allow_discard", { kinds, scope }); return; }

  //   A cwd that is not a string: git cannot be read, so it passes as unknown (Python's subprocess failed the same way) /
  //   文字列でない cwd は git が読めないので unknown で通す（Python の subprocess も同じく落ちて None）
  let rows = typeof cwd !== "string" ? null : kinds.length ? lost(cwd, { kinds, scope, gone }) : [];
  if (gone.length) scope = [...(scope ?? []), ...gone];
  for (const { kind, paths, rows: find } of own) {
    const more = find().filter(([, n]) => !rows?.some(([, m]) => m === n));
    if (!more.length) continue;
    rows = [...rows ?? [], ...more];
    if (!kinds.includes(kind)) kinds.push(kind);
    if (!/reset|clean/u.test(kinds.join())) scope = [...new Set([...scope ?? [], ...paths])];
  }
  if (rows === null) { record(d, "pass", "unknown", { kinds }); return; }   // cannot judge: pass / 判定できない → 通す
  if (!rows.length) { record(d, "pass", "nothing", { kinds, scope }); return; }

  record(d, "deny", "uncommitted", { kinds, scope, count: rows.length, files: rows.map(([, n]) => n) });
  const listing = rows.map(([k, n]) => `  ${k}  ${n}`).join("\n");
  deny(text("discard-guard.uncommitted", { count: rows.length, kinds: kinds.join(" / "), listing }));
}
export { main };

//   Run only as the entry (lib/gate.mts compares the real paths). A crash closes (lib/gate.mts run)
//   入口のときだけ走る（実の道で比べるのは lib/gate.mts）。落ちたら閉じる（lib/gate.mts の run）
if (isEntry(import.meta.url)) await run(HOOK, main);
