// lang-guard — **make the replies to the user be written in the language decided.** (2026-09-30, the user's decision)
// lang-guard —— **利用者への返事を、決めた言語で書かせる。**（2026-09-30、利用者の決め）
//
//   Why. On 2026-09-29 and 30 the user said "in Japanese" **more than ten times**. Almost every English reply came **right after an English
//   automatic notice** (another session's idle notice, a background run's task-notification, a hook's half-English text): **the reply is
//   pulled into the language of the input just before it.** A rule in memory went back at the next English notice, so a machine binds it.
//   なぜ。2026-09-29〜30 に、利用者から「日本語で」と **10 回以上**言われた。英語になったのはほとんど、**英語の自動の知らせ**（他のセッションの
//   idle notice・裏の走行の task-notification・フックの英語まじりの文）の**直後**だった。**直前の入力の言語に、返事の言語が引きずられる。**
//   記憶（メモリ）に決まりを書いても、次の英語の知らせでまた戻る —— **口で決めただけでは止まらない**ので、機械で縛る。
//
//   What it reads. At the end of a turn (Stop), **every text written in that turn** (the assistant texts in the transcript after the last
//   Stop's position) and the last reply (last_assistant_message). A subagent (SubagentStop) is not read. **The last reply alone is not
//   enough** (measured on 2026-09-30: 122 of the last 400 texts were English only, mostly short reports between tool calls). The texts in
//   between cannot be rewritten, but the turn is made to sum up again in Japanese, and the decision log counts it.
//   何を見るか。ターンの終わり（Stop）に、**そのターンで書いた文を全部**（会話の記録の、前の Stop の位置より後の assistant の文）と、最後の返事。
//   体（SubagentStop）は見ない。**最後の返事だけでは足りない**（2026-09-30 の実測: 直近 400 本のうち 122 本が英語ばかりで、ほとんどは道具を呼ぶ
//   合間の短い報告だった）。途中の文は書き直させられないが、そのターンのうちに日本語でまとめ直させ、判定の記録に数える。
//
//   **The turn starts at the last Stop's position** (a review, 09-30): the transcript's length in bytes is written at every Stop,
//   and the next Stop reads only what comes after it. With "the user's last message" as the start, a session driven by letters (another
//   session's letters and hook texts are isMeta and do not start a turn) would have a turn hours long and **stop every turn on one old
//   English text**. Only the first time, with no position yet, the user's last message is the start.
//   **ターンの区切りは、前の Stop の位置**（査読、09-30）。会話の記録の長さ（バイト）を Stop のたびに書き、次の Stop ではそれより後
//   だけを見る。「利用者の最後の発言」を区切りにすると、便で動くセッションでは「そのターン」が何時間も続き、**古い英語の 1 本で毎ターン止め続ける**。
//   位置が無い初めの 1 回だけ、利用者の最後の発言を区切りにする。
//
//   **Short texts are counted together for the turn**: English between tool calls under 80 characters each ("Tool loaded.") is read as
//   English when the turn's short texts together reach 80 characters with under a tenth Japanese.
//   **短い文はターンでまとめて数える**: 1 本ずつは 80 文字に届かない合間の英語も、合わせて 80 文字以上・日本語 1 割未満なら英語と読む。
//
//   **Count only**: with MAYNAE_REPLY_LANG_OBSERVE=1 it does not stop and leaves `note english_observed` (to see, for a night, how many it
//   would stop before it stops).
//   **数えるだけの形**: MAYNAE_REPLY_LANG_OBSERVE=1 なら止めずに判定の記録に `note english_observed` を残す（止める前に、何本止めるかを一晩見るため）。
//
//     hidden    code blocks (```…```), inline code (`…`), URLs, paths (a word starting with / or ~): English even in a Japanese reply
//     counted   of the rest, the Japanese characters (hiragana, katakana, kanji) and the Latin letters
//     stops     when the counted characters reach MIN_CHARS and the Japanese share is under JA_MIN
//     Chinese   (2026-11-18, the user's request through another machine's session) a text with Chinese-only characters (see chinese()) is read as Chinese and
//               stopped the same way. Kanji count as Japanese above, so a Simplified Chinese reply passed as "Japanese"
//               (another machine, 11-18: 「我在 6 个画面中统计了英文的数量…」 between browser tools)
//     伏せるもの   コードの塊・行内のコード・URL・道（/ か ~ で始まる語）—— 日本語の返事でも英語になるもの
//     数えるもの   残りの文字のうち、日本語（ひらがな・カタカナ・漢字）と英字
//     止める形     数えた文字が MIN_CHARS 以上で、日本語が JA_MIN 未満
//     中国語       （2026-11-18、別の機械の会話を通した利用者の頼み）中国語だけの字を持つ文は中国語と読み（chinese() を見よ）、同じく止める。
//                 上の数え方では漢字を日本語に数えるので、簡体字の返事が「日本語」として通っていた
//                 （別の機械、11-18: ブラウザの道具の合間に「我在 6 个画面中统计了英文的数量…」）
//
//   On only when MAYNAE_REPLY_LANG=ja (a setting for Japanese users; what is shipped does not fix a language). Way out: write `allow LANG`
//   in the reply (when the user asked for English); the decision log keeps it.
//   Limits: a Japanese reply with many English proper names or command explanations has a lower Japanese share (JA_MIN is set low);
//   a stopped turn spends tokens on the rewrite (100 to 200 for the reason, plus the rewritten reply).
//   既定では何もしない。MAYNAE_REPLY_LANG=ja のときだけ見る（配る物に言語を決め打ちしない）。逃げ道は返事の中の `allow LANG`（判定の記録に残る）。
//   限界: 英語の固有名や命令の説明が多い日本語の返事は、日本語の割合が下がる（JA_MIN は低めに取った）。止めた回は書き直しのぶんトークンを使う。
//
//   Moved from lang-guard.py to TS on 2026-10-28 (the eighth gate of the move). The judging did not change. Python's re on str was matched:
//   \w is a letter, a number or "_" of any script, \s and str.strip() use Python's whitespace (PY_WS), and \b is the edge of such a \w; the
//   transcript is split into lines the way Python's splitlines() splits (also at \v, \f, \x1c-\x1e, \x85, U+2028 and U+2029), and a line
//   that is JSON but not an object, a message that is not an object, or a text block whose text is not a string crashes, as in Python.
//   Differences left on purpose, none reachable from what Claude Code sends: a payload that is not an object (Python fell with a traceback
//   before its crash hook, rc 1; here it is an empty input), a transcript line with NaN or Infinity (Python's json reads it, JSON.parse
//   skips the line), a transcript_path that is a number (Python opens it as a file descriptor; here no texts and no position), a
//   stop_hook_active that is an empty list or object on a crash (the shared close reads it with !!), a transcript_path holding NUL
//   (Python crashed and closed; here it is a transcript that cannot be read, and the English reply is stopped as english), a transcript
//   that grows while it is read (Python read to the end at that moment; here up to the size measured first), and the type name in the
//   crash text
//   2026-10-28 に lang-guard.py から TS に移した（門の移し替えの 8 本目）。判定は変えていない。Python の str に対する re に合わせた:
//   \w はどの文字の字・数・「_」、\s と str.strip() は Python の空白（PY_WS）、\b はその \w の境。会話の記録は Python の splitlines() と同じ所で
//   行に分け（\v・\f・\x1c〜\x1e・\x85・U+2028・U+2029 でも分ける）、JSON だが object でない行・object でない message・text が文字列でない
//   text の塊は、Python と同じく落ちる。わざと残した違い（どれも Claude Code が送る入力からは届かない）: object でない入力（Python は落ちる仕掛けの
//   前に traceback で落ちて rc 1、こちらは空の入力）、NaN・Infinity を含む記録の行（Python の json は読み、JSON.parse はその行を飛ばす）、
//   数の transcript_path（Python は file 記述子として開く。こちらは文も位置も無し）、落ちたときの空の list・object の stop_hook_active
//   （共通の close が !! で読む）、NUL を含む transcript_path（Python は落ちて閉じた。こちらは読めない記録として、英語の返事を english で止める）、
//   読む間に伸びた会話の記録（Python はその時の末尾まで読んだ。こちらは最初に測った大きさまで）、落ちたときの文の型の名
//
// 発見者: 利用者 —— 「このコメントが直ぐ英語になってしまうのはなぜですか？根本原因を突き止めてなおせませんか？」（2026-09-30）
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deny, falsy, isEntry, pyInt, PY_WS, recorder, run, stateDir, text, UTF8, type Payload } from "./lib/gate.mts";

