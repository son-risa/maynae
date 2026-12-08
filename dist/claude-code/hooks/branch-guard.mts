// branch-guard — **stop pushing on top of a branch that is already merged, before the push.**
// branch-guard —— **マージ済みの枝に積んで押すのを、押す前に止める。**
//
//   Why. We stepped on the same form 3 times (2026-08-18 to 21): once the next PR was built on a merged branch (a section never reached
//   main and was picked up again in a later PR); once commits were added after the merge (50 checks never reached main: 422 instead of
//   472, noticed only later by counting the checks); once the same (a false-positive fix was left behind and picked up again). All 3 times
//   nothing happened at the push: GitHub takes it and `git push` succeeds. Only the reading "it is in main" breaks, and downstream it
//   cannot be told from normal ("fails but passes"). After the first time we took the rule "always `--base main`" but not "do not build
//   on a merged branch", and the rule was not kept.
//   What it looks at: whether the remote tip of the branch being pushed is already contained in `origin/main`. Contained → the branch is
//   merged and what was added is left behind; not contained → a live branch, push it. After the push it cannot be judged (the added commit
//   makes it "not contained"), so only the entry point, just before the push, can stop it.
//   Limits: it reads the remote-tracking refs, so a stale one misjudges (no fetch) → when it cannot judge it passes (a false positive must
//   not stop the work). It does not work for squash merges (the branch tip is not an ancestor of main).
//   なぜ。同じ形で 3 回踏んだ（2026-08-18〜21）: マージ済みの枝を土台にして次の PR を作った（ある節が main に届かず、後の PR で
//   拾い直した）／ マージ後にコミットを積んだ（50 件の検査が main に入らなかった。422 件のまま、472 件のはず。後で検査の数を数えて
//   気づいた）／ 同じ形がもう 1 回（偽陽性の直しが取り残され、後で拾い直した）。3 回とも、押した時点では
//   何も起きない。GitHub は受け取るし、`git push` は成功する。壊れるのは「main に入ったつもり」という読みだけで、それは下流から見て
//   正常と区別が付かない（「落ちても通る」）。1 回目のときは「常に `--base main`」という規律を採ったが、「マージ済みの枝に積まない」は
//   採らなかった。規律は守られなかった。
//   何を見るか: 押そうとしている枝の遠隔の先端が、すでに `origin/main` に含まれているか。含まれている → マージ済み。積んだ分は取り残しになる
//   ／ 含まれていない → まだ生きている枝。押してよい。押したあとでは判定できない（積んだ時点で「含まれていない」に変わる）ので、入場点
//   （押す直前）でしか止められない。
//   限界: 遠隔追跡の参照を見るので、古いと判定を誤る（fetch していないとき）→ 判定できないときは通す（偽陽性で作業を止めない）。
//   squash マージには効かない（枝の先端が main の祖先にならないため）。
//
//   Moved from branch-guard.py to TS on 2026-11-01 (the eighteenth gate of the move). The behavior did not change. Python was matched: \s,
//   \S and str.split() use Python's whitespace (PY_WS), \w and \b use Unicode letters and digits, str.strip(), os.path.expanduser
//   (HOME first, `~user` through the account database), os.path.join, os.path.normpath (two leading slashes kept), os.path.isdir and
//   isfile (following links), git's output decoded as strict UTF-8 with universal newlines (a failure reads as None), the commit and push
//   places found in the heredoc-masked copy mapped back to the command by code point (the masked copy has one space per code point),
//   and the crash text for a tool_input that is not an object, a command that is not a string, and a session cwd that is not a string.
//   Differences left on purpose, none reachable from what Claude Code sends: an input that is not a JSON object (Python crashed before
//   its excepthook was set; shared by every gate on lib/gate.mts), stdout written as compact JSON (the same value), the crash wording
//   for other errors, `~user` names with characters other than letters, digits, `.`, `_` and `-` (not looked up), and characters that
//   are letters or digits only in a newer Unicode than the Python's, and git's stderr (Python also decoded it strictly, so a run that
//   succeeded but wrote non-UTF-8 to stderr read as None; here only stdout is read).
//   2026-11-01 に branch-guard.py から TS に移した（門の移し替えの 18 本目）。ふるまいは変えていない。Python に合わせた: \s・\S・str.split()
//   は Python の空白（PY_WS）、\w と \b は Unicode の字と数字、str.strip()、os.path.expanduser（HOME が先、`~名前` は利用者の判定の記録を引く）、
//   os.path.join、os.path.normpath（頭の 2 つの / は残す）、os.path.isdir・isfile（リンクをたどる）、git の出力は厳しい UTF-8 と universal
//   newlines で読む（読めなければ None）、ヒアドキュメントを伏せた写しで見つけた commit・push の位置は符号位置で命令に戻す（伏せた写しは
//   符号位置 1 つにつき空白 1 つ）、object でない tool_input・文字列でない command・文字列でないセッションの cwd で落ちたときの文。
//   わざと残した違い（どれも Claude Code が送る入力からは届かない）: JSON の object でない入力（Python は excepthook を据える前に落ちた。
//   lib/gate.mts を使う門すべてに共通）、標準出力は詰めた JSON（値は同じ）、ほかの落ち方の文、字・数字・`.`・`_`・`-` 以外を含む
//   `~名前`（引かない）、Python より新しい Unicode でだけ字・数字になる字、git の標準エラー（Python はこれも厳しく読み、成功しても
//   UTF-8 でない字を出せば None と読んだ。ここは標準出力だけを読む）。
//
// Found 2026-08-21 by counting the decision log's rows ({"branch": "|"}) /
// 見つけた所: 判定の記録の行を数えて見つけた（2026-08-21、{"branch": "|"}）
import { spawnSync } from "node:child_process";
import { statSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { deny, falsy, heredocHead, HEREDOC, isEntry, maskHeredoc, PIPED_SH, PY_WS, recorder, run, text, UTF8, type Payload } from "./lib/gate.mts";

const HOOK = "branch-guard";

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
  "commit_elsewhere",
  "commit_ok",
  "commit_on_trunk",
  "merged_branch",
  "new",
  "not_applicable",
  "not_bash",
  "not_push",
  "ok",
  "undeclared",            // a spelling outside the declaration / 宣言に無い綴りが来たとき
  "decision_undeclared",   // every gate declares the cross-cutting branches / 横断する枝は、どの門も宣言する
  "hook_crashed",
] as const;
export const record = recorder(HOOK, DECISIONS, RULES);   // exported for the contract test / 契約試験が払い出すため

