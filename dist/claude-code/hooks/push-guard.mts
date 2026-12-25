// push-guard — **do not push to a branch already merged; do not push before the local CI; do not end a turn holding commits.**
// push-guard —— **マージ済みの枝へ押さない。手元の CI の前に押さない。押していない commit を持ったままターンを終えない。**
//
//   Why it is needed: on 2026-08-22 two fixes found by review were pushed to branches already merged (one 10 minutes after the
//   merge), and their contents never reached main. Of 100 merged PRs, 10 had pushes after the merge and 3 of those lost contents.
//   Judged by the branch name in main's merge subjects (`Merge pull request #N from <owner>/<branch>`), not by ancestry (ancestry missed
//   the very case, and the second parents of old merges stopped unmerged branches); up to 200 merges are read and the count is kept.
//   When it cannot judge it passes, but never silently. The same gate also stops a push while CI is still running on the branch, a push
//   whose contents have not passed the local CI (a separate tool writes the stamp; only in repos whose maynae.json has a "ci" key), and, on Stop, a turn that ends holding
//   commits while a non-draft PR is open (3 times a held commit missed the merge).
//   なぜ要るか: 2026-08-22、査読が見つけた欠陥の修正を 2 回、マージ済みの枝へ押した（1 回はマージの 10 分後）。中身は main に入らなかった。
//   マージ済み 100 本のうち、マージ後に押したものが 10 本、そのうち中身が main に無いものが 3 本。祖先ではなく、main のマージの表題
//   （`Merge pull request #N from <所有者>/<枝>`）の枝の名前で照合する（祖先では当のケースを取り逃がし、過去のマージの第 2 親では未マージの枝まで
//   止めた）。見るのは 200 件まで、見た数を残す。判定できないときは通す。ただし黙って通さない。同じ門が、その枝で CI がまだ走っている押し・
//   手元の CI（印を書く道具は別）を通していない中身の押し（maynae.json に "ci" を持つ repo だけ）、そして Stop で、下書きでない PR が開いたまま押していない commit を持ってターンを終えること（溜めた分がマージに 3 回落ちた）も止める。
//
//   Moved from push-guard.py to TS on 2026-11-02 (the twenty-third gate of the move). The behavior did not change. Python was matched:
//   every decision and rule and the decision log rows with their fields (branch, ahead, prs, merges_seen, running, why, key, stamp_key, stamp_at,
//   段, 配布, 配布_不明), the deny JSON (the PreToolUse form also on Stop, as Python printed it; dispatch
//   turns it into the Stop form) and its text from data/gate_messages.json; the git and gh calls with the same arguments, working folders
//   and timeouts (git 20 s, `git remote get-url` 5 s, `gh pr list` 15 s, `gh run list` 25 s, `git ls-files` 30 s),
//   their output read as Python's text mode reads it (strict UTF-8 with Python's words for a broken byte, \r\n and \r read as
//   \n) and the errors each call let through or swallowed (a crash where Python crashed: a decode error from git or `gh run list`, `gh run
//   list` JSON of the wrong shape, a ci-local.json that is not an object, a file name in `git ls-files -z` that is not UTF-8, a cwd that is
//   not a str or holds NUL, a tool_input or a command of the wrong type); _base.command_hit, find_words and payloads (with segments and
//   mask_heredoc of lib/gate.mts), split_repo and origin_repo (GH_HOST read when the gate starts); the regexes with Python's `\s`, `\S`,
//   `\b`, `^`, `$` and `.`; os.path.join, isdir, isfile, exists, expanduser (HOME first, `~user` through the shell) and own_repo's 12 steps
//   up; the content key of _content_key (sha256 of each path and of each file's sha256, "?" for a file that cannot be read); the stamp
//   <state>/ci-local.json; str() and repr() of JSON values; str.isdigit and str.strip.
//   Differences left on purpose: the stamp folder comes from lib/gate.mts stateDir (the formula in one place), whose
//   node join folds `..` after a symlink in MAYNAE_STATE_DIR or XDG_STATE_HOME by the letters where Python's os.path.join kept it; an invalid MAYNAE_PUSH_LOOKBACK made Python fail at import, before its crash hook, with rc 1, no crash
//   row and no output (fail-open); TS reads it where it checks whether the pushed branch is already merged and crashes and closes as every gate does (also for non-ASCII digits such
//   as "８", which Python's int() read; lib/gate.mts pyInt does not); none of the rest is reachable from what Claude Code sends: an input that is not a JSON object or not JSON at
//   all, stdin that is not UTF-8, a lone surrogate, MAYNAE_GUARD_LOG set to "", a symlink followed by `..` in the state path, and the crash
//   row's why cut at 300 characters (shared by every gate on lib/gate.mts); numbers in JSON files and gh output read as one kind (Python's
//   str() of 1.0 is "1.0", TS's "1"; a decision log value 1.0 is written as 1; NaN and Infinity in gh output make it unreadable for TS (the JSON files read them as Python does); integers past 2^53
//   lose digits); the crash wording of errors not listed above; the gate's own folder for own_repo is the real path (node resolves symlinks of the
//   entry), where Python kept the path it was started with; `\b` for characters Python counts as letters or digits that Unicode's L and N
//   do not cover; lower() of characters whose JS lowercase differs (final sigma), none of which can spell git or push.
//   2026-11-02 に push-guard.py から TS に移した（門の移し替えの 23 本目）。ふるまいは変えていない。Python に合わせた: 決定と枝のすべてと判定の記録の行と
//   その欄（branch・ahead・prs・merges_seen・running・why・key・stamp_key・stamp_at・段・配布・配布_不明）、止める
//   JSON（Stop でも PreToolUse の形。Python がそう出していた。dispatch が Stop の形に直す）と data/gate_messages.json の文、git と gh の呼び出し
//   （同じ引数・作業の置き場・時間切れ: git 20 秒・`git remote get-url` 5 秒・`gh pr list` 15 秒・`gh run list` 25 秒・`git ls-files` 30 秒）、
//   その出力は Python の文字の読み方（厳密な UTF-8 で壊れた byte は Python の文・\r\n と \r は \n）、呼び出しごとに
//   通した・飲み込んだ例外（Python が落ちた所では落ちる: git や `gh run list` の出力の decode の失敗・形の違う `gh run list` の JSON・object で
//   ない ci-local.json・`git ls-files -z` の UTF-8 でない file 名・str でない cwd や NUL を含む cwd・型の違う tool_input や command）、
//   _base.command_hit・find_words・payloads（lib/gate.mts の segments・mask_heredoc と）、split_repo・origin_repo（GH_HOST は門の起動時に読む）、
//   Python の `\s`・`\S`・`\b`・`^`・`$`・`.` の正規表現、os.path.join・isdir・isfile・exists・expanduser（HOME が先、`~名前` は殻で引く）と
//   own_repo の 12 段、_content_key の中身の印（道と、各 file の sha256 の sha256。読めない file は "?"）、印 <状態>/ci-local.json、
//   JSON の値の str() と repr()、str.isdigit・str.strip。
//   わざと残した違い: 印の置き場は lib/gate.mts の stateDir から取る（式は 1 か所に）。MAYNAE_STATE_DIR・XDG_STATE_HOME の symlink の後ろの
//   `..` は node の join が字面で畳む（Python の os.path.join は畳まなかった）。MAYNAE_PUSH_LOOKBACK が不正だと Python は import の時点で、落ちたときの仕掛けより前に落ち、rc 1・落ちた行なし・出力なしで
//   終わった（落ちても通る）。TS は押した branch が合流済みかを見る所で読み、ほかの門と同じく落ちて閉じる（Python の int() が読んだ「８」のような ASCII でない数字も。lib/gate.mts の pyInt は読まない）。
//   残りはどれも Claude Code が送る入力からは届かない:
//   JSON の object でない入力・JSON でない入力・UTF-8 でない標準入力・対になっていないサロゲート・空の MAYNAE_GUARD_LOG・状態の道の symlink の後ろの
//   `..`・落ちた行の why を 300 字で切る（lib/gate.mts を使う門すべてに共通）、JSON の file と gh の出力の数は 1 種類で読む（Python の str() は 1.0 を
//   "1.0"、TS は "1"。判定の記録の 1.0 は 1 と書く。gh の出力の NaN・Infinity は TS では読めない（JSON の file は Python と同じく読む）。2^53 を超える整数は桁を失う）、
//   上に挙げていない落ち方の文、own_repo の門の置き場は実の道
//   （node は入口の symlink を解く。Python は起動された道のまま）、`\b` で Python が字・数字と数えるが Unicode の L・N に入らない字、JS の小文字が
//   違う字の lower()（語末のシグマ。どれも git や push を綴れない）。
//
// Found by: this side — stepped on twice (once 10 minutes after the merge), confirmed by counting 100 merged PRs /
// 発見者: こちら —— 2回踏んだ（1回はマージの10分後）。マージ済み100本を数えて確認
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { deny, falsy, HEREDOC, isEntry, maskHeredoc, PIPED_SH, pyInt, PY_WS, recorder, run, segments, stateDir, text, UTF8, type Payload } from "./lib/gate.mts";

const HOOK = "push-guard";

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
  "checked",
  "ci_running",
  "fast_stamp",
  "held",
  "held_draft_only",
  "held_no_pr",
  "key_unknown",
  "merged_branch",
  "no_ci_mirror",
  "no_repo",
  "not_applicable",
  "not_merged",
  "not_push",
  "nothing_held",
  "ok_after_runs",
  "on_trunk",
  "trunk_push",            // a push that writes main/master (or --all) for real: no word lets it through (2026-12-20) / 本線を本当に書く押し。どの語でも通さない
  "pr_unknown",
  "rerun_not_pr",          // `gh run rerun` of a run that is not pull_request / pull_request でない走行の走り直し
  "rerun_ok",              // a pull_request run, main not moved since / pull_request の走行で、その後 main は動いていない
  "rerun_stale",           // a pull_request run after main moved: the rerun would reuse the old merge / main が進んだ後: 古い merge を使い回す
  "rerun_unknown",         // no id, or gh could not answer: passed / 番号が無い・gh が答えない: 通す
  "runs_unknown",
  "unchecked",
  "undecidable",
  "undeclared",            // a spelling outside the declaration / 宣言に無い綴りが来たとき
  "decision_undeclared",   // every gate declares the cross-cutting branches / 横断する枝は、どの門も宣言する
  "hook_crashed",
] as const;

export const record = recorder(HOOK, DECISIONS, RULES);   // exported for the contract test / 契約試験が払い出すため

const S = `[${PY_WS}]`;                  // Python's \s / Python の \s
const NS = `[^${PY_WS}]`;                // Python's \S / Python の \S
const NB = "(?<![\\p{L}\\p{N}_])";       // Python's \b before a word character / 語の字の前の \b
const NA = "(?![\\p{L}\\p{N}_])";        // Python's \b after a word character / 語の字の後の \b

//   **Only `git push`.** Not only at the line start: after a separator too (`\n` included). Kept from Python, not used there either /
//   **`git push` だけを見る。** 行頭でなく、区切りの後も見る（`\n` を含める）。Python から写した。Python でも使っていない
export const PUSH = new RegExp(`(?:^|[\\n;&|]${S}*)git${S}+(?:-C${S}+${NS}+${S}+)?push${NA}`, "u");
//   **When it cannot be read, any place counts** (2026-09-04, the same reason as pr-guard.PR_LOOSE): an open quote stops shlex; the spelling is then
//   matched anywhere, not only at the head of a step. flaggedPushes below reads more; both count (see pushTargets) /
//   **読めないときの落とし先は、区切りを問わない。**（2026-09-04。pr-guard.PR_LOOSE と同じ理由）引用が閉じていないと shlex が読めない。
//   綴りは段の頭に限らず当てる。下の flaggedPushes はもっと読む。どちらも数える（pushTargets）
export const PUSH_LOOSE = new RegExp(`${NB}git${S}+(?:-C${S}+${NS}+${S}+)?push${NA}`, "u");
export const GIT_C_PUSH = new RegExp(`${NB}git${S}+-C${S}+([^${PY_WS};&|]+)${S}+push${NA}`, "gu");
export const CD = new RegExp(`(?:^|[\\n;&|]${S}*)cd${S}+([^${PY_WS};&|]+)`, "gu");
//   **Any of git's own flags may stand before `push`** (2026-12-25): `(cd . && git -c k=v push origin main)` was read as no push, because the
//   spelling knew `-C` only. Read word by word, not by one pattern: a value may hold quotes, `\ `, `$(…)` and backquotes. Only flags and
//   their values may stand there, so `git --no-pager log push` is not a push. Not read: a flag that is itself in quotes (`"-c"`), git in a
//   variable (`$GIT -c k=v push`), and a `$(…)` longer than SUB_MAX /
//   **`push` の前には git 自身のどの旗も立てる**（2026-12-25）: 綴りが `-C` しか知らず、`(cd . && git -c k=v push origin main)` を push でないと
//   読んでいた。1 つの型でなく語ごとに読む。値には引用・`\ `・`$(…)`・逆引用符が入れる。間に置けるのは旗とその値だけなので、
//   `git --no-pager log push` は push でない。読まない物: 旗そのものを引用した形（`"-c"`）、変数の git（`$GIT -c k=v push`）、SUB_MAX より長い `$(…)`
const TAKES_VALUE = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env", "--attr-source"]);
const SUB_MAX = 1000;
const GIT_WORD = new RegExp(`${NB}git(?=[ \\t\\\\])`, "gu");
const FLAG_AT = /--?[A-Za-z][A-Za-z-]*/uy;
const PUSH_AT = new RegExp(`push${NA}`, "uy");
/** The end of a quote opened at i (after the closing mark), or -1. A `$(…)` inside double quotes has quotes of its own
 *  (`"$(dirname "$X")"`); outside every `$(` (inner false) a `$(` that does not close is plain text /
 *  i で開いた引用の終わり（閉じる字の後）。閉じなければ -1。二重引用の中の `$(…)` は自分の引用を持つ（`"$(dirname "$X")"`）。
 *  どの `$(` の中でもないとき（inner が偽）、閉じない `$(` はただの字と読む。over が偽なら `$(…)` を越えず、次の同じ字で閉じる */