const HOOK = "lang-guard";

export const DECISIONS = [
  "crash",   // the mechanism could not do its work / 機構が仕事をできなかった
  "deny",    // stopped / 止めた
  "idle",    // the premise does not hold / 前提が立たない
  "note",    // counted only (not judged) / 数えただけ（判定していない）
  "pass",    // judged and passed / 判定して通した
  "skip",    // out of scope (not judged) / 管轄外（判定しなかった）
] as const;
export const RULES = [
  "allow_lang",
  "english",
  "english_description",   // a tool's description is English (PreToolUse; only noted, not stopped) / 道具の説明が英語（PreToolUse。知らせるだけで止めない）
  "english_midturn",       // the texts between tools since the last look are English (PostToolUse; only noted) / 前に見た後の合間の文が英語（PostToolUse。知らせるだけ）
  "english_observed",
  "chinese",            // a text is Chinese (kanji, no kana; Stop) / 中国語の文がある（漢字だけで仮名が無い。Stop）
  "chinese_midturn",    // the texts between tools are Chinese (PostToolUse; only noted) / 合間の文が中国語（PostToolUse。知らせるだけ）
  "midturn_held",       // the next tool after an English or Chinese text between tools, stopped once (PreToolUse) / 合間の英語・中国語の文の次の道具を 1 回止めた（PreToolUse）
  "chinese_observed",   // Chinese, only counted under the count-only knob / 中国語。数えるだけの摘みの下で数えた
  "japanese",
  "no_message",
  "off",
  "short",
  "undeclared",   // a spelling not declared / 宣言に無い綴りが来たとき
  "decision_undeclared",
  "hook_crashed",
] as const;
export const record = recorder(HOOK, DECISIONS, RULES);   // exported for the contract test (undeclared names) / 契約試験が宣言に無い名前を払い出すため

