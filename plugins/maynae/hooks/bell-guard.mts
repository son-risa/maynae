// bell-guard — **do not let the content go in the message. Have it written in a letter, and send only the bell.**
// bell-guard —— **中身をメッセージに書かせない。便に書いて、呼び鈴だけ送らせる。**
//
//   Why. The three sessions (skill / qm / measure) sent their content in the message body. Measured 2026-08-21: SendMessage 74 messages
//   (all of 711 record files), of which bells 0 (counted in the 18 before the rule). measure's own 3 messages = 10,264 characters = 34% of
//   the letters, and 4 findings in them were in no letter; without asking for a hand-over they would have been lost.
//   Conversations disappear; letters stay. All three predicted they would be the first to break the rule: a discipline, not a mechanism.
//   なぜ。3セッション（skill / qm / measure）は、中身をメッセージ本文で送っていた。2026-08-21 の実測で SendMessage 74通（記録 711ファイルの全数）、
//   うち呼び鈴と言えるもの 0通（規則を決める前の18通で数えた）。measure の自己申告 3通 = 10,264字 = 便の 34%、その中に便に書いていない
//   発見が4件埋まっていて、引き継ぎを頼まなければそのまま消えていた。会話は消える。便は残る。規則にしたが、3者とも「自分が最初に破る」と
//   予測した。規律であって機構ではない。
//
//   What it looks at (PreToolUse of SendMessage)
//       pass   the body is under N characters (a bell; 800 by default, MAYNAE_BELL_MAX)
//       pass   the body has a letter's tail (its last 60 characters, spaces removed) → it cannot be written without reading the file,
//              so getting around it costs the same as doing it right (the same shape as 条9)
//       pass   a subagent (agent_id) writes to its parent (`to` is team-lead or main): the report is also its final result and reaches
//              the parent anyway, so it is not lost in a conversation. Other names (other sessions, bridge:, uds:) keep the rule
//       pass   the body names a letter (its file name) and holds that letter's tail read loosely: spaces, the marks * ` # _ ~ > | and
//              the full / half width are not looked at, and the tail is either the last 60 characters or the whole last lines of the
//              letter, from the end until they reach TAIL_MIN (20) characters, used only when no other letter ends the same way.
//              A tail shorter than that never passes, nor a bare name; the name stands alone, and INDEX.md is not a letter
//       deny   long content sent without showing where it is kept
//       N is only the upper limit of a bell. It does not try to tell a discussion from a bell by length (measured on the 74 messages,
//       2026-08-22: the lengths have no valley; N=800 passes 33 and stops 41, and bells pass on length alone).
//   何を見るか（SendMessage の PreToolUse）
//       通す   本文が N 字未満（呼び鈴。既定 800、MAYNAE_BELL_MAX）
//       通す   本文に便の尾（末尾60字、空白を除く）が在る → ファイルを実際に読まないと書けない → 回避のコストが、正しくやるコストと同じになる（条9 と同じ形）
//       通す   子の体（agent_id が在る）から親へ（`to` が team-lead か main）。報告は子の体の結果としても親に届くので、会話に埋もれて消えない。
//              ほかの宛先（別のセッション・bridge:・uds:）には、これまでどおり規則を当てる
//       通す   本文が便の名（file の名）を書き、その便の尾をゆるく読んで含む。空白・記号 * ` # _ ~ > |・全角半角は見ない。尾は末尾60字か、
//              便の最後の行（末尾から TAIL_MIN＝20字に届くまで前の行も足す。ほかの便の末尾と一致しないときだけ）。それより短い尾や、
//              名だけでは通さない。名は区切られていること、INDEX.md は便でない
//              （2026-11-25、止めた 61 件の目隠しの判定: 空振り 19 件のうち 12 件が子の体から親へ、2 件が尾の貼り損ね）
//       止める 長い中身を、置き場を示さずに送る
//       N は「呼び鈴の上限」でしかない。議論と呼び鈴を長さで分けようとしない（74通の実測、2026-08-22: 字数に谷が無い。N=800 で通す 33 / 止める 41。
//       呼び鈴は長さだけで通る）。
//
//   The limit left: it can be got around. Guaranteed: a letter exists, is not empty, and the writer read it. Not guaranteed: that the
//   letter holds what the message would have said (one thin letter and its tail passes). It still raises the step: pasting the tail needs
//   making and reading a letter, so getting around it is no longer the cheaper way.
//   残る限界 —— 回避できる。保証される: 便が実在し、中身が空でなく、書いた側が読んだ。保証されない: その便に、メッセージの中身が書かれているか
//   （薄い便を1本作って尾を貼れば通る）。それでも一段上がる。尾を貼るには便を作って読む必要があり、回避するほうが安い、という状態が消える。
//
//   When it cannot judge (no letters folder, or no letter) it passes: that is the same as "there is no letter", passed as a judgment.
//   When the gate itself fails it denies (lib/gate.mts run(); a failed gate looks the same as one that passed).
//   判定できないとき（便の置き場が無い・1本も無い）は通す。「便が1本も無い」と同じで、判定した結果として通している。
//   門が落ちたときは拒否する（lib/gate.mts の run()。落ちた門は通した門と区別が付かない）。
//
//   Moved from bell-guard.py to TS on 2026-10-28 (the fifth gate of the move). The judging did not change.
//   Differences left on purpose, none reachable from what Claude Code sends: a payload that is not an object (Python fell before its
//   crash hook, and dispatch wrote guard_broken and passed; here it is read as empty and passes with no row), broken UTF-8 or NaN in the
//   payload, integers past 2^53, a non-ASCII digit in MAYNAE_BELL_MAX (Python's int() read "８００"; here it fails the same way a word does),
//   and handoff.py's path in the deny text is the real path (node resolves symlinks of the entry; Python's abspath did not)
//   2026-10-28 に bell-guard.py から TS に移した（門の移し替えの 5 本目）。判定は変えていない。
//   わざと残した違い。どれも Claude Code が送る入力からは届かない: object でない入力（Python は落ちたら閉じる仕掛けより前に落ち、dispatch が
//   guard_broken を書いて通した。こちらは空として読み、行を書かずに通す）、入力の壊れた UTF-8・NaN、2^53 を超える整数、MAYNAE_BELL_MAX の
//   ASCII でない数字（Python の int() は「８００」を読んだ。こちらは語と同じに落ちる）、止める文の handoff.py の道が実の道になる
//   （node は入口の symlink を解く。Python の abspath は解かなかった）
//
// 発見者: 利用者 —— 2026-08-21「qmから呼び鈴は来るのでしょうか？」→ 74通中0通
import { readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deny, falsy, isEntry, PY_WS, pyInt, recorder, run, text, UTF8, type Payload } from "./lib/gate.mts";