function quoteEnd(c: string, i: number, to: number, inner = false, over = true): number {
  const q = c[i];
  for (let k = i + 1; k < to; k++) {
    if (c[k] === q) return k + 1;
    if (q === "'") continue;
    if (c[k] === "\\") k++;
    else if (over && q === "\"" && c[k] === "$" && c[k + 1] === "(") {
      const e = subEnd(c, k, Math.min(to, k + SUB_MAX));
      if (e > 0) k = e - 1;
      else if (inner) return -1;
    }
  }
  return -1;
}
/** The end of a `$(…)` opened at i, or -1 / i で開いた `$(…)` の終わり。閉じなければ -1 */
function subEnd(c: string, i: number, to: number): number {
  let deep = 0;
  for (let k = i + 1; k < to; k++) {
    if (c[k] === "\\") k++;
    else if (c[k] === "(") deep++;
    else if (c[k] === ")") { if (!--deep) return k + 1; }
    else if (c[k] === "'" || c[k] === "\"" || c[k] === "`") { k = quoteEnd(c, k, to, true) - 1; if (k < 0) return -1; }
  }
  return -1;
}
/** The end of the shell word at i, or -1 when a quote or a `$(` in it stays open / i から始まる語の終わり。中の引用や `$(` が閉じなければ -1 */
function wordEnd(c: string, i: number, open: Set<string>): number {
  let k = i;
  while (k < c.length && !/[\s;&|()<>]/u.test(c[k])) {
    const x = c[k];
    if (x === "\\") { if (c[k + 1] === "\n") break; k += 2; }
    else if (x === "'" || x === "\"" || x === "`") {
      if (open.has(x)) return -1;
      const e = quoteEnd(c, k, c.length);
      if (e < 0) { open.add(x); return -1; }   // none closes after here either: looked for once / この後も閉じないので、探すのは 1 回
      k = e;
    } else if (x === "$" && c[k + 1] === "(") { k = subEnd(c, k, Math.min(c.length, k + SUB_MAX)); if (k < 0) return -1; }
    else k++;
  }
  return Math.min(k, c.length);
}
/** From the end of a `git` word: past git's own flags to `push`. Null when another word comes first. `dead` keeps the places already known
 *  not to reach a push, so a long run of `-c git` is read once /
 *  `git` の語の終わりから、git 自身の旗を越えて `push` まで。先に別の語が来れば null。`dead` は push に届かないと分かった所で、`-c git` の長い並びも 1 回で読む */
function pushAfter(c: string, from: number, dead: Set<number>, open: Set<string>): { end: number; dirs: [number, number][] } | null {
  const gap = (i: number): number => { for (;;) { if (c[i] === " " || c[i] === "\t") i++; else if (c[i] === "\\" && c[i + 1] === "\n") i += 2; else return i; } };
  const seen: number[] = [];
  const dirs: [number, number][] = [];
  const no = (): null => { for (const x of seen) dead.add(x); return null; };
  for (let at = from; ;) {
    if (dead.has(at)) return no();
    seen.push(at);
    const i = gap(at);
    if (i === at) return no();
    PUSH_AT.lastIndex = i;
    if (PUSH_AT.test(c)) return { end: PUSH_AT.lastIndex, dirs };
    FLAG_AT.lastIndex = i;
    const f = FLAG_AT.exec(c)?.[0];
    if (!f) return no();
    at = i + f.length;
    const v = c[at] === "=" ? at + 1 : TAKES_VALUE.has(f) ? gap(at) : at;
    if (v === at) continue;
    const e = wordEnd(c, v, open);
    if (e < 0) return no();
    if (f === "-C") dirs.push([v, e]);
    at = e;
  }
}
/** Every `git [flags] push` spelled in the command, with the places of its `-C` values / 命令に綴られた `git [旗] push` を全部。`-C` の値の所も */
function flaggedPushes(c: string, heads: RegExp = GIT_WORD): { dirs: [number, number][] }[] {
  const out: { dirs: [number, number][] }[] = [];
  const dead = new Set<number>();
  const open = new Set<string>();
  let end = 0;
  for (const m of c.matchAll(heads)) {
    if (m.index! < end) continue;
    const r = pushAfter(c, m.index! + m[0].length, dead, open);
    if (r) { out.push({ dirs: r.dirs }); end = r.end; }
  }
  return out;
}
//   Making a branch and pushing in one command: judged by the made branch (2026-10-01) / 同じ命令で枝を作って押す形は、作った枝で判じる
export const NEW_BRANCH = new RegExp(`${NB}git${S}+(?:checkout${S}+-[bB]|switch${S}+-[cC])${S}+([A-Za-z0-9._/-]+)`, "gu");
//   A switch to an existing branch, cd, pushd or git -C between them: the made branch is not the one pushed / 間に切り替え・cd・pushd・git -C
export const MOVES = new RegExp(`${NB}git${S}+(?:checkout|switch)${NA}|(?:^|[${PY_WS};&|(])(?:cd|pushd)${S}|${NB}git${S}+-C${NA}`, "u");

export const NL = "\n";

//   _base.SHELLS / MAX_DEPTH
const SHELLS = new Set(["bash", "sh", "dash", "zsh", "ksh", "fish"]);
const MAX_DEPTH = 8;

const STRIP = new RegExp(`^${S}+|${S}+$`, "gu");
export const pyStrip = (s: string): string => s.replace(STRIP, "");
//   Python's str.isdigit() (the same table as the other gates) / Python の str.isdigit()（ほかの門と同じ表）
const DIGITS = new RegExp("^[\\p{Nd}\\u{b2}-\\u{b3}\\u{b9}\\u{1369}-\\u{1371}\\u{19da}\\u{2070}\\u{2074}-\\u{2079}\\u{2080}-\\u{2089}"
  + "\\u{2460}-\\u{2468}\\u{2474}-\\u{247c}\\u{2488}-\\u{2490}\\u{24ea}\\u{24f5}-\\u{24fd}\\u{24ff}\\u{2776}-\\u{277e}\\u{2780}-\\u{2788}"
  + "\\u{278a}-\\u{2792}\\u{10a40}-\\u{10a43}\\u{10e60}-\\u{10e68}\\u{11052}-\\u{1105a}\\u{1f100}-\\u{1f10a}]+$", "u");

// ---- Python's values and errors / Python の値と例外 ----

export const pyType = (v: unknown): string => Array.isArray(v) ? "list" : typeof v === "string" ? "str" : typeof v === "boolean" ? "bool"
  : typeof v === "number" ? (Number.isInteger(v) ? "int" : "float") : v === null || v === undefined ? "NoneType" : "dict";
export const isDict = (v: unknown): v is Payload => typeof v === "object" && v !== null && !Array.isArray(v);

export type PyErr = Error & { kind?: "os" | "sub" | "other"; repr?: string };
/** An error that reads as Python's ("<name>: <message>" in the crash text); kind says which `except` takes it /
 *  Python と同じに読める例外。kind はどの except が受けるか */
export function pyError(name: string, message: string, kind: "os" | "sub" | "other" = "other", repr?: string): PyErr {
  const e: PyErr = new TypeError(message);
  e.name = name;
  e.kind = kind;
  e.repr = repr ?? `${name}(${reprStr(message)})`;
  return e;
}

/** Python's repr() of a str / Python の str の repr() */
export function reprStr(s: string): string {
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
export const pyStr = (v: unknown): string => typeof v === "string" ? v : pyRepr(v);

/** `c.get(key)` (None when absent) / `c.get(key)` */
export function pyGet(c: unknown, key: string): unknown {
  if (!isDict(c)) throw pyError("AttributeError", `'${pyType(c)}' object has no attribute 'get'`);
  return Object.hasOwn(c, key) ? c[key] : null;
}
/** `for x in c` / `for x in c` */
export function pyIter(c: unknown): unknown[] {
  if (Array.isArray(c)) return c;
  if (typeof c === "string") return [...c];
  if (isDict(c)) return Object.keys(c);
  throw pyError("TypeError", `'${pyType(c)}' object is not iterable`);
}
/** Python's `==` of a JSON value and a str / JSON の値と str の `==` */
const eqStr = (v: unknown, s: string): boolean => typeof v === "string" && v === s;

/** round(x, 1) as a str of "%.1f": the exact value, ties to even / "%.1f"（正確な値で、ちょうど半分は偶数へ） */
export function pyFixed1(x: number): string {
  if (Number.isInteger(x * 4) && !Number.isInteger(x * 2)) {   // x*10 ends in .5 exactly / x*10 がちょうど .5
    const f = Math.floor(x * 10);
    const n = f % 2 === 0 ? f : f + 1;
    return (n / 10).toFixed(1);
  }
  return x.toFixed(1);
}
export const pyRound1 = (x: number): number => Number(pyFixed1(x));

/** Strict UTF-8 with Python's words for the first broken byte / 厳密な UTF-8。最初の壊れた byte を Python と同じ文で言う */
function utf8Check(b: Uint8Array): void {
  const fail = (s: number, e: number, why: string): never => {
    const one = e - s === 1;
    const msg = one ? `'utf-8' codec can't decode byte 0x${b[s].toString(16).padStart(2, "0")} in position ${s}: ${why}`
      : `'utf-8' codec can't decode bytes in position ${s}-${e - 1}: ${why}`;
    throw pyError("UnicodeDecodeError", msg);
  };
  const cont = (x: number) => x >= 0x80 && x <= 0xbf;
  for (let i = 0; i < b.length;) {
    const c = b[i];
    if (c < 0x80) { i++; continue; }
    let n: number;
    let lo = 0x80;
    let hi = 0xbf;
    if (c >= 0xc2 && c <= 0xdf) n = 1;
    else if (c >= 0xe0 && c <= 0xef) { n = 2; if (c === 0xe0) lo = 0xa0; if (c === 0xed) hi = 0x9f; }
    else if (c >= 0xf0 && c <= 0xf4) { n = 3; if (c === 0xf0) lo = 0x90; if (c === 0xf4) hi = 0x8f; }
    else return fail(i, i + 1, "invalid start byte");
    for (let k = 1; k <= n; k++) {
      if (i + k >= b.length) fail(i, b.length, "unexpected end of data");
      const x = b[i + k];
      if (k === 1 ? !(x >= lo && x <= hi) : !cont(x)) fail(i, i + k, "invalid continuation byte");
    }
    i += n + 1;
  }
}
/** Bytes read as Python's text mode reads them (strict UTF-8, a BOM kept, \r\n and \r as \n) / Python の文字の読み方で */
function pyText(b: Uint8Array): string {
  utf8Check(b);
  return UTF8.decode(b).replace(/\r\n?/gu, "\n");
}

// ---- Python's posixpath / Python の posixpath ----

/** os.path.join (a part that is not a str fails as in Python) / os.path.join */
export function pyJoin(a: unknown, ...rest: string[]): string {
  if (typeof a !== "string") throw pyError("TypeError", `expected str, bytes or os.PathLike object, not ${pyType(a)}`);
  let s = a;
  for (const b of rest) s = b.startsWith("/") ? b : !s || s.endsWith("/") ? s + b : s + "/" + b;
  return s;
}
function pyDirname(p: string): string {
  const i = p.lastIndexOf("/") + 1;
  let head = p.slice(0, i);
  if (head && head !== "/".repeat(head.length)) head = head.replace(/\/+$/u, "");
  return head;
}
/** os.path.exists / isdir / isfile: any error is false / どんな失敗も偽 */
export function pyExists(p: string): boolean {
  try { statSync(p); return true; } catch { return false; }
}
export function pyIsdir(p: string): boolean {
  try { return statSync(p).isDirectory(); } catch { return false; }
}
export function pyIsfile(p: string): boolean {
  try { return statSync(p).isFile(); } catch { return false; }
}
/** os.path.expanduser (the same as the other gates) / os.path.expanduser（ほかの門と同じ） */
export function pyExpanduser(p: string): string {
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
      if (!/^[A-Za-z0-9._-]+$/u.test(name) || /^-?[0-9]*$/u.test(name)) return p;
      const r = spawnSync("/bin/sh", ["-c", `printf %s ~${name}`], { encoding: "utf8", timeout: 5000 });
      if (r.status !== 0 || !r.stdout || r.stdout.startsWith("~")) return p;
      home = r.stdout;
    }
  }
  home = home.replace(/\/+$/u, "");
  return (home + p.slice(i)) || "/";
}


// ---- subprocess / subprocess ----

export type Ran = { status: number | null; stdout: string; raw: Buffer };
/** subprocess.run(argv, cwd=…, capture_output=True, timeout=…). Errors as Python raises them: an argument that is not a str or holds
 *  NUL (TypeError / ValueError, before starting), a program or folder that cannot be started (OSError), a timeout (TimeoutExpired, a
 *  SubprocessError), output that is not UTF-8 when text is on (UnicodeDecodeError) /
 *  subprocess.run。例外は Python と同じ: str でない・NUL を含む引数（起動の前）、起動できない（OSError）、時間切れ（TimeoutExpired）、
 *  text のとき UTF-8 でない出力（UnicodeDecodeError） */