export const MIN_CHARS = 80;   // a shorter reply is not read (short answers are not stopped) / これより短い返事は見ない
export const JA_MIN = 0.10;    // under this Japanese share, the reply is read as English / 日本語の割合がこれ未満なら英語と読む
export const MID_MIN = 40;     // between tools: the texts since the last look, together, are read from this many letters / 道具の合間: 前に見た後の文を合わせて、この字数から読む
export const CN_MIN = 10;     // with one Chinese-only character, a text with this many kanji and no kana is Chinese / 中国語だけの字が 1 つなら、漢字がこの字数以上で仮名が 0 の文を中国語と読む
export const CN_MARKS = 2;    // this many Chinese-only characters make a text Chinese, kana or not / 中国語だけの字がこの数あれば、仮名があっても中国語と読む
export const DESC_MIN = 12;    // a tool's description is read from this many letters / 道具の説明は、この字数から読む

//   **The count-only knob has an end date** (2026-11-03, the user's decision): MAYNAE_REPLY_LANG_OBSERVE=YYYY-MM-DD counts only up to that
//   day (local date) and stops as usual after it. "1" with no date counts only in the 0.65 versions, with a notice at every Stop; from the
//   next version it is read as expired. On one machine the knob stayed "1" for 34 days without anyone noticing.
//   **数えるだけの摘みに期限**（2026-11-03、利用者の決め）: 値は終わりの日付（その日まで数えるだけ、過ぎたらふつうに止める）。日付なしの「1」は
//   0.65 の版の間だけ数えるだけにして Stop のたびに知らせ、次の版からは期限切れと読む。ある機械では「1」のまま 34 日、誰も気づかなかった。
export const UNDATED_LAST = "0.65";
const HERE = dirname(fileURLToPath(import.meta.url));
function version(): string | null {
  try {
    const v = JSON.parse(readFileSync(join(HERE, "..", ".claude-plugin", "plugin.json"), "utf8")).version;
    return typeof v === "string" ? v : null;
  } catch { return null; }
}
function today(): string {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
}
/** "off" (not set: stop) / "on" (counting, dated) / "undated" ("1" in 0.65) / "expired" (stop) */
export function observeKnob(v: string | undefined, day: string, ver: string | null): "off" | "on" | "undated" | "expired" {
  if (!v) return "off";
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return day <= v ? "on" : "expired";
  if (v === "1") return ver !== null && ver.startsWith(UNDATED_LAST + ".") ? "undated" : "expired";
  return "off";
}
const HEAD = 40;   // letters of each judged English text kept in the decision log (asked for, 11-03) / 判じた英語の塊を判定の記録に残す字数

//   A character range built from code points (no \u escapes in the source) / 符号位置から組んだ字の範囲（ソースに \u の書き方を置かない）
const span = (a: number, b: number): string => String.fromCodePoint(a) + "-" + String.fromCodePoint(b);
//   Python's \w on str: a letter, a number or "_" / Python の str に対する \w は字・数・「_」
const W = "\\p{L}\\p{N}_";
const B = `(?:(?<=[${W}])(?![${W}])|(?<![${W}])(?=[${W}]))`;   // Python's \b / Python の \b

