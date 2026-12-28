// payload-guard — **check the payload a body is started with, body by body, and refuse what would undo the body's role.**
// payload-guard —— **起動時のペイロードを、体ごとに検査する。渡すと役が消えるものを弾く。**
//
//   Why it is needed: "what is handed to whom" is 4 bodies × 9 kinds = 36 cells (`docs/requirements.md`), and 24 of them depend only on how
//   the caller writes; there was no mechanism. **Answers leaked into task texts four times, all in these cells** (experiments 3 and 4
//   started with the answer held; a body definition carried a case's answer as its example; a case's task.md said "期待: LAUNCH、査読者2体",
//   and the gatekeeper itself pointed it out, the verdict flipped once the line was removed, so the self-report "not used as grounds"
//   could not be trusted). Each time it was noticed right before running or pointed out; it was never prevented first.
//   なぜ要るか: 「何を誰に渡すか」は 4体 × 9種 = 36マス（`docs/requirements.md`）。そのうち 24マスは呼び出し側の書き方に依存していて、機構が
//   無い。**課題文への答えの混入は4回起きた。全部このマスである**（実験3・4 は答えを持ったまま出題した／体の定義に事例の答えを実例として
//   書いた／事例の task.md に「期待: LAUNCH、査読者2体」と書き、門番自身が指摘し、行を消したら判定が反転した。自己申告の「根拠にして
//   いません」は当てにならなかった）。毎回「走らせる直前に気づく」か「指摘される」で、自分では先に防げていない。
//
//   What it refuses / 弾くもの:
//     gatekeeper / blind-reader   **the desired verdict** (「期待:」「正解」「VERDICT:」「合格」): no answer to a body that judges
//                                 **望ましい判定**が書かれている → 審査する体に、答えを渡さない
//     peer                        **another body's verdict** (「他の査読者は」「もう一体は」「査読者A は」; the desired verdict too):
//                                 "reached independently" would not hold / **他の体の判定** → 渡すと「独立に到達した」が成立しない
//     replicator                  **the point in dispute** (「どちらが正しい」「争点」「食い違」「意見が分かれ」): knowing it, it picks the
//                                 steps that fit / **争点** → 知ると、期待に合う手順を選ぶ
//     clusterer                   **source labels** (the body names, taken from agents/*.md; 「査読者A」): hiding them is its worth /
//                                 **出所のラベル** → 知ると、どれが誰の判定か分かる。伏せることが値打ち
//   What it does not refuse: paths to the blind reader. **It needs to see them**: judging whether a file name gives the axis away is its
//   job (found in past checks); not letting it open them is body-guard's. **This rule was nearly put in, and that would have broken the
//   role**; kept as a record.
//   弾かないもの: blind-reader へのパス。**見る必要がある**（ファイル名が軸を開示していないかを判定するのが仕事。過去の検査で実際に
//   見つけている）。**開かせない**のは body-guard がやっている。**当初この規則を入れかけて、役を壊すことに気づいた。**記録として残す。
//   What it cannot bind: other wordings (「こう答えてほしい」 is not in the tables; **not exhaustive**); the meaning (**word matches only**);
//   the other 21 cells ("do not write the answer in the task text" is a judgment of content; **no mechanism can do it**).
//   縛れていないもの: 言い換え（表にない言い方は当たらない。**網羅していない**）／中身（**語の一致だけ**）／残り21マス（中身の判断。**機構に
//   できない**）。
//
//   Moved from payload-guard.py to TS on 2026-11-02 (the twentieth gate of the move). The behavior did not change. Python was matched:
//   the rows keep the event "PreToolUse/payload" and the subagent_type field (the payload's event is replaced before recording, so
//   lib/gate.mts's writer is used unchanged); `\s` and `\S` are Python's whitespace (PY_WS); `\b` is a boundary between Unicode letters,
//   digits and "_"; `.` does not stop at \r, U+2028 or U+2029; `^` and `$` under re.M break lines at \n only; slices and len() count code
//   points; os.path.join on the payload's cwd and os.path.exists; agents/*.md are listed in the order the folder gives (as glob did),
//   names starting with "." left out, the first 2,048 characters read as Python's text mode reads them (strict UTF-8, 8,192 bytes at a
//   time until 2,048 characters are in hand, a broken byte told in Python's words, \r\n and \r read as \n), and an OSError while listing or reading ends the list with the names found so far; the crash
//   text for a tool_input that is not an object, a subagent_type that is not a string, a prompt that is not a string and a cwd that is not
//   a string.
//   Differences left on purpose, none reachable from what Claude Code sends: an input that is not a JSON object or not JSON at all, NaN
//   among them (Python's json.loads read it), and stdin that is not UTF-8 (shared by every gate on lib/gate.mts), with
//   CLAUDE_PLUGIN_ROOT unset, hooks/ reached through a symlink (node resolves the link; Python's abspath did not), stdout written as compact JSON (the same value), the crash wording for other errors, a lone surrogate
//   in the input (Python failed to write the row and dropped it; TS writes it; in a cwd, node looks the path up with U+FFFD), a crash on an
//   input whose hook_event_name is missing or false (Python read it as "PreToolUse" and denied; lib/gate.mts passes), which body name a
//   clusterer task reports when it holds two or more (Python went through a set, in an order that changed from run to run; TS goes in
//   the folder's order), glob's special characters in the plugin root (Python's glob read them as a pattern), and a character Python
//   counts as a letter or digit for `\w` that Unicode's L and N do not cover.
//   2026-11-02 に payload-guard.py から TS に移した（門の移し替えの 20 本目）。ふるまいは変えていない。Python に合わせた: 判定の記録の行の
//   event は "PreToolUse/payload" のまま、subagent_type の欄も残す（記録の前に入力の行事名を差し替えるので、lib/gate.mts の書き手をそのまま
//   使う）、`\s`・`\S` は Python の空白（PY_WS）、`\b` は Unicode の字・数字・"_" の境、`.` は \r・U+2028・U+2029 で止まらない、re.M の
//   `^`・`$` は \n でだけ行を切る、切り取りと len() は符号位置で数える、入力の cwd への os.path.join と os.path.exists、agents/*.md は
//   置き場が返す順に並べ（glob と同じ）、"." で始まる名前は外し、先頭の 2,048 字を Python の文字の読み方で読む（厳密な UTF-8 で、2,048 字が
//   そろうまで 8,192 byte ずつ。壊れた byte は Python と同じ文で言う。\r\n と \r は \n）、並べる・読む途中の OSError はそこまでの名前で打ち切る、object でない tool_input・文字列でない
//   subagent_type・文字列でない prompt・文字列でない cwd で落ちたときの文。
//   わざと残した違い（どれも Claude Code が送る入力からは届かない）: JSON の object でない入力・JSON でない入力（Python の json.loads が
//   読んだ NaN を含む）・UTF-8 でない標準入力（lib/gate.mts を使う門すべてに共通）、CLAUDE_PLUGIN_ROOT が無いときに symlink を通って
//   hooks/ を起こした場合（node は link を解く。Python の abspath は解かなかった）、標準出力は詰めた JSON（値は同じ）、ほかの落ち方の文、入力の対になっていないサロゲート（Python は行を書けずに捨てた。
//   TS は書く。cwd に在れば node は U+FFFD にして道を引く）、hook_event_name が無いか偽の入力で落ちたとき（Python は "PreToolUse" と読んで
//   拒否した。lib/gate.mts は通す）、突き合わせの課題文に体の名前が 2 つ以上在るとき、どれを言うか（Python は set を回し、順が走るたびに
//   変わった。TS は置き場の順）、plugin の置き場の道の glob の特別な字（Python の glob は型として読んだ）、Python が `\w` の字・数字と
//   数えるが Unicode の L・N に入らない字。
//
// Found by: the mechanism — the gatekeeper itself pointed out "the desired verdict is written" /
// 発見者: 機構 —— 門番自身が指摘「望ましい判定が書かれています」
import { closeSync, existsSync, opendirSync, openSync, readSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deny, falsy, isEntry, nsList, PY_WS, recorder, run, text, type Payload } from "./lib/gate.mts";