export function pyRun(argv: unknown[], cwd: string | undefined, timeoutSec: number | null, textMode = true): Ran {
  for (const a of argv) {
    if (typeof a !== "string") throw pyError("TypeError", `expected str, bytes or os.PathLike object, not ${pyType(a)}`);
    if (a.includes("\0")) throw pyError("ValueError", "embedded null byte");
  }
  const r = spawnSync(argv[0] as string, argv.slice(1) as string[], {
    cwd, stdio: ["inherit", "pipe", "pipe"], maxBuffer: 1 << 30, killSignal: "SIGKILL",
    ...(timeoutSec === null ? {} : { timeout: timeoutSec * 1000 }),
  });
  if (r.error) {
    const code = (r.error as { code?: string }).code;
    if (code === "ETIMEDOUT") throw pyError("TimeoutExpired", `Command '${argv.join(" ")}' timed out after ${timeoutSec} seconds`, "sub");
    if (code === "ENOENT") {
      throw pyError("FileNotFoundError", `[Errno 2] No such file or directory: ${reprStr(String(argv[0]))}`, "os",
        "FileNotFoundError(2, 'No such file or directory')");
    }
    throw pyError("OSError", String(r.error.message), "os");
  }
  const out = r.stdout ?? Buffer.alloc(0);
  if (!textMode) return { status: r.status, stdout: "", raw: out };
  const s = pyText(out);
  pyText(r.stderr ?? Buffer.alloc(0));
  return { status: r.status, stdout: s, raw: out };
}

/** `git -C cwd …`: the stripped output, or null when git fails, cannot start or times out (20 s). Other errors go through, as in Python /
 *  `git -C cwd …` の出力（strip 済み）。失敗・起動できない・時間切れ（20 秒）は null。ほかの例外は Python と同じく通す */
export function git(cwd: unknown, ...a: string[]): string | null {
  let r: Ran;
  try {
    r = pyRun(["git", "-C", cwd, ...a], undefined, 20);
  } catch (e) {
    if ((e as PyErr).kind === "os" || (e as PyErr).kind === "sub") return null;
    throw e;
  }
  return r.status === 0 ? pyStrip(r.stdout) : null;
}

// ---- _base.split_repo / origin_repo ----

//   **No host in the flag: gh's default host** (GH_HOST when set), read when the gate starts as _base did / 旗にホストが無ければ gh の既定のホスト
const DEFAULT_HOST = (process.env.GH_HOST || "github.com").toLowerCase();