const CODE_BLOCK = /```[\s\S]*?```/gu;
const INLINE_CODE = /`[^`\n]*`/gu;
const URL = new RegExp(`https?://[^${PY_WS}]+`, "gu");
const PATHLIKE = new RegExp(`(?<![${W}])[~/][${W}./\\-]+`, "gu");
const JA = new RegExp(`[${span(0x3040, 0x30ff)}${span(0x3400, 0x9fff)}${span(0xff66, 0xff9f)}]`, "gu");
const LATIN = /[A-Za-z]/gu;
const KANA = new RegExp(`[${span(0x3040, 0x30ff)}${span(0xff66, 0xff9f)}]`, "gu");
const HAN = new RegExp(`[${span(0x3400, 0x9fff)}]`, "gu");
//   **Characters written in Chinese and not in Japanese** (simplified forms and Chinese-only particles, a few traditional forms). Picked so
//   that none is a Japanese 常用 or common name kanji: 来・的・了・数・時・個・与・還・會・關・這・区 are left out because Japanese uses them
//   **中国語で書き、日本語では書かない字**（簡体字と中国語だけの助字、繁体字の一部）。日本語の常用の字や名前の字にならないものだけを選んだ
//   （来・的・了・数・時・個・与・還・會・關・這・区は日本語でも使うので入れない）
const CN_ONLY = new RegExp("[们这说统计观检务进应实现让还么吗呢该问题发对开关认为经过约总结类两个记录时图页书车门东样们們說嗎麼讓對畫數兩觀圖錄]", "gu");
//   **Only where it touches another kanji** (2026-11-18): a Japanese text listing the characters as examples, one by one between
//   middle dots in brackets, was stopped. In a Chinese sentence they sit inside a run of kanji /
//   **隣に漢字がある所だけ数える**（2026-11-18）: 例として括弧の中に中黒で 1 字ずつ並べた日本語の文が止まった。中国語の文では漢字の並びの中に在る
const CN_IN_RUN = new RegExp(`(?<=[${span(0x3400, 0x9fff)}])${CN_ONLY.source}|${CN_ONLY.source}(?=[${span(0x3400, 0x9fff)}])`, "gu");
//   Quotes are hidden for the Chinese-only characters: a Japanese text may quote a Chinese sentence / 引用は中国語だけの字を数えない（日本語の文が中国語を引用しうる）
const QUOTED = /「[^」\n]*」|『[^』\n]*』|“[^”\n]*”|"[^"\n]*"/gu;
export const ALLOW = new RegExp(`${B}allow[${PY_WS}]+LANG${B}`, "u");
//   Where Python's str.splitlines() breaks a line / Python の str.splitlines() が行を分ける所
const LINES = new RegExp(`\\r\\n|[\\n\\r\\x0b\\x0c\\x1c-\\x1e\\x85${String.fromCodePoint(0x2028, 0x2029)}]`, "u");
const STRIP = new RegExp(`^[${PY_WS}]+|[${PY_WS}]+$`, "gu");

/** Python's str.strip() / Python の str.strip() */
const strip = (s: string): string => s.replace(STRIP, "");

/** Python's `x or ""` before string work: a truthy value that is not a string throws, as Python's str methods did /
 *  Python の `x or ""`。真で文字列でない値は、Python の文字列の操作と同じく落ちる */
function str(v: unknown, name: string): string {
  if (falsy(v)) return "";
  if (typeof v !== "string") throw new TypeError(`'${Array.isArray(v) ? "list" : typeof v}' object has no attribute 'strip' (${name})`);
  return v;
}

/** Python's dict access on a parsed value: what is not an object throws (AttributeError) / Python の dict の読み方。object でなければ落ちる */
function obj(v: unknown, name: string): Payload {
  if (v && typeof v === "object" && !Array.isArray(v)) return v as Payload;
  throw new TypeError(`'${v === null ? "NoneType" : Array.isArray(v) ? "list" : typeof v}' object has no attribute 'get' (${name})`);
}

/** The text blocks of an assistant entry joined, as Python's "".join (a text that is not a string throws) /
 *  assistant の行の text の塊をつなぐ（Python の "".join と同じく、文字列でない text は落ちる） */
function joined(c: unknown[]): string {
  let t = "";
  for (const x of c) {
    if (!x || typeof x !== "object" || Array.isArray(x) || (x as Payload).type !== "text") continue;
    const v = "text" in (x as Payload) ? (x as Payload).text : "";
    if (typeof v !== "string") throw new TypeError("sequence item: expected str instance (text)");
    t += v;
  }
  return t;
}

function content(e: Payload): unknown {
  const m = e.message;
  return falsy(m) ? undefined : obj(m, "message").content;
}

function posFile(d: Payload, kind = ""): string {
  const key = (str(d.session_id, "session_id") + "|" + str(d.transcript_path, "transcript_path")).replace(/[^A-Za-z0-9_-]/gu, "_");
  return join(stateDir(), "lang-guard", key + kind + ".json");
}

/** The position (bytes) read up to at the last Stop; null when there is none / 前の Stop で読み終えた位置（バイト）。無ければ null */
export function loadPos(d: Payload, kind = ""): number | null {
  try {
    const v = obj(JSON.parse(UTF8.decode(readFileSync(posFile(d, kind)))), "pos").offset;
    if (typeof v === "boolean") return v ? 1 : 0;   // Python's int(True) / Python の int(True)
    if (typeof v === "number") return Math.trunc(v);
    if (typeof v === "string") return pyInt(v);
    return null;
  } catch { return null; }
}