const S = `[${PY_WS}]`;
const NS = `[^${PY_WS}]`;
const W = "[\\p{L}\\p{N}_]";
const NW = `(?!${W})`;    // Python's \b after a word character / 字の後ろの Python の \b
const SPLIT_WS = new RegExp(`${S}+`, "u");
const STRIP = new RegExp(`^${S}+|${S}+$`, "gu");
const words = (s: string): string[] => s.split(SPLIT_WS).filter(Boolean);   // Python's str.split() / Python の str.split()
const strip = (s: string): string => s.replace(STRIP, "");

//   `git commit` and `git -C X commit`. A newline also separates: `^` is the start of the text, not of a line (no re.MULTILINE). A
//   `git push` written on the line after a heredoc's `EOF` was not found and passed (2026-08-21, found by counting the decision log: the 3 commits of
//   one PR were all pushed that way) /
//   `git commit` と `git -C X commit`。改行も区切りに数える。`^` は文字列の先頭であって行頭ではない（re.MULTILINE が無い）。ヒアドキュメントの
//   `EOF` の次の行に `git push` を書くと、当たらずに素通りしていた（2026-08-21、判定の記録の行を数えて見つけた。ある PR の 3 コミットは、すべてこの経路で押された）
const COMMIT = new RegExp(`(^|[\\n;&|]${S}*)git${S}+(-C${S}+${NS}+${S}+)?commit${NW}`, "gu");
const ALLOW_MAIN = new RegExp(`(?<!${W})allow${S}+MAIN${NW}`, "u");
const PUSH = new RegExp(`(^|[\\n;&|]${S}*)git${S}+(-C${S}+${NS}+${S}+)?push${NW}`, "gu");
//   The remote and branch are not read by counting words with a regex: "the 2 words after `push`" read `git push 2>&1 | tail` as
//   remote=`2>&1` / branch=`|`, and with no `origin/|` it passed as "a branch not pushed yet" (2026-08-21, found by counting the
//   decision log's `{"branch": "|"}` rows) → cut at the shell's separators first, then read the words /
//   遠隔と枝は、正規表現で語を数えない。「`push` の後の 2 語」を取ると `git push 2>&1 | tail` を remote=`2>&1` / branch=`|` と読み、
//   `origin/|` が無いので「まだ押していない枝」として素通りしていた（2026-08-21、判定の記録の `{"branch": "|"}` の行を数えて見つけた）→ 殻の区切りで切ってから語を読む
const SHELL_BREAK = /[|&;<>()\n]/u;
//   The head of `env [-i] [X=1] bash <<EOF` is env; look at the shell behind it (2026-10-18, review M1). Options that take a value
//   (`-u X`, `-C dir`, `-S str`) are skipped too (review N3) /
//   `env [-i] [X=1] bash <<EOF` の頭は env。その後ろの殻を見る（2026-10-18、査読 M1）。値を取る選択肢（`-u X`・`-C dir`・`-S str`）も飛ばす（査読 N3）
const ENV_SHELL = new RegExp(`(?<!${W})env${S}+(?:-[uCS]${S}+${NS}+${S}+|-${NS}+${S}+|[A-Za-z_]${W}*=${NS}*${S}+)*(?:${NS}*/)?(?:ba|z|k|da|fi)?sh${NW}`, "u");
const SHELLS = new Set(["bash", "sh", "dash", "zsh", "ksh", "fish"]);   // _base.SHELLS
//   MAYNAE_CONFIG_NAMES: more file names that declare "this repo is mine", comma-separated, read on each call (e.g. a renamed product's old name). A name
//   with a slash or ".." is dropped: it is a name at the top of the repo, not a path /
//   MAYNAE_CONFIG_NAMES: 「自分の repo」と宣言する file の名前を足す（カンマ区切り。呼ぶたびに読む。改名前の古い名前など）。「/」や「..」を含む名前は捨てる（repo の根の名前で、道ではない）
const configNames = (): string[] => ["maynae.json", ...(process.env.MAYNAE_CONFIG_NAMES ?? "").split(",").map((s) => s.trim())
  .filter((s) => s && !s.includes("/") && !s.includes(".."))];   // _base.CONFIG_NAMES (read on each call)

