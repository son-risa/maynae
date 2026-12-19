// cut-note — **add "of how many lines in all, which were shown" to the result of a cutting tool. Never stops.**
// cut-note —— **切る道具の結果に「全体の何行のうち、どこを見せたか」を添える。止めない。**
//
//   hearsay-guard stops a turn that used a cutting tool (`head` `tail` `sed -n` …) and then wrote "all" or "none". Instead of stopping and
//   having it fixed, this mechanism puts the range into the result from the start.
//     Rewrite (PreToolUse)    only a command whose last stage is a plain `head -N` `tail -N` `sed -n 'A,Bp'`, and only in bypassPermissions
//                             mode. The whole output goes to a temp file, is shown cut the same way, and one line is added:
//                             `[Showing lines 1-5 of 57. Lines 6-57 were not seen]`
//     Note (PostToolUse)      other cuts (`&&` after it, `head -c`, `grep -m`, `cut -c` …) keep the command and get one line after the
//                             result (`additionalContext`). Grep and Glob results, `grep -r` and `rg` get the range searched
//   The command itself is not changed, only wrapped (`{ command ; } > temp file`). The other gates judge the command before the rewrite
//   (dispatch gives every gate the same input), so the wrapping is kept to forms that cannot change their judgment; anything doubtful is
//   not rewritten and gets the note instead. hearsay-guard stays: with the line counts added, writing "none" without looking past the
//   cut still stops.
//   hearsay-guard は、切る道具（`head` `tail` `sed -n` …）を使ったターンで「全部」「無い」と書くと止める。止めて直させるのでなく、
//   最初から範囲が結果に出ている形にする。
//     書き換える（PreToolUse）   最後の段が単純な `head -N` `tail -N` `sed -n 'A,Bp'` の命令だけ、bypassPermissions の形のときだけ。全体を
//                               いったん一時 file に出し、同じ切り方で見せ、最後に 1 行添える: `[全体 57 行のうち 1〜5 行目を表示。6〜57 行目は見ていません]`
//     注記を添える（PostToolUse）書き換えなかった切り方（`&&` が続く・`head -c`・`grep -m`・`cut -c` …）には、命令は変えずに、結果の後ろへ
//                               1 行添える（`additionalContext`）。Grep・Glob の結果、`grep -r`・`rg` には探した範囲を添える
//   命令の中身は変えない。包むだけ（`{ 元の命令 ; } > 一時 file`）。他の門は書き換える前の命令で判定している（受け口は同じ入力を全部の門に
//   渡す）ので、包みは判定を変えない形に限る。形が少しでも怪しければ書き換えず、注記に回す。hearsay-guard は外さない。行数が添わっても、
//   切った先を見ずに「無い」と書けば止める。
//
//   The gate was first written in Python and keeps its reading: \s, str.split() and str.strip() use Python's whitespace (PY_WS), \d takes
//   every Unicode decimal digit, \w and \b use Unicode letters and digits, and cuts like [:40] count code points.
//   門は最初 Python で書かれ、その読み方を保つ: \s・str.split()・str.strip() は Python の空白（PY_WS）、\d は Unicode の 10 進の数字すべて、
//   \w と \b は Unicode の字と数字、[:40] などの切り出しは符号位置で数える。
import { readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { emit, falsy, isEntry, maskHeredoc, PY_WS, recorder, run, state, text, turnKey, type Payload } from "./lib/gate.mts";

const HOOK = "cut-note";

export const DECISIONS = [
  "crash",   // the mechanism could not do its work / 機構が仕事をできなかった
  "deny",    // stopped (this mechanism never does; the six words are shared by every gate) / 止めた（この機構は使わない。6 語は全部の門に共通）
  "idle",    // the premise does not hold / 前提が立たない
  "note",    // counted only (not judged) / 数えただけ（判定していない）
  "pass",    // judged and passed / 判定して通した
  "skip",    // out of scope (not judged) / 管轄外（判定しなかった）
] as const;

//   The branches of this gate (the `rule` field) / この門の枝（`rule` 欄）
export const RULES = [
  "rewrote",          // rewrote it and added the line counts / 書き換えて、行数を添えた
  "noted",            // did not rewrite it; added a note / 書き換えずに、注記を添えた
  "searched",         // added the range searched ((b): Grep, Glob, grep -r, rg) / 探した範囲を添えた（(b)。Grep・Glob・grep -r・rg）
  "not_cut",          // no cutting tool / 切る道具を使っていない
  "not_bypass",       // not the form that skips permission checks, so not rewritten (a note after the result instead) /
                      // 権限の確認を省く形でないので書き換えない（結果の後ろに注記を添える側へ回す）
  "not_applicable",   // not Bash / another event / Bash でない／行事が違う
  "undeclared",            // a spelling outside the declaration / 宣言に無い綴りが来たとき
  "decision_undeclared",   // every gate declares the cross-cutting branches / 横断する枝は、どの門も宣言する
  "hook_crashed",
] as const;
export const record = recorder(HOOK, DECISIONS, RULES);

const S = `[${PY_WS}]`;
const NS = `[^${PY_WS}]`;
const D = "\\p{Nd}";                       // Python's \d / Python の \d
const W = "[\\p{L}\\p{N}_]";               // Python's \w / Python の \w
const NW = `(?!${W})`;                     // Python's \b after a word character / 語の字の後の \b
const STRIP = new RegExp(`^${S}+|${S}+$`, "gu");
const strip = (s: string): string => s.replace(STRIP, "");
const rstrip = (s: string): string => s.replace(new RegExp(`${S}+$`, "u"), "");
const pySplit = (s: string): string[] => s.split(new RegExp(`${S}+`, "u")).filter((w) => w !== "");
const cp = (s: string, n: number): string => Array.from(s).slice(0, n).join("");   // Python's s[:n] / Python の s[:n]
const basename = (p: string): string => p.slice(p.lastIndexOf("/") + 1);           // os.path.basename

/** Python's int() of a run of \d: every Unicode decimal digit has its value (the digits of each script are ten in a row from 0) /
 *  \d の並びの Python の int()。Unicode の 10 進の数字はどれも値を持つ（どの書き方の数字も 0 から 10 字並ぶ） */
function pyDigits(s: string): number {
  let n = 0;
  for (const c of s) {
    let at = c.codePointAt(0)!, back = 0;
    while (back < 60 && /\p{Nd}/u.test(String.fromCodePoint(at - 1))) { at--; back++; }
    n = n * 10 + (back % 10);
  }
  return n;
}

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
/** Python's isinstance(v, int): bool is an int too / Python の isinstance(v, int)。bool も int */
const isInt = (v: unknown): v is number | boolean => typeof v === "boolean" || (typeof v === "number" && Number.isInteger(v));
const isDict = (v: unknown): v is Payload => !!v && typeof v === "object" && !Array.isArray(v);
/** Python's `(x or {})` on a dict-or-falsy value, then .get(k) / Python の `(x or {}).get(k)` */
const get = (v: unknown, k: string): unknown => isDict(v) ? v[k] : undefined;
/** The text with str() of each value, as hooks/lib/gate.mts fills it / 値を str() で埋める（hooks/lib/gate.mts と同じ） */
const say = (key: string, vals: Record<string, unknown> = {}): string =>
  text(key, Object.fromEntries(Object.entries(vals).map(([k, v]) => [k, pyStr(v)])));

//   Rewrite only when the last stage is a plain cutting tool / 最後の段が、単純な切る道具のときだけ書き換える
const CUT = new RegExp(`^(?<left>.+?)${S}*\\|${S}*(?<cut>head${S}+-n${S}*${D}+|head${S}+-${D}+|tail${S}+-n${S}*${D}+|tail${S}+-${D}+`
  + `|sed${S}+-n${S}+'?${D}+,${D}+p'?)${S}*$`, "su");
//   Forms not rewritten: a heredoc, a backquote, several lines, a `$( … | head )` inside / 書き換えない形。ヒアドキュメント・逆引用符・複数行・入れ子
const UNSAFE = new RegExp(`<<|\`|\\n|\\$\\(${S}*[^)]*\\|${S}*(head|tail|sed)`, "u");
//   With `&&` `||` `;` `&` on the left, do not rewrite. `|` binds tighter than those, so the original is `A && (B | head)`; wrapped,
//     `{ A && B ; }` would cut all of the output and the rc=1 of `false && … | head` would become 0.
//     Quoted text is not looked at (`echo 'a;b' | head` may be rewritten)
//   左に `&&` `||` `;` `&` が在れば書き換えない。`|` はそれらより強く結び付くので、元は `A && (B | head)`。
//     包むと `{ A && B ; }` の出力全体を切り、`false && … | head` の rc=1 が 0 になった。引用符の中は見ない（`echo 'a;b' | head` は書き換えてよい）
const SEPS = /&&|\|\||;|(?<![&>|])&(?![&>])/u;
const QUOTED = /'[^']*'|"(?:\\[^\n]|[^"\\])*"/gu;
//   A left side that keeps waiting is not rewritten (`tail -f`, `ping`, `watch` …): the original stops when head closes, wrapped it
//     waits up to the limit. Seen as the command's name with its follow flag (`tail -n 5 -f`, `tail -F`, `docker logs -f`,
//     `kubectl logs -f`, `journalctl -fu`)
//   待ち続ける左は書き換えない（`tail -f`・`ping`・`watch` …）。元は head が閉じれば止まるが、包むと上限まで待つ。命令の名前と、追い続ける旗の
//     組で見る（`tail -n 5 -f`・`tail -F`・`docker logs -f`・`kubectl logs -f`・`journalctl -fu`）
const FOLLOW_CMDS = new Set(["tail", "journalctl"]);   // commands with a follow flag / 追い続ける旗を持つ命令
const FOLLOW_SUB = new Set(["logs"]);                  // sub-commands like `docker logs -f`, `kubectl logs -f` / 下位命令
//   Commands that wait even without a flag (`gh run watch` as a sub-command too, wherever in the words) / 旗が無くても待ち続ける命令
const ALWAYS_WAIT = new Set(["ping", "watch", "top"]);
//   Prefixes are skipped (`sudo tail -f`, `stdbuf -oL tail -f`) / 前置きは読み飛ばす（`sudo tail -f`・`stdbuf -oL tail -f`）
const WRAPPERS = new Set(["sudo", "stdbuf", "env", "nice", "nohup", "time", "timeout", "command", "exec"]);
const FOLLOW_FLAG = new RegExp(`^(?:--follow(?:=${NS}*)?|-[A-Za-z]*[fF][A-Za-z]*)$`, "u");
const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/u;
const PREFIX_ARG = new RegExp(`^-|^${D}+[smh]?$`, "u");

