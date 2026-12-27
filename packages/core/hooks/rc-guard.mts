// rc-guard — **stop reading `$?` after a pipe whose last step cuts or filters.**
// rc-guard —— **切る・絞る道具で終わるパイプの後ろで `$?` を読むのを止める。**
//
//   Why. On 2026-08-22 we stepped on it: `python3 check_skill.py --all . | tail -4; echo "rc=$?"` printed rc=0, which was tail's exit
//   code; the real one was 3. The shell's `$?` is the exit code of the last step of a pipeline, so `| head` `| tail` `| grep` hide the rc
//   of the tool being measured. This is a kind of "absence looks like success": the reader cannot tell "no problem" from "not looked at".
//   なぜ。2026-08-22 にこちらが踏んだ。`python3 check_skill.py --all . | tail -4; echo "rc=$?"` が rc=0 と出たが、それは tail の終了値で、
//   本当は 3 だった。殻の `$?` はパイプの最後の要素の終了値なので、`| head` `| tail` `| grep` を挟むと、測っている当の道具の rc が消える。
//   族「不在が成功に見える」の一種（「異常なし」と「見ていない」を読む側が区別できない）。
//
//   Passes (the way out is not closed): `${PIPESTATUS[0]}` in bash, `${pipestatus[1]}` in zsh, `set -o pipefail`, or no pipe (write to a
//   file first, then read it).
//   In zsh `${PIPESTATUS[0]}` is empty, and this gate's own message used to recommend it: the reader got `rc=` with nothing after it
//   (December 2026: every one of the 4 cases whose output could be read). So in zsh that spelling is stopped with the right name. The shell is the one Claude Code
//   starts commands with ($CLAUDE_CODE_SHELL, else $SHELL). Only what that shell expands is looked at: single
//   quotes, comments, `\$` and the body of a heredoc with a quoted end word are for something else.
//   Stops only when the last step of the pipe is a cutting or filtering tool (2026-10-01): when the last step is the tool being measured
//   (`printf … | python3 gate.py; echo rc=$?`), `$?` is right. The `|` inside quotes does not go to the shell, so it is not a pipe
//   (2026-08-23: 4 of 13 stops were wrong, all for this). The body of a heredoc that only writes data (`cat > f <<'EOF'`) is not looked
//   at (2026-10-01: a letter that described the form was stopped).
//   On macOS it also stops `pgrep -c` covered with a default value (`2>/dev/null || echo 0`, `| xargs echo`): macOS's pgrep has no -c, so
//   it always printed 0 and a running process was reported as 0 (2026-08-24, found in another session). Not covering it is not stopped: the usage error
//   shows at once.
//   通す（逃げ道は塞がない）: bash の `${PIPESTATUS[0]}`・zsh の `${pipestatus[1]}`・`set -o pipefail`・パイプを使わない（file に落としてから読む）。
//   zsh では `${PIPESTATUS[0]}` は空になる。前はこの門の知らせがそれを勧めていて、`rc=` の後ろに何も出なかった（2026 年 12 月。出力を読めた
//   4 件の全部）。なので zsh ではこの綴りを、正しい名を添えて止める。殻は Claude Code が命令を走らせる物（$CLAUDE_CODE_SHELL、無ければ $SHELL）。
//   見るのは、その殻が展開する字だけ。単引用・注釈・`\$`・終わりの語を引用した heredoc の本文は、別の物に渡す字なので見ない。
//   止めるのは、パイプの最後が切る・絞る道具のときだけ（2026-10-01）。最後が測りたい道具そのもの（`printf … | python3 門.py; echo rc=$?`）
//   なら `$?` は正しい。引用符の中の `|` は殻に渡らないのでパイプではない（2026-08-23: 止めた 13 件のうち 4 件がこれで誤発火）。
//   データを書き出すだけの heredoc の本文（`cat > f <<'EOF'`）は見ない（2026-10-01: 形を説明した便を止めた）。
//   macOS では、既定値で覆った `pgrep -c`（`2>/dev/null || echo 0`・`| xargs echo`）も止める。macOS の pgrep に -c は無く、常に 0 が出て、
//   走っているプロセスを 0 本と報告した（2026-08-24、別の会話で見つかった）。覆っていなければ止めない（usage がすぐ出る）。
//
//   Moved from rc-guard.py to TS on 2026-10-30 (the tenth gate of the move). The judging did not change. Python's re on str was matched:
//   \s is Python's whitespace (PY_WS), "." does not match only "\n", \w and \b use Unicode letters and digits, \d is a Unicode decimal
//   digit, and str.isdigit() also takes the 128 digits that are not decimal (² ① and the like). Lengths and cuts count code points. The
//   heredoc masking (_base.mask_heredoc) and Python's shlex.split were brought into lib/gate.mts.
//   Differences left on purpose, none reachable from what Claude Code sends: a payload that is not an object (Python fell with a traceback
//   before its crash hook, rc 1; here it is an empty input), JSON with NaN or Infinity (Python reads it and falls as a crash, JSON.parse
//   cannot read it so it is passed as not ours; shared by every gate on lib/gate.mts), the type name in the crash text, and characters that are letters or digits only
//   in a newer Unicode than the Python's (Python 3.14 has Unicode 16, node 25 has 17: about 4,700 characters in \w, 10 in \d)
//   2026-10-30 に rc-guard.py から TS に移した（門の移し替えの 10 本目）。判定は変えていない。Python の str に対する re に合わせた:
//   \s は Python の空白（PY_WS）、「.」は「\n」だけを外す、\w と \b は Unicode の字と数字、\d は Unicode の 10 進の数字、str.isdigit() は
//   10 進でない数字 128 字（² ① など）も取る。長さと切り出しは符号位置で数える。heredoc の伏せ方（_base.mask_heredoc）と Python の
//   shlex.split は lib/gate.mts に移した。わざと残した違い（どれも Claude Code が送る入力からは届かない）: object でない入力（Python は落ちる
//   仕掛けの前に traceback で落ちて rc 1、こちらは空の入力）、NaN・Infinity を含む JSON（Python は読めて落ちたとして止め、JSON.parse は
//   読めないので管轄外として通す。lib/gate.mts を使う門すべてに共通）、落ちたときの文の型の名、Python より新しい Unicode でだけ字・数字になる字
//   （Python 3.14 は Unicode 16、node 25 は 17。\w で約 4,700 字、\d で 10 字）
//
// 発見者: こちら —— 4 回踏んで機構化（2026-08-17）。別の会話も独立に同形を報告
import { deny, falsy, isEntry, maskHeredoc, PY_WS, recorder, run, text, type Payload } from "./lib/gate.mts";