/** Write the transcript's length as the next Stop's start. **A failure does not stop** / いまの会話の記録の長さを次の区切りとして書く。**書けなくても止めない** */
export function savePos(d: Payload, kind = ""): void {
  try {
    const tp = d.transcript_path;
    if (typeof tp !== "string") throw new TypeError("transcript_path");
    const size = statSync(tp).size;
    const f = posFile(d, kind);
    mkdirSync(join(stateDir(), "lang-guard"), { recursive: true });
    writeFileSync(f, `{"offset": ${size}}`, "utf-8");
  } catch { /* as Python / Python と同じ */ }
}

/** The assistant texts of the turn: after `since` (the last Stop's position) when there is one, or else from the end of the transcript
 *  back to the user's last message. Unreadable: none /
 *  そのターンの assistant の文。`since`（前の Stop の位置）があれば**それより後だけ**、無ければ末尾から**利用者の最後の発言より後**。読めなければ空 */
export function turnTexts(path: unknown, since: number | null, limit = 2_000_000): string[] {
  let lines: string[];
  let end: number;
  try {
    if (typeof path !== "string") return [];
    end = statSync(path).size;
    const start = since === null || since > end ? Math.max(0, end - limit) : Math.max(since, end - limit);
    if (start < 0) return [];   // Python's seek to a negative place is an OSError / Python の負の位置への seek は OSError
    const fd = openSync(path, "r");
    const buf = Buffer.alloc(end - start);
    try { readSync(fd, buf, 0, end - start, start); } finally { closeSync(fd); }
    lines = buf.toString("utf-8").split(LINES);
  } catch { return []; }
  const parse = (line: string): Payload | null => {
    let e: unknown;
    try { e = JSON.parse(line); } catch { return null; }
    return obj(e, "line");   // JSON that is not an object crashes, as e.get did / object でない JSON は、e.get と同じく落ちる
  };
  if (since !== null && since <= end) {
    const out: string[] = [];
    for (const line of lines) {
      const e = parse(line);
      if (!e) continue;
      const c = content(e);
      if (e.type === "assistant" && Array.isArray(c)) {
        const t = joined(c);
        if (strip(t)) out.push(t);
      }
    }
    return out;
  }
  const out: string[] = [];
  for (const line of [...lines].reverse()) {
    const e = parse(line);
    if (!e) continue;
    const c = content(e);
    if (e.type === "user" && falsy(e.isMeta)) {
      //   **a tool result is not the user's message** (its type is user, but it holds a tool_result) / **道具の結果は利用者の発言ではない**
      if (typeof c === "string" || (Array.isArray(c) && c.some((x) => x && typeof x === "object" && !Array.isArray(x) && (x as Payload).type === "text"))) break;
    }
    if (e.type === "assistant" && Array.isArray(c)) {
      const t = joined(c);
      if (strip(t)) out.push(t);
    }
  }
  return out.reverse();
}

/** (Japanese characters, Latin letters), after hiding code, URLs and paths / (日本語の文字数, 英字の数)。コード・URL・道を伏せてから数える */
export function measure(msg: string): [number, number] {
  const t = msg.replace(CODE_BLOCK, " ").replace(INLINE_CODE, " ").replace(URL, " ").replace(PATHLIKE, " ");
  return [(t.match(JA) ?? []).length, (t.match(LATIN) ?? []).length];
}

/** Whether the text is English only: [english, Japanese, Latin] / 英語ばかりの文か */
/** The head kept in the decision log: what is not counted (code, URLs, paths) is dropped, and a long run with no space or an `=` value is
 *  hidden, so a key or token at the head does not stay raw (#250 review) /
 *  判定の記録に残す頭: 数えない物（コード・URL・道）を外し、空白の無い長い連なりと `=` の値を伏せる。頭に鍵や token があっても生で残さない（#250 の査読） */