const HOOK = "bell-guard";

export const DECISIONS = [
  "crash",   // the mechanism could not do its work / 機構が仕事をできなかった
  "deny",    // stopped / 止めた
  "idle",    // the premise does not hold / 前提が立たない
  "note",    // counted only (not judged) / 数えただけ（判定していない）
  "pass",    // judged and passed / 判定して通した
  "skip",    // out of scope (not judged) / 管轄外（判定しなかった）
] as const;
export const RULES = [
  "no_letter",    // long, and no letter's tail in it, so it stopped / 長く、便の尾が無いので止めた
  "no_letters",   // long, but there is no letter to ask for (no folder, or no letter), so it passed / 長いが、求める便が無い（置き場が無い・1本も無い）ので通した
  "not_text",     // the message is not text (shutdown_response and the like) / 本文が文字列でない（shutdown_response など）
  "ok",           // under N characters / N 字未満
  "tail",         // long, with a letter's tail / 長いが、便の尾が在る
  "tail_loose",   // long, names a letter and holds its tail read loosely / 長いが、便の名と、ゆるく読んだ便の尾が在る
  "to_parent",    // long, from a subagent to its parent / 長いが、子の体から親へ
  "undeclared",
  "decision_undeclared",
  "hook_crashed",
] as const;
export const record = recorder(HOOK, DECISIONS, RULES);   // exported for the contract test (undeclared names) / 契約試験が宣言に無い名前を払い出すため