const HOOK = "rc-guard";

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
  "after_pipe",
  "escaped",
  "missing_flag",
  "no_question",
  "not_applicable",
  "ok",
  "zsh_pipestatus",
  "undeclared",            // a spelling outside the declaration / 宣言に無い綴りが来たとき
  "decision_undeclared",   // every gate declares the cross-cutting branches / 横断する枝は、どの門も宣言する
  "hook_crashed",
] as const;
export const record = recorder(HOOK, DECISIONS, RULES);   // exported for the contract test / 契約試験が払い出すため

const WS = `[${PY_WS}]`;
const W = "[\\p{L}\\p{N}_]";   // Python's \w on str / Python の str の \w
//   The step separators around `$?` / `$?` の直前のひとまとまりを取り出す区切り
const SEP = /\|\||&&|;|\n/u;
//   A pipe. `||` is a separator, not a pipe / パイプ。`||` は区切りであってパイプではない
const PIPE = /(?<!\|)\|(?!\|)/u;
//   The ways out: either one means the writer knows / 逃げ道。どれか 1 つでも在れば、書いた側は分かっている
const ESCAPE = /PIPESTATUS|pipefail/u;
const ZSH_ESCAPE = /pipestatus|PIPESTATUS|pipefail/u;
//   bash's name read by the shell itself (`\$` is for another shell) / 殻が自分で読む bash の名（`\$` は別の殻のため）
const BASH_NAME = /(?<!\\)\$\{?PIPESTATUS/u;
//   Read side by side with zsh's name, one of the two is right in either shell / zsh の名と並べて読むなら、どちらの殻でも片方が正しい
const ZSH_NAME = /(?<!\\)\$\{?pipestatus/u;
//   Quoted ranges; Python's "." does not match "\n" only / 引用符で囲まれた範囲。Python の「.」は「\n」だけを外す
const QUOTED = /'[^']*'|"(?:\\[^\n]|[^"\\])*"/gu;

//   Only when the last step of the pipe is a cutting or filtering tool (2026-10-01) / パイプの最後が切る・絞る道具のときだけ止める
const FILTERS = new Set(["head", "tail", "grep", "egrep", "fgrep", "rg", "ag", "sed", "awk", "gawk", "cut", "sort",
  "uniq", "wc", "tee", "tr", "jq", "xargs", "column", "fold", "nl", "fmt", "less", "more",
  "cat", "paste", "comm", "rev", "tac", "sponge",
  "ghead", "gtail", "gsed", "ggrep", "zgrep", "mawk", "nawk"]);
//   Words that only run the command after them (review): reading one as the head let `| command grep` through /
//   後ろの命令を走らせるだけの語（査読）。これを頭と読むと `| command grep` を通す
const WRAPPERS = new Set(["command", "builtin", "env", "nice", "nohup", "time", "exec", "sudo", "stdbuf", "timeout"]);

const STRIP = new RegExp(`^${WS}+|${WS}+$`, "gu");
const SPLIT_WS = new RegExp(`${WS}+`, "u");
//   str.isdigit(): Unicode decimal digits and the 128 digits that are not decimal / str.isdigit(): 10 進の数字と、10 進でない数字 128 字
const ISDIGIT = /^[\p{Nd}\u{b2}-\u{b3}\u{b9}\u{1369}-\u{1371}\u{19da}\u{2070}\u{2074}-\u{2079}\u{2080}-\u{2089}\u{2460}-\u{2468}\u{2474}-\u{247c}\u{2488}-\u{2490}\u{24ea}\u{24f5}-\u{24fd}\u{24ff}\u{2776}-\u{277e}\u{2780}-\u{2788}\u{278a}-\u{2792}\u{10a40}-\u{10a43}\u{10e60}-\u{10e68}\u{11052}-\u{1105a}\u{1f100}-\u{1f10a}]+$/u;

const basename = (p: string): string => p.slice(p.lastIndexOf("/") + 1);
const cp = (s: string, n: number): string => Array.from(s).slice(0, n).join("");   // Python's s[:n] / Python の s[:n]

//   A heredoc with a quoted end word: the shell hands its body on as it is / 終わりの語を引用した heredoc。殻は本文を字のまま渡す
const RAW_HEREDOC = /(?<!<)<<-?[ \t]*(['"\\])([\p{L}\p{N}_.-]+)\1?([^\n]*)\n(?:[^]*?\n)?\t*\2(?=[\n)]|$)/gu;
//   Shapes in which where a quote opens is not followed here: backquotes, a heredoc whose body the shell expands, `case` (its `a)`), quotes
//   inside `${…}`, `$'…'`, a comment right after `(`, `)`, `&` or `|` / 引用の始まりをここでは追わない形: バッククォート・殻が本文を展開する heredoc・`case`（その `a)`）・
//   `${…}` の中の引用符・`$'…'`・`(`・`)`・`&`・`|` のすぐ後ろの注釈
const UNFOLLOWED = /`|<<|\bcase\b|\$\{\w*[^\w}"'][^}"']*["']|\$'|[&|()]#/u;
/** What this shell expands: without the bodies of quoted heredocs, single quotes and comments. `"…"` and `$( )` nest: single quotes are
 *  plain characters right inside `"…"`, and quotes again inside its `$( )` /
 *  この殻が展開する字。引用付きの heredoc の本文・単引用・注釈を除く。`"…"` と `$( )` は入れ子になる: 単引用は、`"…"` のすぐ中ではただの字、
 *  その中の `$( )` では引用に戻る */
function expanded(cmd: string): string {
  const s = cmd.replace(RAW_HEREDOC, (_m, _q, _w, rest: string) => `${rest}\n`);
  //   Such a shape with a single quote or a comment: what is quoted is not certain, so nothing is said to be expanded (review) /
  //   そういう形に単引用か注釈が混ざると、どこが引用か言い切れないので、展開される字は無いとする（査読）
  if (UNFOLLOWED.test(s) && /['#]/u.test(s)) return "";
  const open: string[] = [];   // the open `"` and `(` / 開いている `"` と `(`
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i], quoted = open.at(-1) === '"';
    let end = -1;   // where the part left out ends / 除く所の終わり
    if (c === "\\") { out += s.slice(i, i + 2); i++; continue; }   // `\'` opens no quote / `\'` は引用を始めない
    if (c === '"') { if (quoted) open.pop(); else open.push(c); }
    else if (c === "(" && (!quoted || s[i - 1] === "$")) open.push(c);
    else if (c === ")" && open.at(-1) === "(") open.pop();
    else if (c === "'" && !quoted) end = s.indexOf("'", i + 1);
    else if (c === "#" && !quoted && /^$|[\s;]/u.test(s[i - 1] ?? "")) end = `${s}\n`.indexOf("\n", i) - 1;
    if (end < 0) out += c; else i = end;
  }
  return out;
}

/** Whether commands run in zsh / 命令が zsh で走るか */
export function inZsh(env: NodeJS.ProcessEnv = process.env): boolean {
  return basename(env.CLAUDE_CODE_SHELL || env.SHELL || "") === "zsh";
}

/** Whether the head word of the last step of the pipe is a cutting or filtering tool. Unreadable: true (fall to the stopping side) /
 *  節の中のパイプの最後の要素の頭の語が、切る・絞る道具か。読めなければ true（止める側に倒す） */
export function lastIsFilter(seg: string): boolean {
  const parts = seg.split(PIPE);
  let last = parts[parts.length - 1].replace(STRIP, "");
  last = last.replace(/^[({ ]+/u, "");                    // skip a leading "(" or "{" / 頭の `(`・`{` を飛ばす
  let words = last.split(SPLIT_WS).filter(Boolean);
  //   Skip leading NAME=value, wrapper words, their flags and numbers / 頭の `NAME=値`・包みの語・その旗と数を飛ばす
  while (words.length && (words[0].split("/")[0].includes("=") || WRAPPERS.has(basename(words[0]))
    || words[0].startsWith("-") || ISDIGIT.test(words[0].replaceAll(".", "")))) {
    words = words.slice(1);
  }
  if (!words.length) return true;
  return FILTERS.has(basename(words[0]));
}

/** The copy with only the `|` inside quotes blanked. The length does not change, and `$?` inside double quotes stays (the shell expands it) /
 *  引用符の中の `|` だけを伏せた写し。長さは変えない。二重引用符の中の `$?` は残す（殻が展開する） */
export function unquoted(seg: string): string {
  return seg.replace(QUOTED, (m) => m.replaceAll("|", " "));
}

/** The steps just before a `$?` whose last pipe step cuts or filters (the original text, for the message) /
 *  `$?` を読む節の直前の節で、パイプが切る・絞る道具で終わるもの（見せるのは元の文字列） */
export function offending(cmd: string): string[] {
  const out: string[] = [];
  const parts = unquoted(cmd).split(SEP);
  const raw = cmd.split(SEP);
  parts.forEach((seg, i) => {
    if (!seg.includes("$?") || i === 0) return;   // no step before it / 前の節が無い
    if (PIPE.test(parts[i - 1]) && lastIsFilter(parts[i - 1])) {
      out.push((i - 1 < raw.length ? raw[i - 1] : parts[i - 1]).replace(STRIP, ""));
    }
  });
  return out;
}

//   `pgrep -c` covered with a default value (macOS's pgrep has no -c) / 既定値で覆った `pgrep -c`（macOS の pgrep に -c は無い）
const MISSING: [string, RegExp][] = [["pgrep", new RegExp(`(?<![\\p{L}\\p{N}_-])pgrep${WS}+(?:-${W}+${WS}+)*-${W}*c`, "u")]];
const MASKED = new RegExp(`2>${WS}*/dev/null${WS}*\\|\\|${WS}*(?:echo|printf)${WS}+['"]?-?\\p{Nd}`
  + `|\\|${WS}*xargs${WS}+(?:-I[^${PY_WS}]+${WS}+)?echo`, "u");

function main(d: Payload): void {
  if ((falsy(d.hook_event_name) ? "" : d.hook_event_name) !== "PreToolUse" || d.tool_name !== "Bash") {
    record(d, "skip", "not_applicable");
    return;
  }
  //   Python's `(d.get("tool_input") or {}).get("command") or ""`: a value that is not an object, or a command that is not a string,
  //   fails there and closes / Python の式と同じ。object でない tool_input・文字列でない command はそこで落ちて閉じる
  const ti = falsy(d.tool_input) ? {} : d.tool_input;
  if (typeof ti !== "object" || ti === null || Array.isArray(ti)) throw new TypeError(`tool_input is ${Array.isArray(ti) ? "a list" : typeof ti}`);
  const c = (ti as Payload).command;
  if (!falsy(c) && typeof c !== "string") throw new TypeError(`command is ${Array.isArray(c) ? "a list" : typeof c}`);
  //   Do not look at the body of a heredoc that only writes data; strict: only a data sink's body (review) /
  //   書き出すだけの heredoc の本文は見ない。strict: データを受けるだけの器の本文だけ（査読）
  const cmd = maskHeredoc(falsy(c) ? "" : (c as string), true);

  if (process.platform === "darwin") {
    const hit = MISSING.filter(([, rx]) => rx.test(cmd)).map(([n]) => n);
    if (hit.length && MASKED.test(cmd)) {
      record(d, "deny", "missing_flag", { cmd: cp(cmd, 200), tool: hit[0] });
      deny(text("rc-guard.missing_flag", { tool: hit[0] }));
      return;
    }
  }
  const zsh = inZsh();
  const live = zsh ? expanded(cmd) : "";
  if (BASH_NAME.test(live) && !ZSH_NAME.test(live)) {
    record(d, "deny", "zsh_pipestatus", { cmd: cp(cmd, 200) });
    deny(text("rc-guard.zsh_pipestatus"));
    return;
  }
  if (!cmd.includes("$?")) { record(d, "skip", "no_question"); return; }
  if ((zsh ? ZSH_ESCAPE : ESCAPE).test(cmd)) { record(d, "pass", "escaped"); return; }   // the writer knows; recorded for the denominator / 書いた側は分かっている。分母のため記録する

  const bad = offending(cmd);
  if (!bad.length) { record(d, "pass", "ok"); return; }
  record(d, "deny", "after_pipe", { segments: bad.slice(0, 3) });
  deny(text("rc-guard.after_pipe", { segment: cp(bad[0], 160), first: zsh ? "${pipestatus[1]}" : "${PIPESTATUS[0]}" }));
}
export { main };

//   Run only as the entry (lib/gate.mts compares the real paths). A crash closes (lib/gate.mts run)
//   入口のときだけ走る（実の道で比べるのは lib/gate.mts）。落ちたら閉じる（lib/gate.mts の run）
if (isEntry(import.meta.url)) await run(HOOK, main);