//   What is hidden (0.65.1 review, medium 2): the word after a secret's name (password: x, Bearer x), a word that mixes letters and digits
//   (hunter2pass, user:Secret99), a full-width run, a run of 16 or more with no space, and an `=` value. A plain lower-case run is
//   hidden too (correcthorsebatterystaple is a passphrase; internationalization is hidden with it — safety over readability, the user's decision 11-05)
//   伏せる物（0.65.1 の査読の中 2）: 秘密の名前の後の語（password: x、Bearer x）・字と数字の混ざった語（hunter2pass、user:Secret99）・
//   全角の連なり・空白の無い 16 字以上の連なり・`=` の値。小文字だけの連なりも伏せる（correcthorsebatterystaple は合言葉になる。
//   internationalization も一緒に伏せる。読みやすさより安全を採る。利用者の決め 11-05）
//   The name hides the next two words, not one: two names in a row (Authorization: Bearer x) or one word between (the password is
//   x) left the value raw (0.65.1 second review, medium 2). Limits: one more ordinary word is hidden after a name, and a value three
//   or more words after the name stays raw (my password for the server is hunter) unless another rule hides it
//   名前の後は 1 語でなく 2 語を伏せる。名前が 2 つ並ぶ形（Authorization: Bearer x）や間に 1 語入る形（the password is x）で、
//   値が生で残った（0.65.1 の 2 回目の査読の中 2）。限界: 名前の後のふつうの語も 1 つ余分に伏せる。名前から 3 語目より先の値は、
//   ほかの決まりに掛からなければ生で残る（my password for the server is hunter。ts-run3 の査読の低 3）
const SECRET_NAME = /\b(pass(?:word|wd)?|pwd|secret|token|api[_-]?key|bearer|authorization)\b(\s*[:=]?\s*)[^\s]+(?:\s+[^\s]+)?/giu;
const MIXED = /[^\s]*(?:[A-Za-z][^\s]*[0-9]|[0-9][^\s]*[A-Za-z])[^\s]*/gu;
const WIDE = /[！-～]{4,}/gu;
const LONG_RUN = /[A-Za-z0-9_+/=.-]{16,}/gu;
export function headOf(t: string): string {
  return t.replace(CODE_BLOCK, " ").replace(INLINE_CODE, " ").replace(URL, " ").replace(PATHLIKE, " ")
    .replace(SECRET_NAME, "$1$2…")
    .replace(MIXED, (w) => (w.length >= 8 ? "…" : w))
    .replace(WIDE, "…")
    .replace(LONG_RUN, "…")
    .replace(/=[^\s]+/gu, "=…").replace(/\s+/gu, " ").trim().slice(0, HEAD);
}

/** Whether the text is Chinese, after hiding code, URLs, paths and quotes: CN_MARKS Chinese-only characters (kana or not: a reply that
 *  slides from Japanese into Chinese mid-sentence), or one of them with CN_MIN kanji and no kana. A kanji-only Japanese table or list
 *  (項目 / 状態 / 契約試験 / 合格) has none of them and passes (review of ac864779: "kanji and no kana" alone stopped it) /
 *  中国語の文か（コード・URL・道・引用を伏せた後）: 中国語だけの字が CN_MARKS 個（仮名があっても。日本語から文の途中で中国語へ滑る形）、
 *  または 1 個で、漢字が CN_MIN 字以上かつ仮名が 0。漢字だけの日本語の表や並び（項目／状態／契約試験／合格）は中国語だけの字を持たず通る
 *  （ac864779 の査読: 「漢字があり仮名が無い」だけでは止めていた） */
export function chinese(msg: string): boolean {
  const body = [CODE_BLOCK, INLINE_CODE, URL, PATHLIKE, QUOTED].reduce((acc, re) => acc.replace(re, " "), msg);
  const marks = (body.match(CN_IN_RUN) ?? []).length;
  return marks >= CN_MARKS || (marks >= 1 && (body.match(HAN) ?? []).length >= CN_MIN && (body.match(KANA) ?? []).length === 0);
}
/** How many texts are Chinese / 中国語と読んだ文の数 */
const chineseCount = (texts: string[]): number => texts.filter(chinese).length;

export function english(msg: string): [boolean, number, number] {
  const [ja, latin] = measure(msg);
  const total = ja + latin;
  return [total >= MIN_CHARS && ja / total < JA_MIN, ja, latin];
}

/** Add a note for the model without stopping (PreToolUse and PostToolUse) / 止めずに、次の文の前に知らせを差し込む（PreToolUse と PostToolUse） */
function note(event: string, context: string): void {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: context } }) + "\n");
}

/** (b) Before a tool: its description (shown to the user) in English is noted, not stopped. Nothing is recorded when it is Japanese, short
 *  or absent (a row for every tool call would bury the decision log) /
 *  (b) 道具の前: 説明（利用者に見える）が英語なら知らせる。止めない。日本語・短い・無いときは判定の記録に書かない（道具ごとに 1 行では判定の記録が埋まる） */
function beforeTool(d: Payload): void {
  //   **A note after the tool was not enough** (2026-12-06, the user: "it keeps turning English"): the next text after a note came out
  //   in English again. So the next tool after an English or Chinese text between tools is stopped **once**; the mark is gone with the
  //   stop, so the same call goes through when it is made again. Not for a subagent's tool (the transcript is the parent's) /
  //   **道具の後の知らせだけでは足りなかった**（2026-12-06、利用者「ちょくちょく英語になる」）: 知らせの次の文がまた英語だった。そこで、
  //   合間の英語・中国語の文の次の道具を **1 回だけ**止める。印は止めたときに消えるので、同じ呼び出しをもう一度すれば通る。子の体の道具では見ない
  let held = false;
  try { held = falsy(d.agent_id) && existsSync(oweFile(d)); } catch { /* no session or transcript: no mark / 印も無い */ }
  if (held) {
    rmSync(oweFile(d), { force: true });
    record(d, "deny", "midturn_held", { tool: d.tool_name ?? null });
    deny(text("lang-guard.midturn_held"));
    return;
  }
  const ti = d.tool_input;
  const desc = ti && typeof ti === "object" && !Array.isArray(ti) ? (ti as Payload).description : undefined;
  if (typeof desc !== "string") return;
  const [ja, latin] = measure(desc);
  if (latin < DESC_MIN || ja / (ja + latin) >= JA_MIN) return;
  record(d, "note", "english_description", { tool: d.tool_name ?? null, ja, latin });
  note("PreToolUse", text("lang-guard.description", { desc: desc.slice(0, 80) }));
}