/** Whether a stage of the pipe is a command that keeps waiting. Looking at the first word only misses `kubectl -n prod logs -f`,
 *  `sudo tail -f`, `stdbuf -oL tail -f` and `gh run watch`, so prefixes (sudo, stdbuf, env … with their flags and numbers) are skipped,
 *  and `logs`, `watch`, `ping`, `top` are looked for in any word /
 *  パイプの段のどれかが、待ち続ける命令か。先頭の語だけを見ると `kubectl -n prod logs -f`・`sudo tail -f`・`stdbuf -oL tail -f`・`gh run watch`
 *  を逃すので、前置き（sudo・stdbuf・env …と、その旗・数）を読み飛ばし、`logs`・`watch`・`ping`・`top` は語のどこに在っても見る */
function follows(bare: string): boolean {
  for (const seg of bare.split("|")) {
    let words = pySplit(seg).filter((w) => !ASSIGN.test(w));
    while (words.length && (WRAPPERS.has(basename(words[0])) || PREFIX_ARG.test(words[0]))) words = words.slice(1);
    if (!words.length) continue;
    const names = new Set(words.filter((w) => !w.startsWith("-")).map(basename));
    if ([...names].some((n) => ALWAYS_WAIT.has(n))) return true;
    const flag = words.slice(1).some((w) => FOLLOW_FLAG.test(w));
    if (flag && (FOLLOW_CMDS.has(basename(words[0])) || [...names].some((n) => FOLLOW_SUB.has(n)))) return true;
  }
  return false;
}
//   The cap on how much is held. Originally the left side stops on SIGPIPE when `head` closes; wrapped, the left side would run to the
//     end into a temp file (`yes | head -n 2` would fill $TMPDIR). → `head -c` caps it, and at the cap the left side stops too
//   溜める量の上限。元は `head` が閉じると左が SIGPIPE で止まる。包むと左を最後まで走らせて一時 file に溜める（`yes | head -n 2` が $TMPDIR を
//     埋める）。→ `head -c` で上限を付け、上限で左も止まる形にする
const CAP = 20_000_000;
//   The mark of a rewritten command (so that PostToolUse does not add a second note) / 書き換えた命令の印（PostToolUse で二重に注記しないため）
const MARK = "T=$(mktemp); {";

