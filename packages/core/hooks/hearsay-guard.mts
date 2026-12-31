// hearsay-guard — **find a claim made on grounds that were not checked** (kept in the record; it stops the turn only with MAYNAE_HEARSAY_STOP=1). Five forms.
// hearsay-guard —— **確かめていない根拠での断定を見つける**（記録に残す。ターンを止めるのは MAYNAE_HEARSAY_STOP=1 のときだけ）。 5 つの形を見る。
//
//   形1  hearsay used without checking: quotes an outside claim, asserts it, ran nothing this turn, no hedge /
//        外部からの伝聞を、確かめずに使う（外部の主張を引き、断定し、そのターンで何も走らせず、断り書きが無い）
//   形2  a cut output read as the whole: cut the output this turn (`| head`, `-m`, Read limit=) and claims none / all, no hedge /
//        切られた出力を全体だと読む（そのターンで出力を切り、「無い」「全部」と言い、断り書きが無い）
//        Checking the claim against the record does not catch it: the record exists and agrees with the claim /
//        申告と記録の突き合わせでは捕まらない。記録は在り、申告と一致している
//   形3  searched and says "none" without saying where it searched / 探して「無い」と言うのに、どこを探したかを書いていない
//   形4  ran only some of the tests and says the tests passed / 一部の試験だけ走らせて、全体が通ったと書く
//   形5  a proxy used as the real thing: a pass asserted with emphasis and no denominator / 代理指標を本物として使う（合格を、強調して、分母なしで断定する）
//
//   Not bound: a wording not in the tables does not match; a search narrowed without `head` (`grep -r X one/folder`) is invisible to a machine.
//   縛れていないもの: 表に無い言い方は当たらない。`head` を使わずに範囲を狭めた場合（`grep -r X 特定ディレクトリ`）は機械では見えない。
//
//   **Python's regular expressions, kept in JS** (the gate was first written in Python):
//     `\w` and `\b` read Japanese as word characters in Python → `[\p{L}\p{N}_]` and look-arounds on it.
//     `.` takes everything but "\n" in Python (JS also leaves out "\r", U+2028, U+2029) → `[^\n]`.
//     `\d` takes every decimal digit in Python (full-width too) → `\p{Nd}`, and int() of such digits → pyDigits.
//     Positions and lengths are code points in Python (len, [:120], the 40 characters around a word) → cpLen / cpSlice.
//   **Python の正規表現を JS で保つ**（門は最初 Python で書かれた）:
//     `\w`・`\b` は Python では日本語も語の字と読む → `[\p{L}\p{N}_]` とその前後の見張り。
//     `.` は Python では "\n" 以外のすべて（JS は "\r"・U+2028・U+2029 も除く）→ `[^\n]`。
//     `\d` は Python では全角も含むすべての 10 進の数字 → `\p{Nd}`。その数字の int() → pyDigits。
//     位置と長さは Python では符号位置（len・[:120]・語の前後 40 字）→ cpLen・cpSlice。
//
//   **No markdown emphasis inside a regex**: `**とは限ら` crashes the gate with "nothing to repeat".
//   **正規表現にマークダウンの強調を入れない**: `**とは限ら` は "nothing to repeat" で門を落とす。
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { emit, falsy, isEntry, lang, pyDumps, PY_WS, recorder, run, safeKey, state, text, type Payload } from "./lib/gate.mts";
import { productWords, reLiteral, repoWords, WordsUnreadable } from "./lib/repo-words.mts";

const HOOK = "hearsay-guard";
const W = "\\p{L}\\p{N}_";              // Python's \w on str, inside a class / Python の str の \w（文字の組の中）
const NB = `(?<![${W}])`;               // Python's \b before a word character / 語の字の前の \b
const NA = `(?![${W}])`;                // Python's \b after a word character / 語の字の後の \b
const S = `[${PY_WS}]`;                 // Python's \s / Python の \s
const NS = `[^${PY_WS}]`;               // Python's \S / Python の \S

// ---- code points (Python's str) / 符号位置（Python の str）----
const cps = (s: string): string[] => Array.from(s);
export const cpLen = (s: string): number => cps(s).length;
const cpSlice = (s: string, a: number, b?: number): string => cps(s).slice(Math.max(0, a), b).join("");
const cpIndex = (s: string, unit: number): number => cpLen(s.slice(0, unit));
const isAscii = (s: string): boolean => /^[\x00-\x7f]*$/u.test(s);
const pyStrip = (s: string): string => s.replace(new RegExp(`^${S}+|${S}+$`, "gu"), "");
const ND = /^\p{Nd}$/u;
/** int() of decimal digits of any script, as Python's int() reads "１２" (a run of Nd starts at a zero) /
 *  どの字の 10 進の数字でも読む int()（Python の int() は「１２」を読む。Nd の連なりはゼロから始まる） */
export function pyDigits(s: string): number {
  let n = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    let z = cp;
    while (z > 0 && ND.test(String.fromCodePoint(z - 1))) z--;
    n = n * 10 + ((cp - z) % 10);
  }
  return n;
}
const glob = (rx: RegExp): RegExp => new RegExp(rx.source, rx.flags.includes("g") ? rx.flags : rx.flags + "g");
const whole = (rx: RegExp): RegExp => new RegExp(`^(?:${rx.source})$`, rx.flags.replace("g", ""));
const sub = (rx: RegExp, by: string, s: string): string => s.replace(glob(rx), () => by);

//   The message shown when the table cannot be read: a short one, and say the table was not read (not passed silently) /
//   表が読めないときの文。短い文で止め、表が読めなかったと書く（黙って通さない）
const GATE_MSG_FALLBACK: Record<string, string> = {
  truncated_claim: "**表示を途中で切る道具を使ったあとで、「全部」「無い」と書いています。**",
  scope_unstated: "**「無い」「全部」と書いていますが、どこを探したかが書かれていません。**",
};
const GATE_MSG_FALLBACK_EN: Record<string, string> = {
  truncated_claim: "**You wrote \"all\" or \"none\" after using a tool that cut the output.**",
  scope_unstated: "**You wrote \"none\" or \"all\" but did not say where you searched.**",
};
const TABLE = join(dirname(fileURLToPath(import.meta.url)), "..", "data", "gate_messages.json");

/** Which rewrite to ask for after a stop: only the interactive screen (`CLAUDE_CODE_ENTRYPOINT=cli`) keeps the stopped answer in view, so it
 *  asks for the one line; `-p`, subagents and an unknown entrypoint return only the last message, so they ask for the whole answer /
 *  止めた後に頼む書き直し。対話の画面（`cli`）だけは止められた答えが画面に残るので 1 行だけ。`-p`・サブエージェント・分からない入口はまるごと */
export function rewriteMode(event: string, env: Record<string, string | undefined> = process.env): "line" | "whole" {
  if (event !== "Stop") return "whole";
  if (env.CLAUDE_CODE_ENTRYPOINT === "cli") return "line";
  return "whole";
}

function need(o: unknown, k: string): unknown {
  if (o === null || typeof o !== "object" || Array.isArray(o) || !(k in (o as object))) throw new TypeError(`no ${k}`);
  return (o as Record<string, unknown>)[k];
}
function str(v: unknown): string {
  if (typeof v !== "string") throw new TypeError("not a string");
  return v;
}

/** The stop message from the table; `extra` goes after the title (the tool that was used) /
 *  表から止める文を組み立てる。`extra` は題の後ろに入れる 1 行（使った道具など） */