/** (a) After a tool: the texts written since the last look (this or the last Stop's position, whichever is later), together. The Stop's
 *  own position is not moved, so the end of the turn still reads the whole turn /
 *  (a) 道具の後: 前に見た位置（道具の後か前の Stop の、後のほう）より後に書いた文を、合わせて読む。Stop の位置は動かさないので、ターンの終わりは
 *  これまでどおりターン全体を読む */
function afterTool(d: Payload): void {
  //   A subagent's tool: the transcript is the parent's (same session_id and transcript_path, only agent_id differs; hearsay-guard's
  //   note of 08-21), so its texts are not the subagent's own and reading them would take the parent's place (#250 review, high)
  //   子の体の道具: 会話の記録は親のもの（session_id も transcript_path も同じで、agent_id だけが違う。hearsay-guard の 08-21 の註）。
  //   体自身の文ではなく、読むと親の位置を取ってしまう（#250 の査読の高）
  if (!falsy(d.agent_id)) return;
  const a = loadPos(d), b = loadPos(d, ".mid");
  const since = a === null ? b : b === null ? a : Math.max(a, b);
  const texts = turnTexts(d.transcript_path, since);
  const [ja, latin] = measure(texts.join("\n"));
  //   **The place moves only once the texts are long enough to judge**: short texts wait and are read with the next ones (#250 review)
  //   **見た位置は、判じられる長さになってから進める**: 短い文は待たせて、次の文と合わせて読む（#250 の査読）
  //   Chinese is read before MID_MIN (one Chinese sentence has fewer counted characters than one English sentence) /
  //   中国語は MID_MIN より前に見る（中国語の 1 文は、数える字が英語の 1 文より少ない）
  const cnMid = texts.some(chinese) || chinese(texts.join("\n"));
  if (cnMid && !texts.some((x) => ALLOW.test(x))) {
    savePos(d, ".mid" /* Chinese */);
    const n = Math.max(1, chineseCount(texts));
    record(d, "note", "chinese_midturn", { texts: texts.length, chinese: n });
    note("PostToolUse", text("lang-guard.chinese_midturn", { chinese: n }));
    owe(d);
    return;
  }
  if (ja + latin < MID_MIN) return;
  savePos(d, ".mid");
  if (ja / (ja + latin) >= JA_MIN) return;
  if (texts.some((t) => ALLOW.test(t))) return;
  record(d, "note", "english_midturn", { texts: texts.length, ja, latin });
  note("PostToolUse", text("lang-guard.midturn", { ja, latin }));
  owe(d);
}

/** The mark that the next tool is to be stopped once (beforeTool reads it). **A failure does not stop** /
 *  次の道具を 1 回止める印（beforeTool が読む）。**書けなくても止めない** */
const oweFile = (d: Payload): string => posFile(d, ".owe");
function owe(d: Payload): void {
  try {
    mkdirSync(join(stateDir(), "lang-guard"), { recursive: true });
    writeFileSync(oweFile(d), "{}", "utf-8");
  } catch { /* no mark, no stop / 印が無ければ止めない */ }
}