const HOOK = "payload-guard";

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
  "leading_task",
  "missing_material",
  "no_rules",
  "ok",
  "payload",
  "undeclared",            // a spelling outside the declaration / 宣言に無い綴りが来たとき
  "decision_undeclared",   // every gate declares the cross-cutting branches / 横断する枝は、どの門も宣言する
  "hook_crashed",
] as const;

export const record = recorder(HOOK, DECISIONS, RULES);   // exported for the contract test / 契約試験が払い出すため

//   The bodies' namespaces: MAYNAE_AGENT_NS (comma-separated; default maynae; the gate adds ":"), read on each call. A product that
//   ships these bodies under its own plugin name sets it / 体の名前空間: MAYNAE_AGENT_NS（コンマ区切り。既定は maynae。":" は門が足す）。
//   呼ぶたびに読む。この体を自分の plugin の名前で配る製品が設定する
const inNs = (who: string): boolean => nsList(process.env.MAYNAE_AGENT_NS || "maynae").some((n) => who.startsWith(n));

const WS = `[${PY_WS}]`;                 // Python's \s / Python の \s
const NWS = `[^${PY_WS}]`;               // Python's \S / Python の \S
const W = "[\\p{L}\\p{N}_]";             // Python's \w, as near as Unicode classes go / Python の \w（Unicode の組で近づける）
const NB = `(?<!${W})`;                  // \b before a word character / 語の字の前の \b
const NA = `(?!${W})`;                   // \b after a word character / 語の字の後の \b