export function gateMsg(key: string, event: string, extra = ""): string {
  const tail = extra ? "\n\n" + extra : "";
  const en = lang() === "en";
  try {
    const tab = JSON.parse(readFileSync(TABLE, "utf8"));
    let m = need(tab, key), rw = need(tab, "stop_rewrite");
    if (en) { m = need(m, "en"); rw = need(rw, "en"); }   // English: the `en` pair of the entry / 英語は項目の `en` を使う
    let ask = str(need(m, "ask"));
    if (key === "truncated_claim" || key === "scope_unstated") ask += " " + str(need(rw, rewriteMode(event)));
    const f = (k: string) => String(need(m, k));
    if (en) return `**${f("title")}**${tail}\n\n${f("body")}\n\n${ask}\nExample: "${f("example")}"`;
    return `**${f("title")}**${tail}\n\n${f("body")}\n\n${ask}\n例：「${f("example")}」`;
  } catch {
    //   Say that the table broke, so this run is not taken for a normal one / 表が壊れた回だと分かるように書く
    if (en) return (GATE_MSG_FALLBACK_EN[key] ?? "**Stopped an unverified claim.**") + tail
      + "\n\n(Could not read the message table data/gate_messages.json)";
    return (GATE_MSG_FALLBACK[key] ?? "**確かめていない断定を止めた。**") + tail
      + "\n\n（止める文の表 data/gate_messages.json が読めませんでした）";
  }
}

//   The turn notebook's folder in the state store (lib/gate.mts state(): files by default) / ターンの帳面の置き場（既定は file）
const FOLDER = "hearsay";
const RUNNERS = ["Bash", "BashOutput"];
//   Reading tools cut too: `Read(limit=)` and `Grep(head_limit=)` / 読む道具でも切れる: `Read(limit=)`・`Grep(head_limit=)`
const READERS = ["Read", "Grep", "Glob"];
const CUT_ARGS = ["limit", "head_limit", "offset"];   // the argument that shows a cut, named per tool / 切ったことが分かる引数（道具ごとに名前が違う）
//   Outside lookups are kept under "w" (counted only): the rules read "c", so this changes nothing /
//   外部を引いた記録は "w" に残す（数えるだけ）。規則は "c" しか見ないので、振る舞いは変わらない
const FETCHERS = ["WebSearch", "WebFetch"];

// 形1: quoting an outside claim / 外部の主張を引いている印（「から」と「の」が連なる形も受ける。「〜からの指摘」）
//   MAYNAE_HEARSAY_SOURCES: more names of outside sources, comma-separated (e.g. the name of another session). Read once when the gate
//   loads; each name is matched as plain text, not as a pattern /
//   MAYNAE_HEARSAY_SOURCES: 外部の出どころの名前を足す（カンマ区切り。別の会話の名前など）。門を読み込むときに 1 回だけ読み、名前は型でなく文字のまま当てる
const reEscape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
const SOURCES = [...(process.env.MAYNAE_HEARSAY_SOURCES ?? "").split(",").map((s) => s.trim()).filter(Boolean).map(reEscape), "外部", "別セッション"].join("|");
const HEARSAY = new RegExp(`(${SOURCES}|向こう|そちら)${S}*(から|の)+${S}*(指摘|助言|報告|返信|メッセ|伝言|話|案|提案)|`
  + `(${SOURCES})(が|は)(言|書|指摘|報告)|(届いた|受け取った)(指摘|助言|報告|返信)|によると|とのこと`, "u");
const ASSERT = /(だった|である|でした|します|なります|効く|正しい|確定)/u;   // asserting / 断定している印