function main(d: Payload): void {
  const event = falsy(d.hook_event_name) ? "" : d.hook_event_name;
  if ((event === "PreToolUse" || event === "PostToolUse") && (process.env.MAYNAE_REPLY_LANG ?? "") === "ja") {
    if (event === "PreToolUse") beforeTool(d); else afterTool(d);
    return;
  }
  if (event !== "Stop" || !falsy(d.stop_hook_active)) return;
  //   The turn's end reads the whole turn, so the mark for the next tool is not carried into the next turn /
  //   ターンの終わりはターン全体を読むので、次の道具を止める印は次のターンへ持ち越さない
  try { rmSync(oweFile(d), { force: true }); } catch { /* no session or transcript: no mark / 会話の名前か記録が無ければ印も無い */ }
  if ((process.env.MAYNAE_REPLY_LANG ?? "") !== "ja") {
    record(d, "skip", "off");
    return;
  }
  const raw = d.last_assistant_message;
  const texts = turnTexts(d.transcript_path, loadPos(d));
  savePos(d);
  const msg = str(raw, "last_assistant_message");   // after the position is written, as Python / Python と同じく、位置を書いた後で
  if (strip(msg) && (!texts.length || strip(texts[texts.length - 1]) !== strip(msg))) texts.push(msg);
  if (!texts.some((t) => strip(t))) {
    record(d, "skip", "no_message");
    return;
  }
  const judged = texts.map(english);
  const long = judged.filter((j) => j[1] + j[2] >= MIN_CHARS);
  //   **short texts are counted together for the turn** / **短い文はターンでまとめて数える**
  const shortAll = english(texts.filter((_, i) => judged[i][1] + judged[i][2] < MIN_CHARS).join("\n"));
  if (shortAll[1] + shortAll[2] >= MIN_CHARS) long.push(shortAll);
  //   **Chinese** (2026-11-18): every text on its own, then the short texts together; **before "short" skips the turn** (a Chinese
  //   sentence seldom reaches MIN_CHARS: the one seen had 30 counted characters). A Japanese text next to it does not hide it
  //   **中国語**: 文を 1 本ずつ、続けて短い文をまとめた束で。**「短いので見ない」より前に見る**（中国語の 1 文は MIN_CHARS に
  //   めったに届かない。見つかった 1 文は数える字が 30）。隣に日本語の文があっても隠れない
  const shortJoined = texts.filter((_, i) => judged[i][1] + judged[i][2] < MIN_CHARS).join("\n");
  const cn = texts.filter(chinese).map((x) => headOf(x));
  if (!cn.length && chinese(shortJoined)) cn.push(headOf(shortJoined.split("\n").join(" / ")));
  if (!long.length && !cn.length) {
    record(d, "skip", "short", { texts: texts.length });
    return;
  }
  const bad = long.filter((j) => j[0]);
  //   the heads of the texts judged English, so a later reader can check the judging / 英語と判じた塊の頭（後で判定を確かめられるように）
  const heads = texts.filter((_, i) => judged[i][0] && judged[i][1] + judged[i][2] >= MIN_CHARS).map(headOf);
  if (shortAll[0] && shortAll[1] + shortAll[2] >= MIN_CHARS) heads.push(headOf(texts.filter((_, i) => judged[i][1] + judged[i][2] < MIN_CHARS).join(" / ")));
  const ja = bad.reduce((n, j) => n + j[1], 0);
  const latin = bad.reduce((n, j) => n + j[2], 0);
  if (!bad.length && !cn.length) {
    record(d, "pass", "japanese", { texts: texts.length, judged: long.length });
    return;
  }
  if (texts.some((t) => ALLOW.test(t))) {
    record(d, "pass", "allow_lang", { texts: texts.length, english: bad.length, chinese: cn.length });
    return;
  }
  const knob = process.env.MAYNAE_REPLY_LANG_OBSERVE;
  const mode = observeKnob(knob, today(), version());
  if (cn.length) {
    if (mode === "on" || mode === "undated") {
      record(d, "note", "chinese_observed", { texts: texts.length, chinese: cn.length, heads: cn, knob });
      //   the undated "1" is told as for English (review of ac864779) / 日付の無い「1」は英語と同じく知らせる（ac864779 の査読）
      if (mode === "undated") process.stdout.write(JSON.stringify({ systemMessage: text("lang-guard.undated_chinese", { chinese: cn.length }) }) + "\n");
      return;
    }
    record(d, "deny", "chinese", { texts: texts.length, chinese: cn.length, english: bad.length, heads: cn, ...(mode === "expired" ? { knob } : {}) });
    process.stdout.write(JSON.stringify({ decision: "block",
      reason: text("lang-guard.chinese", { chinese: cn.length })
        + (mode === "expired" ? text("lang-guard.expired", { knob: knob ?? "" }) : "") }) + "\n");
    return;
  }
  if (mode === "on" || mode === "undated") {
    record(d, "note", "english_observed", { texts: texts.length, judged: long.length, english: bad.length, heads, knob });
    if (mode === "undated") process.stdout.write(JSON.stringify({ systemMessage: text("lang-guard.undated", { english: bad.length }) }) + "\n");
    return;
  }
  record(d, "deny", "english", { texts: texts.length, judged: long.length, english: bad.length, heads, ...(mode === "expired" ? { knob } : {}) });
  process.stdout.write(JSON.stringify({ decision: "block",
    reason: text("lang-guard.english", { english: bad.length, judged: long.length, ja, latin })
      + (mode === "expired" ? text("lang-guard.expired", { knob: knob ?? "" }) : "") }) + "\n");
}

//   Exported on its own line for test_gate_lang.ts, which calls it in its own process. The contract test finds `function main(` at the
//   start of a line to break the gate on purpose, so the declaration stays as it is
//   test_gate_lang.ts が同じ process の中で呼ぶので、別の行で export する。契約試験は門をわざと落とすために行頭の `function main(` を探すので、宣言はそのまま
export { main };

if (isEntry(import.meta.url)) await run(HOOK, main);