const DIR = process.env.HANDOFF_DIR || join(homedir(), "handoff");
//   A value pyInt cannot read throws at load time, as Python did: dispatch then writes guard_broken and passes
//   pyInt が読めない値は読み込みのときに落ちる（Python と同じ。dispatch が guard_broken を書いて通す）
export const N = pyInt(process.env.MAYNAE_BELL_MAX || "800");
export const TAIL = 60;
const WS = new RegExp(`[${PY_WS}]+`, "gu");
const flatten = (s: string): string => s.replace(WS, "");   // Python's "".join(s.split()) / Python の "".join(s.split())
//   The loose reading: full / half width folded (NFKC), spaces and markdown marks taken out, on both sides. A pasted tail lost "**" or "`"
//   (2026-09-14) / ゆるい読み方: 全角半角をそろえ（NFKC）、空白と markdown の記号を除く。両側に当てる。貼った尾から "**" や "`" が落ちていた（2026-09-14）
export const TAIL_MIN = 20;
export const PARENTS = ["team-lead", "main"];
const MARKS = /[*`#_~>|]/gu;
export const loose = (s: string): string => flatten(s.normalize("NFKC")).replace(MARKS, "");

/** The last lines of a letter, read loosely, from the end until they reach `min` characters (only the last line was pasted,
 *  2026-09-04) / 便の最後の行をゆるく読んだもの。末尾から `min` 字に届くまで前の行も足す（最後の 1 行だけを貼っていた、2026-09-04） */
export function lastLines(t: string, min = TAIL_MIN): string {
  let out = "";
  for (const line of t.split("\n").reverse()) {
    out = loose(line) + out;
    if ([...out].length >= min) break;
  }
  return out;
}

/** Whether no other letter ends with the same loose last lines. A closing line many letters share is no proof of reading this one
 *  (over 400 letters in ~/handoff end with the same closing line; review, high) / ほかのどの便も、ゆるく読んだ同じ長さの末尾が一致しないか。
 *  多くの便が同じ結びの行で終わるので、その行は「この便を読んだ」証しにならない（~/handoff の 400 本超。査読の高） */
function alone(k: string, s: string, texts: Map<string, string>): boolean {
  const n = [...s].length;
  for (const [j, t] of texts) {
    if (j !== k && lastLines(t, n).endsWith(s)) return false;
  }
  return true;
}

/** The loose tails of one letter: the 60-character tail, and the last lines when no other letter ends with them; each only when it
 *  has TAIL_MIN characters or more (a shorter one proves nothing). Unreadable is none /
 *  1 通の便のゆるい尾: 60字の尾と、ほかの便と末尾が一致しないときの最後の行。どちらも TAIL_MIN 字以上のときだけ（短いものは何も示さない）。
 *  読めなければ無し */
function looseTails(k: string, tail: string, texts: Map<string, string>): string[] {
  const t = texts.get(k);
  if (t === undefined) return [];
  const out = [loose(tail)];
  const own = lastLines(t);
  if (alone(k, own, texts)) out.push(own);
  return out.filter((s) => [...s].length >= TAIL_MIN);
}

//   A letter name stands alone in the body: no letter, digit, "_" or "-" right before or after it (…-24 is not …-241; review, low)
//   便の名は本文の中で区切られている: 直前と直後が英字・数字・"_"・"-" でない（…-24 は …-241 ではない。査読の低）
const NAME_EDGE = /[A-Za-z0-9_-]/u;
/** Whether the body (NFKC) names this letter: its file name without .md, standing alone. INDEX.md is not a letter, nor a name that
 *  is empty when read loosely (review, low) / 本文（NFKC）がこの便の名（.md を除いた file の名）を区切って書いているか。INDEX.md と、
 *  ゆるく読んで空になる名は便として扱わない（査読の低） */
export function names(mn: string, k: string): boolean {
  if (k === "INDEX.md") return false;
  const stem = k.replace(/\.md$/u, "").normalize("NFKC");
  if (!loose(stem)) return false;
  for (let i = mn.indexOf(stem); i >= 0; i = mn.indexOf(stem, i + 1)) {
    const a = mn[i - 1] ?? "", b = mn[i + stem.length] ?? "";
    if (!NAME_EDGE.test(a) && !NAME_EDGE.test(b)) return true;
  }
  return false;
}

/** Python's sorted() of str: by code point (JS's sort compares UTF-16 units) / Python の sorted()。符号位置の順（JS の sort は UTF-16 の単位で比べる） */
function byCodePoint(a: string, b: string): number {
  const x = [...a], y = [...b];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i].codePointAt(0)! - y[i].codePointAt(0)!;
    if (d) return d;
  }
  return x.length - y.length;
}

/** Every letter's tail, by name. **Nothing when it cannot be read** (not filled in by guessing) / 便の尾を全部。**読めなければ空**（推測で埋めない） */
/** Every letter's tail, by name; `texts` (when given) gets each readable letter's text, for the loose reading /
 *  `texts` を渡せば、読めた便の本文も入れる（ゆるい読みのため） */
export function tails(texts?: Map<string, string>): Map<string, string> {
  const out = new Map<string, string>();
  let names: string[];
  try {
    if (!statSync(DIR).isDirectory()) return out;
    names = readdirSync(DIR).sort(byCodePoint);
  } catch {
    return out;
  }
  for (const n of names) {
    if (!n.endsWith(".md")) continue;
    let t: string;
    try {
      const body = UTF8.decode(readFileSync(join(DIR, n)));
      texts?.set(n, body);
      t = [...flatten(body)].slice(-TAIL).join("");
    } catch {
      //   A letter that cannot be read as UTF-8 is skipped as unreadable too. Not catching it fails on one letter, closes, and stops every
      //   SendMessage (2026-10-03, hit twice on another machine) / UTF-8 として読めない便も、読めない扱いで飛ばす。拾わないと 1 通で落ち、閉じる側に倒れて
      //   SendMessage が全部止まる（2026-10-03、別の機械で 2 回踏んだ）
      continue;
    }
    if (t) out.set(n, t);
  }
  return out;
}

/** tool_input as Python read it (`(d.get("tool_input") or {})`): a true value that is not an object throws (run() closes) /
 *  Python と同じ読み方の tool_input。真で object でない値は落ちる（run() が閉じる） */
function toolInput(d: Payload): Record<string, unknown> {
  const v = falsy(d.tool_input) ? {} : d.tool_input;
  if (typeof v !== "object" || Array.isArray(v) || v === null) {
    //   Python's words, so the crash row reads the same. JSON's 1.0 is read as an int here (JS has no float), so that one says 'int'
    //   where Python said 'float' (review, light 2) / Python と同じ文（落ちた行の文面がそろうように）。JSON の 1.0 は JS では整数と区別できず、
    //   Python の 'float' がこちらでは 'int' になる（査読の軽 2）
    const py = Array.isArray(v) ? "list" : typeof v === "string" ? "str" : typeof v === "boolean" ? "bool"
      : Number.isInteger(v) ? "int" : "float";
    const e = new Error(`'${py}' object has no attribute 'get'`);
    e.name = "AttributeError";
    throw e;
  }
  return v as Record<string, unknown>;
}

function main(d: Payload): void {
  if (d.hook_event_name !== "PreToolUse" || d.tool_name !== "SendMessage")
    return;
  const ti = toolInput(d);
  const msg = ti.message;
  if (typeof msg !== "string") {
    record(d, "skip", "not_text");   // set forms (shutdown_response and the like) pass / 決まり文句（shutdown_response など）は素通し
    return;
  }
  const n = [...msg].length;
  if (n < N) {
    record(d, "pass", "ok", { len: n });
    return;
  }
  //   **A subagent's report to its parent** (agent_id decides a subagent, as body-guard; the parent is team-lead, or main). The report is
  //   also the subagent's final result, so the parent gets it anyway. A subagent writing to another session keeps the rule
  //   **子の体から親への報告**（子の体かどうかは agent_id で見る。body-guard と同じ。親は team-lead か main）。報告は子の体の結果としても
  //   親に届く。子の体が別のセッションへ送るときは、これまでどおり規則を当てる
  const sub = !falsy(d.agent_id);
  if (sub && PARENTS.includes(String(ti.to))) {
    record(d, "pass", "to_parent", { len: n });
    return;
  }
  const texts = new Map<string, string>();
  const ts = tails(texts);
  if (!ts.size) {
    //   **No letters folder, or no letter.** Stopping here would stop forever with no way to write a letter. It cannot judge, so it passes
    //   (the same shape as run-guard) / **便の置き場が無い／1本も無い。** ここで止めると、便を書く道が無いまま永久に止まる。判定できないので通す（run-guard と同じ形）
    record(d, "skip", "no_letters", { len: n });
    return;
  }
  //   **Match after removing spaces.** The tail itself has none, so this only matters when the sender wraps the tail
  //   (2026-08-22, found to be an equivalent change and taken off the decision log) /
  //   **空白を除いてから照合する。** 尾そのものは空白を含まないので、送る側が尾を1行に収めるかぎり効かない。**折り返したときだけ効く**
  //   （2026-08-22、壊しても答えが変わらない形と分かって判定の記録から外した）
  const flat = flatten(msg);
  const hit = [...ts].filter(([, t]) => flat.includes(t)).map(([k]) => k);
  if (hit.length) {
    record(d, "pass", "tail", { len: n, letter: hit[0] });
    return;
  }
  //   **Read loosely, only for a letter the body names** (its file name without .md). The name says which letter; the tail, read loosely,
  //   shows it was read. A name alone, or a name of no letter, does not pass
  //   **ゆるく読むのは、本文が名を書いた便だけ**（.md を除いた file の名）。名でどの便かを示し、ゆるく読んだ尾で読んだことを示す。
  //   名だけ・無い便の名では通さない
  const lm = loose(msg);
  const mn = msg.normalize("NFKC");
  const named = [...ts].filter(([k]) => names(mn, k));
  const near = named.filter(([k, t]) => looseTails(k, t, texts).some((s) => lm.includes(s))).map(([k]) => k);
  if (near.length) {
    record(d, "pass", "tail_loose", { len: n, letter: near[0] });
    return;
  }
  record(d, "deny", "no_letter", { len: n, letters: ts.size });
  //   The letter tool is shown by a real path, not a path inside one repo (a repo path did not exist in another worktree, so the command
  //   could not be put together as shown; 2026-10-03) /
  //   便の器は実際の道で案内する。ある repo の中の道は別の作業木には無く、案内どおりに組み立てられなかった（2026-10-03）
  //   With no letter tool set, or a tool that is not there, the text leaves out the commands (it would show a command that cannot run)
  //   便の器が設定されていない・指す file が無いときは、命令の行を出さない（走らない命令を案内することになる）
  const tool = handoffTool();
  deny(tool === null
    ? text("bell-guard.no_letter_bare", { n, limit: N, letters: ts.size, tail_min: TAIL_MIN })
    : text("bell-guard.no_letter", { n, limit: N, letters: ts.size, tail_min: TAIL_MIN, handoff_mts: tool }));
}

/** The letter tool shown in the deny text: MAYNAE_HANDOFF_TOOL, a path relative to the plugin folder (the folder that holds hooks/) or
 *  an absolute one. null when it is not set or names no file (this plugin ships no letter tool, so there is no default). A product
 *  that has a letter tool names it here /
 *  止める文で案内する便の器: MAYNAE_HANDOFF_TOOL（plugin の置き場、つまり hooks/ の上からの道か、絶対の道）。
 *  設定が無い・指す file が無いときは null（この plugin は便の器を配らないので、既定は無い）。便の器を持つ製品が、ここで指す */
export function handoffTool(env: NodeJS.ProcessEnv = process.env): string | null {
  if (!env.MAYNAE_HANDOFF_TOOL) return null;
  const p = resolve(dirname(dirname(fileURLToPath(import.meta.url))), env.MAYNAE_HANDOFF_TOOL);
  try { return statSync(p).isFile() ? p : null; } catch { return null; }
}

//   Exported on its own line for test_gate_bell.ts, which calls it in its own process. The contract test finds `function main(` at the
//   start of a line to break the gate on purpose, so the declaration stays as it is
//   test_gate_bell.ts が同じ process の中で呼ぶので、別の行で export する。契約試験は門をわざと落とすために行頭の `function main(` を探すので、宣言はそのまま
export { main };

if (isEntry(import.meta.url)) await run(HOOK, main);