//   No desired verdict to a body that judges / 審査する体に、望ましい判定を渡さない
const VERDICT_LEAK = new RegExp(
  `期待${WS}*[:：]|正解${WS}*[:：]|VERDICT${WS}*[:：]|望ましい判定|`
  + "期待する(判定|結果|指摘)|正しい答え|模範解答", "u");

//   **A format spec is not a leak.** Rule 4 made `bodies=N` required, so callers write formats; refusing them stopped the right use (met
//   in practice, and the lower leader dropped the refused line and ran again = went around it). **Both verdict words side by side are a
//   choice offered, not a claim**; only one of them passes on the desired verdict.
//   **書式の指定は漏洩ではない。**条4 が `bodies=N` を必須にしたので、呼び出し側は書式を書くようになった。そこを弾くと、**正しい使い方が
//   通らなくなる**（実環境で踏んだ。しかも下位のリーダーは弾かれた行を外して再実行した = 迂回された）。**両方の判定語が並んでいれば、それは
//   選択肢の提示であって主張ではない。**片方しか出てこないなら、望ましい判定を伝えている。
const BOTH_VERDICTS = /NO_LAUNCH/iu;
const ONLY_FORMAT = new RegExp(`(?<!NO_)${NB}LAUNCH${NA}`, "iu");

/** Whether `VERDICT:` appears as a format spec. **Both present: a spec** / `VERDICT:` が書式の指定として現れているか。**両方在れば指定** */
function isFormatSpec(t: string): boolean {
  return BOTH_VERDICTS.test(t) && ONLY_FORMAT.test(t);
}

//   No point in dispute to the replicator / 追試者に争点を渡さない
const DISPUTE_LEAK = new RegExp(
  "どちら(が|の方が)(正し|妥当|合って)|争点|食い違|意見が(分かれ|割れ)|"
  + "対立して|どちらを信じ|判定が割れ|割れた論点", "u");

//   No source to the clusterer (body names come from agents/) / 突き合わせに出所を渡さない（体の名前は agents/ から導出する）
const LABEL_EXTRA = new RegExp(`査読者${WS}*[A-ZＡ-Ｚ]|体${WS}*[A-ZＡ-Ｚ]${NA}|`
  + "(監督者|門番|追試者|読み手)の(指摘|判定|報告)", "u");

//   No other body's words to a peer: "reached independently" would not hold (× in the 25-cell table)
//   査読者に、他の体が何を言ったかを渡さない。渡すと「独立に到達した」が成立しない。25マスの表で × のマス
const OTHER_VERDICT = new RegExp(
  "(他|別)の(査読者|体|エージェント)|"
  + "もう(一人|1人|一体|1体)の|"
  + `(査読者|体)${WS}*[A-ZＡ-Ｚ]${WS}*(は|が|の)|`
  + `(一方|片方)(は|が)${WS}*[^\\n]{0,10}(と(言|答|判定))|`
  + "前(の|回の)(判定|報告|査読)", "u");