type Plan = [left: string, kind: "head" | "tail" | "sed", a: number | null, b: number];

/** [left, kind, a, b] when it can be rewritten, otherwise null / 書き換えられるなら [左, 種類, a, b]。無理なら null */
function plan(cmd: string): Plan | null {
  if (UNSAFE.test(cmd)) return null;
  const m = CUT.exec(strip(cmd));
  if (!m) return null;
  const left = m.groups!.left, cut = m.groups!.cut;
  //   A left side ending in a separator (`;` `&`) or with unmatched quotes is not rewritten / 左の終わりが区切り・引用符の数が合わない、は書き換えない
  if ((left.split("'").length - 1) % 2 || (left.split("\"").length - 1) % 2) return null;
  const bare = left.replace(QUOTED, "");
  if (SEPS.test(bare) || follows(bare)) return null;
  const n = (cut.match(new RegExp(`${D}+`, "gu")) ?? []).map(pyDigits);
  if (cut.startsWith("head")) return [left, "head", 1, n[n.length - 1]];
  if (cut.startsWith("tail")) return [left, "tail", null, n[n.length - 1]];
  return [left, "sed", n[0], n[1]];
}

/** The command wrapped to add the line counts, or null when it is not rewritten. Form: hold it in a temp file with a cap → show it cut
 *  the same way → add one line → remove it → **return the cutting command's exit code** (the exit code of the original `left | head` is
 *  the last head's; after wrapping, the last is the same cutting command's) /
 *  行数を添える形に包んだ命令。書き換えないなら null。形: 一時 file に上限つきで溜める → 同じ切り方で見せる → 1 行添える → 消す →
 *  **切る命令の終了値を返す**（元の `左 | head` の終了値は、パイプの最後の head のもの。包んだ後も最後は同じ切る命令の値にそろえる） */