/** Python's type name of a JSON value, for the crash text / JSON の値の Python の型の名（落ちたときの文に） */
const pyType = (v: unknown): string => Array.isArray(v) ? "list" : typeof v === "string" ? "str" : typeof v === "boolean" ? "bool"
  : typeof v === "number" ? (Number.isInteger(v) ? "int" : "float") : v === null ? "NoneType" : "dict";
/** An error that reads as Python's in the crash text ("<name>: <message>") / 落ちたときの文で Python と同じに読める例外 */
function pyError(name: string, message: string): Error {
  const e = new TypeError(message);
  e.name = name;
  return e;
}

const isDir = (p: string): boolean => { try { return statSync(p).isDirectory(); } catch { return false; } };
const isFile = (p: string): boolean => { try { return statSync(p).isFile(); } catch { return false; } };

/** os.path.join(a, b) for one b. A value that is not a string fails as in Python (os.fspath) / 1 つの b の os.path.join */
function pyJoin(a: unknown, b: string): string {
  if (typeof a !== "string") throw pyError("TypeError", `expected str, bytes or os.PathLike object, not ${pyType(a)}`);
  if (b.startsWith("/")) return b;
  return !a || a.endsWith("/") ? a + b : a + "/" + b;
}

/** os.path.normpath (posixpath): two leading slashes are kept, three or more become one / os.path.normpath（頭の // は残す） */
function pyNormpath(p: string): string {
  if (p === "") return ".";
  let initial = p.startsWith("/") ? 1 : 0;
  if (initial && p.startsWith("//") && !p.startsWith("///")) initial = 2;
  const out: string[] = [];
  for (const c of p.split("/")) {
    if (c === "" || c === ".") continue;
    if (c !== ".." || (!initial && !out.length) || (out.length && out[out.length - 1] === "..")) out.push(c);
    else if (out.length) out.pop();
  }
  const s = "/".repeat(initial) + out.join("/");
  return s || ".";
}