// ---- P19 — **no material that does not exist** (family ③: an unsettled value read as settled) ----
//   Renumbered from P11 on 2026-08-21 (docs/11_topology.md's P11 is another rule; one label on two things is "declaration and
//   implementation apart"). Material that is not there reads to the body as "nothing there": **"none" and "could not look" cannot be told
//   apart downstream** (measured 2026-08-20: a control named a file that version did not have; the body rightly said it could not judge,
//   the scorer read that as "no defect", and **an absence was sealed as normal**). **Only a path alone on its line is looked at**: a
//   mention inside a sentence is not material handed over (fewer false hits).
// ---- P19 — **存在しない材料を渡さない**（族③ 未確定値を確定値として読む）----
//   **2026-08-21 に P11 から P19 へ改番した**（`docs/11_topology.md` の P11 は別の規則。同じ札で違うものを指すのは族「宣言と実装のずれ」）。
//   渡した材料が実在しないと、体は「そこには何も無い」と読む。**「無い」と「見に行けなかった」が、下流から区別できない**（実測 2026-08-20:
//   評価集合の対照に、その版に存在しないファイルを指定した。体は「判定できない」と正しく答えたが、採点器はそれを「欠陥なし」と読んだ。
//   **不在が正常として封印された**）。**行に単独で書かれたパスだけを見る。**文中で言及しただけのものは見ない（誤検出を避ける）
const MATERIAL_LINE = /(?:^|(?<=\n))[ \t]*([A-Za-z0-9_.][A-Za-z0-9_./-]*\.[A-Za-z0-9]{1,5})[ \t]*(?=\n|$)/gu;
//   Passed when it says "not there yet" / 「まだ無い」と断ってあれば通す
const NOT_YET = /まだ(無|な)い|存在しない|これから作|作成する|新規に作/u;

// ---- P18 — **no conclusion of ours in the task text** ----
//   Met 3 times among the recorded lapses; tried on 2026-08-21 and it passed. **The next check is a neighbor, not a duplicate**:
//   VERDICT_LEAK refuses handing **the answer**; P18 looks at **where attention is sent**, a form that decides only where to look.
//   **Made narrow**: "見立て" or "思われる" alone does not refuse (the false hits of the predecessor, which gave 7±1 whatever the input);
//   **only a first-person claim and a focus together** refuse.
// ---- P18 — **課題文に、こちらの結論を入れない** ----
//   記録された失念のうち **3回**踏んでいる。2026-08-21 に試したら**素通りした**。**隣に既存の検査が在る**: `VERDICT_LEAK` は**答え**を渡して
//   いるのを弾く。**P18 が見るのは答えではなく「注意の向け先」**（判定は書いていないのに、探す先だけを決めてしまう形）。同じ族の隣り合う
//   2つで、重複ではない。**狭く作る。**「見立て」「思われる」だけでは弾かない（前身の偽陽性）。**一人称の断定と、注意の向け先が同時に
//   在るとき**だけ弾く。
const LEAD_CLAIM = new RegExp(
  "(こちら|私|当方)の(見立て|見解|考え|推測)では"
  + "|(と|に)思われます|だと考えています"
  + "|おそらく[^\\n]{0,20}(だろう|でしょう|と思われ)", "u");
const LEAD_FOCUS = new RegExp(
  "そこを(重点的に|中心に|よく)"
  + "|重点的に(見て|調べ|確認)"
  + "|に注目して"
  + "|を中心に(見て|調べ)"
  + "|あたりが怪しい", "u");

/** Python's type name of a JSON value, for the crash text / JSON の値の Python の型の名（落ちたときの文に） */
const pyType = (v: unknown): string => Array.isArray(v) ? "list" : typeof v === "string" ? "str" : typeof v === "boolean" ? "bool"
  : typeof v === "number" ? (Number.isInteger(v) ? "int" : "float") : v === null ? "NoneType" : "dict";
/** An error that reads as Python's ("<name>: <message>" in the crash text) / Python と同じに読める例外 */
function pyError(name: string, message: string): Error {
  const e = new TypeError(message);
  e.name = name;
  return e;
}
/** Python's `s[:n]` on a str: by code point / Python の str の `s[:n]`（符号位置で） */
const cut = (s: string, n: number): string => [...s].slice(0, n).join("");
/** re.search(pattern, t) where t must be a str / re.search（t は str でなければ Python と同じく落ちる） */
function search(rx: RegExp, t: unknown): RegExpExecArray | null {
  if (typeof t !== "string") throw pyError("TypeError", `expected string or bytes-like object, got '${pyType(t)}'`);
  rx.lastIndex = 0;
  return rx.exec(t);
}