function rewrite(cmd: string): string | null {
  const p = plan(cmd);
  if (!p) return null;
  const [left, kind, a, b] = p;
  const capped = say("cut-note.capped", { mb: Math.floor(CAP / 1_000_000) });
  const allShown = say("cut-note.all_shown");
  let show: string, note: string, cnote: string;
  if (kind === "head") {
    show = `head -n ${b} "$T"`;
    const shown = say("cut-note.head_shown", { b, b1: b + 1 });
    note = `if [ "$M" -le ${b} ]; then echo "${allShown}"; else echo "${shown}"; fi`;
    cnote = "echo \"" + say("cut-note.capped_head", { capped, b }) + "\"";
  } else if (kind === "tail") {
    show = `tail -n ${b} "$T"`;
    const shown = say("cut-note.tail_shown", { b });
    note = `if [ "$M" -le ${b} ]; then echo "${allShown}"; else echo "${shown}"; fi`;
    cnote = "echo \"" + say("cut-note.capped_tail", { capped }) + "\"";
  } else {
    const aa = a as number;
    show = `sed -n '${aa},${b}p' "$T"`;
    const before = aa > 1 ? say("cut-note.lines_before", { a1: aa - 1 }) : "";
    const after = say("cut-note.lines_after", { b1: b + 1 });
    const joined = say("cut-note.lines_join");
    const shown = say("cut-note.sed_shown", { a: aa });
    note = `L=${b}; [ "$M" -lt ${b} ] && L=$M; R=""; [ "$M" -gt ${b} ] && R="${after}"; `
      + `U="${before}"; [ -n "$U" ] && [ -n "$R" ] && U="${joined}"; [ -z "$U" ] && U="$R"; `
      + `if [ -z "$U" ]; then echo "${allShown}"; else echo "${shown}"; fi`;
    cnote = "echo \"" + say("cut-note.capped_sed", { capped, a: aa, b }) + "\"";
  }
  return `${MARK} ${left} ; } | head -c ${CAP} > "$T"; ${show}; S=$?; `
    + `M=$(wc -l < "$T" | tr -d " "); C=$(wc -c < "$T" | tr -d " "); `
    + `if [ "$C" -ge ${CAP} ]; then ${cnote}; else ${note}; fi; rm -f "$T"; (exit $S)`;
}