/** os.path.expanduser: `~` and `~/…` take HOME (or the account's home), `~name` looks the name up; not found → unchanged /
 *  os.path.expanduser: `~`・`~/…` は HOME（無ければ利用者の家）、`~名前` は名前を引く。見つからなければそのまま */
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
      //   Only plain names are looked up, through the shell's own `~name` (it reads the account database as pwd.getpwnam does) /
      //   引くのは素直な名前だけ。殻の `~名前` を使う（pwd.getpwnam と同じく利用者の判定の記録を読む）
      //   `~-`, `~0`, `~-1` and the like are the shell's directory stack, not names (getpwnam does not know them) / `~-`・`~0`・`~-1`
      //   などは殻の dir stack の書き方で名前ではない（getpwnam は知らない）
      if (!/^[A-Za-z0-9._-]+$/u.test(name) || /^-?[0-9]*$/u.test(name)) return p;
      const r = spawnSync("/bin/sh", ["-c", `printf %s ~${name}`], { encoding: "utf8", timeout: 5000 });
      if (r.status !== 0 || !r.stdout || r.stdout.startsWith("~")) return p;
      home = r.stdout;
    }
  }
  home = home.replace(/\/+$/u, "");
  return (home + p.slice(i)) || "/";
}

/** The place in cmd of the place `at` in the masked copy: the masked copy has one space per code point, so a pair of surrogates in a
 *  masked body moves later places by one (Python counted code points in both) /
 *  伏せた写しの位置 `at` に当たる、命令の中の位置。伏せた写しは符号位置 1 つにつき空白 1 つなので、伏せた本体の対の代用符号の分だけ後ろがずれる
 *  （Python はどちらも符号位置で数えた） */
function toCmd(masked: string, cmd: string, at: number): number {
  if (masked.length === cmd.length) return at;
  const n = Array.from(masked.slice(0, at)).length;
  let i = 0;
  for (let k = 0; k < n && i < cmd.length; k++) i += cmd.codePointAt(i)! > 0xffff ? 2 : 1;
  return i;
}

/** (the new path, the old path) when one step of the shell is cd, pushd or popd, else null. The new path is null when it cannot be read /
 *  殻の 1 段が cd・pushd・popd なら (新しい道, 前の道)。ほかの段なら null。新しい道が読めなければ道は null */