// 形2: tools that cut the output (Read limit= / Grep head_limit= too) / 出力を切る道具
export const TRUNCATING = /\|\s*head(?![\p{L}\p{N}_])|\|\s*tail(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])head\s+-\p{Nd}|(?<![\p{L}\p{N}_])grep(?![\p{L}\p{N}_])[^|\n]*\s-m\s|--max-count|\|\s*sed\s+-n\s+['"]?\p{Nd}+,\p{Nd}+p|(?<![\p{L}\p{N}_])limit\s+\p{Nd}+|(?<![\p{L}\p{N}_])(?:Read|Grep|Glob)\s+[\p{L}\p{N}_]*(?:limit|offset)=/u;

// 形3: a search itself (even uncut, the range may be narrow) / 探索そのもの（切っていなくても、範囲は狭いかもしれない）
const SEARCHED = new RegExp(`${NB}(grep|rg|find|ls|glob)${NA}`, "iu");

// ---- A cut on a command that acts (push, commit, opening or merging a PR, checkout …) is not a cut ----
//   The commonest false stop was `git push … | tail -1` followed by an "all" counted by another command.
//   Split the command at ; && || and newlines; a segment with a cutting tool whose head acts is not read as a cut. Everything else still is.
//   stash, tag and worktree also list, so only their writing uses are left out.
// ---- 実際に何かをする命令（push・commit・PR を開く・合流・checkout など）の出力を切っても「切った」と読まない ----
//   よくある誤報は、push の出力を `tail -1` で拾い、別の命令で数えた「全部」で止まる形。
//   命令を ; && || 改行で割り、切る道具のある区切りの頭が実際に何かをする命令なら、切ったと読まない。それ以外は今までどおり。
//   stash・tag・worktree は一覧を出す使い方があるので、書く使い方だけを外す
const ACTION_CMD = new RegExp(
  `^${S}*(?:cd${S}+${NS}+${S}*&&${S}*)?(?:[A-Z_][A-Z0-9_]*=${NS}*${S}+)*(?:`
  + `git${S}+(?:-C${S}+${NS}+${S}+)?(?:push|commit|checkout|switch|rebase|fetch|merge|pull|add|reset|cherry-pick|restore|clone)${NA}|`
  + `git${S}+(?:-C${S}+${NS}+${S}+)?(?:stash${NA}(?!${S}+(?:list|show)${NA})|tag${S}+(?:-[adsf]${NA}|[^-${PY_WS}|;&])|worktree${S}+(?:add|remove|prune|move)${NA})|`
  + `gh${S}+(?:pr${S}+(?:create|merge|ready|edit|close|comment|checkout)|release${S}+create|repo${S}+create)${NA}|`
  + `(?:npm|pnpm|pip3?|brew)${S}+install${NA}|(?:mkdir|cp|mv|rm|touch|ln|chmod)${NA})`, "u");
const CUT_LIMIT = new RegExp(`${NB}(?:head|tail)${S}+-n?${S}*(\\p{Nd}+)|${S}-m${S}*(\\p{Nd}+)|--max-count[= ](\\p{Nd}+)`, "u");

const PICK_ONE = new RegExp(`[A-Za-z_][A-Za-z0-9_]*=\\$\\([^()]*\\|${S}*(?:head|tail)${S}+-n?${S}*1${S}*\\)`, "gu");
//   r: the reading tool that made the row (Read limit= …). Only 形2 reads such a row; 形1 counts commands only (2026-12-08) /
//   r: その行を作った読む道具（Read limit= など）。その行を読むのは形2 だけ。形1 は命令だけを数える（2026-12-08）
type Run = { c?: unknown; w?: unknown; n?: unknown; r?: unknown };
const cOf = (x: Run): string => {
  if (falsy(x.c)) return "";
  if (typeof x.c !== "string") throw new TypeError("a run's command is not a string");
  return x.c;
};

/** Whether this one command cut the output of a command that does not act. Fewer output lines than the limit means it did not cut /
 *  この 1 回の命令が、実際に何かをする命令でない出力を切ったか。出力の行数が切る上限より少なければ、切れていない */
export function cutsSearch(x: Run): boolean {
  //   Picking one item into a variable (`f=$(ls -t … | head -1)`) is not a cut of what was shown /
  //   1 つを選んで変数に入れる形は、見せた出力を切ったのではない
  const c = cOf(x).replace(PICK_ONE, "");
  if (!TRUNCATING.test(c)) return false;
  const segs = c.split(/;|&&|\|\||\n/u).filter((g) => TRUNCATING.test(g));
  const hits = segs.filter((g) => !ACTION_CMD.test(g));
  if (hits.length === 0) return false;
  //   Python's isinstance(n, int): True and False are ints too / Python の isinstance(n, int)。True・False も int
  const n = typeof x.n === "boolean" ? Number(x.n) : x.n;
  if (typeof n === "number" && Number.isInteger(n) && hits.length === 1) {
    const lim = CUT_LIMIT.exec(hits[0]);
    if (lim && n < pyDigits(lim.slice(1).find((v) => v)!)) return false;
  }
  return true;
}

//   A sentence that ends saying it is someone's word is not one's own assertion; "〜によると、正しいです" still stops /
//   文末で人の話だと示していれば、自分の言い切りではない。「〜によると、正しいです」は今までどおり止める
const REPORTED_END = new RegExp(`(?:とのこと(?:です|でした)?|と(?:言|書|話)(?:って|いて)(?:います|いました)|と報告(?:して|がありまし)(?:います|た)?)${S}*$`, "u");

/** Whether every sentence with a hearsay or assertion mark ends saying it is someone's word / 伝聞か言い切りの印を持つ文が、どれも文末で人の話だと示しているか */
export function attributed(msg: string): boolean {
  const sents = msg.split(/[。\n]/u).map(pyStrip).filter((t) => HEARSAY.test(t) || ASSERT.test(t));
  return sents.length > 0 && sents.every((t) => REPORTED_END.test(t));
}

// ---- 形5: a pass asserted with emphasis and no denominator ("検査器 全スキル PASS" while the checker said rc=3) ----
// ---- 形5 —— 合格を、強調して、分母なしで断定する（検査器が rc=3 なのに「検査器 全スキル PASS」と書く形）----
const PROXY_CLAIM = /\*\*(全|すべて|全部)[^*]{0,10}(PASS|緑|通過|合格|成功)/u;
export const PROXY_DENOM = /\p{Nd}+\s*(件|本|行|個|箇所|ファイル|升|種|通り)|\p{Nd}+\s*\/\s*\p{Nd}+/u;
//   A correction or a quotation is not stopped (one's own mistake must stay fixable); inside 「」 is a quotation /
//   訂正と引用は弾かない（自分の誤りを書き直せなくなる）。鉤括弧の中は引用とみなす
const PROXY_QUOTE = /私が書いた|ではありません|誤り|訂正|と書いた/u;
const PROXY_CITED = /[「『][^」』]*\*\*(全|すべて|全部)[^*]{0,10}(PASS|緑|通過|合格|成功)/u;

// 形4: the test files run, read from the command / 走らせた試験ファイルを、コマンド文字列から拾う
//   .ts / .mts too: tests written in TypeScript count as well / .ts・.mts も拾う（TypeScript の試験も数える）
const TEST_FILE = new RegExp(`[${W}./-]*${NB}test_[${W}.-]+\\.(?:py|js|ts|mts)${NA}`, "gu");
//   形4's way out is not SCOPE (a test file name alone would excuse it): the number, or that it is a part / 形4 の逃げ道は SCOPE ではない。本数か、一部である旨
export const TEST_SCOPE = /\p{Nd}[\p{Nd},]*\s*(件|本)[\s、・／/,，]{0,3}(失敗\s*0|すべて|とも|全部)|\p{Nd}+\s*本(すべて|中|だけ|のみ)|この\s*\p{Nd}+\s*本|(一部|1本|一本|2本|二本)(だけ|のみ)|だけ走らせ|のみ走らせ|全\s*\p{Nd}+\s*本/u;
const TEST_CLAIM = new RegExp(`(試験|テスト|契約試験)[^\\n]{0,20}(通っ|通る|緑|パス|合格)|`
  + `失敗${S}*0|失敗した本数${S}*[:：]?${S}*0|すべて通過|全部通っ|all pass`, "iu");

//   A claim is a finished pass: "緑なら" / "緑になるか" / "通るまで" speak of what is to come /
//   言い切りは済んだ合格だけ: 「緑なら」「緑になるか」「通るまで」はこれからの話
const TO_COME = /^(?:なら|になる|になれ|か[をどは]|かを|のを待|を待)/u;
export function testClaim(msg: string): boolean {
  //   Sentence by sentence: one greedy hit must not reach a later "緑なら" and hide an earlier pass /
  //   文ごとに見る: 1 つの欲張りな当たりが後ろの「緑なら」まで伸び、前の合格を隠さない
  for (const one of msg.split(/(?<=[。．！？!?])|\n/u))
    for (const m of one.matchAll(new RegExp(TEST_CLAIM.source, "giu"))) {
      const rest = one.slice(m.index + m[0].length);
      //   "緑になるまで直しました" ends in the past: a pass already claimed / 文が「〜ました」で終われば、済んだ合格の言い切り
      if (!TO_COME.test(rest.slice(0, 6)) || /(?:ました|した)[。．\s]*$/u.test(rest)) return true;
    }
  return false;
}

/** The test files under the repository that holds `start` (`.git` may be a file in a worktree: checking for a folder only would lose the
 *  repository there and drop this rule). No repository: none (形4 then passes; stopping there would stop all work outside a repository) /
 *  `start` を含む repository の下の試験ファイル（worktree では `.git` が file。folder だけを見ると repository を見失い、この拘束が黙って消える）。
 *  見つからなければ空（形4 は通す側に倒れる。止める側に倒すと、repository の外の作業で毎回止まる） */
export function repoTests(start: string): Set<string> {
  let root = resolve(start || ".");
  let found = false;
  for (let i = 0; i < 12; i++) {
    if (existsSync(join(root, ".git"))) { found = true; break; }
    const up = dirname(root);
    if (up === root) return new Set();
    root = up;
  }
  if (!found) return new Set();
  const out = new Set<string>();
  const skip = new Set([".git", "node_modules", "__pycache__", ".venv"]);
  //   os.walk without following links: a link to a folder is not walked, a link to anything else (or a broken one) is a file /
  //   リンクをたどらない os.walk: folder へのリンクはたどらず、ほか（壊れたリンクも）は file
  const walk = (dir: string): void => {
    let ents;
    try { ents = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      let isDir = e.isDirectory();
      if (e.isSymbolicLink()) {
        try { if (statSync(join(dir, e.name)).isDirectory()) continue; } catch { /* broken: a file / 壊れたリンクは file */ }
        isDir = false;
      }
      if (isDir) { if (!skip.has(e.name)) walk(join(dir, e.name)); continue; }
      if (e.name.startsWith("test_") && /\.(?:py|js|ts|mts)$/u.test(e.name)) out.add(e.name);
    }
  };
  walk(root);
  return out;
}

// 形3: where it searched. Plain words count too: the gate's own example sentences must pass /
// 形3: どこを探したかが書かれている印。ふつうの言い方も読む（門の文が勧める例文は通る）
export const SCOPE = /\/[\p{L}\p{N}_.\/*-]{3,}|~\/|配下|ディレクトリ|探した範囲|この範囲|見た範囲|探した場所|[A-Za-z0-9_.-]+\/[A-Za-z0-9_.*-]+|[A-Za-z0-9_.-]+\/(?=\s|$)/u;
//   "見ていない" counts only in the same sentence as a place word: a stock closing line "…在否も見ていません。" alone must not let a claim
//   through / 「見ていない」は場所の言葉と同じ文に在るときだけ範囲と読む（決まり文句だけで門を通らないように）
const NOT_LOOKED = new RegExp(`見ていな|見ていませ|`
  + `(?i:${NB}(?:did not look|didn't look|have not looked|haven't looked|did not check|didn't check|not checked|not looked)${NA})`, "u");
const PLACE = new RegExp(`ファイル|file|ディレクトリ|フォルダ|置き場|文書|箇所|場所|後ろ|以降|より先|\\p{Nd}+${S}*(行|件|本)|`
  + `(?i:${NB}(?:files?|director(?:y|ies)|folders?|documents?|lines?|beyond|places?)${NA})`, "u");

//   A "/" is a path's only by what touches it: an extension, `~/`, `/tmp`, `docs/ `, or two sides that are
//   not short labels. Short labels: 1-4 capitals (A・N・CI・OK), versions and numbers (v1・1.8・2026), one character. A path starting with a
//   variable (`$HOME/handoff`) is a path. Cost: "read/write" is still a path; a one-letter file name (`src/a`) is not.
//   「/」が道のものかは、隣り合う字で決める: 拡張子・`~/`・`/tmp`・`docs/ `・どちらも短い札でない両側。
//   短い札: 大文字だけの 1〜4 字（A・N・CI・OK）・版や数（v1・1.8・2026）・1 字。変数で始まる道（`$HOME/handoff`）は道。
//   代償: 「read/write」はまだ道と読む ／ 1 字の名前の file（`src/a`）は道と読まない
const LABEL = /[A-Z]{1,4}|v?\p{Nd}+(\.\p{Nd}+)*|[^\n]/u;
const EXT = new RegExp(`\\.[A-Za-z][A-Za-z0-9]{0,4}${NA}`, "u");
const ASCII_RUN = "[A-Za-z0-9_.~*-]*";

/** Whether any "/" in the SCOPE match is a path's / SCOPE の当たりに含まれる「/」のどれかが、道の「/」か */
export function slashPath(msg: string, x: RegExpExecArray): boolean {
  if (EXT.test(x[0])) return true;
  for (let i = 0; i < x[0].length; i++) {
    if (x[0][i] !== "/") continue;
    const pos = x.index + i;
    //   Python's $ also matches before a final "\n": "CI\n/abc" reads CI as the left /
    //   Python の $ は末尾の "\n" の前にも当たる（「CI\n/abc」は左を CI と読む）
    const left = new RegExp(ASCII_RUN + "(?=\\n?$)", "u").exec(msg.slice(0, pos))![0];
    const right = new RegExp("^" + ASCII_RUN, "u").exec(msg.slice(pos + 1))![0];
    if (left === "~") return true;
    if (left && msg.slice(0, pos - left.length).endsWith("$")) return true;   // a path from a variable / 変数で始まる道
    if (!left) {
      if (/^\p{L}/u.test(right)) return true;
      continue;
    }
    if (!right) {
      const nxt = msg.codePointAt(pos + 1);
      if (!(nxt !== undefined && nxt >= 0x3000) && !whole(LABEL).test(left)) return true;
      continue;
    }
    if (!(whole(LABEL).test(left) || whole(LABEL).test(right))) return true;
  }
  return false;
}

//   English words count only when the answer is in English: in Japanese answers, English words (`None`, `truncated`, …) would be read as
//   claims or hedges by mistake. `possibly` was on the Japanese side before the English words came, so it still counts.
//   英語の語は、返事が英語のときだけ当てる。日本語の返事で英語の語（`None`・`truncated` など）だけで当たると、言い切りや断り書きを誤って数える。
//   `possibly` は英語の語を足す前から日本語の側に在ったので今までどおり数える
const JA_CHARS = /[぀-ヿ㐀-鿿]/gu;
const LATIN = /[A-Za-z]/gu;
const OLD_ASCII = new Set(["possibly"]);

/** Whether the answer is in English: Japanese characters are under a fifth of the Latin letters / 返事が英語か。日本語の文字が英字の 2 割に満たない */
export function english(t: string): boolean {
  return (t.match(JA_CHARS)?.length ?? 0) * 5 < (t.match(LATIN)?.length ?? 0);
}

let MSG = "";   // the whole answer: the language is decided by it, also after splitting into sentences / 返事全体。文に割った後も返事全体の言語で判じる

/** The first match; in a Japanese answer, a match of ASCII only (the English words) does not count /
 *  式の当たり。返事が日本語なら、英字だけの当たり（英語の語）は数えない */
export function hit(rx: RegExp, t: string): RegExpExecArray | null {
  const en = english(MSG);
  for (const m of t.matchAll(glob(rx))) {
    const w = m[0];
    if (en || !isAscii(w) || OLD_ASCII.has(w.toLowerCase())) return m as RegExpExecArray;
  }
  return null;
}

/** The range read from paths and plain words / 道とふつうの言い方から読む範囲 */
function scopedBase(msg: string): boolean {
  for (const x of msg.matchAll(glob(SCOPE))) if (!x[0].includes("/") || slashPath(msg, x as RegExpExecArray)) return true;
  //   English sentences end at ". " / 英語の文は「. 」で区切る
  return msg.split(SENTENCE).some((x) => (hit(NOT_LOOKED, x) && PLACE.test(x)) || (hit(MIKOMI, x) && unfinished(x)));
}

const SENTENCE = new RegExp(`[。\\n！？!?]|\\.${S}+`, "u");

/** Whether a range is written: a path or plain words, or a section such as 確かめた範囲 / 範囲が書かれているか（道・ふつうの言い方・「確かめた範囲」などの節） */
export function scoped(msg: string): boolean {
  return scopedBase(msg) || SCOPE_X.test(msg);
}

/** Whether it says it is not finished. "N 件中 M 件まで／だけ" counts only when M < N / 終わっていないことが書かれているか */
function unfinished(x: string): boolean {
  if (hit(UNFINISHED, x)) return true;
  for (const m of x.matchAll(glob(PART_OF))) if (pyDigits(m[2]) < pyDigits(m[1])) return true;
  return false;
}

//   "見込み" counts as a range only with "not finished" in the same sentence; "見込み違い" is not an estimate /
//   「見込み」は、終わっていないことと同じ文に在るときだけ範囲と読む。「見込み違い」は見込みの数でない
const MIKOMI = /見込み(?!違い|ちがい|外れ|が外れ|を外)/u;
const UNFINISHED = /途中|まだ(終わ|済ん|見て|数え|調べ|探し)|残り[^。\n]{0,20}(まだ|未|見てい|調べてい|数えてい|探してい)|未調査/u;
const PART_OF = new RegExp(`([0-9０-９]+)${S}*(?:件|本|個|行|か所)?${S}*中${S}*([0-9０-９]+)${S}*(?:件|本|個|行|か所)?${S}*(?:まで|だけ)`, "u");

//   A claim of none or all. Polite forms too: "存在しません" was missed at first. No lone all / no in English (they stop too easily) /
//   網羅の主張。丁寧語も落とさない（最初「存在しません」を取り逃がした）。英語の単独の all・no は入れない（誤って止めやすい）
export const EXHAUSTIVE = /(無い|ない|ありませ|0件|ゼロ|存在し(ない|ませ)|見つから(な|ませ)|残って(い)?(ない|ませ)|すべて|全部|全件|網羅|それで全部|これで全部|(?i:(?<![\p{L}\p{N}_])(?:none|nothing|zero|not found|could not find|couldn't find|does not exist|doesn't exist|do not exist|don't exist|there (?:is|are) no|no (?:matches|results|hits|occurrences|other|remaining|references)|every (?:file|place|occurrence|one)|all of (?:them|the)|exhaustive(?:ly)?)(?![\p{L}\p{N}_])))/u;

// a hedge. The polite forms too ("確かめていません"; "ませんでした" is covered by "ません") /
// 断り書き。丁寧の形も読む（「確かめていません」。「ませんでした」は「ません」で当たる）
export const HEDGE = /未検証|確かめてい(ない|ません)|確認してい(ない|ません)|伝聞|かもしれ|possibly|言い切れ(ない|ません)|とは限(ら|りませ)|切られて|打ち切られ|範囲を(狭|絞)|一部しか|全部では(な|ありませ)|(?i:(?<![\p{L}\p{N}_])(?:unverified|not verified|have not verified|haven't verified|did not verify|might|cannot say|can't say|not necessarily|truncated|cut off|partially|not exhaustive)(?![\p{L}\p{N}_]))/u;

// ---- 形2・形3: how the claim and the range are read ----
//   A "確かめた範囲" section (or a "範囲:" line that does not just say "all") is a range. A lone "ない" / "ありませ" is not a claim; only
//   forms that report a search stay. A denominator ("58 段すべて", "12 本中 12 本", "全 9 件", "落ちた段 0", "12 件・失敗 0") is removed word
//   by word, the rest is still read.
// ---- 形2・形3 の網羅と範囲の読み ----
//   「確かめた範囲」などの節（「範囲:」の行も。ただし「全部」とだけ言う行は除く）は範囲。ただの「ない」「ありませ」は網羅の主張と読まず、
//   探した結果を言う形だけ残す。分母の言い方（「58 段すべて」「12 本中 12 本」「全 9 件」「落ちた段 0」「12 件・失敗 0」）は語の単位で消し、
//   残りは今までどおり見る
const SCOPE_X = /確かめた範囲|読んだ範囲|調べた範囲|数えた範囲|見ていない範囲|(?:^|\n)[ \t>*・-]*\**範囲\**[ \t]*[:：](?![ \t]*(?:全部|全件|すべて|全体)[ \t。]*(?:\n|$))|[^\s、。「」]{1,12}全体を(?:数え|探し|調べ)/u;
const UNIT = "(?:段|件|本|個|回|行|か所|箇所|種|通り|的|枚|題|file|ファイル)";
//   Only 1 or more: "0 件中 0 件" and "全 0 件" say nothing was found, not a denominator /
//   分母の数は 1 以上だけ: 「0 件中 0 件」「全 0 件」は探した結果が無いという網羅の言い切りで、分母ではない
const NZ = "(?<![0-9,])[1-9][0-9]*(?:,[0-9]{3})*";
//   `{"count_nouns": [...]}` in a words file adds nouns to the two forms below (2026-12-06; lib/repo-words.mts): the product's file to both,
//   a tree's gate-words.json only to the "there is none" form. main() rebuilds both on each Stop /
//   語の file の `{"count_nouns": [...]}` が下の 2 つの形に名詞を足す（2026-12-06。lib/repo-words.mts）。製品の file は両方に、木の gate-words.json は
//   「無い」の形にだけ。main() が Stop ごとに 2 つを作り直す
//   Two lists since 2026-12-06: a noun in the stated whole lets a claim through (the product's words only); a noun in the "there is none"
//   form stops one (the tree's words too) / 2026-12-06 から 2 つ: 分母の名詞は主張を通す（製品の語だけ）、「無い」の形の名詞は止める（木の語も）
let NOUNS = "";
let DENOM_NOUNS = "";
const denomWhole = (): RegExp => new RegExp(`${NZ}${S}*${UNIT}${S}*(?:の(?:的|試験|検査|段|行|file|ファイル${DENOM_NOUNS}))?(?:が|は|も)?${S}*(?:すべて|全部|全件|とも)|全${S}*${NZ}${S}*${UNIT}`
  + `|(${NZ})${S}*${UNIT}?${S}*中${S}*\\1${S}*${UNIT}`
  + `|${NZ}${S}*${UNIT}${S}*(?:で|、|・|／|/|，|,)?${S}*(?:失敗|落ちた|赤)${S}*(?:は|が)?${S}*[0０](?![0-9])`, "u");
let DENOM_WHOLE = denomWhole();
//   "N 件・失敗 0" in DENOM_WHOLE is read after a cut too: the runner's summary line is what tail shows /
//   DENOM_WHOLE の「N 件・失敗 0」は切った後でも読む。tail で見えるのは走らせ役のまとめの行だから
//   DENOM_ZERO only where nothing was cut (形3): "落ちた検査は 0 件" after `tail -3` is the very mistake 形2 began with /
//   DENOM_ZERO は形3（切っていない）でだけ読む。`tail -3` の後の「落ちた検査は 0 件」は、形2 の始まりの誤りそのもの
const DENOM_ZERO = new RegExp(`(?:落ちた|失敗した|失敗|赤の|赤|重なり|食い違い|生き残り)${S}*(?:段|件|本|的|検査|試験)?${S}*(?:は|が|も)?${S}*[:：]?${S}*`
  + `(?<![0-9.])[0０]${S}*(?:段|件|本|個|回)?(?![0-9.])`, "u");
//   The words kept; "0件" is replaced by EX_FORM's zero (it also matches "10件") / 残す網羅の語（「0件」は「10件」にも当たるので替える）
const EX_KEEP = /無い|ゼロ|存在し(ない|ませ)|見つから(な|ませ)|残って(い)?(ない|ませ)|すべて|全部|全件|網羅|それで全部|これで全部/u;
//   Forms that report a search keep even a lone "ない" (after a noun, after a search verb, a 0 件 with no digit before it).
//   Spaces between a noun and a particle are taken (some writers put spaces around digits and Latin)
//   探した結果を言う形は、ただの「ない」でも残す（名詞の後・探す動詞の後・手前に数字の無い 0 件）。名詞と助詞の間の空白も受ける
const exForm = (NOUNS: string): RegExp => new RegExp(
  `(該当|残り|漏れ|差分|エラー|失敗|参照|呼び出し元|呼ぶ所|使う所|当たり|候補|例|跡|形跡|痕跡|記録|行|件|本|段|題|問|`
  + `箇所|場所|所|もの|file|ファイル|過程|変更|食い違い|印|便|的|違い|ずれ|他|形${NOUNS})${S}*(には|は|が|も)`
  + `(${S}*(まだ|他に|ほかに|特に|一つも|1${S}*つも|どこにも|何も))*${S}*(ない|なかった|ありませ|無い|無かった)|`
  + `(当たら|ヒットし|出てこ|含まれてい|含まれ|使われてい|呼ばれてい|参照されてい|載ってい|残ってい|見当たら|起き|`
  + `見つから|存在し)(ない|なかった|ませ|ず)|見つかりませ|`
  + `(?<![\\p{Nd}.０-９])[0０]${S}*(件|本|回|個|行)`, "u");
let EX_FORM = exForm("");
//   The form with only the built-in and the product's nouns, read as well (2026-12-06 review, safety: a long noun in a tree's file made one
//   skipped match swallow a real claim inside it, as matchAll does not overlap) / 組み込みと製品の名詞だけの形も当てる（2026-12-06 の査読、
//   止め漏れ: 木の file の長い名詞で、読み飛ばした 1 つの当たりが中の本物の言い切りを飲み込んだ。matchAll は当たりを重ねない）
let EX_FORM_BASE = EX_FORM;
/** Rebuild the noun lists: `extra` for the "there is none" form, `denom` (the product's words only; default the same) for the stated whole /
 *  名詞の一覧を作り直す: `extra` は「無い」の形に、`denom`（製品の語だけ。既定は同じ）は分母に */
export function setNouns(extra: string[], denom: string[] = extra): void {
  NOUNS = extra.map((w) => "|" + reLiteral(w)).join("");
  DENOM_NOUNS = denom.map((w) => "|" + reLiteral(w)).join("");
  DENOM_WHOLE = denomWhole();
  EX_FORM = exForm(NOUNS);
  EX_FORM_BASE = exForm(DENOM_NOUNS);
}
//   The shadow rule's name: the shadow keeps what the rules up to 0.24 would have done /
//   影の規則の名前。影は「0.24 までの規則ならどうしたか」を残す
const SHADOW_RULE = "old-0.24";
/** The claim: English words as they are; in Japanese, EX_KEEP's words or a form that reports a search (EX_FORM) /
 *  網羅の主張。英語の語は今のまま。日本語は EX_KEEP の語か、探した結果を言う形（EX_FORM）だけ */
function exhaustiveX(t: string): RegExpExecArray | null {
  for (const m of t.matchAll(glob(EXHAUSTIVE))) {
    const w = m[0];
    if (isAscii(w)) {
      if (english(MSG) || OLD_ASCII.has(w.toLowerCase())) return m as RegExpExecArray;
    } else if (whole(EX_KEEP).test(w)) {
      return m as RegExpExecArray;
    }
  }
  //   A question ("起きないか") is not a claim / 問い（「起きないか」）は言い切りではない
  for (const re of [EX_FORM_BASE, EX_FORM]) {
    for (const m of t.matchAll(new RegExp(re.source, "gu"))) if (!/^か(?![らわつ])/u.test(t.slice(m.index + m[0].length, m.index + m[0].length + 2))) return m as RegExpExecArray;
  }
  return null;
}

/** The claim: only the words of a denominator are removed, and the rest is read (removing the whole sentence would let
 *  "58 段すべて通り、ほかの呼び出し元はありません" through). After a cut (形2) only DENOM_WHOLE is a denominator /
 *  網羅の主張。分母の言い方の語だけを消した残りに、網羅の語を当てる（文ごと外すと「58 段すべて通り、ほかの呼び出し元はありません」が通る）。
 *  切った出力の後（形2）では DENOM_WHOLE だけを分母と読む */
function claim(cut: boolean): { m: RegExpExecArray; on: string } | null {
  //   Words inside 「」『』 are quoted (a rule's text, how a gate read a word) and "（全件）" is a label /
  //   「」『』の中は引用（決まりの文・門の読み方の説明）、「（全件）」は見出しの札
  let t = MSG.replace(/(?:「[^「」\n]*」|『[^『』\n]*』)(?=\s*(?:と(?:読|書|言|い|し|の)|という|の(?:語|文|字|行|形)))|[（(]全件[）)](?=[ \t]*\|)/gu, (q) => " ".repeat(q.length));
  t = sub(DENOM_WHOLE, "\n", t);
  if (!cut) t = sub(DENOM_ZERO, "\n", t);
  const m = exhaustiveX(t);
  return m ? { m, on: t } : null;
}

/** **The shadow, kept to compare**: which branch the rules up to 0.24 would have stopped on (x_old). `now` is the live branch (null to pass).
 *  When they differ, the words and 80 characters around them are kept too (the decision log has no answer text). Fold this and the x_ fields once
 *  counting shows nothing is missed.
 *  **比べのために残す影。** 0.24 までの規則ならどの枝で止めたか（x_old）。`now` は本番の枝（通すなら null）。食い違えば、効いた語と前後 80 字も
 *  返す（判定の記録には返事の本文が無いので）。数えて逃しが無いと分かったら、この関数と x_ の欄を畳む */
function shadow(cut: boolean, searched: boolean, now: string | null): Record<string, unknown> {
  const sc = scopedBase(MSG), ex = hit(EXHAUSTIVE, MSG);
  const out: Record<string, unknown> = { x_rule: SHADOW_RULE, x_old: null };
  if (cut && ex && !sc) {
    out.x_old = "truncated_claim";
  } else if (!cut && searched && ex && !sc) {
    out.x_old = "scope_unstated";
  }
  if (out.x_old !== now) {
    const sx = SCOPE_X.exec(MSG) ?? DENOM_WHOLE.exec(MSG) ?? DENOM_ZERO.exec(MSG);
    const cl = claim(cut);
    const pairs: [string, RegExpExecArray | null, string][] = [
      ["x_scope", sx, MSG],
      ["x_word", cl ? cl.m : ex, cl ? cl.on : MSG],
    ];
    for (const [key, m, on] of pairs) {
      if (!m) continue;
      out[key] = m[0];
      const a = cpIndex(on, m.index), b = a + cpLen(m[0]);
      out[key + "_line"] = cpSlice(MSG, a - 40, b + 40).replace(/\n/gu, " ");
    }
  }
  return out;
}

/** The turn's notebook. **A subagent's is apart from its parent's**: both share session_id and transcript_path, and only the subagent has
 *  agent_id (without this, a cut the subagent ran would stop the parent) /
 *  そのターンの帳面。**サブエージェントは親と分ける**: サブエージェントと親は session_id も transcript_path も同じで、サブエージェントだけが
 *  agent_id を持つ（分けないと、サブエージェントが走らせた切り取りで親が止められる） */
export function turnKey(d: Payload): string {
  const part = (v: unknown): string => {
    if (falsy(v)) return "";
    if (typeof v !== "string") throw new TypeError("a turn key part is not a string");
    return v;
  };
  let key = part(d.session_id) + "|" + part(d.transcript_path);
  const agent = part(d.agent_id);
  if (agent) key += "|" + agent;
  return safeKey(key) + ".json";
}

// The decisions this gate can write: six words, the same for every gate / この機構が出しうる決定名（6 語。全部の門に共通）
export const DECISIONS = [
  "crash",   // the mechanism could not do its work / 機構が仕事をできなかった
  "deny",    // stopped / 止めた
  "idle",    // the premise does not hold / 前提が立たない
  "note",    // counted only (not judged) / 数えただけ（判定していない）
  "pass",    // judged and passed / 判定して通した
  "skip",    // out of scope (not judged) / 管轄外（判定しなかった）
] as const;
// The branches (the `rule` field; unique within the gate) / この機構が持つ枝（`rule` 欄に入る。フックの中で一意）
export const RULES = [
  "hedged",
  "words_unreadable",   // the repo's words file cannot be read (2026-12-06) / repo の語の file が読めない
  "no_message",
  "ok",
  "second_stop",
  "partial_test_claim",
  "proxy_metric",
  "scope_unstated",
  "truncated_claim",
  "unverified_hearsay",
  "web_lookups",
  "undeclared",            // a spelling outside the declaration came / 宣言に無い綴りが来たとき
  "decision_undeclared",   // the cross-cutting branches every gate declares / 横断する枝は、すべての門が宣言する
  "hook_crashed",
] as const;
const write = recorder(HOOK, DECISIONS, RULES);

function lastMessage(d: Payload): string {
  const v = d.last_assistant_message;
  if (falsy(v)) return "";
  if (typeof v !== "string") throw new TypeError("last_assistant_message is not a string");
  return v;
}

/** A judged Stop row always keeps the answer's length (blocked rows too: the blocked answer is not kept anywhere else) /
 *  判定した Stop の行には、止めた行も含めて文の長さを必ず残す（止められた答えはほかに残らない） */
export function record(d: Payload, decision: string, rule: string, extra: Record<string, unknown> = {}): void {
  if ((d.hook_event_name === "Stop" || d.hook_event_name === "SubagentStop") && !("msg_len" in extra)) {
    extra = { ...extra, msg_len: cpLen(lastMessage(d)) };
  }
  write(d, decision, rule, extra);
}

function block(reason: string): void {
  emit({ block: reason });
}

//   **Tell only, for now**. In one measurement, 4 of 30 sampled stops of these forms were real (13%, against a bar of 70%), so these three forms tell the user (systemMessage) and keep a `note` row with the same rule, until they are fixed and measured
//   again. The judging does not change. MAYNAE_HEARSAY_STOP=1 stops as before (the tests use it).
//   **しばらく知らせるだけ**。ある測りでは、抜き出した 30 件の停止のうち本物は 4 件（13%。基準は 70%）だったので、この 3 つの形は利用者に知らせ（systemMessage）、同じ規則の名で `note` の行を残す。直して測り直すまで。判定そのものは変えない。
//   MAYNAE_HEARSAY_STOP=1 なら前のとおり止める（試験が使う）
//   **The two that still stopped joined them on 2026-12-31** (the owner): of 2,546 stops by this gate and intent-guard, words of a
//   correction followed 352 (14%), and nothing shows the rest were mistakes. So no claim stops the turn by default; every hit is still counted /
//   **残っていた 2 つも 2026-12-31 に加えた**（オーナー）。この門と intent-guard が止めた 2,546 回のうち、後に訂正の語が出たのは 352 回（14%）で、残りが誤りだった
//   証拠は無い。既定では、どの言い切りもターンを止めない。当たった回は今までどおり数える
export const TELL_ONLY = ["partial_test_claim", "truncated_claim", "scope_unstated",
  "proxy_metric", "unverified_hearsay"];

//   The titles told this Stop, printed once at the end. **Telling does not end the judging**: a later form in the same
//   answer is still counted (returning after telling would lose a later proxy_metric) /
//   この Stop で知らせる題。最後に 1 回だけ刷る。**知らせても判定は続ける**: 同じ返事の後の形も数える（知らせた後に return すると、
//   後の proxy_metric が数えられなくなる）
//   Exported for a replay tool that calls main() many times in one process and empties it before each call (one hook call is one
//   process) / 1 つの過程で main() を何度も呼ぶ流し直しの道具が、呼ぶ前に空にできるよう export する（フックの 1 回は 1 過程）
export const TELLS: string[] = [];

/** Stop with `reason` (true: the caller returns), or, for a rule in TELL_ONLY, keep a note row and the title to tell (false: go on) /
 *  `reason` で止める（true: 呼び手は return する）。TELL_ONLY の規則なら note の行を残し、知らせる題を控える（false: 判定を続ける） */
function stopOrTell(d: Payload, rule: string, extra: Record<string, unknown>, reason: string): boolean {
  if (process.env.MAYNAE_HEARSAY_STOP === "1" || !TELL_ONLY.includes(rule)) {
    record(d, "deny", rule, extra);
    block(reason);
    return true;
  }
  record(d, "note", rule, { ...extra, tell_only: true });
  TELLS.push(text("hearsay-guard.tell_only", { rule, title: reason.split("\n")[0].replace(/\*\*/gu, "") }));
  return false;
}

/** Python's str() of a tool argument value / 道具の引数の値の Python の str() */
function pyStr(v: unknown): string {
  if (v === null || v === undefined) return "None";
  if (v === true) return "True";
  if (v === false) return "False";
  if (typeof v === "string") return v;
  if (typeof v === "number") return String(v);
  return pyDumps(v);
}

function remember(d: Payload): void {
  const tool = d.tool_name;
  if (typeof tool !== "string" || !(RUNNERS.includes(tool) || FETCHERS.includes(tool) || READERS.includes(tool))) return;
  const ti = falsy(d.tool_input) ? {} : d.tool_input;
  let entry: Record<string, unknown>;
  if (READERS.includes(tool)) {
    //   Only when a cut argument is there: keeping every read swells the denominator / 切った引数が在るときだけ残す
    if (typeof ti === "string") {
      if (CUT_ARGS.some((k) => ti.includes(k))) throw new TypeError("string indices must be integers");
      return;
    }
    if (Array.isArray(ti)) return;
    if (typeof ti !== "object" || ti === null) throw new TypeError("tool_input is not an object");
    const t = ti as Record<string, unknown>;
    const cut = CUT_ARGS.filter((k) => k in t);
    if (cut.length === 0) return;
    entry = { c: `${tool} ` + cut.map((k) => `${k}=${pyStr(t[k])}`).join(" "), r: tool };   // under "c": 形2 reads it as it is / "c" に入れる
  } else {
    if (typeof ti !== "object" || Array.isArray(ti) || ti === null) throw new TypeError("tool_input is not an object");
    const t = ti as Record<string, unknown>;
    if (FETCHERS.includes(tool)) {
      const w = !falsy(t.query) ? t.query : !falsy(t.url) ? t.url : "";
      entry = { w: cpSlice(str(w), 0, 200) };
    } else {
      entry = { c: cpSlice(falsy(t.command) ? "" : str(t.command), 0, 200) };
      //   The number of output lines too: `head -40` that printed 18 lines did not cut / 出力の行数も残す（`head -40` で 18 行なら切れていない）
      const resp = d.tool_response;
      let out: unknown = "";
      if (resp && typeof resp === "object" && !Array.isArray(resp)) {
        const r = resp as Record<string, unknown>;
        out = !falsy(r.stdout) ? r.stdout : !falsy(r.output) ? r.output : "";
      } else if (typeof resp === "string") {
        out = resp;
      }
      if (!falsy(out)) {
        const o = str(out);
        entry.n = o.split("\n").length - 1 + (o.endsWith("\n") ? 0 : 1);
      }
    }
  }
  try {
    state().update(FOLDER, turnKey(d), (old) => {
      const cur = old === null ? [] : JSON.parse(old);
      cur.push(entry);
      return pyDumps(cur);
    });
  } catch { /* the notebook never stops a tool / 帳面のために道具を止めない */ }
}

function main(d: Payload): void {
  const event = typeof d.hook_event_name === "string" ? d.hook_event_name : "";
  // ---- remember what ran this turn / そのターンで走らせたコマンドを覚える ----
  if (event === "PostToolUse") { remember(d); return; }
  //   A subagent's last message is checked too (SubagentStop) / サブエージェントが書いた最終文も検査する（SubagentStop）
  if (event !== "Stop" && event !== "SubagentStop") return;
  //   No judging after a stop (so it does not stop forever), but say so in the decision log, with the length /
  //   止めた後の書き直しは判定しない（止め続けないため）。判定せずに通したことは、文の長さと一緒に残す
  if (!falsy(d.stop_hook_active)) {
    record(d, "skip", "second_stop", { msg_len: cpLen(lastMessage(d)) });
    return;
  }
  //   **A words file that cannot be read stops** rather than judging with fewer words than the repo asked for /
  //   **読めない語の file は止める。** repo が頼んだより少ない語で判定しない
  try { setNouns(repoWords(typeof d.cwd === "string" && d.cwd ? d.cwd : process.cwd(), "count_nouns"), productWords("count_nouns")); } catch (e) {
    if (!(e instanceof WordsUnreadable)) throw e;
    setNouns([]);
    record(d, "deny", "words_unreadable", { why: e.message.slice(0, 200) });
    block(text("hearsay-guard.words_unreadable", { why: e.message }));
    return;
  }
  const msg = lastMessage(d);
  MSG = msg;
  //   A passed step is recorded too: without it "0 deny" has no denominator / 通した段も記録に残す（「deny が 0件」の分母のため）
  if (!msg) { record(d, "skip", "no_message"); return; }
  const hedged = hit(HEDGE, msg);
  if (hedged) { record(d, "pass", "hedged", { word: hedged[0] }); return; }   // a hedge passes, and the pass is kept / 断ってあれば通す。通したことは残す

  //   What ran this turn, read once per turn / そのターンで走らせたもの。1 ターンにつき 1 回だけ見る
  let runs: Run[] = [];
  const tk = turnKey(d);
  //   Bytes that cannot be read still count as a notebook that is there (read as an empty one, then removed) /
  //   読めない字の帳面も「在る」として扱う（空として読み、消す）
  let raw: string | null;
  try { raw = state().read(FOLDER, tk); } catch { raw = ""; }
  if (raw !== null) {
    let v: unknown = [];
    try { v = JSON.parse(raw); } catch { v = []; }
    try { state().remove(FOLDER, tk); } catch { /* gone already / もう無い */ }
    //   Removed before it is read: a notebook that is not a list of runs then crashes once, not every turn /
    //   読む前に消す。走った記録の並びでない帳面は 1 回だけ落ち、毎ターンは落ちない
    if (!Array.isArray(v) || v.some((x) => x === null || typeof x !== "object" || Array.isArray(x))) throw new TypeError("the turn notebook is not a list of runs");
    runs = v as Run[];
  }

  //   Outside lookups are counted whether or not it stops (the layer that shows) / 外部を引いた回数を、止めるかどうかに関わらず記録に残す（見せる層）
  const web = runs.map((x) => x.w).filter((w) => !falsy(w));
  if (web.length) record(d, "note", "web_lookups", { n: web.length, first: cpSlice(str(web[0]), 0, 120) });

  // ---- 形4 —— some tests run, all claimed. **Before 形2**: when 形2 fires first, "only some ran" is hidden ----
  // ---- 形4 —— 一部の試験だけ走らせて、全体が通ったと書く。**形2 より前に置く**（形2 が先だと「一部しか」が隠れる）----
  const ran = new Set<string>();
  for (const x of runs) for (const m of cOf(x).matchAll(TEST_FILE)) ran.add(m[0].split("/").pop()!);
  if (ran.size && testClaim(msg) && !TEST_SCOPE.test(msg)) {
    const all = repoTests(typeof d.cwd === "string" && d.cwd ? d.cwd : process.cwd());
    if (all.size && ran.size < all.size) {
      const names = [...ran].sort();
      if (stopOrTell(d, "partial_test_claim", { ran: names, total: all.size },
        text("hearsay-guard.partial_test_claim", { ran: ran.size, names: names.join(", "), total: all.size }))) return;
    }
  }

  // ---- 形5 —— a proxy used as the real thing / 代理指標を本物として使う（合格を分母なしで断定する）----
  for (const line of msg.split(/[。\n]/u)) {
    if (!PROXY_CLAIM.test(line)) continue;
    if (PROXY_DENOM.test(line) || PROXY_QUOTE.test(line) || PROXY_CITED.test(line)) continue;
    if (stopOrTell(d, "proxy_metric", { line: cpSlice(pyStrip(line), 0, 80) },
      text("hearsay-guard.proxy_metric", { line: cpSlice(pyStrip(line), 0, 100) }))) return;
    break;   // one row per reply, as when it stopped / 止めていたときと同じく、返事 1 つに 1 行
  }

  // ---- 形2 —— a claim of none or all on a cut output. The record exists and matches; the mistake is the inference ----
  // ---- 形2 —— 切られた出力で、網羅を主張する。記録は在り、申告と一致している。誤りは推論のほうにある ----
  const cut = runs.filter(cutsSearch);
  //   The way out is judged: the range or hedge the message asks for lets it pass ("この範囲では 0件です（先頭50行のみ）") /
  //   逃げ道を判定する（差し戻しの文が勧める範囲や断り書きを書けば通す）
  const searched = runs.some((x) => SEARCHED.test(cOf(x)));
  //   The claim is claim(), the range is scoped() / 網羅の主張は claim、範囲は scoped
  const cl = claim(cut.length > 0);
  if (cut.length && cl && !(scoped(msg) || hit(HEDGE, msg))) {
    const cmd = cpSlice(cOf(cut[cut.length - 1]), 0, 120);
    if (stopOrTell(d, "truncated_claim", { cmd, ...shadow(true, searched, "truncated_claim") },
      gateMsg("truncated_claim", event, text("hearsay-guard.tool_used", { cmd })))) return;
  }

  // ---- 形3 —— searched and says "none" without saying where. `!cut` changes nothing today (形2 stops first); kept, it starts to
  //      matter the moment 形3 is moved before 形2 ----
  // ---- 形3 —— 探して「無い」と言うのに、どこを探したかを書いていない。`!cut` はいま結果を変えない（形2 が先に止める）。消さない
  //      （形2 より前に出す並べ替えが起きた瞬間に効き始める）----
  if (!cut.length && searched && cl && !scoped(msg)) {
    if (stopOrTell(d, "scope_unstated", { runs: runs.length, ...shadow(false, searched, "scope_unstated") }, gateMsg("scope_unstated", event))) return;
  }

  // ---- 形1 —— hearsay asserted without checking / 伝聞を、確かめずに断定する ----
  //   "Checked" means a command ran this turn. An outside lookup ("w") or a cut read ("r") is not a check: since 0.26.1 the registry
  //   sends this gate those tools too, and counting them let "WebFetch, then 'X said so'" through (2026-12-08) /
  //   「確かめた」はこのターンで命令を走らせたこと。外を引いた記録（"w"）と切って読んだ記録（"r"）は確かめに数えない。0.26.1 から
  //   登録表がその道具の知らせも送るので、数えると「WebFetch の後に『〜の指摘のとおり』」が通っていた（2026-12-08）
  const commands = runs.filter((x) => falsy(x.w) && falsy(x.r));
  if (HEARSAY.test(msg) && ASSERT.test(msg) && commands.length === 0 && !attributed(msg)) {
    if (stopOrTell(d, "unverified_hearsay", { runs: 0 }, text("hearsay-guard.unverified_hearsay"))) return;
  }

  //   The pass is kept with how much was seen: 0 means "none" or "not looked" only by its denominator; the shadow fields too /
  //   通したことも、見た量と一緒に残す（0 が「無い」か「見ていない」かは分母でしか分からない）。影の欄も残す
  //   A Stop that only told keeps its note rows as its judgment (no pass row after them) / 知らせただけの Stop は note の行を判定として残す（後に pass の行を足さない）
  //   **Kept in the log only, not shown** (a scorecard counts from the log); MAYNAE_HEARSAY_TELL=1 shows it /
  //   **記録だけに残し、画面には出さない**（成績表は記録から数える）。MAYNAE_HEARSAY_TELL=1 なら画面に出す
  if (TELLS.length) {
    if (process.env.MAYNAE_HEARSAY_TELL === "1") emit({ tell: TELLS.join("\n") });
    return;
  }
  record(d, "pass", "ok", { msg_len: cpLen(msg), runs: runs.length, cut: cut.length, ...shadow(cut.length > 0, searched, null) });
}

//   Exported for a replay tool (transcripts replayed on today's gate) / 流し直しの道具（会話の記録をいまの門で流し直す）のため
export { main };

if (isEntry(import.meta.url)) await run(HOOK, main);