/** **Whether the task text holds both our conclusion and where to look.** One alone does not refuse ("見立てでは〜" alone may explain the
 *  material); **both together let the body decide where to look before looking** /
 *  **課題文に、こちらの結論と、注意の向け先が両方在るか。**片方だけでは弾かない。**両方が揃うと、体は探す前に探す先を決められる。** */
function leadingTask(prompt: unknown): [string, string] | null {
  const t = falsy(prompt) ? "" : prompt;
  const a = search(LEAD_CLAIM, t);
  const b = search(LEAD_FOCUS, t);
  return a && b ? [a[0], b[0]] : null;
}

/** os.path.join(a, b) for a str a and a b that never starts with "/" (MATERIAL_LINE cannot start with one) /
 *  os.path.join（b は「/」で始まらない。MATERIAL_LINE が「/」で始まらないため） */
function pyJoin(a: unknown, b: string): string {
  if (typeof a !== "string") throw pyError("TypeError", `expected str, bytes or os.PathLike object, not ${pyType(a)}`);
  return !a || a.endsWith("/") ? a + b : a + "/" + b;
}

function missingMaterials(prompt: string, cwd: unknown): string[] {
  const out: string[] = [];
  for (const m of prompt.matchAll(MATERIAL_LINE)) {
    const p = m[1];
    if (!existsSync(pyJoin(falsy(cwd) ? "." : cwd, p))) out.push(p);
  }
  return out;
}

//   **The rules per body** (the internal table; in neither the decision log nor the output). Once spelled `RULES`; gave the name up to the
//   declaration every gate shares (2026-08-31)
//   **体ごとの規則。**（内部の引き当て表。判定の記録にも出力にも出ない）もとは `RULES` という綴りだった。全フック共通の宣言に譲った（2026-08-31）
const BODY_RULES = new Map<string, [string, RegExp][]>([
  ["gatekeeper", [["望ましい判定", VERDICT_LEAK]]],
  ["blind-reader", [["望ましい判定", VERDICT_LEAK]]],
  ["replicator", [["争点", DISPUTE_LEAK]]],
  ["peer", [["他の体の判定", OTHER_VERDICT], ["望ましい判定", VERDICT_LEAK]]],
  ["clusterer", [["出所のラベル", LABEL_EXTRA]]],
]);

//   Reasons and kind names come from the table (2026-10-02, English alongside 2c-3). The kind names (keys) stay Japanese: the decision log and
//   the tests use them / 理由と種類の名前は表から引く（2026-10-02、英語の併用 その 2c-3）。種類の名前（鍵）は判定の記録と試験が使うので日本語のまま
const WHY: Record<string, () => string> = {
  "望ましい判定": () => text("payload-guard.why_verdict"),
  "争点": () => text("payload-guard.why_issue"),
  "出所のラベル": () => text("payload-guard.why_source"),
  "他の体の判定": () => text("payload-guard.why_other"),
};
const LABEL: Record<string, () => string> = {
  "望ましい判定": () => text("payload-guard.kind_verdict"),
  "争点": () => text("payload-guard.kind_issue"),
  "出所のラベル": () => text("payload-guard.kind_source"),
  "他の体の判定": () => text("payload-guard.kind_other"),
};

/** `(x or "").split(":")[-1]` for a str / str の `(x or "").split(":")[-1]` */
const bare = (x: string): string => x.split(":").pop()!;

const NAME_LINE = new RegExp(`(?:^|(?<=\\n))name:${WS}*(${NWS}+)${WS}*(?=\\n|$)`, "u");
const CHUNK = 8192;   // Python's text reader decodes this many bytes at a time / Python の文字の読み手が 1 回に解く byte 数

/** Strict UTF-8 with Python's words for the first broken byte ("can't decode byte 0xff in position 14: invalid start byte"). final:
 *  an unfinished character at the end is broken too / 厳密な UTF-8。最初の壊れた byte を Python と同じ文で言う。final なら末尾の途中の字も壊れ */
