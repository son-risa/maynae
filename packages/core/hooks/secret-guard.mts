// secret-guard — **do not let files that hold secrets be read or written.**
// secret-guard —— **秘密の入っているファイルを、読ませない・書かせない。**
//
//   Why. On 2026-08-27 we matched the six points of an outside article (Lifehacker Japan / MakeUseOf, "5 Claude Code hooks that stop
//   costly mistakes before they leave the terminal") against our 18 gates. Only ② "protect environment variables and secrets" was
//   needed and missing (0 places in the repository). This fills it.
//   なぜ。2026-08-27 に、外の記事（ライフハッカー・ジャパン／原文 MakeUseOf "5 Claude Code hooks that stop costly mistakes before
//   they leave the terminal"）の 6 点と、こちらの 18 本を突き合わせた。② 環境変数・秘密情報を守る だけが、必要なのに無かった
//   （リポジトリ全体で 0 箇所）。これを埋める。
//
//   Reading is stopped too. The article stops only writes. A write breaks a file, which can be undone; a read puts the value into the
//   conversation's record, which cannot. For a long-running agent the latter weighs more.
//   読み取りも止める。記事の例は書き込みだけを止めている。書き込みはファイルが壊れる（戻せる）。読み取りは値が会話の記録に入る
//   （戻せない）。長く走るエージェントでは、後者の方が重い。
//
//   What it looks at: `.env`, `id_rsa`, `id_ed25519` (not `.pub`), `*.pem` `*.key` `*.p12`, `credentials`,
//   `secrets.(json|yaml|yml|txt)`, `.netrc` `.npmrc` `.pypirc`, `.aws/credentials`, `.docker/config.json`. Public keys and templates
//   pass: `.pub`, `.example`, `.sample`, `.template`. Measured before deciding: 0 hits in the repository (245 files) and in
//   another local workspace; only the keys in ~/.ssh. What it stops never shows in ordinary work, so both reads and writes are stopped.
//   The way out: the user writes `allow SECRET` in their own message in this turn (read by lib/turn.mts). That it passed stays in the decision log.
//   Until 2026-12-08 the word in the same command opened it, so Claude could open its own lock; now only the user's word does.
//   何を見るか: 上の名前。公開鍵と雛形は通す。誤爆の見積り（実測してから決めた）: リポジトリ全体（245 ファイル）0 件、
//   手元のほかの作業場 0 件、当たるのは ~/.ssh の鍵だけ。止める対象が通常の作業に 1 件も現れないので、読み書きとも止める。
//   逃げ道: 利用者が、そのターンの自分の発言に `allow SECRET` と書けば通る（読むのは lib/turn.mts）。通した事実は判定の記録に残る。
//   2026-12-08 までは同じ命令に書けば通り、Claude が自分の錠を自分で開けられた。いまは利用者の語だけで開く。
//
//   Limits. It knows only names: a `notes.txt` holding a key is not stopped. A path built by shell expansion (`$(...)`) cannot be read,
//   and then it is matched against the whole command. The environment variables themselves (`echo $AWS_SECRET_KEY`) are not looked at.
//   A name right after a space is not hit (2026-08-29, found independently in another session): the pattern starts with `(^|[/_-])`, so it sees only
//   path-like forms (`cat ./credentials` is stopped, `cat credentials` and `vim secrets.json` pass, `cat .env` is stopped and
//   `cat my.env` passes). Not widened: a wider net added false stops, which made answers worse in a trial run on 2026-08-29 (it
//   stopped `credential-form.css`, and the AI wrote in its limits that it could not check the contents). Left as a hole.
//   限界。名前でしか判らない（中身に鍵が入った `notes.txt` は止まらない）。殻の展開（`$(...)`）で組み立てた経路は読めない（そのときは
//   命令文全体に当てる）。環境変数そのもの（`echo $AWS_SECRET_KEY`）は見ていない。直前が空白だと当たらない（2026-08-29、別の会話が独立に
//   見つけて確認）。先頭が `(^|[/_-])` なので、パスらしい形しか見ていない。広げていない: 網を広げると偽陽性が増え、それが答えを
//   劣化させることが 2026-08-29 の試しの走行で実測された（`credential-form.css` を止め、AI は「中身を確認できていません」と限界に
//   書いた）。穴として残す。
//
//   Stop the operations that put the value out, not the mention of a name (2026-09-29: 10 of 10 samples were false stops; an independent
//   review). It used to stop when the name stood anywhere in the command (a heredoc body, a search word, a commit message, the name of a
//   test file), and about 4 in 10 stops were passed with `allow SECRET` (67 of 157), so the gate had become noise. Now: stop when a
//   secret file is an argument, an input (`<`) or a target (`>`); pass only the forms known not to put the value out (an allow list,
//   so a missing entry falls to the stopping side). Arguments are read with their quotes stripped; only a heredoc body eaten by cat is
//   masked. A body given to an interpreter (`-c`, `-e`) is stopped when it names a secret. Only the body of a heredoc to python/python3
//   is judged by an allow list (2026-10-21, the owner's decision; see relaxable). A command that cannot be read is matched as a whole.
//   名前が出てくる、ではなく、値が出る操作を止める（2026-09-29。標本 10 件中 10 件が誤検知。独立の査読）。もとは命令文の
//   どこに名前があっても止めた（heredoc の本文・探す語・commit の文・自作の試しの file の名前）。止めた後の約 4 割が `allow SECRET` で
//   抜けており（157 回中 67 回）、門が雑音になっていた。→ 秘密の file が引数か入力（`<`）か宛先（`>`）に在れば止める。値が出ないと
//   分かっている形だけ通す（許可名簿。漏れは止める側に倒れる）。引数は伏せずに、引用を剥がして見る。伏せるのは cat が食べる heredoc の
//   本文だけ。解釈系への本文（`-c`・`-e`）は、秘密の名前があれば止める。python/python3 への heredoc の本文だけは許可名簿で判じる
//   （2026-10-21、持ち主の決め。relaxable を見よ）。殻が読めなければ、命令文全体に当てる（止める側）。
//
//   Moved from secret-guard.py to TS on 2026-10-31 (the fifteenth gate of the move). The judging did not change. Python's re on str was
//   matched: \s is Python's whitespace (PY_WS), \w and \b use Unicode letters and digits, "." does not match only "\n", "$" also matches
//   before a last "\n", and IGNORECASE also takes İ and the dotless ı for i. Lengths, places and cuts count code points. Python's
//   shlex.shlex with punctuation characters and _base.segments were brought into lib/gate.mts.
//   Differences left on purpose, none reachable from what Claude Code sends: a payload that is not an object (Python fell with a
//   traceback before its crash hook, rc 1; here it is an empty input), JSON with NaN or Infinity (shared by every gate on
//   lib/gate.mts), the crash wording when the message table cannot be read, characters that are letters or digits only in a newer
//   Unicode than the Python's, a value with a lone surrogate (Python failed to write the row or the output and fell; here they are
//   written), integers past 2^53, and stdout written as compact JSON.
//   2026-10-31 に secret-guard.py から TS に移した（門の移し替えの 15 本目）。判定は変えていない。Python の str に対する re に合わせた:
//   \s は Python の空白（PY_WS）、\w と \b は Unicode の字と数字、「.」は「\n」だけを外す、「$」は最後の「\n」の前でも当たる、
//   IGNORECASE は i に İ と点の無い ı も取る。長さ・位置・切り出しは符号位置で数える。Python の shlex.shlex（区切り記号つき）と
//   _base.segments は lib/gate.mts に移した。わざと残した違い（どれも Claude Code が送る入力からは届かない）: object でない入力
//   （Python は落ちる仕掛けの前に traceback で落ちて rc 1、こちらは空の入力）、NaN・Infinity を含む JSON（lib/gate.mts を使う門すべてに
//   共通）、止める文の表が読めないときの落ちた文、Python より新しい Unicode でだけ字・数字になる字、対になっていない半分の文字（lone
//   surrogate）を含む値（Python は行や出力を書けずに落ちた。こちらは書く）、2^53 を超える整数、標準出力は詰めた JSON。
//
// Found by: the owner, who asked to match the outside article's six points (2026-08-27) / 発見者: オーナー —— 外の記事の 6 点と突き合わせよ、
// という指示（2026-08-27）
import { readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { deny, falsy, heredocHead, HEREDOC, isEntry, maskHeredoc, PIPED_SH, PY_WS, pyShlexSplit, recorder, run, segments, text, useSecretCheck, type Payload } from "./lib/gate.mts";
import { humanWords } from "./lib/turn.mts";

const HOOK = "secret-guard";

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
  "allow_secret",
  "no_target",
  "not_applicable",
  "ok",
  "secret",
  "undeclared",            // a spelling outside the declaration / 宣言に無い綴りが来たとき
  "decision_undeclared",   // every gate declares the cross-cutting branches / 横断する枝は、どの門も宣言する
  "hook_crashed",
] as const;
export const record = recorder(HOOK, DECISIONS, RULES);   // exported for the contract test / 契約試験が払い出すため

const S = `[${PY_WS}]`;
const W = "\\p{L}\\p{N}_";            // Python's \w on str, inside a class / Python の str の \w（文字の組の中）
const I = "[iİı]";                     // Python's IGNORECASE takes İ and the dotless ı for i / Python の IGNORECASE は i に İ と ı も取る
const END = "(?=\\n?$)";               // Python's "$" without MULTILINE / Python の MULTILINE 無しの「$」

//   The forms to stop: only what the name tells / 止める形。名前だけで判る範囲に限る
export const SECRET = new RegExp(
  `(^|[/${PY_WS}'"=])\\.env(\\.[${W}-]+)?(${END}|[/${PY_WS}'"])`
  + `|(^|[/${PY_WS}'"])\\.?(npmrc|netrc|pyp${I}rc)(${END}|[/${PY_WS}'"])`
  + `|${I}d_(rsa|dsa|ecdsa|ed25519)`
  + `|\\.(pem|p12|pfx|jks|keystore)(${END}|[${PY_WS}'"])`
  //   Do not catch part of a word (2026-08-29, a false stop in a trial run): a trailing "-" used to be allowed, and it caught
  //   identifiers like `credential-form`. A "-" followed by a letter is a word, not a file name
  //   語の一部を拾わない（2026-08-29。試しの走行で出た偽陽性）。もとは末尾に `-` を許しており、`credential-form` のような識別子に
  //   当たった。`-` の次が英字なら、それは語であってファイル名ではない
  //   The word "credential(s)" is read by credName, by the shape of a file name, not here (2026-11-23) /
  //   「credential(s)」の語はここでなく credName で、file の名の形で読む（2026-11-23）
  //   `secret.jsonl` is another name (2026-11-23: `local-secret.jsonl` was stopped as `secret.json`); `secrets.jsonl`, json5 and
  //   jsonc still stop (the safety re-review) /
  //   `secret.jsonl` は別の名と読む（2026-11-23: `local-secret.jsonl` を `secret.json` と読んで止めた）。`secrets.jsonl`・json5・jsonc は
  //   止める（安全の向きの再査読）
  + `|(^|[/_-])secrets\\.(json|ya?ml|txt|env)`
  + `|(^|[/_-])secret\\.(json|ya?ml|txt|env)(?!l(?![${W}]))`
  + `|\\.aws/credent${I}als`
  + `|\\.docker/conf${I}g\\.json`
  + `|(^|[/_-])serv${I}ce[_-]?account[^\\n]*\\.json`,
  "iu");
//   The forms to pass: public keys and templates / 通す形。公開鍵と雛形
const PUBLIC = new RegExp(`\\.pub(${END}|[${PY_WS}'"])|\\.(example|sample|template|d${I}st)(${END}|[${PY_WS}'"])`
  + `|\\.env\\.example|\\.env\\.sample`, "iu");
const ALLOW = new RegExp(`(?<![${W}])allow${S}+SECRET(?![${W}])`, "u");

const SAFE_HEADS = new Set(["ls", "stat", "file", "wc", "du", "test", "[", "[[", "realpath", "dirname", "basename"]);
const TEXT_HEADS = new Set(["echo", "printf", ":"]);           // the arguments are text; only the target (`>`) is looked at / 引数は文。宛先だけ見る
//   The first argument is a search word or a script (unless -e/-f) / 最初の引数は探す語・台本（-e/-f が無ければ）
//   jq too: its first argument is the filter, not a file (2026-11-28, a re-measure of past stops: a filter reading `.env[]` of a
//   service description was read as a file). `-f` / `--from-file` make the first argument a file again /
//   jq も: 最初の引数は式で、file ではない（2026-11-28、止めた回の測り直し: 設定の説明の `.env[]` を読む式を file と読んでいた）。
//   `-f`・`--from-file` のときは最初の引数がまた file になる
//   jq's data import: `import "<name>" as $x` (the `$` makes it data, not a module of definitions) / jq のデータの取り込み（`$` が付くとデータ）
//   A `\` may stand before the quotes and the `$` when the filter is written inside double quotes / 式を二重引用で書くと、引用符と `$` の前に `\` が付く
const JQ_IMPORT = /\bimport\s*\\?"([^"\\]+)\\?"\s*as\s*\\?\$/gu;
const PATTERN_FIRST = new Set(["grep", "egrep", "fgrep", "rg", "ag", "sed", "awk", "jq"]);
const INTERP = new Set(["python", "python3", "node", "ruby", "perl"]);
const REDIRS = new Set([">", ">>", "<", ">|", "&>", "2>", "1>"]);
/** Whether a long flag is one of `names` or a start of one (GNU takes any unique start), at least `min` letters /
 *  長い旗が `names` のどれかか、その頭か（GNU は一意な頭を受ける）。少なくとも `min` 字 */
function longFlag(a: string, names: string[], min = 1): boolean {
  const m = /^--([a-z0-9-]+)(=|$)/u.exec(a);
  return !!m && m[1].length >= min && names.some((n) => n.startsWith(m[1]));
}
/** A step as it is, and without the words that only run the next one when there are any / 段そのままと、次の語を走らせるだけの語を外した形（あれば） */
function leadForms(seg: string[]): string[][] {
  const n = seg.filter((t) => !ASSIGN_TOKEN.test(t)).length;
  const out = [seg];
  for (const u of [unwrap(seg), unwrap(seg, false)]) if (u.length && u.length < n && !out.some((o) => o.length === u.length)) out.push(u);
  return out;
}
/** Whether the search word or script was given by a flag, so the first plain word is a file (2026-11-28, the safety review of
 *  secret-api: `sed --expression=p ./<secret>` dropped the file as the script). sed and awk: a long `--expression` / `--file` /
 *  `--regexp`, or a short cluster holding "e" or "f" (`-nep`: the rest is the script); a flag read so wrongly can only stop more /
 *  探す語・台本を旗で渡したか。渡したなら最初のふつうの語は file（2026-11-28、secret-api の安全の向きの査読: `sed --expression=p
 *  ./<秘密>` で file を台本として外していた）。sed と awk: 長い `--expression`・`--file`・`--regexp`、または「e」か「f」を含む短い旗の束
 *  （`-nep` は残りが台本）。読み違えても止める側にしか倒れない */
function scriptGiven(head: string, args: string[]): boolean {
  if (head === "sed" || head === "awk") {
    //   A long flag may be cut short (`--expr=`, `--so=`), as GNU takes any unique start; gawk's `--source`, `--include` and `--exec` too /
    //   長い旗は略せる（`--expr=`・`--so=`。GNU は一意な頭を受ける）。gawk の `--source`・`--include`・`--exec` も
    return args.some((a) => longFlag(a, ["expression", "file", "regexp", "source", "include", "exec"]) || (/^-[^-]/u.test(a) && /[ef]/u.test(a.slice(1))));
  }
  //   jq's `-e` is the exit status, not a script; any short cluster holding `f` counts as `-f` (stopping more is the safe side) /
  //   jq の `-e` は終わりの状態で台本ではない。`f` を含む短い旗の束は `-f` と数える（止める側に倒す）
  if (head === "jq") return args.some((a) => longFlag(a, ["from-file"], 3) || (/^-[^-]/u.test(a) && a.includes("f")));
  return args.some((a) => a === "-e" || a === "-f" || a.startsWith("--regexp"));
}
/** The file `git commit` reads its message or template from (`-F`, `--file`, `-t`, `--template`, joined or not), if it names a secret
 *  (2026-11-28, the safety review of secret-api: `git commit -F ./<secret>` passed, git commit being skipped as text) /
 *  `git commit` が文や雛形を読む file（`-F`・`--file`・`-t`・`--template`。つないでも離しても）が秘密の名なら、その語
 *  （2026-11-28、secret-api の安全の向きの査読: git commit を文として飛ばしていたので `git commit -F ./<秘密>` を通していた） */