/** `[host, owner/name]` (the same as _base.split_repo) / `(ホスト, owner/name)` に割る（_base.split_repo と同じ） */
export function splitRepo(x0: unknown): [string, string] {
  let x = pyStrip(typeof x0 === "string" ? x0 : "").replace(/^['"]+|['"]+$/gu, "").replace(/\/+$/u, "");
  if (x.endsWith(".git")) x = x.slice(0, -4);
  const m = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/([^/]+)\/([^\n]+)(?=\n?$)/u.exec(x);
  let host: string;
  let rest: string;
  if (m) {
    host = m[1];
    rest = m[2];
  } else if (x.includes("@") && x.includes(":")) {
    const after = x.slice(x.indexOf("@") + 1);
    host = after.includes(":") ? after.slice(0, after.indexOf(":")) : after;
    rest = x.slice(x.indexOf(":") + 1);
  } else {
    const parts = x.split("/");
    [host, rest] = parts.length < 3 ? ["", x] : [parts[0], parts.slice(1).join("/")];
  }
  host = (host.split("@").pop() || DEFAULT_HOST).toLowerCase();
  const seg = rest.split("/").filter((q) => q);
  return seg.length >= 2 ? [host, seg.slice(-2).join("/").toLowerCase()] : [host, ""];
}

/** What cwd's `origin` points at (`git remote get-url origin`, 5 s; any failure is "") / cwd の origin が指す先 */
export function originRepo(cwd: unknown): [string, string] {
  let u = "";
  try {
    const r = pyRun(["git", "-C", cwd, "remote", "get-url", "origin"], undefined, 5);
    u = r.status === 0 ? pyStrip(r.stdout) : "";
  } catch { u = ""; }
  return splitRepo(u);
}

// ---- _base.command_hit / find_words / payloads ----

/** Where `words` stand as a command in the step, or -1 (the same as _base.find_words) / 段の中で words が命令として並ぶ位置 */
export function findWords(seg: string[], words: string[]): number {
  const n = words.length;
  for (let i = 0; i < seg.length - n + 1; i++) {
    const head = (seg[i].split("/").pop() || seg[i]).toLowerCase();
    const next = seg.slice(i + 1, i + n).map((x) => x.toLowerCase());
    if (next.length !== n - 1 || next.some((x, k) => x !== words[k + 1])) continue;
    if (head === words[0] || (n > 1 && seg[i].startsWith("$"))) return i;
  }
  return -1;
}

/** The command a step carries inside (`bash -c "…"`, `eval …`) (the same as _base.payloads) / 段が中に持つ命令 */
export function payloads(seg: string[]): string[] {
  if (!seg.length) return [];
  const head = (seg[0].split("/").pop() || seg[0]).toLowerCase();
  const args = seg.slice(1);
  if (SHELLS.has(head)) {
    for (let k = 0; k < args.length; k++) {
      const a = args[k];
      if (a === "--" || !a.startsWith("-")) return [];
      if (/^-[^-]*c/u.test(a)) return k + 1 < args.length ? [args[k + 1]] : [];
    }
    return [];
  }
  if (head === "eval") return args.length ? [args.join(" ")] : [];
  return [];
}

/** Whether a step holds `words` as a command; null when it cannot be read (the same as _base.command_hit) /
 *  words を命令として含む段が在るか。読めなければ null（_base.command_hit と同じ） */
export function commandHit(cmd: unknown, words: string[], depth = 0): boolean | null {
  if (depth > MAX_DEPTH) return null;
  if (typeof cmd !== "string") throw pyError("TypeError", `expected string or bytes-like object, got '${pyType(cmd)}'`);
  const segs = segments(cmd);
  if (segs === null) return null;
  for (const seg of segs) {
    if (findWords(seg, words) >= 0) return true;
    for (const inner of payloads(seg)) {
      const got = commandHit(inner, words, depth + 1);
      if (got !== false) return got;
    }
  }
  return false;
}

// ---- **`gh run rerun` of a pull_request run after main moved** (2026-12-04) ----
//   A pull_request run checks out the merge commit fixed when the event fired (`refs/pull/N/merge` at that time), and a rerun reuses
//   it. On 2026-12-04 (another repository's PR) a rerun meant to pick up a fix that had just landed on main ran on the main from
//   before the fix ("Merge c67ec23 into 20439fcb2") and failed the same way. Stopped only when the run is a pull_request run **and the
//   default branch has commits newer than the run**: with main unmoved, a rerun is the right way to retry a flaky step. The push
//   judgement below is not touched: this part returns before it only when it stops /
//   ---- **main が進んだ後の、pull_request の走行の `gh run rerun`**（2026-12-04）----
//   pull_request の走行は、出来事が起きたときの merge の版（その時点の `refs/pull/N/merge`）を取り出し、走り直しはそれを使い回す。2026-12-04
//   （別の repo の PR）に、main に入ったばかりの直しを拾うつもりの走り直しが直す前の main の上で走り（"Merge c67ec23 into 20439fcb2"）、
//   同じ所で落ちた。止めるのは **pull_request の走行で、かつ、既定の枝にその走行より新しい commit があるとき**だけ。main が動いていなければ、
//   走り直しはたまたま落ちた段をもう一度試す正しい手。下の push の判定には触れない（止めるときだけ、その前で返る）

/** The run id and `-R` repo of the first `gh run rerun` in a command; null when there is none or it cannot be read; id null when
 *  no id is named (gh asks which run) / 命令の中の最初の `gh run rerun` の走行の番号と `-R` の repo。無い・読めないなら null */
export function rerunTarget(cmd: string): { id: string | null; repo: string | null } | null {
  const segs = segments(cmd);
  if (segs === null) return null;
  for (const seg of segs) {
    const at = findWords(seg, ["gh", "run", "rerun"]);
    if (at < 0) continue;
    let id: string | null = null, repo: string | null = null;
    const rest = seg.slice(at + 3);
    for (let k = 0; k < rest.length; k++) {
      const a = rest[k];
      if (a === "-R" || a === "--repo" || a === "-j" || a === "--job") {
        if (a === "-R" || a === "--repo") repo = rest[k + 1] ?? null;
        k++;
        continue;
      }
      if (a.startsWith("--repo=")) { repo = a.slice(7); continue; }
      if (a.startsWith("-")) continue;
      if (id === null && /^[0-9]+$/u.test(a)) id = a;
    }
    return { id, repo };
  }
  return null;
}

/** What the gate needs about a run: its event, branch, start, and how many commits the default branch has after the start (null:
 *  unknown). null when gh cannot answer / 走行の出来事・枝・始まり、既定の枝に始まりより新しい commit が何本あるか */
export function rerunFacts(cwd: string, id: string, repo: string | null):
  { event: string; branch: string; created: string; moved: number | null; repo: string } | null {
  const rp = repo || originRepo(cwd).join("/");
  if (!rp || rp === "/" || rp.startsWith("/") || rp.endsWith("/")) return null;
  const gh = (...a: string[]): string | null => {
    try {
      const r = pyRun(["gh", ...a], cwd, 8);
      return r.status === 0 ? (r.stdout || "").trim() : null;
    } catch (e) {
      if ((e as PyErr).kind === "os" || (e as PyErr).kind === "sub") return null;
      throw e;
    }
  };
  const v = gh("run", "view", id, "--repo", rp, "--json", "event,headBranch,createdAt");
  if (v === null) return null;
  let o: unknown;
  try { o = JSON.parse(v); } catch { return null; }
  const event = String(pyGet(o, "event") ?? ""), branch = String(pyGet(o, "headBranch") ?? ""), created = String(pyGet(o, "createdAt") ?? "");
  if (event !== "pull_request" || !created) return { event, branch, created, moved: null, repo: rp };
  const def = gh("api", `repos/${rp}`, "--jq", ".default_branch");
  if (!def) return { event, branch, created, moved: null, repo: rp };
  const n = gh("api", `repos/${rp}/commits?sha=${encodeURIComponent(def)}&since=${encodeURIComponent(created)}&per_page=5`, "--jq", "length");
  const moved = n !== null && /^[0-9]+$/u.test(n) ? Number(n) : null;
  return { event, branch, created, moved, repo: rp };
}

/** Judge a `gh run rerun`; true when it stopped (the caller returns) / `gh run rerun` を判じる。止めたら true */
function rerunGate(d: Payload, cmd: string, cwd: string): boolean {
  const t = rerunTarget(cmd);
  if (t === null) return false;
  if (t.id === null) { record(d, "pass", "rerun_unknown", { why: "no_id" }); return false; }
  const f = rerunFacts(cwd, t.id, t.repo);
  if (f === null) { record(d, "pass", "rerun_unknown", { run: t.id }); return false; }   // **cannot judge: pass** / 判定できないときは通す
  if (f.event !== "pull_request") { record(d, "pass", "rerun_not_pr", { run: t.id, run_event: f.event }); return false; }
  if (f.moved === null) { record(d, "pass", "rerun_unknown", { run: t.id, why: "main_unknown" }); return false; }
  if (f.moved === 0) { record(d, "pass", "rerun_ok", { run: t.id }); return false; }
  record(d, "deny", "rerun_stale", { run: t.id, branch: f.branch, moved: f.moved });
  deny(text("push-guard.rerun_stale", { run: t.id, branch: f.branch, moved: f.moved >= 5 ? "5+" : String(f.moved), repo: f.repo }));
  return true;
}

// ---- **What a push writes: the repo and the branches** (2026-11-21, a second judge's reading: 18 of 30 stops were false) ----
//   The gate judged the branch checked out in the session's cwd. A push names its own: `git push origin "$M:refs/heads/release/v1"`
//   writes release/v1, `git -C "$S/wt" push` pushes the repo at $S/wt, `git push origin --delete <branch>` only removes. Words set
//   earlier in the same command (`S=/path; …`) are put in. What cannot be read is judged as before: the branch checked out in the dir
//   the old reading found, so a reading that fails can only stop as much as before /
//   ---- **push が書くもの: repo と枝**（2026-11-21、2 人目の判じ: 30 件のうち 18 件が空振り）----
//   門はセッションの cwd で今いる枝を判じていた。push は自分で宛先を名指す: `git push origin "$M:refs/heads/release/v1"` は release/v1 に書き、
//   `git -C "$S/wt" push` は $S/wt の repo を押し、`git push origin --delete <枝>` は消すだけ。同じ命令の中で先に入れた値（`S=/path; …`）は
//   置き換える。読めない所は前と同じく、前の読み方で見つけた dir の今の枝で判じる。読み損ねても、前より止めなくなることはない

/** One `git … push` in a command: the dir it runs in, the branches it writes (null: the branch checked out there) and the branches it
 *  only deletes / 命令の中の `git … push` 1 つ: 走る dir、書く枝（null は、そこで今いる枝）、消すだけの枝 */
//   dry: `--dry-run` / `-n` (writes nothing). every: `--all` / `--branches` / `--mirror` (every branch, the trunk too) (2026-12-20) /
//   dry: `--dry-run`・`-n`（何も書かない）。every: `--all`・`--branches`・`--mirror`（全部の枝。本線も入る）（2026-12-20）
//   cur: false when no ref writes the branch checked out (the null in branches stands for a tag or a ref not read). trunkMore: trunk names
//   the branches miss (`heads/main`) and destinations that cannot be read or are globs, the stopping side (2026-12-20, review A2・A3) /
//   cur: 今いる枝を書く参照が無いとき false（branches の null が札や読めない参照の代わり）。trunkMore: branches に出ない本線（`heads/main`）と、
//   読めない・glob の宛先（止める側）（2026-12-20、査読 A2・A3）
//   run: false for a push that does not run: it follows `cd <a dir that is not there> &&` (2026-12-21, the owner's 12-20 choice: only the
//   steps that run are read). Counted against the spelling, never judged /
//   run: 走らない push は false。`cd <無い dir> &&` の後の段（2026-12-21、オーナーの 12-20 の決め「実行される段だけを読む」）。綴りとの数合わせには
//   数え、判じない。lost: dir が分からない（`cd`・`-C` の先が解けない、査読 B8）。今いる枝を本線と読まない（名指した本線は数える）
//   lost: the dir is not known (a `cd` or `-C` target not resolved, review B8): the branch checked out is not read as the trunk (a trunk named
//   still counts)
export interface PushStep { dir: string; branches: (string | null)[]; deletes: string[]; dry?: boolean; every?: boolean; cur?: boolean; trunkMore?: string[]; run?: false; lost?: true }

const ASSIGN = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/su;
/** `$X`, `${X}` and a leading `~` put in from the values set so far (and HOME); null when anything is left unknown /
 *  `$X`・`${X}`・頭の `~` を、それまでに入れた値（と HOME）で置き換える。何か分からないまま残れば null */
export function expandWord(w: string, vars: Map<string, string | null>): string | null {
  let bad = false;
  const s = pyExpanduser(w).replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/gu, (_m, a: string | undefined, b: string | undefined) => {
    const k = (a ?? b) as string;
    const v = vars.has(k) ? vars.get(k)! : k === "HOME" ? homedir() : null;
    if (v === null) bad = true;
    return v ?? "";
  });
  return bad || s.includes("$") || s.includes("`") ? null : s;
}

//   git's options before the subcommand that take the next word / サブコマンドの前で次の語を取る git の旗
const GIT_VALUE = new Set(["-c", "--git-dir", "--work-tree", "--namespace", "--config-env", "--super-prefix"]);
//   push's options that take the next word / 次の語を取る push の旗
const PUSH_VALUE = new Set(["--repo", "-o", "--push-option", "--receive-pack", "--exec"]);
//   Push every branch, or tags: not one branch named / 全部の枝や札を押す。枝を 1 つに名指さない
const PUSH_ALL = new Set(["--all", "--branches", "--mirror", "--tags"]);

//   push's long options (`git help push`, git 2.54) and the `no-` forms git makes / push の長い旗（`git help push`、git 2.54）と git が作る `no-` の形
const PUSH_LONG = ["verbose", "quiet", "repo", "all", "branches", "mirror", "delete", "tags", "dry-run", "porcelain", "force", "force-with-lease",
  "force-if-includes", "recurse-submodules", "thin", "receive-pack", "exec", "set-upstream", "progress", "prune", "verify", "follow-tags",
  "signed", "sign", "atomic", "push-option", "ipv4", "ipv6"].flatMap((n) => [n, "no-" + n]);
/** A long option as git reads a prefix of one (2026-12-21, review B2: git takes `--no-dry` for `--no-dry-run` and `--mir` for `--mirror`):
 *  the full spelling when one option starts with it, or, when several do, `--no-dry-run` or `--all` if one of them is that (the stopping
 *  side: git refuses the word, so nothing is pushed). A prefix never turns `--dry-run` on (the stopping side). Any other word as it is /
 *  git が長い旗の前置きを読むとおりの旗（2026-12-21、査読 B2: git は `--no-dry` を `--no-dry-run`、`--mir` を `--mirror` と読む）。前置きに当たる旗が 1 つなら
 *  その綴り、いくつもあれば、その中に `--no-dry-run` か `--all` の族があればそれ（止める側。git はその語を断るので何も押さない）。前置きで `--dry-run` には
 *  しない（止める側）。ほかの語はそのまま */
export function pushLong(a: string): string {
  if (!a.startsWith("--") || a === "--") return a;
  const eq = a.indexOf("=");
  const name = a.slice(2, eq < 0 ? undefined : eq);
  if (!name || PUSH_LONG.includes(name)) return a;
  const hits = PUSH_LONG.filter((n) => n.startsWith(name));
  const tail = eq < 0 ? "" : a.slice(eq);
  if (hits.length === 1) return hits[0] === "dry-run" ? a : "--" + hits[0] + tail;
  if (hits.includes("no-dry-run")) return "--no-dry-run";
  if (hits.some((n) => n === "all" || n === "branches" || n === "mirror")) return "--all";
  return a;
}

/** The push after `git` (args: the words after it), or null when it is not a push / `git` の後の語が push なら、その中身 */
function gitPush(args: string[], dir: string, vars: Map<string, string | null>): PushStep | null {
  let d = dir, j = 0, lost = false;
  for (; j < args.length; j++) {
    const a = args[j];
    if (a === "-C") {
      const p = expandWord(args[j + 1] ?? "", vars);
      //   not a dir yet (made in the same command): the dir is not known (review B8). A value not known reads the dir it stands in, the
      //   stopping side (2026-12-21, review C3: `git -C "$X" push` on main) /
      //   まだ無い dir（同じ命令で作る）: dir が分からない（査読 B8）。分からない値は、今の dir で読む（止める側。2026-12-21、査読 C3）
      lost = !!p;
      if (p) {
        const q = p.startsWith("/") ? p : pyJoin(d, p);
        if (pyIsdir(q)) d = q;
        if (d === q) lost = false;
      }
      j++;
      continue;
    }
    if (GIT_VALUE.has(a)) { j++; continue; }
    if (!a.startsWith("-")) break;
  }
  if ((args[j] ?? "").toLowerCase() !== "push") return null;
  let del = false, all = false, dry = false, every = false;
  const pos: string[] = [];
  for (let k = j + 1; k < args.length; k++) {
    const a = pushLong(args[k]);
    //   A redirect (`2>&1`, `> file`, `<<'EOF'`): the mark, the word after it, and a number stuck before it are not push's words /
    //   向け先（`2>&1`・`> file`・`<<'EOF'`）: 記号と次の語、記号の前に付いた数は push の語でない
    if (/^[<>&]+$/u.test(a) && a !== "&") { k++; continue; }
    if (/^\d+$/u.test(a) && /^[<>&]+$/u.test(args[k + 1] ?? "")) continue;
    if (a === "--") { pos.push(...args.slice(k + 1)); break; }
    if (a === "--delete") { del = true; continue; }
    if (a === "--dry-run") { dry = true; continue; }
    //   `--no-dry-run` undoes it; the last one wins, as git reads it (2026-12-20, review A1) / `--no-dry-run` で戻す。git と同じく後勝ち（査読 A1）
    if (a === "--no-dry-run") { dry = false; continue; }
    if (PUSH_ALL.has(a)) { all = true; if (a !== "--tags") every = true; continue; }
    if (PUSH_VALUE.has(a)) { k++; continue; }
    if (a.startsWith("--")) continue;
    if (a.startsWith("-") && a.length > 1) {
      const o = a.indexOf("o", 1);
      if (a.slice(1, o < 0 ? undefined : o).includes("d")) del = true;
      if (a.slice(1, o < 0 ? undefined : o).includes("n")) dry = true;
      if (o >= 0 && o === a.length - 1) k++;   // -o takes the rest of its cluster, or the next word / -o は塊の残りか次の語を取る
      continue;
    }
    pos.push(a);
  }
  const refs = pos.slice(1);
  //   `--tags` alone writes tags only; with refs, the refs are read (2026-12-20, review A3) / `--tags` だけなら札だけを書く。参照があれば参照を読む
  const lo = lost ? { lost: true as const } : {};
  if (every || !refs.length) return { dir: d, branches: [null], deletes: [], dry, every, ...(all && !every ? { cur: false } : {}), ...lo };
  const branches: (string | null)[] = [], deletes: string[] = [], more: string[] = [];
  let cur = false;
  for (const r0 of refs) {
    const r = r0.startsWith("+") ? r0.slice(1) : r0;
    const at = r.replace(/\$\{[^}]*\}/gu, (m) => "x".repeat(m.length)).indexOf(":");
    const dst0 = at < 0 ? r : r.slice(at + 1);
    const dst1 = expandWord(dst0, vars);
    //   A name that cannot be read, HEAD, or anything but a branch: the branch checked out, as before /
    //   読めない名・HEAD・枝でない参照は、前と同じく今いる枝で判じる
    const dst = dst1 === null ? null : dst1.startsWith("refs/heads/") ? dst1.slice("refs/heads/".length) : dst1;
    //   `@` is HEAD, and `head` is HEAD on a file system that ignores case; `{}` and the like are no branch name (xargs's slot) /
    //   `@` は HEAD、大文字小文字を区別しない file system では `head` も HEAD。`{}` などは枝の名でない（xargs の差し込み口）
    const named = dst !== null && dst !== "" && dst.toLowerCase() !== "head" && dst !== "@" && !dst.startsWith("refs/")
      && !/[\s~^:?*[\\{}]|@\{|\.\.|^-/u.test(dst) ? dst : null;
    if (named !== null && (del || (at === 0))) deletes.push(named);
    else if (at === 0 || del) branches.push(null);   // deleting something not read: as before / 読めない物を消す形は前と同じ
    else branches.push(named);
    const k = trunkRef(dst1);
    if (k === "cur") { if (!(at === 0 || del)) cur = true; }
    else if (k === "?") more.push(r0);
    else if (k !== "none" && TRUNK.has(k)) more.push(k);
  }
  return { dir: d, branches, deletes, dry, every, cur, ...(more.length ? { trunkMore: more } : {}), ...lo };
}

/** A destination as the trunk rule reads it (2026-12-20, review A2): "cur" (HEAD, the branch checked out), "none" (a ref that is no
 *  branch: refs/tags/…), "?" (cannot be read, empty, or a glob: the stopping side), or the branch name without `refs/heads/` or `heads/` /
 *  本線の規則が読む宛先: "cur"（HEAD・今いる枝）、"none"（枝でない参照: refs/tags/…）、"?"（読めない・空・glob。止める側）、または
 *  `refs/heads/`・`heads/` を外した枝の名 */
function trunkRef(dst: string | null): string {
  if (dst === null || dst === "" || /[*?[]/u.test(dst)) return "?";
  const n = dst.replace(/^refs\/heads\//u, "").replace(/^heads\//u, "");
  if (n === "" ) return "?";
  if (n.toLowerCase() === "head" || n === "@") return "cur";
  return n.startsWith("refs/") ? "none" : n;
}

//   The heads of steps that make no dir: after only these, a cd to a dir that is not there fails (2026-12-21). git makes one only with
//   the subcommands in GIT_MAKES_DIR / dir を作らない段の頭。これだけの後なら、無い dir への cd は落ちる。git は GIT_MAKES_DIR の語があるときだけ作る
const NO_DIR = new Set(["cd", "pushd", "cat", "echo", "printf", "ls", "pwd", "grep", "head", "tail", "wc", "sleep", "true", "false", "test",
  "[", "pgrep", "date", "export", "set", "read", "for", "while", "until", "do", "done", "if", "then", "else", "elif", "fi", "case", "esac",
  "{", "}", "break", "continue"]);
//   git and gh make a dir only with these words / git と gh は、この語があるときだけ dir を作る
const GIT_MAKES_DIR = new Set(["clone", "init", "worktree", "submodule"]);
//   The words that open and close a compound command / 複合の命令を開く語と閉じる語
const OPENS = new Set(["for", "while", "until", "if", "case", "select", "{"]);
const CLOSES = new Set(["done", "fi", "esac", "}"]);

/** Every `git … push` in the command, with the dir it runs in; null when the command cannot be read /
 *  命令の中の `git … push` を、走る dir と一緒にすべて。読めなければ null */
export function pushSteps(cmd: string, cwd: string, depth = 0, vars: Map<string, string | null> = new Map()): PushStep[] | null {
  if (depth > MAX_DEPTH) return null;
  const masked = maskHeredoc(cmd);
  //   A cd inside parentheses does not last after them (`(cd X)`, `$(cd X && pwd)`), but the steps would carry it on: not read /
  //   括弧の中の cd は括弧の後に残らないが、段の読みは引き継ぐ。読まない
  if (/\([ \t]*(?:cd|pushd)(?![\p{L}\p{N}_-])/u.test(masked)) return null;
  //   **`$(…)` and backquotes** (2026-12-21, review B1): each is put back as one word, `${__S<n>}` (a value not known: the stopping side
  //   as a destination), or `HEAD` for the forms that only print the branch checked out; what runs inside is read as its own command where
  //   the word stands. The steps used to split it into words, which moved the remote and the refs, so the whole push was read as the
  //   branch checked out (`git push --mirror $(git remote)` passed on a feature branch) /
  //   **`$(…)` と逆引用符**（2026-12-21、査読 B1）: それぞれを 1 語に戻す。`${__S<n>}`（分からない値。宛先なら止める側）か、今いる枝を出すだけの形は `HEAD`。
  //   中で走る命令は、その語の所で別の命令として読む。前は段が中を語に割り、remote と参照の位置がずれたので、押し全体を今いる枝として読んでいた
  //   （feat の上の `git push --mirror $(git remote)` が通った）
  const subs = substitutions(masked);
  if (subs === null) return null;
  let flat = masked;
  for (let n = subs.length - 1; n >= 0; n--) {
    const [a, b, inner] = subs[n];
    flat = flat.slice(0, a) + (CUR_FORM.test(inner) ? "HEAD" : `\${__S${n}}`) + flat.slice(b);
  }
  //   What `$(…)` held, put back: for the message (the destination as it was written) and for the text a command run inside reads
  //   (`bash -c "git push origin $(…)"`), which finds its own `$(…)`. A name of no `$(…)` here (one typed as it is) stays (2026-12-21: the
  //   replay crashed on `bash -c "$(…)"`, whose inner command met a name of the outer one) /
  //   `$(…)` の中身を戻す: 知らせ（書かれたとおりの宛先）と、中で走る命令が読む本文（`bash -c "git push origin $(…)"`）のため。中の命令は自分の
  //   `$(…)` を探す。ここの `$(…)` でない名（そのまま打たれた物）は残す（2026-12-21: 流し直しが `bash -c "$(…)"` で落ちた。中の命令が外の名に会った）
  const back = (x: string): string => x.replace(/\$\{__S(\d+)\}/gu, (m0, k: string) => (subs[Number(k)] ? `$(${subs[Number(k)][2]})` : m0));
  //   The values of the forms known (2026-12-21, review C3): `$(pwd)` and `$(git rev-parse --show-toplevel)` are the dir they run in (the
  //   same repo), `$(mktemp -d)` a new dir outside any repo. Any other is a value not known. The outer command's names are not this one's /
  //   分かる形の値（2026-12-21、査読 C3）: `$(pwd)`・`$(git rev-parse --show-toplevel)` は走る dir（同じ repo）、`$(mktemp -d)` は repo の外の新しい dir。
  //   ほかは分からない値。外の命令の名はこの命令の物でない
  for (const k of [...vars.keys()]) if (/^__S\d+$/u.test(k)) vars.delete(k);
  for (const [n, [, , inner]] of subs.entries()) {
    if (HERE_FORM.test(inner)) vars.set(`__S${n}`, ".");
    else if (TMP_FORM.test(inner)) vars.set(`__S${n}`, pyJoin(tmpdir(), "mktemp.not-made-yet"));
  }
  const seps: string[] = [];
  const segs = segments(flat, { newline: true, seps });
  if (segs === null) return null;
  let dir = cwd;
  const out: PushStep[] = [];
  //   **A cd that fails** (2026-12-21): `cd <a dir that is not there> && …` does not run what its `&&` (and the pipes after it) hold, so
  //   those steps are not read: a push there is counted, never judged (run: false). After `;`, a newline, `&` or `||` the steps run, from
  //   the dir before the cd. A dir that an earlier step may make (anything but the heads in NO_DIR) is not known to be missing: read as
  //   before. The replay of 12-14 to 12-20 stopped 51 pushes as trunk pushes for a clone gone since (`cd <gone> && git push`, judged on the
  //   branch the session's cwd has today) /
  //   **落ちる cd**（2026-12-21）: `cd <無い dir> && …` は、`&&`（とその後のパイプ）の先を走らせないので、その段は読まない。そこの push は数えるが
  //   判じない（run: false）。`;`・改行・`&`・`||` の後の段は、cd の前の dir で走る。前の段が作りうる dir（NO_DIR の頭の段のほか）は無いと決められないので、
  //   前と同じに読む。12-14〜12-20 の流し直しは、今は消えた clone への `cd <消えた dir> && git push` を、会話の cwd の今の枝で判じて 51 回、本線への押しとして止めた
  //   Under `set -e` a cd that fails before `;` or a newline ends the shell: nothing after it runs / `set -e` の下では、`;`・改行の前で落ちる cd が殻を終える。後ろは何も走らない
  //   A compound command (`for …; do …; done`, `if …; fi`, `{ …; }`) is one command of the `&&` list it stands in: its `;` do not end the
  //   steps that do not run (nest: how deep, fd: the depth of the cd that failed) /
  //   複合の命令（`for …; do …; done`・`if …; fi`・`{ …; }`）は、それが立つ `&&` の並びの 1 つの命令。中の `;` で走らない段は終わらない
  //   （nest: 深さ、fd: 落ちた cd の深さ）
  //   lost: a cd went to a dir not there yet that an earlier clone, init or worktree may make: the branch checked out there is not read as
  //   the trunk (2026-12-21, review B8; narrowed by review C3) / lost: cd の先が、前の clone・init・worktree が作りうるまだ無い dir。そこで今いる枝を
  //   本線と読まない（2026-12-21、査読 B8。査読 C3 で狭めた）
  let fails = false, made = false, cloned = false, errexit = false, ended = false, nest = 0, fd = 0, lost = false;
  for (const [n, seg] of segs.entries()) {
    if (OPENS.has(seg[0])) nest++;
    else if (CLOSES.has(seg[0])) nest = Math.max(0, nest - 1);
    const off: boolean = fails || ended;
    fails = off && (nest > fd || seps[n] === "&&" || seps[n] === "|");
    if (!off && seg[0] === "set" && seg.slice(1).some((w, k) => /^-[a-z]*e[a-z]*$/u.test(w) || w === "errexit" && seg[k] === "-o")) errexit = true;
    const from = out.length;
    let i = seg[0] === "export" ? 1 : 0;
    const sets: [string, string][] = [];
    for (let m: RegExpExecArray | null; i < seg.length && (m = ASSIGN.exec(seg[i])); i++) sets.push([m[1], m[2]]);
    //   Only a step of nothing but values sets them (`X=1 cmd` sets X for cmd alone) / 値だけの段だけが値を入れる
    if (i === seg.length || seg[0] === "export") for (const [k, v] of sets) if (!off) vars.set(k, expandWord(v, vars));
    //   A command whose name `$(…)` prints (`$(printf %s 'git push') origin main`): what runs is not known, the command cannot be read
    //   (2026-12-21, review C2) / 名を `$(…)` が出す命令: 何が走るか分からないので、命令は読めない（2026-12-21、査読 C2）
    //   When what it prints may be a git push (`eval "$(echo git push)"`), it is read as a push of the branch checked out, with the trunks
    //   named after it, the stopping side / 出す物が git push でありうるとき（`eval "$(echo git push)"`）は、今いる枝の push と、後ろに名指した本線として読む（止める側）
    const named = /^\$\{__S(\d+)\}$/u.exec(seg[i] ?? "");
    if (named) {
      if (!/(?<![\p{L}\p{N}_-])git(?![\p{L}\p{N}_-])[^;&|\n]*?(?<![\p{L}\p{N}_-])push(?![\p{L}\p{N}_-])/u.test(subs[Number(named[1])]?.[2] ?? "")) return null;
      const more = seg.slice(i + 1).filter((w) => TRUNK.has(w));
      out.push({ dir, branches: [null], deletes: [], ...(more.length ? { trunkMore: more } : {}), ...(off ? { run: false as const } : {}), ...(lost ? { lost: true as const } : {}) });
      continue;
    }
    const head = (seg[i] ?? "").split("/").pop()!.toLowerCase();
    if (!off && (head === "cd" || head === "pushd")) {
      const t = seg[i + 1];
      const p = t === undefined || [";", "&&", "||", "|", "&"].includes(t) ? homedir() : t === "-" ? null : expandWord(t, vars);
      if (p) {
        const q = p.startsWith("/") ? p : pyJoin(dir, p);
        if (pyIsdir(q)) dir = q;
        if (dir === q) lost = false;
        else if (!made) { fails = seps[n] === "&&"; fd = nest; ended = errexit && (seps[n] === ";" || seps[n] === "\n"); }
        //   Only after a clone, init or worktree can the new dir be another repo (2026-12-21, review C3): after `mkdir -p sub` the dir is in
        //   the repo of its nearest dir that is there, whose branch is read (none outside a repo) / 別の repo になりうるのは clone・init・worktree の後だけ
        //   （2026-12-21、査読 C3）。`mkdir -p sub` の後の dir は、在るいちばん近い親の dir の repo の中なので、その枝を読む（repo の外なら無い）
        else if (!cloned) { let a = dirname(q); while (a !== dirname(a) && !pyIsdir(a)) a = dirname(a); dir = a; }
        else lost = true;   // a dir an earlier step may make: not known (review B8) / 前の段が作りうる dir: 分からない（査読 B8）
      }
      //   A value not known (`cd $REPO`, `cd "$(git rev-parse --show-toplevel)"`, `cd -`): the dir stays, the stopping side (review C3) /
      //   分からない値（`cd $REPO`・`cd "$(git rev-parse --show-toplevel)"`・`cd -`）: dir はそのまま（止める側、査読 C3）
    }
    if (!off && i < seg.length && !(NO_DIR.has(head) || (head === "git" || head === "gh") && !seg.some((w) => GIT_MAKES_DIR.has(w)))) made = true;
    if (!off && (head === "git" || head === "gh") && seg.some((w) => GIT_MAKES_DIR.has(w) && w !== "submodule")) cloned = true;
    for (const w of seg) for (const m of w.matchAll(/\$\{__S(\d+)\}/gu)) {
      if (!subs[Number(m[1])]) continue;   // typed as it is: a value not known / そのまま打たれた名: 分からない値
      const got = pushSteps(subs[Number(m[1])][2], dir, depth + 1, new Map(vars));
      if (got === null) return null;
      out.push(...got);
    }
    for (const inner of payloads(seg.slice(i))) {
      const got = pushSteps(back(inner), dir, depth + 1, new Map(vars));
      if (got === null) return null;
      out.push(...got);
    }
    //   Anywhere in the step, as findWords looks; `$GIT push` is a push of the branch checked out /
    //   findWords と同じく段のどこでも。`$GIT push` は今いる枝の push
    for (let k = i; k < seg.length; k++) {
      const w = seg[k];
      if (w.startsWith("$") && (seg[k + 1] ?? "").toLowerCase() === "push") { out.push({ dir, branches: [null], deletes: [] }); break; }
      if ((w.split("/").pop() || w).toLowerCase() !== "git") continue;
      const st = gitPush(seg.slice(k + 1), dir, vars);
      if (st) { out.push(st); break; }
    }
    if (off) for (let k = from; k < out.length; k++) out[k] = { ...out[k], run: false };
    if (lost) for (let k = from; k < out.length; k++) out[k] = { ...out[k], lost: true };
  }
  //   The message names the destination as it was written / 知らせには、書かれたとおりの宛先を出す
  return out.map((x) => (x.trunkMore ? { ...x, trunkMore: x.trunkMore.map(back) } : x));
}

//   The forms that print the dir they run in, or its repo's top / 走る dir か、その repo の頂を出す形
const HERE_FORM = /^\s*(?:pwd(?:\s+-[LP])?|git\s+rev-parse\s+--show-toplevel)\s*$/u;
//   The forms that make a new dir in the temp dir / 一時の置き場に新しい dir を作る形
const TMP_FORM = /^\s*mktemp\s+-d(?:\s+-t\s+\S+)?\s*$/u;
//   The forms that only print the branch checked out / 今いる枝を出すだけの形
const CUR_FORM = /^\s*git\s+(?:branch\s+--show-current|rev-parse\s+--abbrev-ref\s+HEAD|symbolic-ref\s+--short\s+HEAD)\s*$/u;

/** The outermost `$(…)` (and `$((…))`) and backquotes outside single quotes, as [start, end, what runs inside]; null when one is left
 *  open / 一重引用の外の、いちばん外の `$(…)`（と `$((…))`）と逆引用符。[始め, 終わり, 中で走る物]。閉じないものがあれば null */
export function substitutions(s: string): [number, number, string][] | null {
  const out: [number, number, string][] = [];
  let q = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q === "'") { if (c === "'") q = ""; continue; }
    if (c === "\\") { i++; continue; }
    if (c === '"') { q = q ? "" : '"'; continue; }
    if (c === "'" && !q) { q = "'"; continue; }
    if (c === "$" && s[i + 1] === "(") {
      let d = 0, j = i + 1, qq = "";
      for (; j < s.length; j++) {
        const e = s[j];
        if (qq === "'") { if (e === "'") qq = ""; continue; }
        if (e === "\\") { j++; continue; }
        if (qq) { if (e === qq) qq = ""; continue; }
        if (e === "'" || e === '"') { qq = e; continue; }
        if (e === "(") d++;
        else if (e === ")" && --d === 0) break;
      }
      if (j >= s.length) return null;
      out.push([i, j + 1, s.slice(i + 2, j)]);
      i = j;
      continue;
    }
    if (c === "`") {
      let j = i + 1;
      for (; j < s.length && s[j] !== "`"; j++) if (s[j] === "\\") j++;
      if (j >= s.length) return null;
      out.push([i, j + 1, s.slice(i + 1, j)]);
      i = j;
    }
  }
  return out;
}

//   `git … push` by its spelling, outside the bodies of heredocs that are not run by a shell. A command where fewer pushes are read
//   than spelled (`bash <<EOF` with a push in its body, `timeout 9 bash -c '… push'`) is judged as before (2026-11-21, the review) /
//   shell に渡さない heredoc の本文の外の `git … push` の綴り。綴りより読めた push が少ない命令は、前と同じに判じる（2026-11-21、査読）
export const PUSH_ANY = new RegExp(`${NB}git${NA}[^;&|\\n]*?${S}push${NA}`, "gu");
/** The command with the heredoc bodies that do not go to a shell masked. Until 2026-12-16 only git's bodies were masked
 *  (`git commit -F - <<EOF`) and every other body counted (2026-11-21, the second safety review). 2026-12-16 (the owner's choice): a
 *  body is masked **only when `cat` or `tee` writes it to a file and nothing else** (`cat > f <<EOF`, `cat <<EOF > f`, `tee f <<EOF`).
 *  A command that wrote a test fragment with `cat > f <<'EOF'` and ran it was stopped for the test input `git -C <d> push public b` in
 *  the body; a file written and run later is no push of this command. Any other body is read (the review: `cat <<EOF | /bin/bash`,
 *  `source /dev/stdin <<EOF`, `python3 - <<EOF` run it) /
 *  殻に渡らない heredoc の本文を伏せた命令。2026-12-16 までは git の本文（`git commit -F - <<EOF`）だけを伏せ、ほかの本文は数えていた
 *  （2026-11-21、安全の向きの再査読）。2026-12-16（オーナーの決め）: 本文を伏せるのは、**`cat` か `tee` が file に書くだけの形**のときだけ
 *  （`cat > f <<EOF`・`cat <<EOF > f`・`tee f <<EOF`）。`cat > f <<'EOF'` で試験の断片を書いて走らせる命令が、本文の試験の入力
 *  `git -C <d> push public b` で止まった。書いて後で走らせる file は、この命令の push でない。ほかの本文は読む（査読: `cat <<EOF | /bin/bash`・
 *  `source /dev/stdin <<EOF`・`python3 - <<EOF` は本文を走らせる） */
//   **A list of the forms allowed, not of the forms stopped** (2026-12-16, the third review: closing one form at a time left
//   `cat <<EOF >\` with `>(sh)` on the next line). The marker line, before `<<` and after the word, must be nothing but these:
//   `cat` or `tee` (its options such as `-a` read as plain names: they run nothing), `>` or `>>` with a plain file name (no `(`, `\`, `|`, `;`, `&`, backquote, quote, `<`, `>`), and the
//   word. And the line before must not end in `\` (the line goes on from there) /
//   **止める形でなく、許す形の一覧**（2026-12-16、3 巡目の査読: 1 形ずつ塞ぐと `cat <<EOF >\` の次の行の `>(sh)` が残った）。`<<` の行の前と
//   区切りの語の後は、次のものだけ: `cat` か `tee`（`-a` などの旗はふつうの名と同じに読む。何も走らせない）、`>` か `>>` とふつうの file の名（`(`・`\`・`|`・`;`・`&`・逆引用符・引用符・`<`・`>`
//   を含まない）、区切りの語。前の行が `\` で終わる形も許さない（そこから行が続く）
//   `$X` and `${X}` stand in a file name (2026-12-21: `cat >> $R/notes.txt <<'EOF'` writes a file the same); `$(` does not, as `(` is left out /
//   `$X`・`${X}` は file の名に立ってよい（2026-12-21: `cat >> $R/notes.txt <<'EOF'` も file に書く）。`(` を外してあるので `$(` は立たない
const FILE_NAME = String.raw`[^\s()\\|;&\x60'"<>]+`;
const TO_FILE = String.raw`>>?[ \t]*${FILE_NAME}`;
const CAT_BEFORE = new RegExp(String.raw`^[ \t]*cat(?:[ \t]+${TO_FILE})?[ \t]*$`, "u");
const TEE_BEFORE = new RegExp(String.raw`^[ \t]*tee(?:[ \t]+${FILE_NAME})+[ \t]*$`, "u");
const AFTER_OK = new RegExp(String.raw`^(?:[ \t]+${TO_FILE})?[ \t]*$`, "u");
//   `git commit -F - <<EOF` (a message, masked since 2026-11-21) / コミットの文（2026-11-21 から伏せている）
const GIT_BEFORE = new RegExp(String.raw`^[ \t]*git[ \t]+commit(?:[ \t]+[^\s()\\|;&$\x60<>]+)*[ \t]*$`, "u");
export function writesFileOnly(cmd: string, at: number, rest: string): boolean {
  const start = cmd.lastIndexOf("\n", at - 1) + 1;
  if (start > 0 && cmd[start - 2] === "\\") return false;   // the line goes on from the one before / 前の行から続く
  //   Only the step the marker stands in: `mkdir -p d && cat > d/f <<'EOF'` writes a file the same as a line of its own (2026-12-21: the
  //   replay stopped a command whose body, written to a test file, held `git push` as text) /
  //   区切りの語が立つ段だけを見る: `mkdir -p d && cat > d/f <<'EOF'` も、1 行だけの形と同じく file に書く（2026-12-21: 試験の file に書く本文に
  //   `git push` の字があった命令を、流し直しが止めた）
  const before = cmd.slice(start, at).replace(/^.*(?:&&|\|\||;)/su, "");
  if (!AFTER_OK.test(rest)) return false;
  if (CAT_BEFORE.test(before)) return />/u.test(before + rest);   // cat writes a file only with `>` / cat は `>` があるときだけ file に書く
  if (TEE_BEFORE.test(before)) return true;
  return GIT_BEFORE.test(before) && /^[ \t]*$/u.test(rest);
}
export function maskDataBodies(cmd: string): string {
  let out = "";
  let last = 0;
  for (const h of cmd.matchAll(HEREDOC)) {
    if (!writesFileOnly(cmd, h.index!, h[2])) continue;
    const [a, b] = h.indices![3]!;
    out += cmd.slice(last, a) + cmd.slice(a, b).replace(/[^\n]/g, " ");   // code units, so places do not move / 符号単位。位置は動かない
    last = b;
  }
  return out + cmd.slice(last);
}

/** The [start, end) of the heredoc bodies that are read (not written to a file only) / 読む heredoc の本文（file に書くだけでない）の [始め, 終わり) */
function readBodies(cmd: string): [number, number][] {
  return [...cmd.matchAll(HEREDOC)].filter((h) => !writesFileOnly(cmd, h.index!, h[2])).map((h) => h.indices![3]! as [number, number]);
}

//   A quoted string handed to a shell: `bash -c '…'` (`-lc`, `-e -c`, `timeout 9 bash -c` too) or anywhere after `eval` in the step /
//   殻に渡る引用の文字列: `bash -c '…'`（`-lc`・`-e -c`・`timeout 9 bash -c` も）と、段の中の `eval` の後
const SHELL_C = /(?:^|[\s/])(?:bash|sh|dash|zsh|ksh|fish)\s+(?:\S+\s+)*?-[A-Za-z]*c[A-Za-z]*\s*$/u;
const EVAL = /(?:^|\s)eval\s/u;
/** **The command with what is only data masked** (2026-12-16): the heredoc bodies of maskDataBodies, and the quoted strings, except
 *  a string handed to `bash -c` / `sh -c` / `eval` and a double-quoted string holding `$(` or a backquote (it runs). A quote left open is
 *  not masked from there on. Used only to count and match the spelling of a push; the steps read the command as before /
 *  **データでしかない所を伏せた命令**（2026-12-16）: maskDataBodies の heredoc の本文と、引用符の中の文字列。ただし `bash -c`・`sh -c`・`eval` に
 *  渡る文字列と、`$(` か逆引用符を含む二重引用（走る）は伏せない。閉じない引用は、そこから先を伏せない。push の綴りを数えて当てるときだけ使い、
 *  段の読みは前と同じ命令を読む */
//   over: the end of a quote is found past the quotes of a `$(…)` inside it (`"$(dirname "$X")"`). The reading before 2026-12-25 does not /
//   over: 引用の終わりを、中の `$(…)` の引用を越えて探す（`"$(dirname "$X")"`）。2026-12-25 より前の読みは越えない
export function maskInert(cmd: string, over = false): string {
  const s = maskDataBodies(cmd);
  //   A body that is read is code (`python3 - <<EOF` with `os.system("git push")`): its quotes are not masked /
  //   読む本文はコード（`os.system("git push")` を含む `python3 - <<EOF`）。その中の引用は伏せない
  const bodies = readBodies(cmd);
  let out = "";
  let step = 0;
  for (let i = 0; i < s.length; i++) {
    const body = bodies.find(([a, b]) => i >= a && i < b);
    if (body) { out += s.slice(i, body[1]); i = body[1] - 1; continue; }
    const c = s[i];
    if (c === "\\") { out += s.slice(i, i + 2); i++; continue; }
    if (c === "\n" || c === ";" || c === "&" || c === "|" || c === "(") { out += c; step = out.length; continue; }
    if (c !== "'" && c !== '"') { out += c; continue; }
    const j = quoteEnd(s, i, s.length, false, over) - 1;
    if (j < 0) return out + s.slice(i);   // left open / 閉じていない
    const inner = s.slice(i + 1, j);
    const prefix = out.slice(step);
    //   `\$(` and `` \` `` inside double quotes are plain text, nothing runs (2026-12-21) / 二重引用の中の `\$(`・`` \` `` はただの字で、何も走らない
    const keep = SHELL_C.test(prefix) || EVAL.test(prefix) || (c === '"' && /(?<!\\)(?:\\\\)*(?:\$\(|`)/u.test(inner));
    out += c + (keep ? inner : inner.replace(/[^\n]/gu, " ")) + c;
    i = j;
  }
  return out;
}

//   The words gh takes in these forms: the repo, the fields read, the exit status, and where the output goes /
//   これらの形で gh が取る語: repo・読む欄・終わりの状態・出力の向け先
const GH_OPT = String.raw`(?:[ \t]+(?:--repo[ =]\S+|-R[ \t]+\S+|--json[ \t]+\S+|--jq[ \t]+\S+|-q[ \t]+\S+|--exit-status|(?:-i|--interval)[ \t]+\d+|[12]?>(?:&[12]|[ \t]*/dev/null)))*`;
const GH_CANCEL = String.raw`gh[ \t]+run[ \t]+cancel[ \t]+(\d+)` + GH_OPT;
const GH_WATCH = String.raw`gh[ \t]+run[ \t]+watch[ \t]+(\d+)` + GH_OPT;
const GH_UNTIL = String.raw`until[ \t]+\[[ \t]+"\$\(gh[ \t]+run[ \t]+view[ \t]+(\d+)` + GH_OPT + String.raw`\)"[ \t]+=[ \t]+completed[ \t]+\];[ \t]*do[ \t]+sleep[ \t]+\d+;[ \t]*done`;

/** The CI runs the command really cancels or waits for before anything else: only **three forms at the head of the command**,
 *  `gh run cancel N … &&`, `gh run watch N … &&`, and `until [ "$(gh run view N …)" = completed ]; do sleep K; done` (a
 *  `gh run cancel N;` may come before it). A wait that gives up, runs in the background, under a condition or in a function does not
 *  count (2026-11-21, a second judge's reading and the two safety reviews) /
 *  命令が本当に先に取り消すか待つ CI の番号: **命令の頭の 3 つの形だけ**。`gh run cancel N … &&`・`gh run watch N … &&`・
 *  `until [ "$(gh run view N …)" = completed ]; do sleep K; done`（前に `gh run cancel N;` があってもよい）。諦める待ち・後ろで走らせる形・
 *  条件や関数の中は数えない（2026-11-21、2 人目の判じと安全の向きの査読 2 回） */
export function settledRuns(c: string): Set<string> {
  const lead = c.replace(/^\s+/u, "");
  const ids = new Set<string>();
  const cancelled = new RegExp(`^${GH_CANCEL}[ \\t]*&&`, "u").exec(lead);
  const watched = new RegExp(`^${GH_WATCH}[ \\t]*&&`, "u").exec(lead);
  const waited = new RegExp(`^(?:${GH_CANCEL}[ \\t]*(?:&&|;|\\n)[ \\t]*)?${GH_UNTIL}[ \\t]*(?:;|&&|\\n)`, "u").exec(lead);
  for (const m of [cancelled, watched]) if (m) ids.add(m[1]);
  if (waited) ids.add(waited[2]);
  return ids;
}

// ---- the gate's own pieces / 門の部品 ----

/** MAYNAE_PUSH_LOOKBACK (Python's int(); default 200) / 見るマージの数 */
export function lookback(): number {
  return pyInt(process.env.MAYNAE_PUSH_LOOKBACK || "200");
}

/** The CI runs **still running** on the branch, or null when it cannot judge (no origin, gh missing, failed, slow) /
 *  その枝でまだ走っている CI の数。判定できなければ null */
export function runningRuns(cwd: string, branch: unknown): number | null {
  const ids = runningRunIds(cwd, branch);
  return ids === null ? null : ids.length;
}

/** The ids of those runs (an id missing from gh's answer is "?", which nothing settles) / その走行の番号 */
export function runningRunIds(cwd: string, branch: unknown): string[] | null {
  if (falsy(branch) || ["main", "master", "HEAD"].includes(branch as string)) return null;
  const og = originRepo(cwd);
  if (!og[1]) return null;
  let r: Ran;
  try {
    r = pyRun(["gh", "run", "list", "--branch", branch, "--repo", og.join("/"), "--json", "status,databaseId"], cwd, 25);
  } catch (e) {
    if ((e as PyErr).kind === "os" || (e as PyErr).kind === "sub") return null;
    throw e;
  }
  if (r.status !== 0) return null;
  let rows: unknown;
  try { rows = JSON.parse(r.stdout || "[]"); } catch { return null; }
  const ids: string[] = [];
  for (const x of pyIter(rows)) {
    if (eqStr(pyGet(x, "status"), "completed")) continue;
    const id = pyGet(x, "databaseId");
    ids.push(typeof id === "number" || typeof id === "string" ? String(id) : "?");
  }
  return ids;
}

/** Whether the branch was ever merged into main: [result or null, merges seen] / 一度でも main にマージされたか: [結果か null, 見た数] */
export function mergedAlready(cwd: string, branch: unknown, look: number): [boolean | null, number] {
  if (falsy(branch) || ["main", "master", "HEAD"].includes(branch as string)) return [null, 0];
  const b = branch as string;
  if (git(cwd, "rev-parse", "--verify", "--quiet", `refs/remotes/origin/${b}`) === null) return [null, 0];
  if (git(cwd, "rev-parse", "--verify", "--quiet", "refs/remotes/origin/main") === null) return [null, 0];
  const out = git(cwd, "log", "--merges", `--max-count=${look}`, "--format=%s", "origin/main");
  if (out === null) return [null, 0];
  const subjects = out.split("\n").filter((x) => pyStrip(x));
  //   **By the branch name**, ending exactly at it (`-2` and the like are not taken for it) / 枝の名前ちょうどで終わる
  const esc = b.replace(/[\\^$.*+?()[\]{}|/]/gu, "\\$&");
  const pat = new RegExp(`from${S}+${NS}+?/${esc}${S}*$`, "u");
  for (const sub of subjects) if (pat.test(sub)) return [true, subjects.length];
  return [false, subjects.length];
}

/** The **contents** as one key, the same count as the local CI tool that writes the stamp: sha256 of each tracked path and of its file's sha256 /
 *  いまの中身を 1 つの印にする（印を書く手元の CI の道具と同じ数え方） */
export function contentKey(root: string): string | null {
  let out: Buffer;
  try {
    out = pyRun(["git", "ls-files", "-z"], root, 30, false).raw;
  } catch { return null; }
  if (!out.length) return null;
  const h = createHash("sha256");
  let start = 0;
  for (let i = 0; i <= out.length; i++) {
    if (i < out.length && out[i] !== 0) continue;
    const name = out.subarray(start, i);
    start = i + 1;
    if (!name.length) continue;
    h.update(name);
    utf8Check(name);                                   // name.decode(): not caught, as in Python / Python と同じく受けない
    let body: Buffer | null = null;
    try { body = readFileSync(pyJoin(root, UTF8.decode(name))); } catch { body = null; }
    h.update(body === null ? Buffer.from("?") : createHash("sha256").update(body).digest());
  }
  return h.digest("hex");
}

/** **The repository this gate lives in**: up from the gate's folder, at most 12 steps / この機構が住むリポジトリ（12 段まで） */
export function ownRepo(): string | null {
  let r = dirname(fileURLToPath(import.meta.url));
  for (let k = 0; k < 12; k++) {
    if (pyExists(pyJoin(r, ".git"))) return r;
    const up = pyDirname(r);
    if (up === r) return null;
    r = up;
  }
  return null;
}

/** JSON.parse that also takes NaN, Infinity and -Infinity outside strings, as Python's json.loads does /
 *  Python の json.loads と同じく、文字列の外の NaN・Infinity・-Infinity も読む */
export function pyJsonParse(t: string): unknown {
  const tag = `\u0000py${Math.random().toString(36).slice(2)}:`;
  const marked = t.replace(/"(?:[^"\\]|\\.)*"|-?Infinity|NaN/gu, (m) => (m[0] === '"' ? m : JSON.stringify(tag + m)));
  return JSON.parse(marked, (_k, v) => (typeof v === "string" && v.startsWith(tag) ? Number(v.slice(tag.length)) : v));
}
// ---- the repo's settings file / repo の設定 file ----

//   The settings file at a tree's root: the first of these names that is a file. MAYNAE_CONFIG_NAMES adds names (comma-separated) next
//   to maynae.json, read on each call; a name with "/" or ".." is dropped (a name at the root, not a path). The same reading as
//   branch-guard (2026-12-04: a product that kept its old settings name could not give push-guard its "ci" key) /
//   木の根の設定 file。先に在る名前を読む。MAYNAE_CONFIG_NAMES は maynae.json の隣に名前を足す（カンマ区切り。呼ぶたびに読む）。「/」「..」を
//   含む名前は捨てる（根の名前で、道ではない）。branch-guard と同じ読み方（2026-12-04: 古い設定の名前のままの製品が、push-guard に
//   "ci" の鍵を渡せなかった）
const configNames = (): string[] => ["maynae.json", ...(process.env.MAYNAE_CONFIG_NAMES ?? "").split(",").map((s) => s.trim())
  .filter((s) => s && !s.includes("/") && !s.includes(".."))];
/** The repo's settings at `top`: {} when there is no file, or it is not a JSON object / 根の設定。file が無い・object でなければ {} */
export function repoConfig(top: string): Payload {
  if (!top) return {};
  for (const n of configNames()) {
    const p = pyJoin(top, n);
    if (!pyIsfile(p)) continue;
    let j: unknown;
    try { j = pyJsonParse(UTF8.decode(readFileSync(p))); } catch { return {}; }
    return isDict(j) ? j : {};
  }
  return {};
}

function main(d: Payload): void {
  const event = falsy(d.hook_event_name) ? "" : d.hook_event_name;
  const stopActive = !falsy(d.stop_hook_active);

  // ---- The end of a turn: **commits not pushed miss the merge** (2026-08-24) / 終了点 —— 押していない commit が、マージに間に合わない ----
  if (event === "Stop" || event === "SubagentStop") {
    if (stopActive) return;
    const cwd0 = falsy(d.cwd) ? process.cwd() : d.cwd;
    let root: unknown = null;
    for (const c of [cwd0, ownRepo()]) {
      if (!falsy(c) && git(c, "rev-parse", "--show-toplevel")) {
        root = c;
        break;
      }
    }
    if (falsy(root)) {
      record(d, "skip", "no_repo");
      return;
    }
    const br = pyStrip(git(root, "rev-parse", "--abbrev-ref", "HEAD") || "");
    if (!br || ["HEAD", "main", "master"].includes(br)) {
      record(d, "skip", "on_trunk", { branch: br });
      return;
    }
    const ahead = pyStrip(git(root, "rev-list", "--count", `origin/${br}..HEAD`) || "");
    if (!DIGITS.test(ahead) || pyInt(ahead) === 0) {
      record(d, "pass", "nothing_held", { branch: br, ahead });   // **the passing step is kept too** / 通した段も残す
      return;
    }
    //   **`--repo`** (2026-09-03): without it gh reads the default repository, the upstream in a fork / 渡さないと fork では上流を見る
    const og = originRepo(root);
    const rf = og[1] ? ["--repo", og.join("/")] : [];
    //   **Draft PRs are not counted** (2026-10-14, the maintainer's choice) / 下書きの PR は数えない
    let prs: string[] | null;
    let drafts: string[] = [];
    try {
      const r = pyRun(["gh", "pr", "list", "--head", br, "--state", "open", "--json", "number,isDraft", ...rf], root as string, 15);
      const all: unknown = r.status === 0 ? JSON.parse(r.stdout) : null;
      if (all === null) prs = null;
      else {
        const items = pyIter(all);
        prs = [];
        for (const p of items) if (falsy(pyGet(p, "isDraft"))) prs.push(pyStr(itemNumber(p)));
        for (const p of items) if (!falsy(pyGet(p, "isDraft"))) drafts.push(pyStr(itemNumber(p)));
      }
    } catch {
      prs = null;
    }
    if (prs === null) {
      record(d, "pass", "pr_unknown", { branch: br, ahead });   // **cannot judge: pass** / 判定できないときは通す
      return;
    }
    if (!prs.length && drafts.length) {
      record(d, "pass", "held_draft_only", { branch: br, ahead, prs: drafts });
      return;
    }
    if (!prs.length) {
      record(d, "pass", "held_no_pr", { branch: br, ahead });
      return;
    }
    record(d, "deny", "held", { branch: br, ahead, prs });
    deny(text("push-guard.held", { ahead, pr: prs[0], branch: br }));
    return;
  }

  if (event !== "PreToolUse" || d.tool_name !== "Bash") {
    record(d, "skip", "not_applicable");
    return;
  }

  const ti = falsy(d.tool_input) ? {} : d.tool_input;
  const cmd0 = pyGet(ti, "command");
  const cmd = falsy(cmd0) ? "" : cmd0;
  //   `gh run rerun` first; it returns only when it stops (2026-12-04) / 先に `gh run rerun`。止めたときだけ返る
  if (typeof cmd === "string" && rerunGate(d, cmd, typeof d.cwd === "string" && d.cwd ? d.cwd : process.cwd())) return;
  const t = pushTargets(cmd, falsy(d.cwd) ? process.cwd() : d.cwd);
  //   **No direct push to the trunk** (2026-12-20): a public repo's main requires its checks, but the admin override is kept and an AI
  //   session's key holds the admin's rights, so a push to main lands past the checks. Looked at before the other rules, in any repository.
  //   **No word lets it through** (an `allow` in the command is written by the session that pushes); a person pushes from their own terminal /
  //   **本線へ直に押さない**（2026-12-20）: 公開の repo の main は check を必須にしているが、管理者の上書きは残してあり、AI のセッションの鍵は管理者の権限を
  //   持つので、main への push は check を飛ばして入る。ほかの規則より先に、どの repo でも見る。**どの語でも通さない**（命令の `allow` は押すセッションが書ける）。
  //   人が自分の端末で押す
  if (t.trunk?.length) {
    record(d, "deny", "trunk_push", { branch: t.trunk.join(",") });
    deny(text("push-guard.trunk_push", { target: t.trunk[0] }));
    return;
  }
  if (t.targets === null) {
    if (t.deleting === undefined) record(d, "skip", "not_push");
    else record(d, "skip", "not_push", { deleting: t.deleting });   // only deletes: nothing is written / 消すだけ。何も書かない
    return;
  }
  for (const [w, b] of t.targets) if (judgePush(d, w, b, cmd as string)) return;
}

/** **Where a command pushes**: the [dir, branch] pairs it writes, in order, or targets null when it is not a push (deleting: the
 *  branches it only deletes). Exported so that a product's own gate can judge the same pushes without reading the command again
 *  (2026-12-04: a product gate that checks deferred tests before a push) /
 *  **命令がどこへ押すか**: 書き込む [dir, 枝] の組を順に。push でなければ targets は null（deleting: 消すだけの枝）。製品が自分の門で、
 *  命令を読み直さずに同じ押しを判じられるように外へ出す（2026-12-04: 押す前に持ち越しの試験を見る製品の門） */
//   trunk (2026-12-20): the trunk branches the command writes for real (not `--dry-run`): pushed, deleted, or `--all` (written as "--all").
//   Only there when not empty / trunk: 命令が本当に書く本線の枝（`--dry-run` でない）。押す・消す・`--all`（"--all" と書く）。空なら欄ごと無い
//   **Read twice, and a trunk that either reads counts** (2026-12-25, owner). One reader in place of the older patterns missed forms they stopped
//   (reviews 2 and 3 of the change), so the older reading stays as it was and the reader of git's own flags is added on top of it. The dirs and
//   branches are the older reading's; the newer one's are used when the older one reads no push /
//   **2 通りに読み、どちらかが本線と読めば数える**（2026-12-25、オーナー）。前の型を 1 つの読み手に替えたら、前は止めていた形を見逃した（査読 2・3 巡目）。
//   前の読みはそのまま残し、git 自身の旗を読む読み手をその上に足す。dir と枝は前の読みの物で、前の読みが push を読まないときだけ新しい読みの物
type Pushed = { targets: [string, string | null][] | null; deleting?: string[]; trunk?: string[] };
export function pushTargets(cmd: unknown, cwd0: unknown): Pushed {
  const a = readPushes(cmd, cwd0, false), b = readPushes(cmd, cwd0, true);
  const trunk = [...new Set([...a.trunk ?? [], ...b.trunk ?? []])];
  return { ...(a.targets || a.deleting ? a : b), ...(trunk.length ? { trunk } : {}) };
}
function readPushes(cmd: unknown, cwd0: unknown, flags: boolean): Pushed {
  const spelled = (s: string): boolean => flags ? flaggedPushes(s).length > 0 : PUSH_LOOSE.test(s) || new RegExp(GIT_C_PUSH.source, "u").test(s);
  //   **Unwrapped before matching** (2026-09-04; the same reason as pr-guard) / ほどいてから当てる
  //   The steps skip every heredoc body by themselves; the spelling is counted and matched with the data masked (2026-12-16) /
  //   段は heredoc の本文をどれも自分で飛ばす。綴りはデータを伏せて数え、当てる（2026-12-16）
  let hit = commandHit(cmd, ["git", "push"]);
  const c = cmd as string;
  const inert = maskInert(c, flags);
  let cwd: unknown = cwd0;
  let steps = hit === null || typeof cwd !== "string" ? null : pushSteps(c, cwd);
  if (steps !== null && steps.length < [...inert.matchAll(PUSH_ANY)].length) steps = null;
  //   `git -C X push` (2026-10-20): the words do not stand side by side, so commandHit misses it. Read by the steps; the spelling is
  //   matched only when the command cannot be read, so the words of a heredoc's body are not a push (2026-11-21) /
  //   語が並ばないので commandHit では当たらない。段で読む。綴りで当てるのは命令が読めないときだけ（heredoc の本文の語は push でない、2026-11-21）
  //   2026-12-16: both read the masked command; a push spelled but not read (`timeout 9 bash -c 'git push'`, `bash <<EOF`) is a push /
  //   2026-12-16: どちらも伏せた命令を読む。綴りは在るのに読めない push（`timeout 9 bash -c 'git push'`・`bash <<EOF`）は push
  if (hit === null || steps === null) hit = !!hit || spelled(inert);
  else hit = hit || steps.length > 0;
  if (!hit) return { targets: null };
  //   A push that does not run is not judged (2026-12-21); when every push read is one, or none is read and none is spelled outside the
  //   data, the command pushes nothing (a heredoc body written to a file named `git push` in its text) /
  //   走らない push は判じない（2026-12-21）。読めた push が全部それか、読めた push が無くデータの外に綴りも無ければ、命令は何も押さない
  //   （file に書く heredoc の本文に `git push` の字があった）
  if (steps !== null) {
    const runs = steps.filter((s) => s.run !== false);
    if (!runs.length && (steps.length || !spelled(inert))) return { targets: null };
    steps = runs;
  }
  if (steps !== null && steps.length) {
    const deletes = steps.flatMap((s) => s.deletes);
    const seen = new Set<string>();
    const targets = steps.flatMap((s) => s.branches.map((b) => [s.dir, b] as [string, string | null]))
      .filter(([w, b]) => !seen.has(w + "\u0000" + b) && !!seen.add(w + "\u0000" + b));
    const trunk = trunkOf(steps, c);
    const tr = trunk.length ? { trunk } : {};
    if (!targets.length) return { targets: null, deleting: deletes, ...tr };
    return { targets: targets.map(([w, b]) => [w, b ?? currentBranch(w, c)] as [string, string | null]), ...tr };
  }

  //   `cd X && git push`: X first; a relative path from the session's cwd (2026-10-20) / X を優先。相対の道はセッションの cwd から
  //   A cd or -C to a dir that is not there leaves the dir unknown (lost) / 無い dir への cd・-C は、dir を分からなくする（lost）
  let lost = false;
  const into = (base: unknown, x: string): string | null => {
    const p0 = pyExpanduser(x.replace(/^['"]+|['"]+$/gu, ""));
    const p = p0.startsWith("/") ? p0 : pyJoin(base, p0);
    return pyIsdir(p) ? p : null;
  };
  for (const m of c.matchAll(CD)) {
    const p = into(cwd, m[1]);
    if (p !== null) cwd = p;
    else lost = true;
  }
  const base = cwd;
  //   **`git -C X push` pushes X's repo** (2026-10-20) / X の repo を押す
  if (flags) for (const x of flaggedPushes(c)) for (const [a, b] of x.dirs) cwd = into(cwd, c.slice(a, b)) ?? cwd;
  else for (const m of c.matchAll(GIT_C_PUSH)) {
    const p = into(cwd, m[1]);
    if (p !== null) cwd = p;
    else lost = true;
  }
  const br = currentBranch(cwd, c);   // a str here: git() failed on anything else / git() が型を確かめた
  //   Unreadable: the branch checked out, or a trunk spelled after the push word, the stopping side (2026-12-20) /
  //   読めないとき: 今いる枝か、push の語の後に綴られた本線（止める側）
  //   2026-12-21 (review B7, B8): the branch checked out counts only when a push stands at the head of a step (after a separator, a quote,
  //   `(`, a backquote, values and runners such as `timeout 9`), and the dir is known. A body that only holds the word as text (`"git push"`
  //   in a test file's lines) and a cd to a dir not there are no push of the branch checked out; a trunk named after the push still counts /
  //   2026-12-21（査読 B7・B8）: 今いる枝を数えるのは、push が段の頭に立ち（区切り・引用符・`(`・逆引用符・値・`timeout 9` などの走らせ役の後）、dir が
  //   分かるときだけ。字として語を持つだけの本文（試験の file の行の `"git push"`）や、無い dir への cd は、今いる枝の push でない。push の後に名指した
  //   本線は今までどおり数える
  //   With git's own flags read, each such push is judged by its own `-C`; a `-C` not resolved leaves out only its own push /
  //   git 自身の旗も読むときは、push ごとに自分の `-C` で見る。`-C` が解けない push だけを外す
  const dirs = lost || !flags ? [] : flaggedPushes(inert, HEAD_GIT).map((x) => x.dirs.reduce<unknown>((d, [a, b]) => d === null ? null : into(d, c.slice(a, b)), base));
  const heads = !flags ? (HEAD_PUSH.test(inert) && !lost ? [br] : []) : [...new Set(dirs)].filter((d) => d !== null).map((d) => currentBranch(d, c));
  const loose = [...inert.matchAll(TRUNK_LOOSE)].map((m) => m[1]);
  const trunk = [...new Set([...heads.filter((b): b is string => b !== null && TRUNK.has(b)), ...loose])];
  return { targets: [[cwd as string, br]], ...(trunk.length ? { trunk } : {}) };
}

//   **The trunk** (2026-12-20): main and master, the same names as the Stop check's on_trunk / **本線**: main と master（Stop の on_trunk と同じ名）
export const TRUNK = new Set(["main", "master"]);
//   A git at the head of a step: after the start, a separator, a quote, `(`, `$(` or a backquote, values, runners and their flags. HEAD_PUSH is
//   the older reading of the push after it; HEAD_GIT hands it to flaggedPushes /
//   段の頭の git: 始め・区切り・引用符・`(`・`$(`・逆引用符の後、値・走らせ役とその旗の後。その先の push を、HEAD_PUSH は前の読みで、HEAD_GIT は flaggedPushes で読む
const HEAD = String.raw`(?:^|[;&|\n(\x60'"])[ \t]*(?:(?:[A-Za-z_][A-Za-z0-9_]*=\S*|env|timeout|gtimeout|nice|nohup|command|exec|sudo|time|xargs|-\S+|\d\S*)[ \t]+)*(?:\S*/)?(?:git|\$\{?[A-Za-z_][A-Za-z0-9_]*\}?)`;
const HEAD_PUSH = new RegExp(HEAD + String.raw`(?:[ \t]+-(?:C|c)[ \t]+\S+|[ \t]+--?[A-Za-z][A-Za-z-]*(?:=\S*)?)*[ \t]+push${NA}`, "u");
const HEAD_GIT = new RegExp(HEAD + String.raw`(?=[ \t\\])`, "gu");
//   A trunk written after the push word in its step: `origin main`, `HEAD:main`, `+main`, `refs/heads/main` / 段の push の語の後に書いた本線
const TRUNK_LOOSE = new RegExp(`${NB}push${NA}[^;&|\\n]*?(?:${S}|:|\\+|(?:refs/)?heads/)(main|master)(?![\\p{L}\\p{N}_./-])`, "gu");

/** The trunk branches the read steps write for real: a step with `--dry-run` / `-n` writes nothing and is passed over; a branch not named
 *  is the one checked out; `--all` / `--branches` / `--mirror` count as "--all" (they push the trunk too) /
 *  読めた段が本当に書く本線の枝。`--dry-run`・`-n` の段は何も書かないので飛ばす。名指さない枝は今いる枝。`--all`・`--branches`・`--mirror` は "--all"（本線も押す） */
function trunkOf(steps: PushStep[], c: string): string[] {
  const out = new Set<string>();
  for (const s of steps) {
    if (s.dry) continue;
    if (s.every) out.add("--all");
    for (const b of s.branches) { const r = b ?? currentBranch(s.dir, c); if (r !== null && TRUNK.has(r) && (b !== null || s.cur !== false && !s.lost)) out.add(r); }
    for (const x of s.trunkMore ?? []) out.add(x);
    for (const x of s.deletes) if (TRUNK.has(x)) out.add(x);
  }
  return [...out];
}

/** The branch checked out in the dir, or **a branch made in the same command before the push** (2026-10-01), unless the branch moves
 *  between them / dir で今いる枝。**同じ命令の中で押す前に作った枝**があればそれ。間で押す枝が変わる形なら使わない */
function currentBranch(cwd: unknown, c: string): string | null {
  let branch: string | null = git(cwd, "rev-parse", "--abbrev-ref", "HEAD");
  const pre = maskHeredoc(c);
  const atPush = pre.indexOf("git push");
  const made = [...pre.matchAll(NEW_BRANCH)].filter((m) => atPush < 0 || m.index! < atPush);
  if (made.length) {
    const last = made[made.length - 1];
    if (!MOVES.test(pre.slice(last.index! + last[0].length, atPush >= 0 ? atPush : pre.length))) branch = last[1];
  }
  return branch;
}

/** Judge one branch pushed from one dir: true when it stopped / 1 つの dir から押す 1 つの枝を判じる。止めたら true */
function judgePush(d: Payload, where: string, branch: string | null, c: string): boolean {
  // ---- **Pass the same as CI locally before pushing** (2026-08-24); only repos whose settings file has `"ci"` (2026-12-02: a settings
  //   file alone no longer turns it on, so a repo without a local CI runner is not stopped on every push) /
  //   手元で CI と同じものを通してから押す。設定 file に `"ci"` が在る repo だけ（2026-12-02: file が在るだけでは効かせない。
  //   手元 CI の走らせ役が無い repo で、押しが全部止まらないように）
  const top = pyStrip(git(where, "rev-parse", "--show-toplevel") || "");
  const cfg = repoConfig(top);
  const hasCi = Object.hasOwn(cfg, "ci");

  const key = hasCi ? contentKey(where) : null;
  if (key !== null) {
    //   **A stamp per content key first** (2026-12-12): one shared ci-local.json is overwritten by the next repo's local CI, so a green
    //   run of one repo stopped the push of another. The key in the name is matched again below, so a stamp of other contents does
    //   not pass / **中身の鍵ごとの印を先に読む**（2026-12-12）: 共有の ci-local.json は次の repo の手元 CI で上書きされ、
    //   ある repo の緑が別の repo の押しを止めていた。名前の鍵は下でもう一度照らすので、別の中身の印では通らない
    const sd = stateDir();
    const byKey = pyJoin(sd, "ci-local", key + ".json");
    const stampPath = pyExists(byKey) ? byKey : pyJoin(sd, "ci-local.json");
    let st: unknown = null;
    try {
      if (pyExists(stampPath)) st = pyJsonParse(UTF8.decode(readFileSync(stampPath)));
    } catch { st = null; }
    if (st === null || !eqStr(pyGet(st, "key"), key) || falsy(pyGet(st, "ok"))) {
      const why = st === null ? "走らせていない" : !eqStr(pyGet(st, "key"), key) ? "この中身では走らせていない"
        : `落ちたまま（${pyStr(pyGet(st, "落ちた"))}段）`;
      record(d, "deny", "unchecked", { branch, why, key, stamp_key: st === null ? null : pyGet(st, "key") });
      deny(text("push-guard.unchecked", { why: st === null ? text("push-guard.why_not_run")
        : !eqStr(pyGet(st, "key"), key) ? text("push-guard.why_other_content")
        : text("push-guard.why_failed", { n: pyStr(pyGet(st, "落ちた")) }) }));
      return true;
    }
    //   **A stamp from a narrowed run is not a full run** (2026-08-26): counted, not stopped. Python wrote this row before the check
    //   above; the row comes only when the check passes, so the rows and their order are the same /
    //   絞って走らせた印は、数えるだけ。Python は上の照合より前に書いた。照合が通るときだけの行なので、行と順は同じ
    if (!falsy(pyGet(st, "fast"))) {
      record(d, "pass", "fast_stamp", { branch, "段": pyGet(st, "段"), "配布": pyGet(st, "配布"), "配布_不明": pyGet(st, "配布_不明"),
        stamp_at: pyGet(st, "at") });
    }
    //   **The key that was matched is kept** (2026-08-29) / 見た鍵を残す
    record(d, "pass", "checked", { branch, stamp_at: pyGet(st, "at"), "配布": pyGet(st, "配布"), "配布_不明": pyGet(st, "配布_不明"), key });
  } else {
    if (!hasCi) record(d, "skip", "no_ci_mirror", { branch });
    record(d, "pass", "key_unknown", { branch });
  }

  const [state, seen] = mergedAlready(where, branch, lookback());
  if (state === null) {
    record(d, "pass", "undecidable", { branch, merges_seen: seen });   // **cannot judge** / 判定できない
    return false;
  }
  if (!state) {
    record(d, "pass", "not_merged", { branch, merges_seen: seen });   // **with the denominator** / 分母つき
    return runsGate(d, where, branch, c);
  }

  record(d, "deny", "merged_branch", { branch, merges_seen: seen });
  deny(text("push-guard.merged_branch", { branch, branch_ref: pyStr(branch) }));
  return true;
}

/** **CI still running on the branch: hold and push once** (2026-08-22). Comes after `pass not_merged` /
 *  **まだ走っている CI が在れば、溜めてから押す**（2026-08-22）。`pass not_merged` の後 */
function runsGate(d: Payload, where: string, branch: string | null, c: string): boolean {
  const ids = runningRunIds(where, branch);
  if (ids === null) {
    record(d, "pass", "runs_unknown", { branch });
    record(d, "pass", "ok_after_runs", { branch, running: null });
    return false;
  }
  const live = ids.length;
  //   **Every running run cancelled or waited for first in the same command** (2026-11-21, a second judge's reading): the count was read
  //   before the command runs. Matched by the run's number, so cancelling another run does not pass /
  //   **走っている run を、同じ命令の中で先にすべて取り消すか待つ形は通す**（2026-11-21、2 人目の判じ）。数は命令の前に読んだもの。
  //   run の番号で照らすので、別の run を取り消しても通らない
  const settled = settledRuns(c);
  if (live > 0 && ids.every((i) => settled.has(i))) {
    record(d, "pass", "ok_after_runs", { branch, running: live, settled: ids });
    return false;
  }
  if (live > 0) {
    record(d, "deny", "ci_running", { branch, running: live });
    deny(text("push-guard.ci_running", { branch, live }));
    return true;
  }
  record(d, "pass", "ok_after_runs", { branch, running: live });
  return false;
}

/** `p["number"]` of a gh item (KeyError when absent; the caller's `except` takes it) / gh の項の `p["number"]` */
function itemNumber(p: unknown): unknown {
  if (!isDict(p) || !Object.hasOwn(p, "number")) throw pyError("KeyError", "'number'");
  return p.number;
}

export { main };

//   Run only as the entry (lib/gate.mts compares the real paths). A crash closes (lib/gate.mts run)
//   入口のときだけ走る（実の道で比べるのは lib/gate.mts）。落ちたら閉じる（lib/gate.mts の run）
if (isEntry(import.meta.url)) await run(HOOK, main);