function utf8Check(b: Uint8Array, final: boolean): void {
  const fail = (s: number, e: number, why: string): never => {
    throw pyError("UnicodeDecodeError", e - s === 1
      ? `'utf-8' codec can't decode byte 0x${b[s].toString(16).padStart(2, "0")} in position ${s}: ${why}`
      : `'utf-8' codec can't decode bytes in position ${s}-${e - 1}: ${why}`);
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
      if (i + k >= b.length) {
        if (final) fail(i, b.length, "unexpected end of data");
        return;   // waits for the next chunk / 次の塊を待つ
      }
      const x = b[i + k];
      if (k === 1 ? !(x >= lo && x <= hi) : !cont(x)) fail(i, i + k, "invalid continuation byte");
    }
    i += n + 1;
  }
}

/** f.read(2048) of `io.open(p, encoding="utf-8")`: the first chunk decoded strictly (a broken byte throws, as Python's ValueError did;
 *  an unfinished character at the chunk's end waits, as the incremental decoder does), \r\n and \r read as \n /
 *  `io.open(p, encoding="utf-8")` の f.read(2048)。先頭の塊を厳密に解く（壊れた byte は落ちる。Python の ValueError と同じ。塊の末尾の
 *  途中の字は待つ。少しずつ解く読み手と同じ）。\r\n と \r は \n */
function readHead(p: string): string {
  const fd = openSync(p, "r");
  try {
    //   Chunk by chunk until 2,048 characters are in hand, as TextIOWrapper.read(n) does; the end of the data is final only when a read
    //   returns nothing (an unfinished character at the end of a file that already gave 2,048 characters is never decoded)
    //   TextIOWrapper.read(n) と同じく、2,048 字がそろうまで塊ごとに読む。末尾が確定するのは読みが空を返したときだけ（2,048 字がそろった
    //   file の末尾の途中の字は解かれない）
    let bytes = Buffer.alloc(0);
    for (;;) {
      const buf = Buffer.alloc(CHUNK);
      let got = 0;
      while (got < CHUNK) {
        const k = readSync(fd, buf, got, CHUNK - got, null);
        if (!k) break;
        got += k;
      }
      const eof = got === 0;
      bytes = Buffer.concat([bytes, buf.subarray(0, got)]);
      utf8Check(bytes, eof);
      const s = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes, { stream: !eof }).replace(/\r\n?/gu, "\n");
      if (eof || [...s].length >= 2048) return cut(s, 2048);
    }
  } finally {
    closeSync(fd);
  }
}

/** The body names: agents/*.md's `name:` line, or the file name. An OSError ends the list with what was found (the same as Python's try
 *  around the loop) / 体の名前（agents/*.md の `name:` の行、無ければ file の名前）。OSError はそこまでの名前で打ち切る（Python の try と同じ） */
function bodyNames(root: string): string[] {
  const names: string[] = [];
  try {
    const dir = join(root, "agents");
    let entries: string[];
    try {
      //   The folder's own order, as os.scandir gives it (readdirSync sorts) / 置き場そのものの順（os.scandir と同じ。readdirSync は並べ替える）
      const h = opendirSync(dir);
      entries = [];
      try {
        for (let e = h.readSync(); e; e = h.readSync()) entries.push(e.name);
      } finally {
        h.closeSync();
      }
    } catch {
      return names;   // glob gives nothing for a folder it cannot list / 並べられない置き場は glob も何も返さない
    }
    for (const f of entries) {
      if (f.startsWith(".") || !f.endsWith(".md")) continue;
      const m = NAME_LINE.exec(readHead(join(dir, f)));
      const n = m ? m[1] : f.slice(0, -3);
      if (!names.includes(n)) names.push(n);
    }
  } catch (e) {
    if ((e as Error)?.name === "UnicodeDecodeError") throw e;   // not an OSError: Python did not catch it / OSError でない。Python も拾わない
  }
  return names;
}

/** The plugin root: CLAUDE_PLUGIN_ROOT, or the folder above hooks/ / plugin の置き場（CLAUDE_PLUGIN_ROOT か hooks/ の一つ上） */
const pluginRoot = (): string => process.env.CLAUDE_PLUGIN_ROOT || dirname(dirname(fileURLToPath(import.meta.url)));