//   Cuts that were not rewritten (only a note is added) / 書き換えなかった切り方（注記だけを添える）
const NOTE_ROWS = new RegExp(`\\|${S}*(?:head|tail)${NW}[^|]*$|\\|${S}*sed${S}+-n${NW}[^|]*$|\\|${S}*grep${NW}[^|]*${S}-m${S}*${D}+[^|]*$`, "u");
const NOTE_COLS = new RegExp(`\\|${S}*(?:cut${S}+-c${S}*${D}|head${S}+-c${S}*${D})[^|]*$`, "u");
const SPLIT_AT = /\n|&&|\|\||;/gu;
const COUNTED = new RegExp(`(?:head|tail)${S}+(?:-n${S}*)?-?(${D}+)`, "u");
const xOut = (s: string): string => s.replace(QUOTED, (m) => "x".repeat(m.length));   // the quoted text as x, the same length / 引用符の中を同じ長さの x に

/** The sentence to add for a cut that was not rewritten, or null when nothing was cut. The command is read split at newlines, `;`, `&&`,
 *  `||` (outside quotes), and only the cut stages are named: read as one, a `… | tail -8` in the middle of a multi-line command would make
 *  the whole result look cut /
 *  書き換えなかった切り方なら、添える文。切っていなければ null。命令を改行・`;`・`&&`・`||`（引用符の外）で区切り、切っている段だけを名指す
 *  （1 本として読むと、複数行の命令の途中の `… | tail -8` で、結果全体が切られたように読める） */
function noteFor(cmd: string, stdout: unknown): string | null {
  //   A reminder only: a rewritten command has no pipe before `head`, so the patterns below never meet it /
  //   念押し。書き換えた命令は `head` の前にパイプが無いので、下の式にもともと当たらない
  if (cmd.includes(MARK)) return null;   // a command this mechanism rewrote (the line counts are in the result) / こちらが書き換えた命令
  //   Heredoc bodies are masked: a body is data, not a command (a string `| cut -c1-80` in a body is not a cut). The base's maskHeredoc
  //   ヒアドキュメントの本体は伏せる。本体はデータであって命令ではない（本体に書いた `| cut -c1-80` は切る命令ではない）。土台の maskHeredoc を使う
  const hm = maskHeredoc(cmd);
  const masked = xOut(hm);   // `|` `;` inside quotes are not separators / 引用符の中の `|` `;` も区切りに数えない
  let spans: [number, number][] = [];
  let at = 0;
  for (const mm of masked.matchAll(SPLIT_AT)) {
    spans.push([at, mm.index!]);
    at = mm.index! + mm[0].length;
  }
  spans.push([at, hm.length]);
  spans = spans.filter(([a, b]) => strip(hm.slice(a, b)) !== "");
  const cuts: [string, "cols" | "rows"][] = [];
  for (const [a, b] of spans) {
    for (const [rx, kind] of [[NOTE_COLS, "cols"], [NOTE_ROWS, "rows"]] as const) {
      const m = rx.exec(rstrip(masked.slice(a, b)));
      if (m) {
        cuts.push([cp(strip(hm.slice(a + m.index, a + m.index + m[0].length).replace(/^[| ]+/u, "")), 40), kind]);
        break;
      }
    }
  }
  if (!cuts.length) return null;
  const tail = { cols: say("cut-note.tail_cols"), rows: say("cut-note.tail_rows") };
  //   Check with the output's line count whether it was really cut. With one command whose last stage is `head -n N` or `tail -n N`, say it
  //     for sure when the output reaches N lines. When it does not, weaken it instead of dropping it (a trailing empty line cannot be counted:
  //     Claude Code drops it before the gate sees it). Anything else (several stages, a cut by columns, no readable count) cannot be checked
  //     either and is weakened to "may be cut"
  //   実際に切れたかを、出力の行数で確かめる。命令が 1 本だけで、最後の段が `head -n N`・`tail -n N` なら、出力が N 行に届いていれば言い切る。
  //     届いていなくても消さずに弱める（末尾の空行は数えられない。Claude Code が門に渡す前に落とす）。それ以外（複数の段・列で切る・行数が読めない）も
  //     確かめられないので「切ったかもしれない」に弱める
  if (spans.length === 1) {
    const [shown, kind] = cuts[0];
    const m = kind === "rows" ? COUNTED.exec(shown) : null;
    if (m && typeof stdout === "string") {
      const body = stdout.endsWith("\n") ? stdout.slice(0, -1) : stdout;   // only one trailing newline is dropped / 末尾の改行は 1 つだけ落とす
      const lines = body ? body.split("\n").length : 0;
      if (lines >= pyDigits(m[1])) {
        return say("cut-note.cut_sure", { shown, tail: tail[kind] });
      }
    }
    return say("cut-note.cut_maybe", { shown, tail: tail[kind] });
  }
  const named = cuts.map(([shown]) => `\`${shown}\``).join(say("cut-note.sep"));
  const said = cuts.every(([, k]) => k === cuts[0][1]) ? tail[cuts[0][1]] : tail.rows;
  return say("cut-note.cut_parts", { named, said });
}