function cdTarget(seg: string, cur: unknown, old: unknown): [unknown, unknown] | null {
  const w = words(seg);
  if (!w.length || !["cd", "pushd", "popd"].includes(w[0])) return null;
  if (w[0] === "popd") return [null, cur];
  let arg = w.length > 1 ? w[1] : "~";
  if (arg === "-") return [old, cur];
  arg = pyExpanduser(arg.replace(/^['"]+|['"]+$/gu, ""));
  //   An absolute path is read even when the old one cannot be (2026-10-18, review G1: `cd "$D"; cd M && git commit` passed) /
  //   絶対の道は、前の道が読めなくても読む（2026-10-18、査読 G1: `cd "$D"; cd M && git commit` を通していた）
  if ([..."$`*?"].some((ch) => arg.includes(ch)) || (cur === null && !arg.startsWith("/"))) return [null, cur];
  const p = pyNormpath(pyJoin(falsy(cur) ? "/" : cur, arg));
  return [isDir(p) ? p : null, cur];
}

/** Keep only the heredoc bodies the shell reads (the head is bash, sh, zsh …, or `| bash`) and blank the others, keeping the length.
 *  cd is followed only in the shell's text (review K2, L1): the default mask did not read cd in a bash body, and strict read the bodies of
 *  python, node and commit as shell text and took a `'` in a body for the start of a quote, skipping the cd behind it. The search for
 *  commit and push stays strict (whether a body runs is not known to the gate, so it leans to stopping) /
 *  殻が読む heredoc の本文（頭が bash・sh・zsh など、または `| bash`）だけを残し、ほかの本文は伏せる。長さは変えない。cd をたどるのは殻の文だけ
 *  （査読 K2・L1）: 既定の伏せ方では bash の本文の cd を読まず、strict では python・node・commit の文の本文を殻の文として読み、本文の `'` を
 *  引用の始まりと取って後ろの cd を飛ばした。commit・push を探す側は strict のまま（本文が走るかは門に分からないので、止める側に倒す） */
function shellBodiesOnly(cmd: string): string {
  let out = cmd;
  for (const h of cmd.matchAll(HEREDOC)) {
    const head = heredocHead(cmd, h.index!);
    if (SHELLS.has(head) || PIPED_SH.test(h[2]) || (head === "env" && ENV_SHELL.test(cmd.slice(0, h.index!).split(/[\n;|&]/u).pop()!))) continue;
    const [a, b] = h.indices![3]!;
    out = out.slice(0, a) + " ".repeat(b - a) + out.slice(b);
  }
  return out;
}

/** The path the shell is in at place `at` of `cmd`, or null when it cannot be read. Heredoc bodies are blanked first. The shell's moves
 *  are followed from the front (review F1, F2): entering a bracket (`(`, `$(`) stacks the path and closing it restores
 *  it (a cd inside does not reach outside); `cd -` goes to the path before; a path that cannot be read (a variable, a path not there,
 *  `popd`) gives null and the caller judges with the session's cwd (as before the fix; not leaning to passing) /
 *  `cmd` の `at` 字目で、殻が居る道。読めなければ null。heredoc の本文は伏せてから読む。殻の動きを前からたどる（査読 F1・F2）:
 *  括弧（`(`・`$(`）に入るとき今の道を積み、閉じたら戻す（括弧の中の cd は外に効かない）。`cd -` は 1 つ前の道へ。読めない道（変数・在らない道・
 *  `popd`）に出会ったら null を返し、呼び手はセッションの cwd で判じる（直す前と同じ。通す側に倒さない） */
function dirAt(cmd: string, at: number, cwd: unknown): unknown {
  const s = shellBodiesOnly(cmd).slice(0, at);
  let cur: unknown = cwd, old: unknown = null, start = 0, q: string | null = null, esc = false, lit = -1;
  const stack: [unknown, unknown][] = [];
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    //   The character after `\` is the character itself (outside quotes and inside "…", not inside '…') (review G2: the `\'` of
    //   `echo it\'s` was read as the start of a quote and the rest was skipped) /
    //   `\` の次の 1 字は字そのもの（引用の外と "…" の中。'…' の中では効かない）（査読 G2: `echo it\'s` の `\'` を引用の始まりと読み、残りを全部飛ばしていた）
    if (esc) {
      esc = false;
      lit = i;   // the place made a character by `\` (the `$` of `\$` does not start `$'…'`, review K1) / `\` で字にした位置（査読 K1）
      continue;
    }
    if (ch === "\\" && q !== "'") {
      esc = true;
      continue;
    }
    if (q) {
      if (ch === q[q.length - 1]) q = null;
      continue;
    }
    if (ch === "'" || ch === "\"") {
      //   `\` works inside `$'…'` (review H2: the `\'` of `echo $'it\'s'` closed the quote and the rest was skipped) /
      //   `$'…'` の中では `\` が効く（査読 H2: `echo $'it\'s'` の `\'` で引用を閉じたと読み、残りを飛ばしていた）
      q = ch === "'" && i && s[i - 1] === "$" && lit !== i - 1 ? "$'" : ch;
      continue;
    }
    if (!"();&|\n".includes(ch)) continue;
    const t = cdTarget(s.slice(start, i), cur, old);
    if (t) [cur, old] = t;
    if (ch === "(") stack.push([cur, old]);
    else if (ch === ")" && stack.length) [cur, old] = stack.pop()!;
    start = i + 1;
  }
  return cur;
}

/** The repo path that `m` (a COMMIT or PUSH match in the masked copy) goes to; the session's cwd when it cannot be read (as before the
 *  fix). `d["cwd"]` is the session's cwd, not the repo the command goes to (2026-10-18: a commit in another repo was stopped because
 *  this session's repo was on main; push-guard read `cd X &&`) /
 *  `m`（伏せた写しの COMMIT か PUSH の当たり）が向かう repo の道。読めなければセッションの cwd（直す前と同じ）。`d["cwd"]` はセッションの cwd で、
 *  命令が向かう repo ではない（2026-10-18: 別の repo で commit したのに、このセッションの repo が main だったので止めた。push-guard は `cd X &&` を読んでいた） */
function targetCwd(d: Payload, cmd: string, masked: string, m: RegExpMatchArray): unknown {
  const cwd = falsy(d.cwd) ? process.cwd() : d.cwd;
  const here = dirAt(cmd, toCmd(masked, cmd, m.index! + m[1].length), cwd);
  if (m[2] !== undefined) {
    const c = pyExpanduser(words(m[2])[1].replace(/^['"]+|['"]+$/gu, ""));
    //   An absolute `-C` path is read even when the old one cannot be (review G1) / `-C` の絶対の道は、前の道が読めなくても読む（査読 G1）
    if (c.startsWith("/") || here !== null) {
      const p = pyJoin(falsy(here) ? "/" : here, c);
      return isDir(p) ? p : cwd;
    }
  }
  return here === null ? cwd : here;
}

/** `git push <remote> <branch>`, read after cutting at the shell's separators. [null, null] when not named; not filled in by guessing /
 *  `git push <遠隔> <枝>` を、殻の区切りで切ってから読む。名指していなければ [null, null]。推測で埋めない */
function explicitTarget(cmd: string): [string | null, string | null] {
  for (const seg of cmd.split(SHELL_BREAK)) {
    const w = words(seg);
    for (let i = 0; i < w.length; i++) {
      if (w[i] !== "push") continue;
      if (!(i && (w[i - 1] === "git" || (i >= 3 && w[i - 3] === "git" && w[i - 2] === "-C")))) continue;
      const rest = w.slice(i + 1).filter((y) => !y.startsWith("-"));
      return rest.length >= 2 ? [rest[0], rest[1]] : [null, null];
    }
  }
  return [null, null];
}

/** git's stripped stdout when it ends with 0, else null; any failure is null (the same as the Python gate's git()) /
 *  git の標準出力を strip したもの（rc 0 のとき）。どんな失敗も null（Python の門の git() と同じ） */
function git(cwd: unknown, ...args: string[]): string | null {
  if (typeof cwd !== "string") return null;   // Python's subprocess fails on it and the gate reads None / Python は subprocess で落ちて None
  try {
    const r = spawnSync("git", ["-C", cwd, ...args], { stdio: ["ignore", "pipe", "pipe"], timeout: 5000, maxBuffer: 1 << 30 });
    if (r.error || r.status !== 0) return null;
    return strip(UTF8.decode(r.stdout).replace(/\r\n?/gu, "\n"));   // text=True: strict UTF-8 and universal newlines / text=True と同じ
  } catch { return null; }
}

/** Judge one push. A merged branch is stopped and true is returned (the gate ends); a pass is recorded and false is returned /
 *  1 つの push を判じる。マージ済みの枝なら止めて true（門は終わる）。通すなら判定の記録に残して false */
function judgePush(d: Payload, cmd: string, masked: string, pm: RegExpMatchArray): boolean {
  const cwd = targetCwd(d, cmd, masked, pm);
  let branch = git(cwd, "rev-parse", "--abbrev-ref", "HEAD");
  const [, named] = explicitTarget(cmd.slice(toCmd(masked, cmd, pm.index!)));
  if (named) branch = named.split(":")[0] || branch;
  if (!branch || branch === "HEAD" || branch === "main" || branch === "master") {
    record(d, "pass", "ok", { branch, why: "本流か不明" });
    return false;
  }
  const remote = `origin/${branch}`;
  if (git(cwd, "rev-parse", "--verify", "-q", remote) === null) {
    record(d, "pass", "new", { branch });   // not pushed yet: it cannot be judged, so it passes / まだ押していない枝。判定できないので通す
    return false;
  }
  const merged = spawnSync("git", ["-C", cwd as string, "merge-base", "--is-ancestor", remote, "origin/main"], { stdio: "ignore" }).status === 0;
  if (!merged) {
    record(d, "pass", "ok", { branch });
    return false;
  }
  const ahead = git(cwd, "rev-list", "--count", `${remote}..HEAD`) || "?";
  record(d, "deny", "merged_branch", { branch, ahead });
  deny(text("branch-guard.merged_branch", { branch, ahead, remote }));
  return true;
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
  //   commit and push are searched for with the heredoc bodies masked (2026-10-18: a `&& git commit` written in a body was read as a
  //   command and stopped). Masked strict (review H1): the default mask blanked every body but `| bash` and stopped seeing commit and
  //   push that run in the bodies of `bash <<EOF` and `python3 - <<PY`; strict blanks only bodies that are just written out (cat …).
  //   Whether a body runs is not known to the gate, so it leans to stopping /
  //   commit・push は heredoc の本文を伏せてから探す（2026-10-18: 本文に書いた `&& git commit` を命令と読んで止めた）。strict で伏せる（査読 H1）:
  //   既定の伏せ方は `| bash` 以外の本文を全部伏せ、`bash <<EOF`・`python3 - <<PY` の本文で走る commit・push を見なくなった。strict は書き出す
  //   だけの本文（cat など）だけを伏せる。本文が走るかは門に分からないので止める側に倒す
  const mcmd = maskHeredoc(cmd, true);

  //   ---- Do not commit on the trunk (2026-08-24). On one day work was done on main twice and noticed just before the PR, cutting a
  //   branch again; unnoticed, it would have gone into main directly. `git commit` never asks which branch it is on → stop relying on
  //   remembering. Only repos that carry this tool are bound (the same line as push-guard). Each commit is judged (2026-10-18, a review
  //   finding): where cd goes can differ per commit; any one on the trunk stops it /
  //   ---- 本流の上で commit させない（2026-08-24）。
  //   ある 1 日で 2 回 main の上で作業し、PR を出す直前に気づいて枝を切り直した。気づかなければ main に直接
  //   入っていた。`git commit` は「いまどの枝に居るか」を一度も聞かない → 思い出す設計をやめる。この門を持つリポジトリだけを縛る（push-guard と
  //   同じ線）。commit ごとに判じる（2026-10-18、査読の指摘）: cd で向かう先は commit ごとに違いうる。どれかが本流なら止める
  if (!ALLOW_MAIN.test(cmd)) {
    for (const cm of mcmd.matchAll(COMMIT)) {
      const cwd = targetCwd(d, cmd, mcmd, cm);
      const top = git(cwd, "rev-parse", "--show-toplevel") || "";
      const mine = !!top && configNames().some((n) => isFile(pyJoin(top, n)));
      const br = git(cwd, "rev-parse", "--abbrev-ref", "HEAD") || "";
      //   The deny branch comes first, so no deny follows the skip row before the next return (a reader of the decision log relies on it)
      //   / 止める枝を先に置く。skip の行の後、次の return までに deny が来ない形にする（判定の記録を読む側がそう読む）
      if (mine && (br === "main" || br === "master")) {
        record(d, "deny", "commit_on_trunk", { branch: br });
        deny(text("branch-guard.commit_on_trunk", { branch: br }));
        return;
      } else if (!mine) {
        record(d, "skip", "commit_elsewhere", { branch: br });
      } else {
        record(d, "pass", "commit_ok", { branch: br });
      }
    }
  }

  if (![...mcmd.matchAll(PUSH)].length) {
    //   Passing is recorded too (2026-08-23): otherwise the denominator of "0 cases" is not in the decision log. In one trial run
    //   Bash ran 39 times and this gate left no row / 通した段も残す（2026-08-23）。そうしないと「0 件」の分母が判定の記録に無い。ある試しの走行で、
    //   Bash が 39 回走ったのに、この門は 1 行も残していなかった
    record(d, "skip", "not_push");
    return;
  }
  //   Each push is judged (2026-10-18, the same form as review F3): the repo and branch pushed can differ per push /
  //   push ごとに判じる（2026-10-18、査読 F3 と同じ形）: 押す repo と枝は push ごとに違いうる
  for (const pm of mcmd.matchAll(PUSH)) {
    if (judgePush(d, cmd, mcmd, pm)) return;
  }
}
export { explicitTarget, main };

//   Run only as the entry (lib/gate.mts compares the real paths). A crash closes (lib/gate.mts run)
//   入口のときだけ走る（実の道で比べるのは lib/gate.mts）。落ちたら閉じる（lib/gate.mts の run）
if (isEntry(import.meta.url)) await run(HOOK, main);