function commitFile(args: string[]): string | null {
  for (let k = 1; k < args.length; k++) {
    const a = args[k];
    let v: string | undefined;
    //   Cut short too (`--fil=`, `--tem`); `--pathspec-from-file` reads its lines as paths and puts a line that is none in the error /
    //   略した形も（`--fil=`・`--tem`）。`--pathspec-from-file` は行を道として読み、道でない行を誤りの文に出す
    const long = /^--([a-z-]+)(=(.*))?$/u.exec(a);
    if (long && longFlag(a, ["file", "template", "pathspec-from-file"])) v = long[2] !== undefined ? long[3] : args[k + 1];
    else if (/^-[^-]/u.test(a)) {
      const at = a.slice(1).search(/[Ft]/u);
      if (at >= 0) v = a.slice(at + 2) || args[k + 1];
    }
    if (v && fileArg(v)) return v;
  }
  return null;
}
//   A word the shell expands to file names (`*`, `?`, `[…]`, `{a,b}`, `{a..c}`) (2026-11-28, independent review ⑥: `cat ./.en*`
//   passed). The whole command is scanned for words with a glob mark outside quotes, whatever the head and wherever the step, and each is
//   opened against the payload's cwd and every dir a `cd` or `pushd` in the command names (the shell may or may not have moved: both are
//   looked in). A match that is a file with a secret name stops, except in a step whose head only looks at names or sizes (the safety
//   review of this change: per-head and per-step reading let `sort .en*`, `{ cat .en*; }`, `(cd sub); cat .en*` and `cat .\en*` through) /
//   殻が file の名に広げる語（2026-11-28、独立の査読 ⑥: `cat ./.en*` を通していた）。頭や段の読みに頼らず、命令全体から引用の外に
//   glob の印を持つ語を拾い、入力の cwd と、命令の中の `cd`・`pushd` が名指す dir のすべてで広げる（殻が移ったかどうかは問わず、両方を見る）。
//   当たった先が秘密の名の file なら止める。名前や大きさを見るだけの頭の段だけは除く（この直しの安全の向きの査読: 頭ごと・段ごとの読みでは
//   `sort .en*`・`{ cat .en*; }`・`(cd sub); cat .en*`・`cat .\en*` を通していた）
const GLOB_CH = /[*?[{]/u;
//   Heads whose glob only names or sizes the files; the step is read again by safeForm (`file -f`, `du --files0-from` are not looks) /
//   glob が file の名前か大きさしか出さない頭。段は safeForm でもう一度読む（`file -f`・`du --files0-from` は見るだけではない）
const LOOK_HEADS = new Set([...SAFE_HEADS, "echo", "printf", ":", "cd", "pushd"]);
//   Words that run the next word as the command (with their own flags) / 次の語を命令として走らせる語（それ自身の旗を持つ）
const WRAPS = new Set(["sudo", "env", "timeout", "nice", "time", "nohup", "exec", "command", "builtin", "!", "{", "then", "do", "else", "elif", "if",
  "while", "until", "doas", "caffeinate", "stdbuf", "ionice", "taskpolicy"]);
/** The words of a step after the words that only run the next one (`sudo -u x`, `env A=1`, `timeout 5`, `nice -n 9`, `{`, `then` …) /
 *  次の語を走らせるだけの語（`sudo -u x`・`env A=1`・`timeout 5`・`nice -n 9`・`{`・`then` など）を外した段の語 */
function unwrap(toks: string[], values = true): string[] {
  let k = 0;
  for (let n = 0; n < 8 && k < toks.length; n++) {
    while (k < toks.length && ASSIGN_TOKEN.test(toks[k])) k++;
    const w = lower(toks[k] ?? "");
    if (!WRAPS.has(w)) break;
    k++;
    while (k < toks.length && (toks[k].startsWith("-") || ASSIGN_TOKEN.test(toks[k]))) {
      //   A flag with a value; `values = false` reads the same flag as taking none (`command -p`, `caffeinate -s`, `time -p`) /
      //   値を取る旗。`values = false` は同じ旗を値を取らないと読む（`command -p`・`caffeinate -s`・`time -p`）
      if (values && (/^-[ugnskCp]$/u.test(toks[k]) || /^--(user|group|signal|kill-after|adjustment)$/u.test(toks[k]))) k++;
      k++;
    }
    if (w === "timeout" && /^[\d.]+[smhd]?$/u.test(toks[k] ?? "")) k++;                                           // the duration / 時間
  }
  return toks.slice(k);
}
/** A glob word read out of the raw command: `pat` keeps a glob mark only where the shell would read it (outside quotes and not after "\"),
 *  every other character escaped with "\"; `step` is the index of the step it stands in / 元の命令から読んだ glob の語。`pat` は殻が glob と
 *  読む所（引用の外で「\」の後ろでない）の印だけを残し、ほかの字はすべて「\」で逃がす。`step` は立つ段の番号 */
type GlobWord = { pat: string; text: string; step: number };
/** The words of the raw command, outside quotes cut at blanks and at `; & | ( ) < > \n`, with their steps; and each step's plain words /
 *  元の命令の語。引用の外の空白と `; & | ( ) < > 改行` で切り、段の番号を付ける。段ごとのふつうの語も返す */
function scanWords(s: string): { globs: GlobWord[]; steps: string[][] } {
  const globs: GlobWord[] = [];
  const steps: string[][] = [[]];
  let pat = "", text = "", has = false, q: string | null = null, inWord = false, depth = 0;
  //   `pattern)` is a case pattern, not opened by the shell / `型)` は case の型で、殻は広げない
  const end = (casePat = false) => {
    if (inWord) {
      steps[steps.length - 1].push(text);
      if (has && !casePat) globs.push({ pat, text, step: steps.length - 1 });
    }
    pat = ""; text = ""; has = false; inWord = false;
  };
  const chars = Array.from(s);
  //   `$(…)` inside double quotes is read outside quotes up to its ")" (its own quotes and words); "(" inside it is counted /
  //   二重引用の中の `$(…)` は、その「)」まで引用の外として読む（中の引用と語は中のもの）。中の「(」は数える
  const nest: (string | null)[] = [];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (q === '"' && c === "$" && chars[i + 1] === "(") { end(); nest.push(q); q = null; i++; continue; }
    if (!q && nest.length && c === "(") { end(); nest.push(null); continue; }
    if (!q && nest.length && c === ")") { end(); q = nest.pop() ?? null; continue; }
    if (q) {
      if (c === q) { q = null; continue; }
      if (q === '"' && c === "\\" && i + 1 < chars.length) { const d = chars[++i]; pat += "\\" + d; text += d; continue; }
      pat += "\\" + c; text += c; continue;
    }
    //   `$'…'` and `$"…"` are quotes, not a variable (`cat $'.e'n*`) / `$'…'`・`$"…"` は引用で、変数ではない
    if (c === "$" && (chars[i + 1] === "'" || chars[i + 1] === '"')) { q = chars[++i]; inWord = true; continue; }
    if (c === "'" || c === '"') { q = c; inWord = true; continue; }
    if (c === "\\" && i + 1 < chars.length) {
      const d = chars[++i];
      if (d !== "\n") { pat += "\\" + d; text += d; inWord = true; }
      continue;
    }
    //   A comment runs to the end of the line; its quotes are no quotes (`# don't`) / 注釈は行の終わりまで。その中の引用符は引用ではない
    if (c === "#" && !inWord) {
      while (i + 1 < chars.length && chars[i + 1] !== "\n") i++;
      continue;
    }
    //   A ")" closes an open "(" (a subshell, `$(`, `<(`); only one with none open ends a case pattern; a backquote cuts like "(" /
    //   「)」は開いた「(」（subshell・`$(`・`<(`）を閉じる。開いた「(」が無いときだけ case の型の終わり。バッククォートは「(」と同じく切る
    if (/\s/u.test(c) || ";&|()<>`".includes(c)) {
      const casePat = c === ")" && depth === 0;
      if (c === "(") depth++;
      else if (c === ")" && depth > 0) depth--;
      end(casePat);
      if (c !== " " && c !== "\t" && steps[steps.length - 1].length) steps.push([]);
      continue;
    }
    inWord = true;
    text += c;
    if ("*?[]{},".includes(c)) { pat += c; if ("*?[{".includes(c)) has = true; } else pat += "\\" + c;
  }
  end();
  return { globs, steps };
}
/** The POSIX classes inside brackets / 角括弧の中の POSIX の組 */
const CLASSES: Record<string, string> = { alpha: "\\p{L}", digit: "0-9", alnum: "\\p{L}0-9", upper: "\\p{Lu}", lower: "\\p{Ll}", space: "\\s",
  punct: "\\p{P}\\p{S}", xdigit: "0-9A-Fa-f", word: "\\p{L}0-9_" };
/** A glob for one name (marks as `pat` keeps them) as a regex: "*" and "?" do not take "/", a class keeps "!" / "^" as "^" and its POSIX
 *  classes; null when it is no glob the shell opens / 名前 1 つ分の glob（`pat` の形）を正規表現に。「*」「?」は「/」を取らない・組の「!」「^」は
 *  「^」・POSIX の組も読む。殻が開く glob でなければ null */
function globRe(g: string, flags = "u"): RegExp | null {
  let r = "";
  const ch = Array.from(g);
  for (let k = 0; k < ch.length; k++) {
    const c = ch[k];
    if (c === "\\" && k + 1 < ch.length) { r += ch[++k].replace(/[.*+?^${}()|[\]\\/-]/gu, "\\$&"); continue; }
    if (c === "*") { r += "[^/]*"; continue; }
    if (c === "?") { r += "[^/]"; continue; }
    if (c === "[") {
      let j = k + 1, body = "";
      if (ch[j] === "!" || ch[j] === "^") { body = "^"; j++; }
      let first = true, ok = false;
      for (; j < ch.length; j++) {
        if (ch[j] === "]" && !first) { ok = true; break; }
        first = false;
        if (ch[j] === "[") {
          //   `[:name:]`, its letters and ":" kept escaped in `pat` / `[:name:]`。字と「:」は `pat` の中で逃がしたまま
          let lit = "", z = j + 1;
          while (z < ch.length && lit.length < 12 && !lit.endsWith(":]")) { if (ch[z] === "\\" && z + 1 < ch.length) z++; lit += ch[z++]; }
          const cls = /^:([a-z]+):\]$/u.exec(lit);
          if (cls) { body += CLASSES[cls[1]] ?? "\\s\\S"; j = z - 1; continue; }
        }
        if (ch[j] === "\\" && j + 1 < ch.length) j++;
        body += ch[j].replace(/[\\\]^[-]/gu, (x) => (x === "-" ? "-" : "\\" + x));
      }
      if (!ok) { r += "\\["; continue; }
      r += `[${body}]`;
      k = j;
      continue;
    }
    r += c.replace(/[.*+?^${}()|[\]\\/]/gu, "\\$&");
  }
  try { return new RegExp(`^${r}$`, flags); } catch { return null; }
}
/** A word with its braces opened (`{a,b}`, and `{a..c}` / `{1..3}`), again and again, at most 64 words; marks escaped with "\" stay /
 *  中括弧（`{a,b}` と `{a..c}`・`{1..3}`）を開いた語。繰り返し、多くて 64 語。「\」で逃がした印はそのまま */
function braces(a: string): string[] {
  let out = [a];
  const open = /(?<!\\)\{((?:[^{}\\]|\\.)*)(?<!\\)\}/u;
  for (let n = 0; n < 8; n++) {
    const next: string[] = [];
    let opened = false;
    for (const w of out) {
      const m = open.exec(w);
      if (!m) { next.push(w); continue; }
      const inner = m[1];
      let parts: string[] | null = null;
      const seq = /^\\?(-?\w)\\?\.\\?\.\\?(-?\w)$/u.exec(inner);
      if (seq) {
        const [x, y] = [seq[1], seq[2]];
        const num = /^-?\d+$/u.test(x) && /^-?\d+$/u.test(y);
        const [p, q] = num ? [Number(x), Number(y)] : [x.codePointAt(0)!, y.codePointAt(0)!];
        parts = [];
        for (let v = p; parts.length < 64 && (p <= q ? v <= q : v >= q); v += p <= q ? 1 : -1) parts.push(num ? String(v) : String.fromCodePoint(v));
      } else if (/(?<!\\),/u.test(inner)) parts = inner.split(/(?<!\\),/u);
      if (!parts) { next.push(w.slice(0, m.index) + "\\{" + inner + "\\}" + w.slice(m.index + m[0].length)); opened = true; continue; }
      opened = true;
      for (const p of parts) next.push(w.slice(0, m.index) + p + w.slice(m.index + m[0].length));
    }
    out = next.slice(0, 64);
    if (!opened) break;
  }
  return out;
}
/** Whether a word stands in the raw text with no quote around it (a head written in quotes is a word of text) /
 *  語が元の文に引用符なしで立つか（引用符の中の頭は文の語） */
function bare(raw: string, w: string): boolean {
  const e = w.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  return new RegExp(`(^|[\\s;|&(<>=])${e}(?=$|[\\s;|&)<>])`, "u").test(raw);
}
/** The names in a dir (none when it cannot be read) / dir の中の名前（読めなければ無し） */
function listDir(d: string): string[] {
  try { return readdirSync(d); } catch { return []; }
}
/** Whether a path is a file (following a link) / 道が file か（link はたどる） */
function isFile(p: string): boolean {
  try { return statSync(p).isFile(); } catch { return false; }
}
/** A `pat` with its marks dropped (the literal word) / `pat` の印を外した字のままの語 */
const unescape = (p: string): string => p.replace(/\\(.)/gsu, "$1");
/** The dirs a command may stand in: the cwd and each `cd` / `pushd` target, read from each dir already found / 命令が立ちうる dir: cwd と、
 *  見つけた dir のそれぞれから読んだ `cd`・`pushd` の先 */
function cdDirs(steps: string[][], cwd: string): string[] {
  const dirs = [cwd];
  for (const st of steps) {
    const t = unwrap(st);
    if (t[0] !== "cd" && t[0] !== "pushd") continue;
    let to = t.slice(1).find((w) => !w.startsWith("-") || w === "-");
    if (!to || to === "-") continue;
    //   The lead `$PWD`, `$HOME`, `~+` and `~` are known; another expansion is not opened / 頭の `$PWD`・`$HOME`・`~+`・`~` は分かる
    to = to.replace(/^(?:\$\{?PWD\}?|~\+)(?=\/|$)/u, cwd).replace(/^(?:\$\{?HOME\}?|~)(?=\/|$)/u, homedir());
    if (to.includes("$")) continue;
    for (const d of [...dirs]) {
      const p = isAbsolute(to) ? to : join(d, to);
      //   A glob in the last part of the target is opened to the dirs it names (`cd su*`) / 先の最後の部分の glob は、名指す dir に広げる
      const k = p.lastIndexOf("/");
      const re = GLOB_CH.test(p.slice(k + 1)) ? globRe(p.slice(k + 1)) : null;
      const found = re ? listDir(p.slice(0, k) || "/").filter((n) => re.test(n)).map((n) => join(p.slice(0, k) || "/", n)) : [p];
      for (const f of found) if (!dirs.includes(f)) dirs.push(f);
    }
    if (dirs.length > 16) break;
  }
  return dirs;
}
//   A glob written for documents or patches (`docs/*.md`, `patches/*.patch`) is not aimed at a secret: a name of letters, digits, "_" and
//   "-" that holds the credential(s) word joined with "-" (`deploy-credentials.md`) passes (2026-12-23). Every other name with the word is still
//   stopped (the word alone, "_", ".", a space or a second extension by it), and so are a dir so named and every other secret name /
//   文書かパッチのための glob（`docs/*.md`・`patches/*.patch`）は秘密を狙っていない: 英数字・「_」・「-」だけの名で、credential(s) の語を「-」で
//   つないだ物（`deploy-credentials.md`）は通す（2026-12-23）。語を持つほかの名は止めたまま（語だけの名、語に「_」「.」空白や 2 つ目の拡張子が
//   付く名）。その名の dir の中と、ほかの秘密の名も止める
const DOC_GLOB = /\.(?:md|patch)$/u;
const DOC_NAME = new RegExp(`^(?:[\\w-]*-credent${I}als?(?:-[\\w-]*)?|credent${I}als?-[\\w-]*)\\.(?:md|patch)$`, "iu");
/** Whether a name that a document glob opens to is only a document; `at` is the dir it is in /
 *  文書の glob が広げた名が、ただの文書か。`at` はその名が在る dir */