//   Add the range searched. Instead of hearsay-guard ("the range searched is not written") stopping and having it fixed, the range
//     searched is in the result from the start
//   探した範囲を添える。hearsay-guard（「探した範囲を書いていない」）が止めて直させるのでなく、探した範囲が最初から結果に出ている形にする
const UGREP_FN = new RegExp(`(?:^|(?<=\\n))${S}*(?:function${S}+grep${NW}|grep${S}*\\(\\))`, "u");

/** Whether Bash's `grep` is replaced by ugrep (looked up in the shell snapshot Claude Code keeps; MAYNAE_SHELL_SNAPSHOTS points elsewhere),
 *  or null when it cannot be read. Claude Code can replace `grep` in Bash with a ugrep function (`function grep { … --ignore-files … }`
 *  in the snapshot): then `grep -r` silently skips files left out by .gitignore and binaries /
 *  Bash の `grep` が ugrep に置き換えられているか（Claude Code が残す殻の写しを見る。MAYNAE_SHELL_SNAPSHOTS で別の置き場を指せる）。読めなければ
 *  null。Claude Code は Bash の中の `grep` を ugrep の関数に置き換えることがある（写しに `function grep { … --ignore-files … }`）。そのとき
 *  `grep -r` は .gitignore で除かれた file と binary を黙って探さない */
function ugrepGrep(): boolean | null {
  const d = process.env.MAYNAE_SHELL_SNAPSHOTS || join(process.env.HOME || homedir(), ".claude", "shell-snapshots");
  let names: string[];
  try {
    names = readdirSync(d).filter((n) => n.startsWith("snapshot-") && n.endsWith(".sh"));
  } catch { return null; }
  if (!names.length) return null;
  //   The newest snapshot / いちばん新しい写し
  const snaps = names.map((n) => ({ p: join(d, n), t: statSync(join(d, n)).mtimeMs })).sort((x, y) => x.t - y.t);
  let t: string;
  try {
    t = new TextDecoder("utf-8", { ignoreBOM: true }).decode(readFileSync(snaps[snaps.length - 1].p)).replace(/\r\n?/gu, "\n");
  } catch { return null; }
  return UGREP_FN.test(t) && t.includes("--ignore-files");
}