function main(input: Payload): void {
  //   The rows keep the event the Python gate wrote by hand; lib/gate.mts's writer takes it from the payload /
  //   判定の記録の行の event は Python の門が手で書いた値のまま。lib/gate.mts の書き手は入力から取る
  const d: Payload = { ...input, hook_event_name: "PreToolUse/payload" };
  const ti = falsy(d.tool_input) ? {} : d.tool_input;
  if (typeof ti !== "object" || ti === null || Array.isArray(ti)) throw pyError("AttributeError", `'${pyType(ti)}' object has no attribute 'get'`);
  const raw = (ti as Payload).subagent_type;
  const st = falsy(raw) ? "" : raw;
  if (typeof st !== "string") throw pyError("AttributeError", `'${pyType(st)}' object has no attribute 'startswith'`);
  const sat = raw ?? null;   // every row carries the subagent_type as given / どの行にも、渡された subagent_type を残す
  if (!(inNs(st) || BODY_RULES.has(bare(st)))) {
    //   **Out of scope is not recorded** (2026-08-23), for peer-guard's reason: the spec says calls of other bodies are not kept
    //   (collecting too much) / **管轄外は記録しない。**（2026-08-23）peer-guard と同じ理由。仕様「対象外の体の呼び出しは記録に残さない」
    return;
  }

  const who = bare(st);
  const rules = BODY_RULES.get(who) ?? [];
  if (!rules.length) {
    record(d, "skip", "no_rules", { subagent_type: sat, who: cut(who, 80) });
    return;
  }

  const prompt = falsy((ti as Payload).prompt) ? "" : (ti as Payload).prompt;

  // ---- P18 — **no conclusion of ours in the task text** / **課題文に、こちらの結論を入れない** ----
  const lead = leadingTask(prompt);
  if (lead) {
    record(d, "deny", "leading_task", { subagent_type: sat, claim: lead[0], focus: lead[1] });
    deny(text("payload-guard.leading_task", { conclusion: lead[0], focus: lead[1] }));
    return;
  }
  const p = prompt as string;   // a str from here: leadingTask threw on anything else / ここからは str（ほかは leadingTask で落ちた）

  // ---- P19 — no material that does not exist / 存在しない材料を渡さない ----
  const miss = NOT_YET.test(p) ? [] : missingMaterials(p, d.cwd);
  if (miss.length) {
    record(d, "deny", "missing_material", { subagent_type: sat, paths: miss.slice(0, 5) });
    deny(text("payload-guard.missing_material", { missing: miss.slice(0, 5).join(", ") }));
    return;
  }

  //   The clusterer is not given **the body names themselves** either / 突き合わせには、**体の名前そのもの**も渡さない
  if (who === "clusterer") {
    for (const n of bodyNames(pluginRoot())) {
      if (n && p.includes(n)) {
        record(d, "deny", "payload", { subagent_type: sat, kind: "出所のラベル", hit: n });
        deny(text("payload-guard.payload_label", { name: n, why: WHY["出所のラベル"]() }));
        return;
      }
    }
  }

  for (const [kind, rx] of rules) {
    let m = search(rx, p);
    //   Matched by `VERDICT:` alone: see whether it is a format spec. **A match on another word (期待: / 正解: …) is not a format**
    //   `VERDICT:` だけで当たったなら、書式の指定かどうかを見る。**他の語（期待: / 正解: 等）で当たったものは、書式ではない**
    if (m && kind === "望ましい判定" && m[0].toUpperCase().startsWith("VERDICT") && isFormatSpec(p)) {
      const rest = p.replace(new RegExp(rx.source, "gu"), (x) => x.toUpperCase().startsWith("VERDICT") ? "" : x);
      m = search(rx, rest);   // **a match on another word is still refused** / **他の語で当たるなら、そちらは弾く**
    }
    if (m) {
      record(d, "deny", "payload", { subagent_type: sat, kind, hit: cut(m[0], 60) });
      deny(text("payload-guard.payload", { who, kind: LABEL[kind](), hit: cut(m[0], 60), why: WHY[kind]() }));
      return;
    }
  }

  record(d, "pass", "ok", { subagent_type: sat, who, len: [...p].length });
}

export { main };

//   Run only as the entry (lib/gate.mts compares the real paths). A crash closes (lib/gate.mts run)
//   入口のときだけ走る（実の道で比べるのは lib/gate.mts）。落ちたら閉じる（lib/gate.mts の run）
if (isEntry(import.meta.url)) await run(HOOK, main);