const docName = (basePat: string, at: string, n: string): boolean =>
  DOC_GLOB.test(unescape(basePat))
  && DOC_NAME.test(n)
  && !SECRET.test(join(at, n))
  && !fileArg(join(at, "x.md"));
/** The first glob word in a command that the shell opens to a file with a secret name, outside a step that only looks at names or sizes /
 *  命令の中で、殻が秘密の名の file に広げる最初の glob の語。名前か大きさを見るだけの段のものは除く */
export function globAny(cmd: string, cwd = "", depth = 0): string | null {
  const s = maskHeredoc(cmd);
  if (!GLOB_CH.test(s)) return null;
  const { globs, steps } = scanWords(s);
  const base0 = cwd || process.cwd();
  //   The text given to another shell (`sh -c '…'`, `eval '…'`) is read as a command too (the third safety review) /
  //   ほかの殻に渡す文（`sh -c '…'`・`eval '…'`）も命令として読む（3 回目の安全の向きの査読）
  if (depth < 3) {
    for (const st of steps) {
      const t = unwrap(st);
      const h = lower((t[0] ?? "").split("/").pop() ?? "");
      const at = h === "eval" ? 1 : /^(ba|z|da|k)?sh$/u.test(h) ? t.findIndex((x, i) => i > 0 && /^-[a-z]*c[a-z]*$/u.test(x)) + 1 : 0;
      if (at > 0 && at < t.length) { const r = globAny(t.slice(at).join(" "), cwd, depth + 1); if (r) return r; }
    }
  }
  if (!globs.length) return null;
  const dirs = cdDirs(steps, base0);
  const dotglob = /\b(dotglob|globdots|glob_dots)\b/iu.test(s);
  //   `nocaseglob` matches without case (`.EN*`) / `nocaseglob` は大文字と小文字を区別しない
  const flags = /\b(nocaseglob|no_case_glob|nocasematch)\b|\(#i\)/iu.test(s) ? "iu" : "u";
  //   A look head redefined as a function, or names piped into `xargs`, can read the contents (`file() { cat "$@"; }`, `ls .en* | xargs cat`) /
  //   見るだけの頭を関数で作り直した形や、名前を `xargs` に渡す形は、中身を読める
  const fns = new Set([...s.matchAll(/(?:^|[\s;&|({])(?:function\s+)?([\w.-]+)\s*\(\s*\)|function\s+([\w.-]+)/gu)].map((m) => lower(m[1] ?? m[2])));
  const xargs = steps.some((st) => /^(xargs|parallel)$/u.test(lower((unwrap(st)[0] ?? "").split("/").pop() ?? "")));
  const looks = (st0: string[], text: string): boolean => !xargs && [unwrap(st0), unwrap(st0, false)].every((st) => {
    const head = lower((st[0] ?? "").split("/").pop() ?? "");
    return st.length > 0 && st[0] !== text && LOOK_HEADS.has(head) && !fns.has(head) && safeForm(head, st.slice(1));
  });
  for (const g of globs) {
    if (looks(steps[g.step], g.text)) continue;
    let pat = g.pat;
    //   `$PWD`, `$HOME`, `~+` and `~` at the start are known; another expansion is not opened / 頭の `$PWD`・`$HOME`・`~+`・`~` は分かる。ほかの展開は開かない
    //   Every letter of the lead is kept escaped, two characters each in `pat` / 頭の字はどれも逃がしたままで、`pat` の中で 2 字ずつ
    const lead = /^(?:\$\{?(PWD|HOME)\}?|~(\+)?)(?=\/|$)/u.exec(unescape(pat.slice(0, 18)));
    if (lead) pat = (lead[1] === "PWD" || lead[2] ? base0 : homedir()).replace(/./gsu, "\\$&") + pat.slice(2 * lead[0].length);
    if (/(?:^|[^\\])\\\$/u.test(pat)) continue;
    //   zsh's qualifier `(D)` lets "*" take dot names; the step cut at "(" already dropped the rest / zsh の修飾 `(D)` で「*」が「.」の名も取る
    const dots = dotglob || /\*\([^)]*D/u.test(s);
    for (const w of braces(pat)) {
      const k = w.lastIndexOf("\\/");
      const dirPat = k < 0 ? "" : w.slice(0, k);
      const basePat = k < 0 ? w : w.slice(k + 2);
      if (!basePat || /(?:^|[^\\])[*?[]/u.test(dirPat)) continue;                      // a glob in the dir part is not opened / dir の部分の glob は開かない
      if (!/(?:^|[^\\])[*?[]/u.test(basePat)) { if (fileArg(unescape(w))) return g.text; continue; }
      const re = globRe(basePat, flags);
      if (!re) continue;
      const dir = unescape(dirPat) || (k < 0 ? "." : "/");
      const dotPat = basePat.startsWith("\\.");
      for (const at of isAbsolute(dir) ? [dir] : dirs.map((d) => join(d, dir))) {
        if (listDir(at).some((n) => re.test(n) && (dots || dotPat || !n.startsWith(".")) && n !== "." && n !== ".."
          && fileArg((k < 0 ? "" : unescape(dirPat) + "/") + n) && !docName(basePat, at, n)
          && isFile(join(at, n)))) return g.text;
      }
    }
  }
  return null;
}

/** An error that reads as Python's in the crash text ("<name>: <message>") / 落ちたときの文で Python と同じに読める例外 */
function pyError(name: string, message: string): Error {
  const e = new TypeError(message);
  e.name = name;
  return e;
}
const pyType = (v: unknown): string => Array.isArray(v) ? "list" : typeof v === "string" ? "str" : typeof v === "boolean" ? "bool"
  : typeof v === "number" ? (Number.isInteger(v) ? "int" : "float") : v === null || v === undefined ? "NoneType" : "dict";
const STRIP = new RegExp(`^${S}+|${S}+$`, "gu");
const strip = (s: string): string => s.replace(STRIP, "");                        // Python's str.strip() / Python の str.strip()
const rstrip = (s: string, cs: string): string => {                              // Python's str.rstrip(chars) / Python の str.rstrip(chars)
  let e = s.length;
  while (e > 0 && cs.includes(s[e - 1])) e--;
  return s.slice(0, e);
};
const RSTRIP_WS = new RegExp(`${S}+$`, "u");
const rstripWs = (s: string): string => s.replace(RSTRIP_WS, "");
const cpLen = (s: string): number => Array.from(s).length;
const cp = (s: string, a: number, b?: number): string => Array.from(s).slice(a, b).join("");   // Python's s[a:b] / Python の s[a:b]
const lower = (s: string): string => s.toLowerCase();
const heredocs = (cmd: string): RegExpExecArray[] => [...cmd.matchAll(HEREDOC)];

//   A source file whose name only looks like a secret (2026-11-21, a second judge: 6 of 29 false stops read source dirs or files
//   whose path holds the credential word): when the last part ends in a source extension, only that part is looked at, with the word
//   "credential(s)" taken out. A `.json` or `.yaml` secret name, `.env.ts` and a private key name with `.py` are still stopped /
//   名前が秘密に似ているだけのソース（2026-11-21、2 人目の判じ: 空振り 29 件のうち 6 件は、道に credential の語を含む
//   ソースの dir や file を読む命令）: 最後の部分がソースの拡張子で終わるなら、その部分だけを、「credential(s)」の語を外して見る。
//   `.json`・`.yaml` の秘密の名・`.env.ts`・秘密鍵の名に `.py` を付けたものは今までどおり止める
//   Not `.md` / `.html` / `.txt` (2026-11-21, the safety review: a document can hold a written-down secret), nor `.sh` / `.exs`
//   (the re-review: a shell file exports keys, and Elixir keeps secret config in `.exs`) /
//   `.md`・`.html`・`.txt` は入れない（2026-11-21、安全の向きの査読: 文書には秘密を書き写しうる）。`.sh`・`.exs` も入れない
//   （再査読: shell の file は鍵を export し、Elixir は秘密の設定を `.exs` に置く）
const SOURCE_EXT = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|py|rb|go|rs|java|kt|kts|scala|swift|dart|c|h|cc|cpp|cs|php|lua|ex|vue|svelte|astro|css|scss|less|graphql|proto|snap)$/iu;
//   The word used to be taken out here; since 2026-11-23 SECRET has no branch for it, so there is nothing to take out /
//   もとはここで語を外していた。2026-11-23 から SECRET にその語の枝が無いので、外すものが無い

//   The word "credential(s)" stops only in the shape of a credentials file's name or path (2026-11-23, from the 2,067 commands in past
//   transcripts that the gate stopped: 1,115 stopped on this word, and nearly all were code names (`get_credential`),
//   English text ("credential not found"), git pathspec exclusions or source dirs). Stopped: a name with a data extension, even with
//   something after it (`credentials.json`, `gcp-credentials.yaml`, `.credentials.json`, `credentials.json.1`, `credentials.json~`) or a glob there
//   (`credentials.*`); the name as the last part of a path (`$HOME/.config/git/credentials`, `HEAD:config/credentials`); `.git-credentials`; any file in a
//   dir so named (`gcloud/legacy_credentials/…/adc.json`), source files aside. Passed: a word with no "/" (a code name, a word in a
//   sentence, a bare `credentials`), a dir written with a trailing "/", a URL, `credential.helper` /
//   「credential(s)」の語は、秘密の file の名か道の形のときだけ止める（2026-11-23。過去の会話の記録で門が止めた 2,067 本のうち 1,115 本が
//   この語で、ほぼ全部がプログラムの名・英語の文・git の除く指定・ソースの dir だった）。止める: データの拡張子つきの名（後ろに何か付いても、
//   そこが glob でも）・道の最後の部分の名・`.git-credentials`・その名の dir の中の file（ソースは除く）。通す: 「/」の無い語（プログラムの名・
//   文の中の語・素の `credentials`）・末尾が「/」の dir・URL・`credential.helper`
//   Widened after the safety review of 2026-11-23 (7 holes: paths not starting with `~/` or the home folder, `legacy_credentials/` dirs,
//   `.json.1` and globs, grep's include, `secrets.json5`, and the keychain's other spellings) /
//   2026-11-23 の安全の向きの査読（穴 7 つ）を受けて広げた
//   The re-review of 2026-11-23 (7 more holes) turned the reading back to the old direction: after the word, an end, ".", "_", "~", a
//   "-" not followed by a letter, or a copy's mark (` (1)`, ` 2.`, ` copy`) makes a file name, whatever the extension; before it,
//   anything that ends in a mark. What passes is narrowed to the forms the past false stops had: a word with no "/" and no "." or
//   copy mark after the word, a dir with a trailing "/", a URL other than `file://`, git's exclusion pathspec, `credential.helper`.
//   2026-11-23 の再査読（穴がさらに 7 つ）で、前の門の向きに戻した: 語の後ろが終わり・「.」・「_」・「~」・英字の続かない「-」・写しの印
//   （` (1)`・` 2.`・` copy`）なら、拡張子を問わず file の名。前は記号で終わる何でもよい。通すのは、過去の空振りの形だけに絞る: 「/」が無く
//   語の後ろに「.」も写しの印も無い語・末尾が「/」の dir・`file://` でない URL・git の除く pathspec・`credential.helper`
const AFTER = `($|\\.(?!$)|[_~]|-(?![A-Za-z\\u0130\\u0131])|${S}\\(\\d+\\)|${S}\\d+\\.|${S}copy)`;
//   One part of a path that is a credentials name / 道の 1 つの部分が、その名か
const CRED_NAME = new RegExp(`^([^/${PY_WS}]*[._-])?credent${I}als?${AFTER}`, "iu");
//   With no "/", only a name with a "." or a copy's mark after the word is a file (not `get_credential`, not `credential_id`) /
//   「/」が無ければ、語の後ろに「.」か写しの印がある名だけを file と読む
const CRED_FILE = new RegExp(`^([^/${PY_WS}]*[._-])?credent${I}als?(-(?![A-Za-z\\u0130\\u0131])[${W}-]*)?(\\.(?!$)|~|${S}\\(\\d+\\)|${S}\\d+\\.|${S}copy)`, "iu");
const MEMBER = new RegExp(`[\\p{L}\\p{N})\\]]\\.credent${I}als?\\.[A-Za-z]`, "iu");   // `obj.credentials.name`
const DOT_CRED = new RegExp(`^\\.[^/${PY_WS}]*[_-]credent${I}als?$`, "iu");   // `.git-credentials`, `.docker-credentials`
const GIT_KEY = new RegExp(`^credent${I}al\\.[A-Za-z]`, "u");        // git's config keys / git の設定の名
//   The four methods of the browser's Credential Management API written bare (`<name>.get` in a sentence about WebAuthn code), as a
//   whole word in the whole-command reading only (wholeHit), where words are cut out of sentences (2026-11-27, a stop on a long text
//   in a Rust project). The set is fixed by the standard. Where a command is read (bashHit) and in a program's text, `<name>.get` stops as
//   before (the safety review of this change: there `python3 -c 'open("<name>.store")'`, `openssl base64 -in <name>.store` and
//   `git config --file=<name>.store` had come to pass) /
//   ブラウザの Credential Management API の 4 つの関数を素で書いた形（WebAuthn のコードを説明する文の中の `<名>.get`）。文から語を切り出す
//   全文の読み（wholeHit）の、語まるごとのときだけ（2026-11-27、ある Rust の project で長い文を止めた回）。名の組は標準で決まっている。命令を
//   読める形（bashHit）とプログラムの本文の中では、これまでどおり止める（この直しの安全の向きの査読: そこでは
//   `python3 -c 'open("<名>.store")'`・`openssl base64 -in <名>.store`・`git config --file=<名>.store` が通るようになっていた）
const CRED_API = new RegExp(`^credentials\\.(get|create|store|preventSilentAccess)$`, "u");
//   The word followed by a URL query `?<name>=` is a URL, not a file (2026-11-25, the owner's decision, plan A: `curl -s "$B/credentials?pageSize=300"`
//   was stopped; the variable hid the scheme, and the "?" was read as a glob). A bare "?" or `?*` is a glob (`cat ./credential?` matches
//   `./credentials`), so it still stops. A glob `credentials?a=1` can only match a file named `credentials` + one more character + `a=1`,
//   never the credentials file itself. Nothing but the query may follow ("/" after it stops), and `file://` is still a local path.
//   Only the glob reading is dropped (isSecretPath): a word in a dir so named (`/run/credentials/credentials?a=1`) still stops /
//   語の後ろに URL の問い `?<名>=` が続く語は URL で、file ではない（2026-11-25、持ち主の決め 案 A: `curl -s "$B/credentials?pageSize=300"` を
//   止めていた。変数が scheme を隠し、「?」を glob と読んだ）。素の「?」や `?*` は glob（`cat ./credential?` は `./credentials` に当たる）
//   なので止める。glob の `credentials?a=1` が当たりうるのは `credentials`＋1 字＋`a=1` の名の file だけで、秘密の file そのものには
//   当たらない。問いの後ろに「/」が来れば止める。`file://` は今までどおり手元の道。外すのは glob の読み（isSecretPath）だけで、その名の dir の
//   中の語（`/run/credentials/credentials?a=1`）は止める
//   Only a word the shell does not reshape (2026-11-25, the safety review, item 4: `cat ${X%<name>?a=1}<name>`, `$D/<name>${IFS}<name>?a=1`
//   and `X=$D/<name>?a=1; cat "${X%%\?*}"` passed). The query's value holds no "$", "{", "}", back quote, quote, "(", ")", "\" or space,
//   and before it only a bare `$NAME` / `${NAME}` at the head (NAME not IFS) may expand. In the whole-command reading the words are cut
//   at those marks, so wholeHit asks more (bareWord). Nor "|", "^" or "+" anywhere in the word (2026-11-25, the safety review, second
//   round, item 3: `find -E $D -regex '.*<name>?a=1|.*<name>'` and `fd '<name>?a=1|^<name>' -x cat` read the file, the right side of "|"
//   matching it alone; "(" ")" "\" were out already). In a URL they are written `%7C` `%5E` `%2B`. Without "|" and "(" a regex in the
//   word still needs a letter after the name, as a shell glob does /
//   殻が形を変えない語だけ（2026-11-25、安全の向きの査読 4 件目: `cat ${X%<名>?a=1}<名>`・`$D/<名>${IFS}<名>?a=1`・
//   `X=$D/<名>?a=1; cat "${X%%\?*}"` を通していた）。問いの値に「$」「{」「}」・逆引用符・引用符・「(」「)」・「\」・空白を含まず、問いより
//   前で展開してよいのは頭の素の `$NAME`・`${NAME}`（NAME は IFS でない）だけ。全文を見る形では語がその記号で切れているので、wholeHit が
//   さらに問う（bareWord）。語のどこにも「|」「^」「+」を許さない（2026-11-25、安全の向きの査読 2 回目 3 件目: `find -E $D -regex
//   '.*<名>?a=1|.*<名>'` と `fd '<名>?a=1|^<名>' -x cat` が file を読んだ。「|」の右が単独で当たる。「(」「)」「\」は前から外れていた）。
//   URL では `%7C`・`%5E`・`%2B` と書く。「|」と「(」が無ければ、語の中の正規表現も殻の glob と同じく名の後ろに字を要る
const NOT_URL_CH = `$\\{\\}\`'"()\\\\|^+${PY_WS}`;
//   Nor "?" or "*" in the query's value (2026-11-25, the safety review, third round, item 2: in `find -E -regex '.*<name1>?s=*'` the "?"
//   makes the name's last letter optional and "=*" allows no "=", so the regex matched the file itself). In a URL they are written `%3F`
//   `%2A`. "[" "]" stay: a bracket cannot make "=" absent. "{n,m}" and "+" are out by NOT_URL_CH, and the name before "=" holds no
//   quantifier / 問いの値に「?」「*」も許さない（2026-11-25、安全の向きの査読 3 回目 2 件目: `find -E -regex '.*<単数の名>?s=*'` では
//   「?」が名の最後の字を省けるものにし、「=*」が「=」の無い形を許して、正規表現が file そのものに当たった）。URL では `%3F`・`%2A` と書く。
//   「[」「]」は残す（括弧で「=」を無くせない）。「{n,m}」と「+」は NOT_URL_CH で外れ、「=」より前の問いの名に量指定の字は無い
const NOT_VALUE_CH = "?*";
const URL_QUERY = new RegExp(`^(?:\\$([A-Za-z_][A-Za-z0-9_]*)|\\$\\{([A-Za-z_][A-Za-z0-9_]*)\\})?[^${NOT_URL_CH}]*`
  + `credent${I}als?\\?[A-Za-z_][A-Za-z0-9_.%-]*=[^/${NOT_VALUE_CH}${NOT_URL_CH}]*$`, "iu");
const urlQuery = (x: string): boolean => {
  const m = URL_QUERY.exec(x);
  return m !== null && (m[1] ?? m[2]) !== "IFS" && !/file:/iu.test(x);
};
/** Whether the word names a credentials file by its shape / 語が、形から秘密の file の名か */
function credName(x: string): boolean {
  let y = x;
  if (/^file:\/\//iu.test(y)) y = y.slice(7);                              // file:// reads a local file / 手元の file を読む
  else if (y.includes("://")) return false;                                   // a URL / URL
  const parts = y.split("/");
  const base = parts[parts.length - 1];
  if (parts.length > 1 && CRED_NAME.test(base)) return true;                  // a name in a path / 道の中の名
  //   A dotfile so named is a file even with no "/" (`.git-credentials`) (2026-11-23, the third safety review) /
  //   その名の「.」で始まる file は、「/」が無くても file（`.git-credentials`）（2026-11-23、3 回目の安全の向きの査読）
  if (DOT_CRED.test(base)) return true;
  //   …but not a member of a program's object (`navigator.credentials.get`, `persona.credential.attach`) (2026-11-23, real commands) /
  //   …ただしプログラムの物の中身（`navigator.credentials.get`）は除く（2026-11-23、実際の命令）
  if (parts.length < 2 && CRED_FILE.test(base) && !GIT_KEY.test(base) && !MEMBER.test(base)) return true;   // a file name with no "/" / 「/」の無い file の名
  //   Any file in a dir so named; a source file was judged before this (secretName) /
  //   その名の dir の中の file。ソースは手前（secretName）で判じてある
  return base !== "" && parts.slice(0, -1).some((q) => CRED_NAME.test(q));
}
//   In a program's text (`-c`, `-e`, a python heredoc) a path can be written in pieces (`join(home, "legacy_credentials", "a.json")`), so a
//   name made of a word, "_" or "-" and the word (`legacy_credentials`) stops there too (2026-11-23, the safety re-review) /
//   プログラムの本文（`-c`・`-e`・python の heredoc）では道を切れ端で書けるので、前に「_」か「-」でつないだ名（`legacy_…`）もそこでは止める
//   （2026-11-23、安全の向きの再査読）
const CRED_JOINED = new RegExp(`^[^/${PY_WS}]*[_-]credent${I}als?$`, "iu");
/** A name joined with "_" or "-" to the word, not a source file / 語に「_」か「-」でつないだ名で、ソースでないもの */
const joinedName = (t: string): boolean => CRED_JOINED.test(t) && !PUBLIC.test(t) && !SOURCE_EXT.test(t);
/** A dir so named, written with a trailing "/" / その名の dir を末尾の「/」つきで書いた語 */
const dirArg = (t: string): boolean => t.length > 1 && t.endsWith("/") && !t.includes("://") && secretName(t + "x");
/** Where a file is taken, a name with no "/" is a file in the current dir / file を受け取る位置では、「/」の無い名は今の dir の file */
const fileArg = (t: string): boolean => isSecretPath(t) || (!t.includes("/") && !t.includes("://") && !t.startsWith(":") && secretName("x/" + t));
//   Heads that put a file's contents out or carry it away, where a bare name is a file in the current dir /
//   file の中身を出すか運び出す頭。ここでは素の名を今の dir の file と読む
const READ_HEADS = new Set(["cat", "bat", "less", "more", "head", "tail", "nl", "tac", "base64", "xxd", "od", "hexdump", "strings", "cp", "scp", "rsync",
  "mv", "tar", "zip", "gzip", "7z", "sed", "awk", "vim", "vi", "nano", "emacs", "open", "pbcopy", "tee", "dd", "jq", "yq", "source", ".", "perl"]);
/** The first word of a text that names a secret file; `code`: the text is a program's / 文の中で秘密の file を名指す最初の語。`code`: プログラムの本文 */
const credIn = (s: string, code = false): string | null =>
  s.split(WORD_SEP).find((t) => t && (secretName(t) || (code && joinedName(t)))) ?? null;

//   `cred` false: the credential(s) word stops only as `.git-credentials` and the like, for a URL (2026-11-25) /
//   `cred` が false: credential(s) の語は `.git-credentials` などの形でだけ止める。URL のため（2026-11-25）
function secretName(x: string, cred = true): boolean {
  const base = x.split("/").pop() ?? x;
  if (!SOURCE_EXT.test(base)) return (SECRET.test(x) || (cred ? credName(x) : DOT_CRED.test(base))) && !PUBLIC.test(x);
  //   The name without its extension too (2026-11-21, the safety review: a secret name with a second extension before the source one) /
  //   拡張子を外した名も見る（2026-11-21、安全の向きの査読: 秘密の名にもう 1 段の拡張子を挟んでからソースの拡張子を付けた形）
  return [base, base.replace(SOURCE_EXT, "")].some((z) => SECRET.test(z) && !PUBLIC.test(z));
}

//   A git revision before ":" (`HEAD`, `HEAD~2`, a hash, a tag, a branch, `origin/main`, `HEAD@{1}`, `HEAD^{tree}`, or `:0:` for the
//   index; 2026-11-23, the third safety review: tags and `@{...}` were not read) /
//   「:」の前の git の版（`HEAD`・`HEAD~2`・hash・タグ・枝・`origin/main`・`HEAD@{1}`・`HEAD^{tree}`、index は `:0:`。
//   2026-11-23、3 回目の安全の向きの査読: タグと `@{…}` を読んでいなかった）
const REV_PATH = /^([\w.-]+(\/[\w.-]+)*|@)(@\{[^}]*\})?([~^](\d+|\{[^}]*\})?)*:(?![:/])|^:[0-3]:/u;
/** Whether one word names a secret file. Also looks behind `HEAD:<secret>` and `--file=<secret>` /
 *  1 つの語が秘密の file を名指すか。`HEAD:<秘密>` や `--file=<秘密>` の後ろも見る */
//   `query` false: the URL query exception is not taken (wholeHit, where the word may have been cut out of an expansion) /
//   `query` が false: URL の問いの例外を取らない（wholeHit。語が展開の中から切り出されたかもしれない）
export function isSecretPath(t: string, cred = true, query = true): boolean {
  const after = (sep: string): string => { const k = t.indexOf(sep); return k < 0 ? t : t.slice(k + 1); };
  //   git's exclusion pathspec (`:!x`, `:^x`, `:(exclude)x`) leaves files out, it reads none (2026-11-23) /
  //   git の除く pathspec（`:!x`・`:^x`・`:(exclude)x`）は file を外すもので、読まない（2026-11-23）
  if (/^:(!|\^|\(exclude)/u.test(t)) return false;
  //   A URL is not cut at its ":" (2026-11-23: `https://host/a/<name>` would read as the path `//host/a/<name>`) /
  //   URL は「:」で切らない（2026-11-23: `https://host/a/<名>` が道 `//host/a/<名>` に見える）
  //   What follows `<rev>:` is a path from the repo's top (`HEAD:<name>`) (2026-11-23, the safety re-review) /
  //   `<版>:` の後ろは repo の一番上からの道（2026-11-23、安全の向きの再査読）
  const rm = REV_PATH.exec(t);
  const rev = rm ? "x/" + t.slice(rm[0].length) : "";
  //   curl's `@<file>` sends the file (2026-11-23, the third safety review) / curl の `@<file>` は file を送る（2026-11-23、3 回目の安全の向きの査読）
  for (const x of new Set([t, t.includes("://") ? t : after(":"), after("="), rev, t.startsWith("@") ? t.slice(1) : ""])) {
    if (x && secretName(x, cred)) return true;
  }
  //   A word the shell expands is also looked at piece by piece (2026-11-09, the review of gate-holes: `{--complement,<secret>}` and
  //   `<secret>*` were not read as a secret name) / 殻が広げる語は、片ごとにも見る（2026-11-09、gate-holes の査読。
  //   `{--complement,<秘密>}` と `<秘密>*` を秘密の名と読んでいなかった）
  //   …but a glob whose last part is a source name looks only at that part, as a plain source name does (2026-11-21) /
  //   …ただし最後の部分がソースの名の glob は、ふつうのソースの名と同じく、その部分だけを見る（2026-11-21）
  //   A URL's query is not a glob (2026-11-25); names joined with "," in it are still looked at one by one /
  //   URL の問いは glob でない（2026-11-25）。その中の「,」でつないだ名は今までどおり 1 つずつ見る
  if (query && urlQuery(t)) return t.includes(",") && t.split(",").some((x) => x !== t && x !== "" && isSecretPath(x, cred, query));
  if (/[{}*?[]/u.test(t)) {
    const base = t.split("/").pop() ?? t;
    const w = SOURCE_EXT.test(base) && !/[{},]/u.test(base) ? base : t;
    //   A piece is a part of a path, so a bare name there stops (2026-11-23, the safety re-review: `~/.aws/{config,<name>}`, `*<name>*`) /
    //   片は道の部分なので、そこの素の名は止める（2026-11-23、安全の向きの再査読）
    return w.split(/[{},*?[\]]+/u).some((x) => x !== t && x !== "" && (isSecretPath(x, cred, query) || (cred && w === t && credName("x/" + x + (x.endsWith(".") ? "z" : "")))));
  }
  //   Names joined with "," are looked at one by one (2026-11-21, the safety review: `--inputs=<secret>,a.py` ends in a source name) /
  //   「,」でつないだ名は 1 つずつ見る（2026-11-21、安全の向きの査読: `--inputs=<秘密>,a.py` はソースの名で終わる）
  if (t.includes(",")) return t.split(",").some((x) => x !== t && x !== "" && isSecretPath(x, cred, query));
  return false;
}

/** Whether the form is known not to put the value out / 値が出ないと分かっている形か */
function safeForm(head: string, args: string[]): boolean {
  //   Not when the names are read from a file (2026-11-28, the safety review of secret-api: `file -f ./<secret>` passed). `file -f`,
  //   `--files-from` and `--files0-from` (du, wc) read each line of the file as a name, and a line that is no file comes back in the error,
  //   so the values come out /
  //   名前を file から読む形は除く（2026-11-28、secret-api の安全の向きの査読: `file -f ./<秘密>` を通していた）。`file -f`・
  //   `--files-from`・`--files0-from`（du・wc）は file の行を名前として読み、file でない行は誤りの文に出るので、値が出る
  //   Cut short too (`--files=`, `--files0=`); `file -m` / `--magic-file` puts each line of the file in a warning, `du -X` /
  //   `--exclude-from` reads the file's lines (the safety review of this change) /
  //   略した形も（`--files=`・`--files0=`）。`file -m`・`--magic-file` は file の行を警告の文に出し、`du -X`・`--exclude-from` は file の行を読む
  //   （この直しの安全の向きの査読）
  if (SAFE_HEADS.has(head)) return !args.some((a) => longFlag(a, ["files-from", "files0-from", "magic-file", "exclude-from"], 5)
    || (head === "file" && /^-[^-]*[fm]/u.test(a)) || (head === "du" && /^-[^-]*X/u.test(a)));
  //   ag: only at a flag position (2026-11-21) / ag は旗の位置のときだけ（2026-11-21）
  if (head === "ag") return agNamesOnly(args);
  if (["grep", "egrep", "fgrep", "rg"].includes(head)) {
    //   Used only for the input after "<" now, and grepFiles still reads the command after it (2026-11-21) /
    //   いまは「<」の入力のときだけ使い、その後も grepFiles が命令を読む（2026-11-21）
    return args.some((a) => ["-c", "-l", "-L", "-q", "--count", "--files-with-matches", "--files-without-match", "--quiet"].includes(a)
      || (a.startsWith("-") && !a.startsWith("--") && Array.from(a.slice(1)).some((c) => "clLq".includes(c))));
  }
  if (head === "cut") {
    //   Only `cut -d= -f1` (only the key names come out). The delimiter is exactly "=": with another one, a `KEY=VALUE` line without it
    //   comes out whole (an independent review)
    //   `cut -d= -f1` の 1 形だけ（鍵の名前だけが出る）。区切りは `=` ちょうどに絞る。ほかの区切りだと、区切りを含まない `KEY=VALUE` の
    //   行が丸ごと出る（独立の査読）
    //   No other flag but `-s` (2026-11-09, found while weighing secret-05): GNU cut's `--complement` prints every field but the first,
    //   that is the values / `-s` 以外の旗を許さない（2026-11-09、secret-05 を考えるときに見つけた）。GNU の cut の `--complement` は
    //   1 つ目以外の欄、つまり値を出す
    //   And `-s` is required (2026-11-09, the owner's decision, plan 1): without it a line with no "=" (the rest of a value over several
    //   lines) comes out whole / `-s` も求める（2026-11-09、持ち主の決め 案 1）。無いと「=」の無い行（複数行の値の続き）が丸ごと出る
    //   No word the shell expands into other words (2026-11-09, the review of gate-holes): `{--complement,<secret>}` becomes a flag
    //   and a file name after the reading, and `*` `?` `[` can match a file named like a flag /
    //   殻が別の語に広げる語を許さない（2026-11-09、gate-holes の査読）。`{--complement,<秘密>}` は読んだ後に旗と file 名に化け、
    //   `*` `?` `[` は旗の名の file に当たりうる
    return args.includes("-d=") && args.includes("-f1") && args.includes("-s")
      && !args.some((a) => a.startsWith("-") && a !== "-d=" && a !== "-f1" && a !== "-s")
      && !args.some((a) => /[{}*?[]/u.test(a));
  }
  if (head === "git" && args.length && ["check-ignore", "ls-files", "status"].includes(args[0])) return true;
  return false;
}

//   A form that cannot be read for sure falls to matching the whole command (2026-09-30, an independent review): command and process
//   substitution, a name through a variable, the shell's history words, and a heredoc written and run in the same command
//   読みが確かでない形は、命令文全体に当てる（前の形）に倒す（2026-09-30、独立の査読）。命令置換・逆引用・プロセス置換、
//   変数への代入を通した名前、直前の引数を指す特別な変数、heredoc で台本を書いて同じ命令で実行する形
const RISKY = new RegExp(`\\$\\(|\`|<\\(|>\\(|!\\$|!!|\\$_(?![${W}])|(^|[${PY_WS};&|(])[A-Za-z_][A-Za-z0-9_]*=`, "u");
const EXEC_FILE = new RegExp(`(^|[${PY_WS};&|])(bash|sh|zsh|dash|source|\\.|python3?|node|ruby|perl|chmod)${S}`, "u");
//   "," too: the shell's brace expansion lists its words with it (2026-11-09, the review of gate-holes:
//   `<(cut -s -d= -f1 {--complement,<secret>})` left the word "--complement,<secret>") /
//   「,」でも割る。殻の中括弧の展開は語を「,」で並べる（2026-11-09、gate-holes の査読。`{--complement,<秘密>}` が 1 語のまま残った）
const WORD_SEP = new RegExp(`[${PY_WS};&|()<>\`$"'{},]+`, "u");

/** Match the whole command (where a form cannot be read for sure). Also per word split at the shell's marks, so a name right before
 *  `)` `;` `|` is not missed (2026-09-30) /
 *  命令文全体に当てる（読みが確かでない形の倒し先）。殻の記号で区切った語ごとにも見る（2026-09-30。名前の直後の `)`・`;`・`|` で取りこぼさない） */
export function wholeHit(v: string): string | null {
  const m = SECRET.exec(v);
  if (m && !PUBLIC.test(v)) return strip(m[0]);
  //   After a head that puts contents out (cat, cp, tar …), a bare name is a file here too (globs: globAny) (2026-11-28, the safety review of
  //   secret-api: `R=$(x); cat <name>` passed, the bare name being read as a word of text). The steps are cut roughly at the shell's marks;
  //   a wrong cut can only stop more /
  //   中身を出す頭（cat・cp・tar など）の後ろでは、ここでも素の名を file と読む（glob は globAny）（2026-11-28、secret-api の安全の向きの査読:
  //   `R=$(x); cat <名>` で素の名を文の語と読んで通していた）。段は殻の記号でおおまかに切り、段の中は殻の引用の決まりで語に割る（割れない段は
  //   見ない）。heredoc の本文は外し、sed・awk の台本（最初の語）は file と読まない
  //   A step is cut roughly at the shell's marks and split into words by the shell's quoting (a step that does not split is skipped); a
  //   heredoc's body is left out, and the script of sed or awk (the first word) is not a file
  for (const step of maskHeredoc(v).split(/[;&|\n()`]/u)) {
    const ws = (pyShlexSplit(step) ?? []).filter((w) => w && !ASSIGN_TOKEN.test(w));
    if (!ws.length || !bare(step, ws[0])) continue;
    const head = lower(ws[0].split("/").pop() || ws[0]);
    if (!READ_HEADS.has(head)) continue;
    let rest = ws.slice(1);
    if (PATTERN_FIRST.has(head) && !scriptGiven(head, rest)) {
      const pos = rest.findIndex((w) => !w.startsWith("-"));
      if (pos >= 0) rest = [...rest.slice(0, pos), ...rest.slice(pos + 1)];
    }
    const f = rest.find((w) => !w.startsWith("-") && !w.includes("$") && fileArg(w));
    if (f) return f;
  }
  //   The URL query exception only for a word written bare: no expansion that can cut or rebuild a word anywhere in the command, and
  //   every place of the word starts a shell word (2026-11-25, the safety review, item 4) /
  //   URL の問いの例外は、素で書いた語だけ: 命令のどこにも語を切ったり組み直したりできる展開が無く、語のどの居場所も殻の語の頭（2026-11-25、
  //   安全の向きの査読 4 件目）
  const quiet = !RESHAPE.test(v);
  for (const t of v.split(WORD_SEP)) {
    if (t && !CRED_API.test(t) && isSecretPath(t, true, quiet && bareWord(v, t))) return t;
  }
  //   A program's text given with `-c` / `-e` is read as a program here too (2026-11-23, the safety re-review: `node -e` with
  //   `path.join(…, "legacy_<name>", …)` fell here and passed) /
  //   `-c`・`-e` で渡したプログラムの本文は、ここでもプログラムとして読む（2026-11-23、安全の向きの再査読）
  //   Only the program's own text is read so (2026-11-27, a stop in a Rust project: in `R=$(curl … | python3 -c '…'); curl -d
  //   grant_type=client_<name> …` the curl after the program was read as program text). A quoted text is cut at its closing quote; a
  //   double-quoted one holding `$(` or a back quote, or an unquoted one, is read to the end as before. Every `-c` / `-e` is read, not
  //   only the first. The words outside the program were matched above as everywhere /
  //   プログラムとして読むのはプログラムの本文だけ（2026-11-27、ある Rust の project で止めた回: `R=$(curl … | python3 -c '…'); curl -d
  //   grant_type=client_<名> …` で、プログラムの後ろの curl までプログラムの本文と読んでいた）。引用した本文は閉じの引用符で切る。
  //   `$(` か逆引用符を含む二重引用の本文と、引用しない本文は、これまでどおり最後まで読む。最初の 1 つでなく、どの `-c`・`-e` も読む。
  //   プログラムの外の語は、上でほかの所と同じく当ててある
  for (const ic of v.matchAll(new RegExp(INTERP_CODE.source, "gu"))) {
    const c = credIn(programText(v.slice(ic.index + ic[0].length).replace(/^[ \t]+/u, "")), true);
    if (c) return c;
  }
  return null;
}
/** The program's step from `s` on: up to the first ";", "|", "&", newline or unmatched ")" outside quotes, so quotes joined into
 *  one word (`'a'"b"`, `'\''`), the words after the text (`sys.argv`) and a here-string (`<<<`) stay in it (2026-11-27, the safety
 *  review of this change: cutting at the closing quote let `R=$(x); python3 -c '…"'legacy_<name>'"…'` pass). With `$(`, a back
 *  quote or an unclosed quote, the rest / `s` から始まるプログラムの段: 引用の外の最初の「;」「|」「&」・改行・対の無い「)」まで。
 *  つないだ引用（`'a'"b"`・`'\''`）・本文の後ろの語（`sys.argv`）・here-string（`<<<`）も段に入る（2026-11-27、この直しの安全の向きの
 *  査読: 閉じの引用符で切ると `R=$(x); python3 -c '…"'legacy_<名>'"…'` を通した）。`$(`・逆引用符・閉じない引用があれば残り全部 */
function programText(s: string): string {
  let q = "", depth = 0;
  for (let k = 0; k < s.length; k++) {
    const ch = s[k];
    if (q === "'") { if (ch === "'") q = ""; continue; }
    if (ch === "`" || (ch === "$" && s[k + 1] === "(")) return s;
    if (q === '"') { if (ch === "\\") k++; else if (ch === '"') q = ""; continue; }
    if (ch === "\\") { k++; continue; }
    if (ch === "'" || ch === '"') { q = ch; continue; }
    if (ch === "(") { depth++; continue; }
    if (ch === ")") { if (depth === 0) return s.slice(0, k); depth--; continue; }
    if (ch === ";" || ch === "|" || ch === "&" || ch === "\n") return s.slice(0, k);
  }
  return s;
}
//   `${…}`, `$(…)`, back quotes, process substitution, zsh's modifiers on a bare name (`$X:s/a/b/`), and a change of IFS (`IFS=?` splits
//   an unquoted `$X` at the "?") /
//   `${…}`・`$(…)`・逆引用符・プロセス置換・素の名への zsh の修飾（`$X:s/a/b/`）・IFS の変更（`IFS=?` は引用しない `$X` を「?」で割る）
const RESHAPE = /\$\{|\$\(|`|[<>]\(|\$[A-Za-z_][A-Za-z0-9_]*:|(^|[^A-Za-z0-9_])IFS\+?=/u;
/** Whether every place of `t` in `v` starts a shell word (after the start, a space or a quote; not after "$", "=", "{" …) /
 *  `v` の中の `t` のどの居場所も、殻の語の頭か（始まり・空白・引用符の後。「$」「=」「{」などの後ではない） */
function bareWord(v: string, t: string): boolean {
  for (let k = v.indexOf(t); k >= 0; k = v.indexOf(t, k + 1)) {
    if (k > 0 && !new RegExp(`[${PY_WS}'"]`, "u").test(v[k - 1])) return false;
  }
  return true;
}
const INTERP_CODE = new RegExp(`(^|[${PY_WS};&|(])(python[0-9.]*|node|ruby|perl)(${S}+-[^${PY_WS}]*)*${S}+-[ce](${S}|$)`, "u");

//   The body of a heredoc to python/python3 passes only when it fits the allow list (2026-10-21, the owner's decision): an interpreter of
//   python/python3 only; a quoted marker (`<<'X'`, `<<"X"`), not `<<X` (the shell runs the body's $(…) first) nor `<<-`; the step's output
//   not wired to a pipe, a redirection or a substitution, and no command after it; every line that names a secret is a `#` comment or a
//   `print(...)` of one literal, and print lines count only when the body is made only of comments, blank lines and such prints; no
//   triple quotes, no trailing "\", no CR, no coding declaration. Anything else is matched as a whole command (stopped)
//   python/python3 への heredoc の本文は、許しの名簿に当たるときだけ通す（2026-10-21、持ち主の決め）。解釈系は python/python3 だけ／
//   区切りの語を引用符で囲む形だけ（`<<X` は殻が本文の $(…) を先に実行し、`<<-` は閉じを殻と違う所で読む）／段の出力がパイプ・
//   リダイレクト・置換につながらず、後ろに別の命令が続かない／秘密の名前が出る行がどれも「行頭が `#` の註」か「literal 1 つだけの
//   print(...)」（print の行を許すのは、本文が註・空行・その print だけでできているとき）／三重引用符・行末の `\`・CR・符号の宣言が無い。
//   ほかは命令文全体に当てる（止める）
const TRIPLE = /'''|"""/u;
const PRINT_LITERAL = new RegExp(`^${S}*print\\(${S}*(?:'[^'\\\\]*'|"[^"\\\\]*")${S}*\\)${S}*$`, "u");
const COMMENT = new RegExp(`^${S}*#`, "u");
const CODING = /^[ \t\f]*#[^\n]*?coding[:=]/u;          // PEP 263 (lines 1 and 2): utf-7 can hide a newline in a comment / 符号の宣言
const OUT_WIRE = /[|<>`]|\$\(|&/u;
const QUOTED_MARK = new RegExp(`^<<-?${S}*['"]`, "u");

/** Whether that one line names a secret file (public keys and templates aside) / その 1 行に秘密の file の名前が在るか */
const secretLine = (ln: string): boolean => (SECRET.test(ln) || credIn(ln, true) !== null) && !PUBLIC.test(ln);

/** Whether the heredoc `h` to python/python3 may pass with its body masked / python/python3 への heredoc `h` を、本文を伏せて通してよいか */
function relaxable(cmd: string, h: RegExpExecArray): boolean {
  const at = h.index;
  if (rstrip(heredocHead(cmd, at), "0123456789.") !== "python") return false;   // python / python3 only
  if (cmd.slice(at, at + 3) === "<<-") return false;                              // not `<<-`
  if (!QUOTED_MARK.test(cmd.slice(at))) return false;                             // the marker must be quoted / 区切りの語は引用符で囲む形だけ
  const pre = cmd.slice(0, at);                                                    // the python call before the heredoc / heredoc の手前
  if (PIPED_SH.test(pre) || OUT_WIRE.test(pre) || /[;&|]/u.test(pre)) return false;
  const opener = h[2];                                                             // the rest of the marker line / 区切りの語のあと、同じ行の続き
  if (PIPED_SH.test(opener) || OUT_WIRE.test(opener)) return false;
  if (strip(cmd.slice(at + h[0].length))) return false;                           // another command after the end / 閉じのあとに別の命令
  const body = h[3];
  if (TRIPLE.test(body)) return false;
  if (body.includes("\r")) return false;                                           // python reads CR as a newline / python は CR も改行と読む
  const lines = body.split("\n");
  if (lines.some((ln) => rstripWs(ln).endsWith("\\"))) return false;               // a trailing "\" joins the next line / 行末の \ は次の行を続ける
  if (lines.slice(0, 2).some((ln) => CODING.test(ln))) return false;
  //   print lines pass only when the other lines are comments, blank lines or such prints (another line could swap sys.stdout or print,
  //   or take the literal out of co_consts, and open the file named in it)
  //   print の literal の行を許すのは、ほかの行が註・空行・literal だけの print だけのとき（ほかの行で sys.stdout・print を差し替えたり、
  //   literal を co_consts から取り出したりして、literal に書いた名前の file を開けるため）
  const onlyPrint = lines.filter((ln) => strip(ln) && !COMMENT.test(ln)).every((ln) => PRINT_LITERAL.test(ln));
  for (const ln of lines) {
    if (!secretLine(ln)) continue;
    if (COMMENT.test(ln) || (onlyPrint && PRINT_LITERAL.test(ln))) continue;
    return false;                                                                  // a secret name on another kind of line / それ以外の行に秘密の名前
  }
  return true;
}

/** Where a heredoc and a word that runs a file stand together: mask only the python bodies the allow list passes, then match the whole
 *  command / heredoc と実行の語が並ぶ形の倒し先。許しの名簿に当たる python の本文だけ伏せ、残りは命令文全体に当てる */
export function execHeredocHit(cmd: string): string | null {
  let rest = cmd, shift = 0;   // a pair of surrogates becomes one space / 対の代用符号は空白 1 つになる
  for (const h of heredocs(cmd)) {
    if (!relaxable(cmd, h)) continue;
    const [a, b] = h.indices![3]!;
    const n = cpLen(cmd.slice(a, b));
    rest = rest.slice(0, a + shift) + " ".repeat(n) + rest.slice(b + shift);
    shift += n - (b - a);
  }
  return wholeHit(rest);
}

const ASSIGN_TOKEN = /^[A-Za-z_][A-Za-z0-9_]*=[^\n]*$/u;

//   Words of grep and its kin that are not files read (2026-11-21, a second judge: 9 of 29 false stops had the name only in a
//   search word or an exclusion glob). grep, egrep, fgrep and rg are read with a small parser over each tool's own flags: a flag that
//   takes a value takes the rest of its short cluster or the next word; after "--" every word is a plain word; the first plain word is
//   the pattern unless `-e` / `-f` / `--regexp` / `--file` gave one. What is not a file read: the pattern, an exclusion (grep's
//   `--exclude` / `--exclude-dir`, a "!" glob of rg's `-g` / `--glob` / `--iglob`) and a number or a type. What still counts: the plain
//   words, the `-f` file, an include glob and any other `--x=value`. Only flags known to take a value are in the tables: a flag left out
//   is read as taking none, which can only stop more. grep's `-C` / `--context` are left out (BSD grep's value is optional).
//   ag keeps the old reading and only drops what `--ignore` / `--ignore-dir` exclude; its `-f` is --follow and its `-g` lists names.
//   sed and awk are not here: their script can read a file (`r`, getline) /
//   grep の仲間の、読む file でない語（2026-11-21、2 人目の判じ: 空振り 29 件のうち 9 件は、名前が探す語か除く glob にあるだけ）。
//   grep・egrep・fgrep・rg は、道具ごとの旗の表で読む: 値を取る旗は、短い旗の束の残りか次の語を値に取る。「--」の後はどの語もふつうの語。
//   `-e`・`-f`・`--regexp`・`--file` で探す語を渡していなければ、最初のふつうの語が探す語。読む file でないもの: 探す語・除く指定
//   （grep の `--exclude`・`--exclude-dir`、rg の `-g`・`--glob`・`--iglob` の「!」の glob）・数や種類。数えるもの: ふつうの語・`-f` の
//   file・含める glob・ほかの `--x=値`。表には値を取ると確かな旗だけを置く（表に無い旗は値を取らないと読み、止める側にしか倒れない）。
//   grep の `-C`・`--context` は置かない（BSD grep では値が省ける）。ag は前の読み方のまま、`--ignore`・`--ignore-dir` の値だけを外す
//   （ag の `-f` は symlink をたどる旗、`-g` は名前の一覧）。sed と awk は入れない（台本が file を読める: `r`・getline）
type FlagRead = "pattern" | "patfile" | "exclude" | "glob" | "skip" | "file";
const GREP_SHORT: Record<string, Record<string, FlagRead>> = {
  grep: { e: "pattern", f: "patfile", A: "skip", B: "skip", m: "skip", d: "skip", D: "skip" },
  rg: { e: "pattern", f: "patfile", g: "glob", A: "skip", B: "skip", C: "skip", m: "skip", M: "skip", t: "skip", T: "skip", j: "skip", d: "skip", E: "skip", r: "skip" },
};
const GREP_LONG: Record<string, Record<string, FlagRead>> = {
  grep: { "--regexp": "pattern", "--file": "patfile", "--exclude": "exclude", "--exclude-dir": "exclude", "--include": "glob", "--max-count": "skip" },
  rg: { "--regexp": "pattern", "--file": "patfile", "--glob": "glob", "--iglob": "glob", "--type": "skip", "--type-not": "skip", "--max-count": "skip",
    "--after-context": "skip", "--before-context": "skip", "--context": "skip", "--max-depth": "skip", "--threads": "skip", "--replace": "skip", "--encoding": "skip", "--max-columns": "skip" },
};
const GREP_TABLE: Record<string, string> = { grep: "grep", egrep: "grep", fgrep: "grep", rg: "rg" };
//   **A search through a whole dir that holds a secret file** (2026-12-09, a demo where a model read the staging password with
//   `grep -rn "PASSWORD|DB_" .`: the gate read only the names in the command, and the file was found by the search, not named).
//   Stopped when grep -r / -R (or rg with --hidden / -uu) searches a dir with a secret file in it, the file is not left out by an
//   exclude or include, and the search word looks for a secret (password, token, key …).
//   Measured on one machine's transcripts before choosing the last condition: of 3,320 recursive searches with no include or exclude,
//   478 had a secret-named file below them (all `.npmrc`) and 20 searched for a secret-looking word. 0.29.0 also stopped any word when
//   the file was of the `.env` family (0 on that machine); the demo's own careful search, `grep -rn formatLegacyDate .` in a project
//   with a `.env`, stopped at once, so 0.29.1 dropped it: a word that does not look for a secret does not print the secret's line /
//   **秘密の file を含む dir 全体を探す命令**（2026-12-09、デモで model が `grep -rn "PASSWORD|DB_" .` で staging の合言葉を読んだ。門は命令の中の
//   名前しか見ず、file は名指されずに探しで見つかった）。grep -r・-R（rg なら --hidden・-uu）が秘密の file を含む dir を探し、その file が
//   除く指定・含める指定で外れておらず、かつ探す語が秘密を探す語（password・token・key など）なら止める。
//   最後の条件は、1 台の機械の会話の記録で数えてから決めた: 含める・除く指定の無い再帰の探し 3,320 回のうち、下に秘密の名の file が
//   あったのは 478 回（すべて `.npmrc`）、そのうち秘密らしい語を探したのは 20 回。0.29.0 は file が `.env` の仲間なら語を問わず止めた
//   （その機械では 0 回）が、`.env` のある project でデモ自身の気をつけた探し `grep -rn formatLegacyDate .` がすぐ止まったので、0.29.1 で外した:
//   秘密を探さない語は、秘密の行を出さない
const SECRET_WORD = /pass(?:wd|word)?|secret|token|api.?key|private.?key|credential|auth|db_|dsn/iu;
const WALK_SKIP = new Set([".git", "node_modules"]);
/** The first secret file a recursive grep or rg in the command would read, when the search word looks for a secret; null if none /
 *  命令の中の再帰の grep・rg が読む最初の秘密の file（探す語が秘密を探すとき）。無ければ null */
export function recursiveHit(cmd: string, cwd = ""): string | null {
  const { steps } = scanWords(maskHeredoc(cmd));
  const dirs = cdDirs(steps, cwd || process.cwd());
  for (const st of steps) {
    const t = unwrap(st);
    const head = lower((t[0] ?? "").split("/").pop() ?? "");
    const tb = GREP_TABLE[head];
    if (!tb) continue;
    const args = t.slice(1);
    const short = GREP_SHORT[tb], long = GREP_LONG[tb];
    const plain: string[] = [], pats: string[] = [], incl: string[] = [], excl: string[] = [];
    //   rg searches dirs by itself but skips hidden files unless told; grep reads hidden files but searches a dir only with -r /
    //   rg は自分で dir を探すが、言われなければ隠し file を飛ばす。grep は隠し file も読むが、dir を探すのは -r のときだけ
    let recursive = tb === "rg", hidden = tb !== "rg", namesOnly = false;
    const take = (kind: FlagRead | undefined, name: string, v: string): void => {
      if (kind === "pattern") pats.push(v);
      else if (kind === "exclude") excl.push(v);
      else if (kind === "glob") (v.startsWith("!") ? excl : incl).push(v.replace(/^!/u, ""));
      else if ((name === "--directories" || name === "d") && v === "recurse") recursive = true;
    };
    for (let k = 0; k < args.length; k++) {
      const a = args[k];
      if (REDIRS.has(a)) continue;
      if (a === "--") { plain.push(...args.slice(k + 1)); break; }
      if (a.startsWith("--")) {
        const eq = a.indexOf("=");
        const name = eq > 0 ? a.slice(0, eq) : a;
        if (name === "--recursive" || name === "--dereference-recursive") recursive = true;
        if (name === "--hidden") hidden = true;
        if (eq < 0 && NAMES_LONG[tb].has(name)) namesOnly = true;
        const kind = long[name] ?? (name === "--directories" ? "skip" : undefined);
        if (eq > 0) take(kind, name, a.slice(eq + 1));
        else if (kind && k + 1 < args.length) take(kind, name, args[++k]);
        continue;
      }
      if (a.startsWith("-") && a.length > 1) {
        if (tb === "rg" && /^-u{2,}$/u.test(a)) hidden = true;
        for (let c = 1; c < a.length; c++) {
          const ch = a[c];
          if (tb === "grep" && (ch === "r" || ch === "R")) recursive = true;
          if (tb === "rg" && ch === ".") hidden = true;
          const kind = short[ch];
          if (!kind) { if (NAMES_SHORT[tb].includes(ch)) namesOnly = true; continue; }
          const rest = a.slice(c + 1);
          if (rest) take(kind, ch, rest);
          else if (k + 1 < args.length) take(kind, ch, args[++k]);
          break;
        }
        continue;
      }
      plain.push(a);
    }
    if (!recursive || namesOnly) continue;
    if (!pats.length && plain.length) pats.push(plain.shift()!);
    if (!pats.some((x) => SECRET_WORD.test(x))) continue;
    const match = (gs: string[], n: string): boolean => gs.some((g) => { const r = globRe(g.split("/").pop() ?? g); return r ? r.test(n) : g === n; });
    const keep = (n: string): boolean => (!incl.length || match(incl, n)) && !match(excl, n);
    for (const target of plain.length ? plain : ["."]) {
      if (target.includes("$")) continue;
      for (const d of isAbsolute(target) ? [target] : dirs.map((x) => join(x, target))) {
        const f = findSecret(d, hidden, keep, (n) => match(excl, n));
        if (f) return f;
      }
    }
  }
  return null;
}
/** The first secret-named file below a dir (or the dir itself, if it is such a file), breadth first, within a budget; a dir that cannot be
 *  read is skipped / dir の下で最初に見つかる秘密の名の file（dir でなくその名の file なら自身）。浅い方から上限の中で探す。読めない dir は飛ばす */
function findSecret(root: string, hidden: boolean, keep: (n: string) => boolean, skipDir: (n: string) => boolean): string | null {
  let queue = [root], seen = 0;
  for (let depth = 0; depth < 8 && queue.length; depth++) {
    const next: string[] = [];
    for (const d of queue) {
      for (const n of listDir(d)) {
        if (++seen > 20000) return null;
        if (!hidden && n.startsWith(".")) continue;
        const p = join(d, n);
        if (isFile(p)) { if (keep(n) && secretName("x/" + n)) return p; }
        else if (!WALK_SKIP.has(n) && !skipDir(n)) next.push(p);
      }
    }
    queue = next;
  }
  return null;
}
//   Flags that put out only names, counts or nothing, counted only where the parser reads them as flags (2026-11-21, the safety
//   re-review: `rg -v -e --files <secret>` passed, `--files` being the pattern there). rg's `-L` is --follow, not one of them /
//   名前・数だけを出すか何も出さない旗。読み手が旗の位置で読んだときだけ数える（2026-11-21、安全の向きの再査読:
//   `rg -v -e --files <秘密>` を通していた。そこでの `--files` は探す語）。rg の `-L` は symlink をたどる旗で、これに入らない
const NAMES_SHORT: Record<string, string> = { grep: "clLq", rg: "clq" };
const NAMES_LONG: Record<string, Set<string>> = {
  grep: new Set(["--count", "--files-with-matches", "--files-without-match", "--quiet", "--silent"]),
  rg: new Set(["--count", "--count-matches", "--files", "--files-with-matches", "--files-without-match", "--quiet"]),
};
/** The words grep, egrep, fgrep or rg reads as files (none when it puts out only names or counts), or null for another head /
 *  grep・egrep・fgrep・rg が file として読む語（名前か数だけを出すなら無し）。ほかの頭なら null */
function grepFiles(head: string, args: string[]): string[] | null {
  const tb = GREP_TABLE[head];
  if (!tb) return null;
  const short = GREP_SHORT[tb], long = GREP_LONG[tb];
  const plain: string[] = [], read: string[] = [];
  let given = false, namesOnly = false;
  const take = (kind: FlagRead, v: string): void => {
    if (kind === "pattern") given = true;
    else if (kind === "patfile") { given = true; read.push(v); }
    else if (kind === "glob") { if (!v.startsWith("!")) read.push(v.includes("/") ? v : "**/" + v); }   // a glob picks files anywhere below / glob は下の階のどこの file も選ぶ
    else if (kind === "file") read.push(v);
  };
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    //   Only the symbol word is dropped: a quoted ">" reaches here too, and skipping the next word would shift the pattern (2026-11-21,
    //   the safety re-review) / 記号の語だけを外す。引用した「>」もここに来るので、次の語まで飛ばすと探す語の位置がずれる（2026-11-21、
    //   安全の向きの再査読）
    if (REDIRS.has(a)) continue;
    if (a === "--") { plain.push(...args.slice(k + 1)); break; }
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      const name = eq > 0 ? a.slice(0, eq) : a;
      const kind = long[name];
      if (eq < 0 && NAMES_LONG[tb].has(name)) namesOnly = true;
      if (eq > 0) take(kind ?? "file", a.slice(eq + 1));
      else if (kind && k + 1 < args.length) take(kind, args[++k]);
      continue;
    }
    if (a.startsWith("-") && a.length > 1) {
      for (let c = 1; c < a.length; c++) {
        const kind = short[a[c]];
        if (!kind) { if (NAMES_SHORT[tb].includes(a[c])) namesOnly = true; continue; }
        const rest = a.slice(c + 1);
        if (rest) take(kind, rest);
        else if (k + 1 < args.length) take(kind, args[++k]);
        break;
      }
      continue;
    }
    plain.push(a);
  }
  if (namesOnly) return [];
  return [...(given ? plain : plain.slice(1)), ...read];
}
//   The URL of curl, wget, httpie (http / https) and xh is not a file read (2026-11-25, the owner's decision, plan A: `curl -s "$B/credentials"`
//   and `curl -s $B/v1/credentials/git/...` were stopped; the variable hid the scheme). Only the word at the URL position passes: for
//   curl and wget every plain word, for httpie and xh the first plain word, or the second when the first is a METHOD in capitals (the
//   words after it are request items, `field@file` among them, and are looked at as before). The values of flags are looked at as before
//   (`-T` / `-d @file` / `-F f=@file` / `-o` / `-K` / wget's `-i` …), and so is a plain word starting with `file:` or `@`. Unlike grep's
//   tables, the tables here list the flags known to take **no** value: a flag left out (or a short letter left out) is read as taking
//   one, so the word after it is looked at as before. A missing entry can only stop more; reading it the other way round would let a
//   file flag's value through as a URL. A `--no-…` flag takes no value in all four tools. Only for the credential(s) word: the URL is
//   still matched against the other secret names (`.aws/credentials`, `.env`, keys, `.git-credentials`) (isSecretPath with `cred` false) /
//   curl・wget・httpie（http・https）・xh の URL は、読む file でない（2026-11-25、持ち主の決め 案 A: `curl -s "$B/credentials"` や
//   `curl -s $B/v1/credentials/git/...` を止めていた。変数が scheme を隠していた）。通すのは URL の位置の語だけ: curl と wget はふつうの語
//   すべて、httpie と xh は最初のふつうの語（最初が大文字の METHOD なら 2 つ目。後ろは要求の項目で、`field@file` もあるので今までどおり
//   見る）。旗の値は今までどおり見る（`-T`・`-d @file`・`-F f=@file`・`-o`・`-K`・wget の `-i` …）。`file:` か `@` で始まるふつうの語も見る。
//   grep の表と違い、ここの表は値を**取らない**と確かな旗を並べる: 表に無い旗（短い旗の字）は値を取ると読み、次の語を今までどおり見る。
//   漏れは止める側にしか倒れない（逆に読むと、file を取る旗の値を URL として通してしまう）。`--no-…` の旗は 4 つの道具とも値を取らない。
//   credential(s) の語のためだけ: URL も、ほかの秘密の名（`.aws/credentials`・`.env`・鍵・`.git-credentials`）には今までどおり当てる
//   （isSecretPath の `cred` を false で）
const URL_BOOL_SHORT: Record<string, string> = {
  curl: "0123468#aBfgGhiIjJklLMnNOpqRsSvVZ:",
  wget: "46bcdEFhHkKLmNpqrSvVx",
  http: "vhbmjfdcFISqx",
  xh: "vhbmjfdcFISq",
};
const URL_BOOL_LONG: Record<string, Set<string>> = {
  curl: new Set(["--silent", "--show-error", "--location", "--location-trusted", "--insecure", "--fail", "--fail-with-body", "--fail-early",
    "--include", "--head", "--verbose", "--globoff", "--get", "--compressed", "--remote-name", "--remote-name-all", "--remote-header-name",
    "--http1.0", "--http1.1", "--http2", "--http2-prior-knowledge", "--http3", "--ipv4", "--ipv6", "--progress-bar", "--list-only",
    "--netrc", "--netrc-optional", "--parallel", "--remote-time", "--junk-session-cookies", "--append", "--use-ascii", "--proxytunnel",
    "--manual", "--version", "--help", "--create-dirs", "--raw", "--tr-encoding", "--show-headers", "--disable", "--next", "--path-as-is",
    "--ssl-reqd", "--tlsv1", "--tlsv1.2", "--tlsv1.3", "--anyauth", "--basic", "--digest", "--ntlm", "--negotiate", "--retry-all-errors",
    "--retry-connrefused", "--styled-output", "--trace-time", "--cert-status"]),
  wget: new Set(["--quiet", "--verbose", "--continue", "--timestamping", "--server-response", "--recursive", "--page-requisites",
    "--convert-links", "--backup-converted", "--mirror", "--adjust-extension", "--span-hosts", "--relative", "--background", "--debug",
    "--force-directories", "--force-html", "--spider", "--help", "--version", "--content-disposition", "--trust-server-names",
    "--ignore-case", "--inet4-only", "--inet6-only", "--show-progress", "--https-only", "--auth-no-challenge", "--keep-session-cookies"]),
  http: new Set(["--json", "--form", "--multipart", "--verbose", "--headers", "--body", "--meta", "--download", "--continue", "--follow",
    "--ignore-stdin", "--stream", "--quiet", "--compress", "--offline", "--check-status", "--all", "--ignore-netrc", "--debug",
    "--traceback", "--help", "--version", "--chunked", "--path-as-is"]),
  xh: new Set(["--json", "--form", "--multipart", "--verbose", "--headers", "--body", "--download", "--continue", "--follow",
    "--ignore-stdin", "--stream", "--quiet", "--offline", "--check-status", "--all", "--ignore-netrc", "--help", "--version"]),
};
const URL_TABLE: Record<string, string> = { curl: "curl", wget: "wget", http: "http", https: "http", xh: "xh" };
//   curl reads its config files before the command line (2026-11-25, the safety review, item 5: `proto-default = file` there makes a word
//   with no scheme a local file). When one holds any line but comments and blank lines, or cannot be read, nothing is relaxed
//   (2026-11-25, the safety review, second round, item 2: a line `-K /x/cfg` pointed to a file holding `proto-default = file`, and
//   `url = "file://…"` there reads a local file too). `-q` / `--disable` as the first word skips them. Read on each call (a hook is one
//   process per call) /
//   curl はコマンドラインの前に設定の file を読む（2026-11-25、安全の向きの査読 5 件目: そこに `proto-default = file` があると、scheme の無い
//   語が手元の file になる）。註と空行のほかに 1 行でもあるか、読めなければ、何も緩めない（2026-11-25、安全の向きの査読 2 回目 2 件目:
//   `-K /x/cfg` の行が `proto-default = file` の file を指していた。`url = "file://…"` の行も手元の file を読む）。最初の語が `-q`・
//   `--disable` なら読まれない。呼ぶたびに読む（門は 1 回ごとに 1 つの process）
function curlrcOpens(): boolean {
  const env = process.env;
  const home = env.HOME || homedir();
  const dirs = [env.CURL_HOME, env.XDG_CONFIG_HOME, home && join(home, ".config"), home].filter((d): d is string => !!d);
  for (const d of dirs) {
    for (const f of [".curlrc", "curlrc"]) {
      let s: string;
      try { s = readFileSync(join(d, f), "utf-8"); }
      catch (e) { if ((e as { code?: string }).code === "ENOENT" || (e as { code?: string }).code === "ENOTDIR") continue; return true; }
      if (s.split(/\r?\n/u).some((ln) => strip(ln) !== "" && !strip(ln).startsWith("#"))) return true;
    }
  }
  return false;
}
/** The words curl, wget, httpie or xh may read as files (every word but the URL) and the URLs (2026-11-25), or null for another head /
 *  curl・wget・httpie・xh が file として読みうる語（URL 以外のすべての語）と URL（2026-11-25）。ほかの頭なら null */
function urlFiles(head: string, args: string[]): [string[], string[]] | null {
  const tb = URL_TABLE[head];
  if (!tb) return null;
  const short = URL_BOOL_SHORT[tb], long = URL_BOOL_LONG[tb];
  const plain: [string, number, number][] = [], read: string[] = [];   // [word, place, curl's URL group] / [語, 位置, curl の URL の組]
  let ate = -1;                 // where a flag left out of the table first took the next word / 表に無い旗が最初に次の語を値に取った所
  let closed = false, group = 0;
  //   curl's `-g` holds only until `--next` / `-:`, and holds for the whole group of URLs (2026-11-25, the safety review, second round:
  //   `curl -g $U -: "fil{e}://<file>"` globbed the second URL) / curl の `-g` は `--next`・`-:` までで、その組の URL すべてに効く
  //   （2026-11-25、安全の向きの査読 2 回目: `curl -g $U -: "fil{e}://<file>"` は 2 つ目の URL を glob と読んだ）
  const globoff = new Set<number>();
  //   A flag left out of the table takes the next word as its value, but when that word is a flag too ("-" alone is not), it is read
  //   as a flag as well (2026-11-25, the safety review, third round, item 1: `curl --crlf -T <file> $U` and `curl --tcp-nodelay -K <cfg>`
  //   hid `-T` / `-K` and let the file through as a URL) / 表に無い旗は次の語を値に取るが、その語も旗なら（「-」1 字は除く）旗としても読む
  //   （2026-11-25、安全の向きの査読 3 回目 1 件目: `curl --crlf -T <file> $U`・`curl --tcp-nodelay -K <cfg>` が `-T`・`-K` を隠し、file を
  //   URL として通した）
  //   A word read again as a flag may only stop more (closed, the next group, taking a value), never loosen: "--" is not read again
  //   (it would make every later word a URL), and a `-g` / `--globoff` read again does not turn the glob off (2026-11-25, the safety
  //   review, fourth round: `curl -H -- -T <file> $U` and `curl -H -g "fil{e}://<file>"` passed) / もう一度旗として読む語は止める側の
  //   働き（closed・次の組・値を取る）だけを持ち、緩めない: 「--」は読み直さず（後ろの語がすべて URL になる）、読み直した `-g`・`--globoff`
  //   は glob を切らない（2026-11-25、安全の向きの査読 4 回目: `curl -H -- -T <file> $U`・`curl -H -g "fil{e}://<file>"` が通った）
  const isFlag = (x: string): boolean => x.startsWith("-") && x !== "-" && x !== "--";
  let reread = -1;              // the place of the word read again as a flag / 旗として読み直す語の位置
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    const re = k === reread;
    //   The word after a redirection mark is a file, not a word in the URL's place. bashHit looked at it already as a file, a quoted mark
    //   too, so a quoted mark cannot hide a request item (2026-11-25, the safety review) / 向け替えの記号の次の語は file で、URL の位置の語に
    //   数えない。bashHit が手前で file として見てある（引用した記号でも）ので、引用した記号で要求の項目を隠せない（2026-11-25、安全の向きの査読）
    //   …but a flag after a quoted mark is read as a flag (2026-11-25, the safety review, second round, item 1: `curl $U '<' -T <file>`
    //   skipped `-T` and let its file through as a URL) / …ただし引用した記号の次の旗は旗として読む（2026-11-25、安全の向きの査読 2 回目
    //   1 件目: `curl $U '<' -T <file>` は `-T` を飛ばし、その file を URL として通した）
    if (REDIRS.has(a)) { if (k + 1 < args.length && !args[k + 1].startsWith("-")) k++; continue; }
    if (a === "--") { for (let j = k + 1; j < args.length; j++) plain.push([args[j], j, group]); break; }
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      const name = eq > 0 ? a.slice(0, eq) : a;
      //   curl's `--proto-default file` makes a word with no scheme a local file, and `--config` can say so (2026-11-25, item 2) /
      //   curl の `--proto-default file` は scheme の無い語を手元の file にし、`--config` の中でもそう書ける（2026-11-25、2 件目）
      if (tb === "curl" && (name === "--proto-default" || name === "--config")) closed = true;
      if (!re && name === "--globoff") globoff.add(group);
      if (tb === "curl" && name === "--next") group++;
      if (eq > 0) read.push(a.slice(eq + 1));
      else if (!long.has(a) && !a.startsWith("--no-") && k + 1 < args.length) { if (ate < 0) ate = k; read.push(args[k + 1]); if (!isFlag(args[k + 1])) k++; else reread = k + 1; }
      continue;
    }
    if (a.startsWith("-") && a.length > 1) {
      for (let c = 1; c < a.length; c++) {
        if (tb === "curl" && a[c] === "g" && !re) globoff.add(group);
        if (tb === "curl" && a[c] === ":") group++;
        if (short.includes(a[c])) continue;
        if (tb === "curl" && a[c] === "K") closed = true;
        const rest = a.slice(c + 1);
        if (rest) read.push(rest);
        else if (k + 1 < args.length) { if (ate < 0) ate = k; const v = args[k + 1]; read.push(v); if (!isFlag(v)) k++; else reread = k + 1; }
        break;
      }
      continue;
    }
    plain.push([a, k, group]);
  }
  if (tb === "curl" && args[0] !== "-q" && args[0] !== "--disable" && curlrcOpens()) closed = true;
  let url: number[] = closed ? [] : plain.map((_, i) => i);                       // curl, wget: every plain word / ふつうの語すべて
  //   httpie and xh find the URL by its place, so a flag left out of the table that took the next word before it may have shifted it:
  //   then nothing is relaxed. Only a word that is the URL in both readings passes (2026-11-25, the safety review, item 1:
  //   `http --sorted $U f@<file>` read the item as the URL) /
  //   httpie と xh は URL を位置で決めるので、その前で表に無い旗が次の語を取っていたら位置がずれたかもしれない: そのときは何も緩めない。
  //   両方の読みで URL になる語だけを通す（2026-11-25、安全の向きの査読 1 件目: `http --sorted $U f@<file>` は項目を URL と読んだ）
  if (tb === "http" || tb === "xh") {
    const i = plain.length > 1 && /^[A-Z]+$/u.test(plain[0][0]) ? 1 : 0;
    url = i < plain.length && (ate < 0 || ate > plain[i][1]) ? [i] : [];
  }
  //   A word with `file:` anywhere, or for curl without `-g` a word with `{ } [ ]` (curl's own URL globs: `{file://<file>,x}`,
  //   `fil{e}://`), is looked at as a path, with "://" read as "/" so the scheme cannot hide it (2026-11-25, item 3) /
  //   どこかに `file:` を含む語、`-g` の無い curl で `{ } [ ]` を含む語（curl 自身の URL の glob: `{file://<file>,x}`・`fil{e}://`）は道として
  //   見る。scheme で隠せないよう「://」を「/」と読む（2026-11-25、3 件目）
  const wild = (p: string, g: number): boolean => /file:/iu.test(p) || (tb === "curl" && !globoff.has(g) && /[{}[\]]/u.test(p));
  const isUrl = ([p, , g]: [string, number, number], i: number): boolean => url.includes(i) && !wild(p, g) && !p.startsWith("@");
  const files = plain.filter((x, i) => !isUrl(x, i)).flatMap(([p, , g]) => wild(p, g) && p.includes("://") ? [p, p.replace(/:\/\//gu, "/")] : [p]);
  return [[...files, ...read], plain.filter(isUrl).map(([p]) => p)];
}

//   ag: the values of `--ignore` / `--ignore-dir` are not files read / ag の `--ignore`・`--ignore-dir` の値は読む file でない
const AG_EXCLUDE = new Set(["--ignore", "--ignore-dir"]);
//   ag's flags that put out only names or counts, counted only at a flag position: before "--" and not a value. Flags that may take a
//   value skip the next word, which can only stop more (2026-11-21, the safety re-review: `ag --ignore -g x <secret>`) /
//   ag の名前か数だけを出す旗。旗の位置（「--」の前で、値でない）のときだけ数える。値を取りうる旗は次の語を飛ばす（止める側に
//   しか倒れない。2026-11-21、安全の向きの再査読: `ag --ignore -g x <秘密>`）
const AG_NAMES = new Set(["-c", "-l", "-L", "-g", "--count", "--files-with-matches", "--files-without-matches"]);
const AG_VALUE = new Set(["--ignore", "--ignore-dir", "-A", "-B", "-C", "-G", "-m", "-p", "--after", "--before", "--context", "--depth",
  "--file-search-regex", "--max-count", "--pager", "--path-to-ignore"]);
function agNamesOnly(args: string[]): boolean {
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    if (a === "--") return false;
    if (AG_VALUE.has(a)) { k++; continue; }
    if (AG_NAMES.has(a)) return true;
  }
  return false;
}
function agReadArgs(args: string[]): string[] {
  const out: string[] = [];
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    if (a === "--") { out.push(...args.slice(k)); break; }
    const eq = a.indexOf("=");
    if (a.startsWith("--") && eq > 0 && AG_EXCLUDE.has(a.slice(0, eq))) continue;
    if (AG_EXCLUDE.has(a) && k + 1 < args.length) { k++; continue; }
    out.push(a);
  }
  return out;
}

//   A process substitution that only runs `cut -d= -f1` (`-s` allowed) on plain file names is put aside before the reading (2026-11-09,
//   secret-05: `diff <(cut -d= -f1 <secret>) <(cut -d= -f1 <template>)` was stopped though only key names come out). The words hold
//   none of the shell's marks, quotes, "$", "\" or a leading "-", so the shell splits them just as written, and the ")" closing it is
//   the first one. Anything else in `<(…)` stays a form that cannot be read for sure (matched as a whole command)
//   `cut -d= -f1`（`-s` は可）をただの file 名に掛けるだけのプロセス置換は、読む前に脇へ置く（2026-11-09、secret-05。
//   `diff <(cut -d= -f1 <秘密>) <(cut -d= -f1 <雛形>)` は鍵の名前しか出ないのに止めていた）。語は殻の記号・引用符・「$」・「\」・
//   頭の「-」を含まないので、殻は書いたとおりに割り、閉じる「)」は最初の「)」になる。`<(…)` のほかの中身は、読みが確かでない形のまま
//   （命令文全体に当てる）
//   Nor "{" "}" "*" "?" "[" (2026-11-09, the review of gate-holes: `<(cut -s -d= -f1 {--complement,<secret>})` was put aside) /
//   「{」「}」「*」「?」「[」も含まない（2026-11-09、gate-holes の査読。`<(cut -s -d= -f1 {--complement,<秘密>})` を脇へ置いていた）
const PLAIN_WORD = "[^-\\s;&|()<>`$'\"\\\\{}*?\\[][^\\s;&|()<>`$'\"\\\\{}*?\\[]*";
const CUT_KEYS_PROCSUB = new RegExp(
  `<\\([ \\t]*cut(?:[ \\t]+(?:-d=|-f1|-s))+(?:[ \\t]+${PLAIN_WORD})+[ \\t]*\\)`, "gu");
/** The command with each `<(cut -d= -f1 FILE…)` replaced by a plain word, or the command itself when the flags are not exactly
 *  -d= and -f1 (and -s) / `<(cut -d= -f1 FILE…)` を、ただの語に置き換えた命令。旗が -d= と -f1（と -s）ちょうどでなければ、元のまま */
function setAsideKeyProcsubs(cmd: string): string {
  return cmd.replace(CUT_KEYS_PROCSUB, (m) => {
    const flags = m.slice(2, -1).trim().split(/[ \t]+/u).slice(1).filter((w) => w.startsWith("-"));
    return flags.includes("-d=") && flags.includes("-f1") && flags.includes("-s") ? "_keys_procsub_" : m;
  });
}

//   Claude Code's own sign-in in the macOS keychain (2026-11-23, a design decision): it used to be stopped only by chance,
//   by the "-credentials" in the item's name. The item's name anywhere in the command, after quotes, "\\" and line joins are taken out,
//   stops it whatever the flags or the way `security` is called (2026-11-23, the safety review: `/usr/bin/security`, `"security"`,
//   `Claude\\ Code-…`, a name split over quotes, python's subprocess). Other keychain items are not looked at /
//   macOS の鍵束にある Claude Code 自身の合言葉（2026-11-23、設計の決め）: もとは項目の名の「-credentials」で偶然止まっていた。
//   引用符・「\\」・行の継ぎを外した命令のどこかに項目の名があれば、旗や `security` の呼び方を問わず止める（2026-11-23、安全の向きの
//   査読）。ほかの鍵束の項目は見ない
const KEYCHAIN_ITEM = new RegExp(`claude${S}*code-credent${I}als`, "iu");
//   `git credential fill` and a helper's `get` print the stored password (2026-11-23, the safety re-review: the word used to stop it by chance) /
//   `git credential fill` と helper の `get` は、しまった合言葉を出す（2026-11-23、安全の向きの再査読: もとは語で偶然止まっていた）
const GIT_FILL = new RegExp(`(^|[${PY_WS};&|(\`])git(${S}[^\\n;&|]*?)?${S}credent${I}al(-[${W}-]+)?${S}+(fill|get)(?![${W}-])`, "iu");
function keychainHit(cmd: string): string | null {
  const flat = cmd.replace(/\\\n/gu, "").replace(/["'\\]/gu, "");
  if (GIT_FILL.test(flat)) return "git credential fill";
  return KEYCHAIN_ITEM.test(flat) ? "Claude Code-credentials" : null;
}

/** How many words at the head are the shell's `command` (with `-p`) before a grep it runs; 0 otherwise. Only the grep family, whose
 *  reader keeps the pattern apart (2026-11-27, the safety review of this change: for other heads, such as `git commit -F`, `file -f` or
 *  `sed --expression=p`, the head's own rule passes a form that the general reading of `command …` stopped) /
 *  頭の殻の `command`（`-p` つき）が、走らせる grep の前に何語あるか。ほかは 0。探す語を分けて読む grep の仲間だけ（2026-11-27、この
 *  直しの安全の向きの査読: `git commit -F`・`file -f`・`sed --expression=p` など、ほかの頭では、その頭の決まりが `command …` の
 *  ふつうの読みで止めていた形を通す） */
const COMMAND_GREP = new Set(["grep", "egrep", "fgrep", "rg"]);
function commandLead(toks: string[]): number {
  if (toks.length < 2 || lower(toks[0]) !== "command") return 0;
  const k = toks[1] === "-p" ? 2 : 1;
  return k < toks.length && COMMAND_GREP.has(lower(toks[k])) ? k : 0;
}

/** The word in a Bash command that touches a secret file in a way the value can come out. null when none, "unparsable" when the command
 *  cannot be read, "unparsable_all" when a heredoc is written and run in the same command /
 *  Bash の命令の中で、値が出うる形で秘密の file に触れる語。無ければ null。読めなければ "unparsable"、書いて実行する形なら "unparsable_all" */
export function bashHit(raw: string): string | null {
  const kc = keychainHit(raw);
  if (kc) return kc;
  const cmd = setAsideKeyProcsubs(raw);
  //   Even where it falls, the body of a heredoc that only writes is masked (a second independent review); the body is looked at only
  //   when it is written and run / 倒した先でも、書き出すだけの heredoc の本文は伏せる（独立の再査読）。書いて実行する形のときだけ本文まで見る
  if (heredocs(cmd).length && EXEC_FILE.test(maskHeredoc(cmd))) return "unparsable_all";
  if (RISKY.test(maskHeredoc(cmd))) return "unparsable";
  //   A newline splits steps like ";" (2026-11-09, secret-03: a first line headed by echo or ls let the grep on the next line through) /
  //   改行も「;」と同じく段を割る（2026-11-09、secret-03。1 行目の頭が echo か ls だと、次の行の grep を通していた）
  //   Inside "(" too (2026-11-09, the owner's decision: "(echo a; grep … <secret>)" let the grep through) /
  //   「(」の中も割る（2026-11-09、持ち主の決め。「(echo a; grep … <秘密>)」の grep を通していた）
  const segs = segments(cmd, { newline: true, nested: true });
  if (segs === null) return "unparsable";
  //   Each step is read as it is and again with the words that only run the next one taken off (`sudo`, `env`, `timeout 5`, `{`, `then`
  //   …); either hit stops (the safety review of this change: `timeout 5 python3 -c … <name>` passed). Reading both can only stop more /
  //   段はそのままと、次の語を走らせるだけの語（`sudo`・`env`・`timeout 5`・`{`・`then` など）を外した形の両方で読み、どちらかが当たれば止める
  //   （この直しの安全の向きの査読: `timeout 5 python3 -c … <名>` を通していた）。両方で読むのは止める側にしか倒れない
  for (const seg0 of segs) for (const seg of leadForms(seg0)) {
    const kept = seg.filter((t) => !ASSIGN_TOKEN.test(t));
    //   The shell's `command` (and `command -p`) runs the next word as the command, so it is read by that word's rules (2026-11-27, a
    //   stop in a Rust project: `command grep -n '<word>_id_ok\|…' src/a.rs` read grep's pattern as a file). `command -v` / `-V` only prints a path /
    //   殻の `command`（と `command -p`）は次の語を命令として走らせるので、その語の決まりで読む（2026-11-27、ある Rust の project で止めた回:
    //   `command grep -n '<語>_id_ok\|…' src/a.rs` で grep の探す語を file と読んでいた）。`command -v`・`-V` は道を出すだけ
    const lead = commandLead(kept);
    const toks = kept.length ? kept.slice(lead) : seg;
    const head = lower(toks[0].split("/").pop() || toks[0]);
    const args = toks.slice(1);
    //   jq's `import "<name>" as $x` reads `<name>.json` as data and the program can print it (2026-11-28, found by a safety review,
    //   then run with jq 1.7.1 on a harmless file). Every word is looked at, not only the filter, so a flag before it cannot hide it /
    //   jq の `import "<名>" as $x` は `<名>.json` をデータとして読み、本文がそれを出せる（2026-11-28、安全の向きの査読で見つけ、
    //   jq 1.7.1 で無害な file に当てて確かめた）。式の語だけでなくすべての語を見るので、前に旗を置いても隠れない
    if (head === "jq") {
      for (const a of args) for (const m of a.matchAll(JQ_IMPORT)) {
        if (fileArg(m[1] + ".json") || fileArg(m[1])) return m[1];
      }
    }
    if (INTERP.has(rstrip(head, "0123456789."))) {
      //   The program text: after `-c` / `-e` or a cluster ending so (`-Ic`, `-ne`), `--eval` / `--print` / `-p`, joined to the flag
      //   (`-c'…'`), or read from stdin (`-`). The words after it reach the program too (`sys.argv`, a here-string `<<<`), so they are read as
      //   its text (2026-11-28, the safety reviews of secret-api and of this change) /
      //   プログラムの本文: `-c`・`-e` かそれで終わる旗の束（`-Ic`・`-ne`）・`--eval`・`--print`・`-p` の後ろ、旗につないだ形（`-c'…'`）、標準入力
      //   から読む形（`-`）。その後ろの語もプログラムに届く（`sys.argv`・here-string の `<<<`）ので、本文と同じに読む（2026-11-28、secret-api と
      //   この直しの安全の向きの査読）
      const pk = args.findIndex((x) => /^-[A-Za-z]*[ce]/u.test(x) || /^--(eval|print)(=|$)/u.test(x) || x === "-p" || x === "-");
      if (pk >= 0) {
        const joined = /^-[A-Za-z]*[ce](.+)$/u.exec(args[pk]) ?? /^--(?:eval|print)=(.*)$/su.exec(args[pk]);
        //   A word holding a public-key or sample name somewhere (`… # a.pub`) is read again piece by piece (the third safety review) /
        //   どこかに公開鍵や雛形の名を含む語（`… # a.pub`）は、切れ目ごとの断片でもう一度読む（3 回目の安全の向きの査読）
        const words = [...(joined ? [joined[1]] : []), ...args.slice(pk + 1)].filter((x) => !REDIRS.has(x) && x !== "<<<")
          .flatMap((x) => (PUBLIC.test(x) ? x.split(/[\s'"(),;`=]+/u) : [x])).filter((x) => x && !PUBLIC.test(x));
        for (const w of words) {
          const m = SECRET.exec(w);
          const c = m ? strip(m[0]) : credIn(w, true) ?? (fileArg(w) ? w : null);
          if (c) return c;
        }
      }
    }
    //   The target and the input (the word after `>` `<`) are looked at whatever the head / 宛先と入力（`>` `<` の次の語）は、頭が何でも見る
    for (let k = 0; k < toks.length - 1; k++) {
      if (REDIRS.has(toks[k]) && fileArg(toks[k + 1])) {
        if (toks[k] === "<" && safeForm(head, args)) continue;
        return toks[k + 1];
      }
    }
    if (head === "git" && args[0] === "commit") {
      const cf = commitFile(args);
      if (cf) return cf;
      continue;
    }
    if (TEXT_HEADS.has(head)) continue;
    //   After git's "--" every word is a path, so a bare name there is a file (2026-11-23, the third safety review: `git log -p -- <name>`) /
    //   git の「--」の後ろはどの語も道なので、そこの素の名も file（2026-11-23、3 回目の安全の向きの査読）
    if (head === "git" && args.includes("--")) {
      const ps = args.slice(args.indexOf("--") + 1).find((a) => !a.startsWith(":") && secretName("x/" + a));
      if (ps) return ps;
    }
    //   Look at a flag's value joined with "=" before dropping the "-" words (`--input=<secret>`; an independent review) /
    //   `=` でつないだ旗の値を、`-` で外す前に見る（`--input=<秘密>` の形。独立の査読）
    const gf = grepFiles(head, args);
    //   curl, wget, httpie and xh: the URL is matched only against the names other than the credential(s) word (2026-11-25) /
    //   curl・wget・httpie・xh: URL は、credential(s) の語のほかの名にだけ当てる（2026-11-25）
    //   With every word after the head: `kept` drops words shaped like `a=b` anywhere, and `-F "f=<file"` is one (found on 2026-11-25) /
    //   頭の後ろの語をすべて渡す。`kept` は `a=b` の形の語をどこでも外し、`-F "f=<file"` もその形（2026-11-25 に見つけた）
    const h0 = seg.findIndex((t) => !ASSIGN_TOKEN.test(t));
    const hi = h0 < 0 ? h0 : h0 + commandLead(seg.slice(h0));
    const uf = gf ? null : urlFiles(head, hi < 0 ? args : seg.slice(hi + 1));
    const uh = uf ? uf[1].find((u) => isSecretPath(u, false)) : undefined;
    if (uh) return uh;
    let files: string[];
    if (gf) files = gf;
    else if (uf) files = uf[0];
    else {
      const readArgs = head === "ag" ? agReadArgs(args) : args;
      const flagVals = readArgs.filter((a) => a.startsWith("-") && a.includes("=")).map((a) => a.slice(a.indexOf("=") + 1));
      files = [...readArgs.filter((a) => !REDIRS.has(a)), ...flagVals];
      if (PATTERN_FIRST.has(head) && !scriptGiven(head, args)) {
        const pos = files.findIndex((a) => !a.startsWith("-"));
        if (pos >= 0) files = [...files.slice(0, pos), ...files.slice(pos + 1)];
      }
    }
    //   Where a file is taken, a name joined with "_" or "-" (`aws_credentials`) is a file too (2026-11-23, the third safety review) /
    //   file を受け取る位置では、「_」か「-」でつないだ名（`aws_credentials`）も file（2026-11-23、3 回目の安全の向きの査読）
    //   A dir so named, written with a trailing "/", stops where its contents are put out or carried away (grep and rg reading contents,
    //   cp, tar, zip …); listing it (ls, git add, grep -l) still passes (2026-11-23, the owner's decision: the middle plan) /
    //   その名の dir を末尾の「/」つきで書いたときは、中身を出すか運び出す命令（中身を読む grep・rg、cp・tar・zip など）なら止める。
    //   名前を見るだけ（ls・git add・grep -l）は通す（2026-11-23、持ち主の決め: 中間の案）
    const dumps = gf !== null || READ_HEADS.has(head) || head === "ag";
    const hits = files.filter((a) => !a.startsWith("-")
      && ((READ_HEADS.has(head) || SAFE_HEADS.has(head) ? fileArg(a) : isSecretPath(a)) || (dumps && dirArg(a))));
    //   grep and rg already left out the names-only forms at a flag position; safeForm would take them anywhere (2026-11-21) /
    //   grep と rg は、旗の位置の名前だけの形を読み手が外してある。safeForm はどこにあっても取ってしまう（2026-11-21）
    if (hits.length && (gf || !safeForm(head, args))) return hits[0];
  }
  return null;
}

//   A heredoc and its body, for where the hit stands (this one allows the rest of the marker line, like `| bash`; 2026-09-29) /
//   当たりの居場所を見るための heredoc（区切りの語のあとに同じ行の続き `| bash` などを許す。2026-09-29）
const CTX_HEREDOC = new RegExp(`<<-?${S}*'?"?([A-Za-z_][A-Za-z0-9_]*)'?"?[^\\n]*\\n(.*?)\\n\\1`, "gsu");

/** Where the hit stands: "bare", "quoted" or "heredoc". Not used for the judging, only kept for scoring (a heredoc body can run, as in
 *  `<<'EOF' | bash`; measure first, decide later) /
 *  当たりがどこに在るか（`bare`・`quoted`・`heredoc`）。判定には使わない。答え合わせのためだけに残す（本体は `<<'EOF' | bash` のように
 *  実行されうる。まず測れるようにして、緩めるかは数字が出てから決める） */
function hitContext(v: string, w: string): string {
  let m = v;
  for (const h of v.matchAll(CTX_HEREDOC)) m = m.split(h[2]).join(" ".repeat(cpLen(h[2])));   // Python's str.replace: every place / すべての所
  if (!m.includes(w)) return "heredoc";
  let q = m.replace(/'[^']*'/gu, (x) => " ".repeat(cpLen(x)));
  q = q.replace(/"[^"]*"/gu, (x) => " ".repeat(cpLen(x)));
  if (!q.includes(w)) return "quoted";
  return "bare";
}

/** What scoring needs (2026-08-30: 9 of 12 `deny_secret` could not be measured, the hit lay past the first 160 characters). A window
 *  around the hit, with the full length and the place, so the cut itself shows /
 *  答え合わせに要るものを残す（2026-08-30、試しの走行で `deny_secret` 12 件中 9 件が測れなかった。当たりが先頭 160 字の外に落ちていた）。
 *  当たりを中心に窓を取り、全長と位置も残すので、切ったこと自体が読む側に見える */
function evidence(v: string, w: string): Payload {
  const j = v.indexOf(w);
  const n = cpLen(v);
  if (j < 0) return { target: cp(v, 0, 160), target_len: n, hit_at: -1 };
  const i = cpLen(v.slice(0, j));
  const a = Math.max(0, i - 80), b = Math.min(n, i + cpLen(w) + 80);
  return { target: cp(v, a, b), target_len: n, hit_at: i, target_cut: a > 0 || b < n, hit_ctx: hitContext(v, w) };
}

/** The strings to match, per tool. Everything, so nothing is missed / 道具ごとに、当てる文字列を集める。取り逃さないよう全部見る */
function targets(tool: unknown, ti: Payload): string[] {
  const out: string[] = [];
  for (const k of ["file_path", "path", "pattern", "glob", "notebook_path"]) {
    if (typeof ti[k] === "string") out.push(ti[k] as string);
  }
  if (tool === "Bash" && typeof ti.command === "string") out.push(ti.command);
  return out;
}

//   Whether the command would pass with `-s` added to every cut (2026-11-09, the owner's decision: say so in the stop) /
//   すべての cut に `-s` を足せば通る命令か（2026-11-09、持ち主の決め: 止める文にそう書く）
const CUT_WORD = new RegExp(`(^|[${PY_WS};&|(])cut(?=[ \\t])`, "gu");
function passesWithS(cmd: string): boolean {
  const withS = cmd.replace(CUT_WORD, "$1cut -s");
  return withS !== cmd && bashHit(withS) === null;
}

function main(d: Payload): void {
  const event = falsy(d.hook_event_name) ? "" : d.hook_event_name;
  if (event !== "PreToolUse") {
    record(d, "skip", "not_applicable");
    return;
  }
  const tool = falsy(d.tool_name) ? "" : d.tool_name;
  const ti = falsy(d.tool_input) ? {} : d.tool_input;
  //   Python's `ti.get(k)`: a truthy value that is not an object throws / 真で object でない tool_input は、Python の .get と同じく落ちる
  if (typeof ti !== "object" || ti === null || Array.isArray(ti)) throw pyError("AttributeError", `'${pyType(ti)}' object has no attribute 'get'`);
  const t = ti as Payload;
  const cand = targets(tool, t);
  if (!cand.length) {
    record(d, "skip", "no_target", { tool });
    return;
  }

  let hit: [string, string] | null = null;
  let recursive = false;
  for (const v of cand) {
    if (tool === "Bash" && v === t.command) {
      const cwd = typeof d.cwd === "string" ? d.cwd : "";
      const b = bashHit(v);
      if (b === "unparsable" || b === "unparsable_all") {
        const w = b === "unparsable_all" ? execHeredocHit(v) : wholeHit(maskHeredoc(v, true));
        if (w) { hit = [v, w]; break; }
        const gw = globAny(v, cwd);
        if (gw) { hit = [v, gw]; break; }
      } else if (b) {
        hit = [v, b];
        break;
      } else {
        const ga = globAny(v, cwd);
        if (ga) { hit = [v, ga]; break; }
        const rh = recursiveHit(v, cwd);
        if (rh) { hit = [v, rh]; recursive = true; break; }
      }
      continue;
    }
    if (tool === "Grep" && (t.output_mode === "files_with_matches" || t.output_mode === "count") && v === t.path) continue;   // only names or counts / 名前か数だけが出る
    if (tool === "Grep" && v === t.pattern) continue;    // a search word is not a value / 探す語は値ではない
    if (tool === "Glob") continue;                       // only a list of names / 名前の一覧だけが出る
    //   The same name reading as Bash's words: a source file whose name only looks like a secret passes (2026-11-21) /
    //   Bash の語と同じ名前の読み方: 名前が秘密に似ているだけのソースは通す（2026-11-21）
    //   Grep's glob picks files anywhere below, like grep's --include (2026-11-23, the safety review) /
    //   Grep の glob は grep の --include と同じく、下の階のどこの file も選ぶ（2026-11-23、安全の向きの査読）
    if (secretName(tool === "Grep" && v === t.glob && !v.includes("/") ? "**/" + v : v)) {
      const m = SECRET.exec(v);
      hit = [v, m ? strip(m[0]) : (v.split("/").pop() || v)];
      break;
    }
  }
  if (!hit) {
    //   Record the pass too, or "0" reads two ways (family I-23) / 通した段も残す。残さないと「0 件」が 2 通りに読める（族 I-23）
    record(d, "pass", "ok", { tool });
    return;
  }

  const [v, w] = hit;
  //   Only the user's own words in this turn open it: not the command, not Claude's text, not a relayed message or a notice (lib/turn.mts)
  //   開けるのは、そのターンの利用者自身の言葉だけ。命令の中・Claude の文・ほかのセッションの便・自動の知らせは数えない（lib/turn.mts）
  if (ALLOW.test(humanWords(d))) {
    record(d, "pass", "allow_secret", { tool, hit: cp(w, 0, 40) });
    return;
  }
  record(d, "deny", "secret", { ...evidence(v, w), tool, hit: cp(w, 0, 40) });
  deny(text("secret-guard.secret", { hit: cp(w, 0, 40), target: cp(v, 0, 160) })
    + (tool === "Bash" && v === t.command && passesWithS(v) ? text("secret-guard.secret_cut_s", {}) : "")
    + (recursive ? text("secret-guard.secret_recursive", { name: w.split("/").pop() ?? w }) : ""));
}
export { main };

//   Run only as the entry (lib/gate.mts compares the real paths). A crash closes (lib/gate.mts run)
//   入口のときだけ走る（実の道で比べるのは lib/gate.mts）。落ちたら閉じる（lib/gate.mts の run）
//   Hand the name check to the decision log before running: runOn() would otherwise import this module while it is still being
//   evaluated, and the top-level await would never settle (2026-12-20) /
//   走る前に名前の判定を判定の記録へ渡す。渡さないと runOn() が評価中のこの module を import し、トップレベルの await が終わらない（2026-12-20）
useSecretCheck(isSecretPath);
if (isEntry(import.meta.url)) await run(HOOK, main);