/** The sentence to add to Claude Code's Grep and Glob results, or null when the counts cannot be read / Grep・Glob の結果に添える文 */
function toolNote(tool: unknown, ti: unknown, tr: unknown): string | null {
  if (!isDict(tr) || !isDict(ti)) return null;
  const where = falsy(ti.path) ? say("cut-note.workdir") : ti.path;
  if (tool === "Grep") {
    const restr = (["glob", "type"] as const).filter((k) => !falsy(ti[k])).map((k) => say("cut-note.grep_restr", { k, v: ti[k] })).join("");
    const tot = tr.totalFiles, shown = tr.numFiles, lim = tr.appliedLimit;
    const head = say("cut-note.grep_head", { where, restr, pattern: cp(pyStr("pattern" in ti ? ti.pattern : ""), 40) });
    if (isInt(tot) && isInt(shown)) {
      if (Number(shown) < Number(tot)) return head + say("cut-note.grep_partial", { tot, shown, rest: Number(tot) - Number(shown) });
      return head + say("cut-note.grep_all", { tot });
    }
    if (!falsy(lim)) return head + say("cut-note.grep_limit", { lim });
    return null;
  }
  if (tool === "Glob") {
    const tot = tr.totalMatches, shown = tr.numFiles;
    const head = say("cut-note.glob_head", { pattern: cp(pyStr("pattern" in ti ? ti.pattern : ""), 40), where });
    if (tr.countIsComplete === false) return head + say("cut-note.glob_uncounted", { shown });
    if (!falsy(tr.truncated) && isInt(tot) && isInt(shown)) {
      return head + say("cut-note.glob_partial", { tot, shown, rest: Number(tot) - Number(shown) });
    }
    if (isInt(tot)) return head + say("cut-note.glob_all", { tot });
  }
  return null;
}

const GREP_R = new RegExp(`(?<![\\p{L}\\p{N}_-])grep${S}+(?:[^|;&\\n]*?${S})?-(?:[A-Za-z]*[rR][A-Za-z]*|-recursive)${NW}`, "gu");
const GIT_BEFORE = new RegExp(`(?<!${W})(?:git|command)${S}+$`, "u");
const RG = new RegExp(`(?<![\\p{L}\\p{N}_-])rg${S}`, "u");
const RG_ALL = new RegExp(`${S}-u{1,3}${NW}|--no-ignore`, "u");

/** The sentence to add to a Bash search command, or null when none matches (quoted text and heredocs are not looked at) /
 *  Bash の探す命令に添える文。当たらなければ null（引用符とヒアドキュメントの中は見ない） */
function bashSearchNote(cmd: string): string | null {
  const masked = xOut(maskHeredoc(cmd));
  const out: string[] = [];
  //   `git grep` is git's own command and the shell's replacement does not apply / `git grep` は git の中の命令で、殻の置き換えは効かない
  if ([...masked.matchAll(GREP_R)].some((m) => !GIT_BEFORE.test(masked.slice(0, m.index))) && ugrepGrep()) out.push(say("cut-note.grep_r"));
  if (RG.test(masked) && !RG_ALL.test(masked)) out.push(say("cut-note.rg"));
  return out.length ? "[" + out.join(say("cut-note.sentence_sep")) + "]" : null;
}

//   The first note of a conversation ends by naming the skill paired with hearsay-guard: a skill that no note names is rarely read before
//   the judgment it is for. Later notes leave it out: it was about 1.1% of everything read in a month, mostly this same sentence again
//   (2026-12-19). A conversation is the mark's key (session, transcript, agent: a subagent gets its own first note). A mark that cannot be
//   read or written leaves the sentence in /
//   会話の最初の知らせの終わりに、hearsay-guard と対のスキルを名指しする。どの知らせも名指さないスキルは、判じる前にほとんど読まれない。
//   2 度目からは付けない: ひと月に読んだ量の約 1.1% が知らせで、その多くがこの同じ一文のくり返しだった（2026-12-19）。会話は印の鍵
//   （会話・記録の道・子の体。子の体は自分の最初の知らせで読む）。印が読めない・書けないときは付ける
const SKILL_MARK = "cut-note-skill";
function skillOnce(d: Payload): boolean {
  //   No key at all (a harness that sends none) would make every conversation share one mark: name the skill every time (review 2) /
  //   鍵が 1 つも無い（渡さないハーネス）と、全部の会話が 1 つの印を分け合う: 毎回名指す（査読 2）
  if (["session_id", "transcript_path", "agent_id"].every((k) => falsy(d[k]))) return true;
  //   Through the state store, checking and making in one step (review 1). A key that cannot be made or a store that fails: name it /
  //   状態の置き場を通し、確かめと作成を 1 手で（査読 1）。鍵が作れない・置き場が失敗したら名指す
  try { return state().createOnce(SKILL_MARK, turnKey(d), ""); } catch { return true; }
}
const write = (d: Payload, event: string, context: string): void => {
  const named = context + " " + say("cut-note.skill");
  emit({ note: { event, text: skillOnce(d) ? named : context } });
};

function main(input: Payload): void {
  const event = falsy(input.hook_event_name) ? "" : input.hook_event_name;
  //   Keep the name of the original event: dispatch passes PostToolUseFailure on as the after-tool form, and with `hook_event_name` alone
  //   the decision log cannot tell failed runs from good ones
  //   元の出来事の名前を残す。入口が PostToolUseFailure を道具の後の形に訳して渡すので、`hook_event_name` だけだと、判定の記録から
  //   失敗の回と成功の回が区別できない
  const d: Payload = { ...input, hook_event_name: falsy(input.maynae_event) ? (input.hook_event_name ?? null) : input.maynae_event };
  if (event === "PostToolUse" && (d.tool_name === "Grep" || d.tool_name === "Glob")) {
    const t = toolNote(d.tool_name, falsy(d.tool_input) ? {} : d.tool_input, d.tool_response);
    if (!t) {
      record(d, "skip", "not_cut");
      return;
    }
    record(d, "note", "searched", { tool: d.tool_name });
    write(d, "PostToolUse", t);
    return;
  }
  if (d.tool_name !== "Bash" || (event !== "PreToolUse" && event !== "PostToolUse")) {
    record(d, "skip", "not_applicable");
    return;
  }
  //   A tool_input that is set but not an object, or a command that is set but not a string, is a crash (and a crash closes) /
  //   object でない tool_input・文字列でない command は落ちる（落ちたら閉じる）
  const ti = falsy(d.tool_input) ? {} : d.tool_input;
  if (!isDict(ti)) throw new TypeError(`'${typeof ti}' object has no attribute 'get'`);
  const cmd = falsy(ti.command) ? "" : ti.command;
  if (typeof cmd !== "string") throw new TypeError("expected string or bytes-like object");

  if (event === "PreToolUse") {
    //   Rewrite only in the form that skips permission checks (bypassPermissions). In other modes Claude Code's command check cannot read
    //     the wrapped `{ … ; }` and asks for permission, and under `-p` the command is refused and does not run. In other forms nothing is
    //     rewritten and a note is added after the tool. With no field (an older Claude Code) nothing is rewritten either
    //   書き換えは、権限の確認を省く形（bypassPermissions）のときだけ。ほかの形では、包んだ命令の `{ … ; }` を Claude Code の命令の検査が読めず、
    //     許可を求める扱いになり、`-p` では断られて命令そのものが走らない。ほかの形では書き換えず、道具の後に注記を添える。欄が無い（古い Claude Code）
    //     ときも書き換えない
    if (d.permission_mode !== "bypassPermissions") {
      if (plan(cmd)) {
        record(d, "skip", "not_bypass", { mode: d.permission_mode ?? null });
        return;
      }
      record(d, "skip", "not_cut");
      return;
    }
    const neu = rewrite(cmd);
    if (!neu) {
      record(d, "skip", "not_cut");
      return;
    }
    record(d, "note", "rewrote", { cmd: cp(cmd, 200) });
    emit({ rewrite: { event: "PreToolUse", input: { ...ti, command: neu } } });
    return;
  }
  const tr = d.tool_response;
  const cutText = noteFor(cmd, isDict(tr) ? tr.stdout : undefined);
  const searchText = bashSearchNote(cmd);
  if (!(cutText || searchText)) {
    record(d, "skip", "not_cut");
    return;
  }
  if (cutText) record(d, "note", "noted", { cmd: cp(cmd, 200) });
  else record(d, "note", "searched", { cmd: cp(cmd, 200) });
  write(d, "PostToolUse", [cutText, searchText].filter((x) => x).join(" "));
}
export { main, noteFor, plan, rewrite };

//   Run only as the entry (lib/gate.mts compares the real paths). A crash closes (lib/gate.mts run)
//   入口のときだけ走る（実の道で比べるのは lib/gate.mts）。落ちたら閉じる（lib/gate.mts の run）
if (isEntry(import.meta.url)) await run(HOOK, main);
