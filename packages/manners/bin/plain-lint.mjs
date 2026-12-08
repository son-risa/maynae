#!/usr/bin/env node
// The plain-writing checker: lists the forms of unclear writing a machine can find, by line and by type.
// It only reads; the exit code is 0 (a report, not a gate). Plain JavaScript, no dependencies.
// 分かりやすさの点検器: 分かりにくい文章の形のうち、機械で見つけられるものを、行番号と型つきで挙げる。
// 読むだけ。終了値 0（報告であって門ではない）。依存なしの JavaScript。
//
//   node packages/manners/bin/plain-lint.mjs [--json] [--medium <name>] <file.md> [<file.md> …]
//
//   --medium names where the text will be copied (mail, handwritten, word, slide, message). It adds the checks for that medium:
//   Markdown symbols that show up as they are, arrows and marks, line length, a mail's subject and closing.
//   --medium は文を写す先（mail・handwritten・word・slide・message）。その使い道の点検を足す:
//   そのまま出てしまう Markdown の記号・矢印や印・1 行の長さ・メールの件名と結び。
//
// A finding is a candidate, not a verdict: the explanation may sit on another line, so a person or an AI reads it and decides.
// Judgements a machine cannot make (whether an analogy fits) are left out on purpose; the skill plain-writing gives those to the person.
// Some checks look at any text (internal names and numbers, abbreviations, sentence length); the others look at Japanese wording.
// Prose lines with no Japanese are counted and reported, so a document mostly in English does not look clean only because
// the Japanese checks could not apply.
// 当たりは候補であって判定ではない（言い直しが別の行にあることもある）ので、人か AI が読んで決める。
// 機械では決められない判断（たとえが合うか）は、わざと入れない。skill plain-writing がそれを人に任せる。
// どの言語にも当たる点検（内部の名前と番号・略語・1 文の長さ）のほかは、日本語の言い回しを見る。日本語の無い文の行は数えて刷る
// （英語が大半の文書が、日本語の点検が当たらないだけで「きれい」に見えないように）。
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Which type in the skill's checklist each check belongs to ／ 点検ごとに、skill の点検表のどの型か */
const TYPE = {
  internal_id: { en: "undefined term", ja: "定義していない語" },
  internal_number: { en: "undefined term", ja: "定義していない語" },
  undefined_abbrev: { en: "undefined term", ja: "定義していない語" },
  long_sentence: { en: "long sentence", ja: "長い 1 文" },
  long_sentence_words: { en: "long sentence", ja: "長い 1 文" },
  writer_history: { en: "writer's history", ja: "書き手の経緯" },
  unanswerable: { en: "unanswerable question", ja: "答えられない問い" },
  nominalized_verb: { en: "wording that shifts the meaning", ja: "語の含みのずれ" },
  machine_notices: { en: "wording that shifts the meaning", ja: "語の含みのずれ" },
  kiku_verdict: { en: "wording that shifts the meaning", ja: "語の含みのずれ" },
  markdown: { en: "unfit for the medium", ja: "使い道に合わない形" },
  symbol: { en: "unfit for the medium", ja: "使い道に合わない形" },
  line_len: { en: "unfit for the medium", ja: "使い道に合わない形" },
  mail_subject: { en: "unfit for the medium", ja: "使い道に合わない形" },
  mail_closing: { en: "unfit for the medium", ja: "使い道に合わない形" },
};

const MESSAGES = {
  usage: {
    en: "usage: plain-lint.mjs [--json] [--medium mail|handwritten|word|slide|message] <file.md> …",
    ja: "使い方: plain-lint.mjs [--json] [--medium mail|handwritten|word|slide|message] <文書.md> …",
  },
  bad_medium: { en: "unknown medium: {{match}}", ja: "知らない使い道: {{match}}" },
  internal_id: { en: "internal name without a definition: {{match}} (define it on first use, or use a plain word)", ja: "定義の無い内部の名前: {{match}}（初めて出る所で 1 行の定義を添えるか、ふつうの語にする）" },
  internal_number: { en: "an internal number without a name: {{match}} (put a name or a one-line definition next to it)", ja: "名前の無い内部の番号: {{match}}（名前か 1 行の定義を添える）" },
  undefined_abbrev: { en: "an abbreviation without a definition: {{match}} (spell it out where it first appears)", ja: "定義の無い略語: {{match}}（初めて出る所で言い直しを括弧で添える）" },
  long_sentence: { en: "a sentence of more than {{max}} characters: {{match}} (split it)", ja: "{{max}} 字を超える 1 文: {{match}}（文を分ける）" },
  long_sentence_words: { en: "a sentence of more than {{max}} words: {{match}} (split it)", ja: "{{max}} 語を超える英語などの 1 文: {{match}}（文を分ける）" },
  writer_history: { en: "the writer's history in a reader's document: {{match}} (write the current form only)", ja: "読み手の文書に書き手の経緯: {{match}}（今の形だけを書く）" },
  unanswerable: { en: "a question without choices: {{match}} (give choices, a recommendation and what each leads to)", ja: "選択肢の無い問い: {{match}}（選択肢・おすすめ・選ぶと何が起きるかを書く）" },
  nominalized_verb: { en: "a verb turned into a noun: {{match}} (write who does what)", ja: "動詞を名詞にした言い回し: {{match}}（誰が・何を・どうする の形にする）" },
  machine_notices: { en: "a machine that \"notices\": {{match}} (a fixed procedure reacts; it does not notice)", ja: "機械に「気づく」: {{match}}（決まった手順で動くものは「反応する」）" },
  kiku_verdict: { en: "a verdict word read the other way: {{match}} (use 妥当／不十分／判断できない)", ja: "判定に「効く／効かない」: {{match}}（「役に立つ」と逆に読まれる。妥当／不十分／判断できない を使う）" },
  markdown: { en: "a Markdown mark that will show as it is in this medium: {{match}}", ja: "この使い道ではそのまま出る Markdown の記号: {{match}}" },
  symbol: { en: "a symbol the reader of this medium may not read: {{match}} (write it in words)", ja: "この使い道の読み手に伝わらない記号: {{match}}（言葉で書く）" },
  line_len: { en: "a line of more than {{max}} characters for this medium: {{match}}", ja: "この使い道では長い 1 行（{{max}} 字を超える）: {{match}}" },
  mail_subject: { en: "a mail without a subject line first (Subject: / 件名:)", ja: "件名で始まっていないメール（件名: ／ Subject:）" },
  mail_closing: { en: "a mail without a closing at the end", ja: "結びで終わっていないメール" },
  total: { en: "{{n}} candidates in {{files}} file(s) (candidates, not verdicts: read and decide)", ja: "{{files}} 本の文書で、候補 {{n}} 件（判定ではなく候補。読んで決める）" },
  coverage: {
    en: "{{none}} of {{lines}} lines are prose with no Japanese; only the checks of internal names and numbers, abbreviations and sentence length applied to them",
    ja: "読んだ {{lines}} 行のうち {{none}} 行は日本語の無い文で、当たったのは内部の名前と番号・略語・1 文の長さの点検だけです",
  },
};

/** The language for messages: MAYNAE_LANG, then LC_ALL / LC_MESSAGES / LANG, then English (same rule as the gates) ／ 文の言語（門と同じ決まり） */
export function lang(env = process.env) {
  const v = (env.MAYNAE_LANG ?? "").trim().toLowerCase();
  if (v) return v.startsWith("ja") ? "ja" : "en";
  for (const k of ["LC_ALL", "LC_MESSAGES", "LANG"]) {
    const w = (env[k] ?? "").trim().toLowerCase();
    if (w) return w.startsWith("ja") ? "ja" : "en";
  }
  return "en";
}

function msg(key, vals = {}, l = lang()) {
  let s = MESSAGES[key][l];
  for (const [k, v] of Object.entries(vals)) s = s.split("{{" + k + "}}").join(String(v));
  return s;
}

/** The media --medium accepts, with other names for them ／ --medium が受ける使い道と、その別名 */
export const MEDIA = ["handwritten", "mail", "word", "slide", "message"];
const MEDIA_ALIAS = {
  手書き: "handwritten", 手紙: "handwritten", カード: "handwritten", letter: "handwritten",
  メール: "mail", email: "mail",
  ワード: "word", 文書: "word",
  スライド: "slide",
  メッセージ: "message", スマホ: "message", line: "message", chat: "message",
};
export function mediumOf(name) {
  const k = String(name ?? "").trim().toLowerCase();
  if (MEDIA.includes(k)) return k;
  return MEDIA_ALIAS[k] ?? MEDIA_ALIAS[String(name ?? "").trim()] ?? null;
}

//   A code span holding an identifier with two or more separators (`app.feature.flag`), not a path or a file name
//   コード片の中の、区切りが 2 つ以上ある識別子（`app.feature.flag`）。道や file の名前は除く
const CODE_ID = /`([A-Za-z][A-Za-z0-9]*(?:[._][A-Za-z0-9]+){2,})`/g;
const FILE_EXT = /\.(md|ts|js|mjs|py|json|jsonl|txt|ya?ml|sh|html|css|csv)$/i;
//   An environment variable is a name the reader sets, not an internal name ／ 環境変数は読み手が自分で設定する名前で、内部の名前ではない
const ENV_VAR = /^[A-Z][A-Z0-9_]*$/;
//   A word quoted in 「」 is talked about, not used (a rule that says "do not write 「気づく」") ／ 「」で引いた語は、使っているのでなく話題にしている
const QUOTED = /「[^」]*」/g;
//   "前回の" only when it names the writer's own earlier text: "前回のあとに" can be the previous run of a system
//   「前回の」は書き手の前の文書を指す形だけ: 「前回のあとに」は仕組みの前の回でありうる
const HISTORY = /前回の(版|説明|報告|便|返事|回答|文書|案|資料|話|メール)|前回お送り|前の版|訂正し|訂正で|第\s*[0-9０-９]+(?:\.[0-9]+)?\s*版/;
const ASKS = /(ご判断ください|どうしますか|いかがでしょうか)[。？?]?\s*$/;
const CHOICES = /\(a\)|（a）|①|案\s*[A-Za-z0-9０-９]|選択肢|おすすめ/;
const NOMINALIZED = /確かめ(を|が)(通|入)|たびの確かめ|の(確かめ|見直し|書き換え|書き直し|取り直し|突き合わせ|洗い出し|読み直し|当て直し|切り分け|載せ直し|張り替え)を(通|経|かけ|行)/;
const MACHINE = /試験|検査|門/;
const NOTICE = /気づ[いかくけこ]/;
const VERDICT = /判定|欄|妥当|不十分/;
const KIKU = /効[いかくけ]/;
const JAPANESE = /[々-〇぀-ヿ㐀-鿿ｦ-ﾟ]/;
//   A line counts as "no Japanese" only when it has words: a table rule, a horizontal line or a bare URL is not prose
//   「日本語の無い行」に数えるのは語のある行だけ: 表の区切り・横線・URL だけの行は文ではない
const WORD = /[A-Za-z]{2,}/;
const URL_OR_CODE = /https?:\/\/\S+|`[^`]*`/g;
const CODE_SPAN = /`[^`\n]*`/g;
const URL = /https?:\/\/\S+/g;

//   An internal number: letters, a hyphen and digits (a ticket or item number). Well-known names of this shape are left out
//   内部の番号: 英字・ハイフン・数字（票や項目の番号）。同じ形のよく知られた名前は除く
const INTERNAL_NUMBER = /(?<![A-Za-z0-9_-])[A-Z]{1,5}-[0-9]{1,5}(?![0-9A-Za-z_])/g;
const NUMBER_ALLOW = new Set(["UTF-8", "UTF-16", "UTF-32", "SHA-1", "SHA-256", "SHA-384", "SHA-512", "MD-5", "COVID-19", "ISO-8601", "RFC-3339", "MP-3", "A-1"]);
//   An abbreviation of 2 to 5 capitals. Only its first use is checked; a parenthesis right next to it counts as the definition
//   2〜5 字の大文字の略語。見るのは初めて出る所だけ。すぐそばの括弧を言い直しと数える
//   Letters that are part of a number (TKT-42, UTF-8) are left to the number check ／ 番号の一部の英字（TKT-42・UTF-8）は番号の点検に任せる
const ABBREV = /(?<![A-Za-z0-9_-])[A-Z]{2,5}(?![A-Za-z0-9_]|-[0-9])/g;
const ABBREV_ALLOW = new Set(["OK", "PC", "AI", "PDF", "URL", "USB", "ID", "SNS", "LINE", "TV", "CD", "DVD", "NG", "FAX", "PS", "AM", "PM", "MAYNAE"]);
//   A sentence ends at 。！？!? and at ". "; a table cell is its own sentence. Unquoted paths, URLs and commit hashes are names, not prose
//   1 文は 。！？!? と「. 」で区切り、表の升は 1 つずつ文と数える。囲んでいない道・URL・commit の短縮は名前であって地の文ではない
//   A sentence with Japanese is measured in characters; one without is measured in words (120 characters is only about 20 English words)
//   日本語を含む文は字で、含まない文は語で測る（英語の 120 字は約 20 語で、短すぎる）
export const MAX_SENTENCE = 120;
export const MAX_WORDS = 35;
const SENTENCE_END = /[。！？!?|]|\.(?=\s)/;
const TABLE_RULE = /^\s*\|?\s*:?-{3,}/;
const NAMES = /https?:\/\/\S+|(?:~|\.{1,2})?(?:\/[\w.@~+-]+)+\/?|[\w.-]+\/[\w./-]+|(?<![0-9A-Za-z])[0-9a-f]{7,40}(?![0-9A-Za-z])/g;
export const proseLen = (s) => [...s.replace(NAMES, "").trim()].length;
export const proseWords = (s) => s.replace(NAMES, " ").trim().split(/\s+/).filter(Boolean).length;
const cut = (s) => ([...s].length > 40 ? [...s].slice(0, 40).join("") + "…" : s);

//   The checks for a medium: which media each applies to ／ 使い道の点検と、当てる使い道
const MARKDOWN = /^\s*(?:#{1,6}\s|[-*]\s|\|)|\*\*|`/;
const SYMBOL = /[→⇒★※✓✗●■◆]/;
const LINE_MAX = { handwritten: 40, slide: 50 };
const MAIL_SUBJECT = /^\s*(件名|Subject)\s*[:：]/i;
const MAIL_CLOSING = /よろしくお願い|以上|敬具|かしこ|草々|Best regards|Regards|Sincerely|Thank you/i;

/** The findings in one document, by line, and how many read lines have no Japanese (code blocks are skipped).
 *  With a medium, the checks for that medium are added; they read every line, code blocks too, because the whole text is copied.
 *  1 つの文書の当たりを行ごとに返し、読んだ行のうち日本語の無い行を数える（コードの塊は見ない）。
 *  使い道を渡すと、その使い道の点検を足す。文はまるごと写されるので、使い道の点検はコードの塊も含めて全部の行を見る */
export function plainLint(text, opts = {}) {
  const medium = opts.medium ?? null;
  const lines = text.split("\n");
  const findings = [];
  let inCode = false;
  let read = 0;
  let noJapanese = 0;
  const seenAbbrev = new Set();
  const add = (i, rule, match) => findings.push({ line: i + 1, rule, type: TYPE[rule].en, match });
  lines.forEach((raw, i) => {
    if (/^\s*```/.test(raw)) { inCode = !inCode; return; }
    if (inCode) return;
    if (raw.trim()) {
      read += 1;
      if (!JAPANESE.test(raw) && WORD.test(raw.replace(URL_OR_CODE, ""))) noJapanese += 1;
    }
    for (const m of raw.matchAll(CODE_ID)) {
      const id = m[1];
      if (FILE_EXT.test(id)) continue;
      if (ENV_VAR.test(id)) continue;
      //   A parenthetical right after the code span counts as the definition ／ コード片のすぐ後ろの括弧を、言い直しと数える
      const after = raw.slice(m.index + m[0].length, m.index + m[0].length + 3);
      if (/^\s*[（(]/.test(after)) continue;
      add(i, "internal_id", id);
    }
    //   Code spans and URLs are names, not prose: the checks below do not look inside them
    //   コード片と URL は名前であって地の文ではない。下の点検はその中を見ない
    const prose = raw.replace(CODE_SPAN, "``").replace(URL, " ");
    for (const m of prose.matchAll(INTERNAL_NUMBER)) {
      if (NUMBER_ALLOW.has(m[0])) continue;
      const near = prose.slice(m.index + m[0].length, m.index + m[0].length + 3) + prose.slice(Math.max(0, m.index - 1), m.index);
      if (/[（(]/.test(near)) continue;
      add(i, "internal_number", m[0]);
    }
    for (const m of prose.matchAll(ABBREV)) {
      const w = m[0];
      if (seenAbbrev.has(w) || ABBREV_ALLOW.has(w)) continue;
      seenAbbrev.add(w);
      const near = prose.slice(m.index + w.length, m.index + w.length + 2) + prose.slice(Math.max(0, m.index - 1), m.index);
      if (/[（(]/.test(near)) continue;
      add(i, "undefined_abbrev", w);
    }
    if (!TABLE_RULE.test(prose)) {
      for (const s of prose.split(SENTENCE_END)) {
        if (JAPANESE.test(s)) { if (proseLen(s) > MAX_SENTENCE) add(i, "long_sentence", cut(s.trim())); }
        else if (proseWords(s) > MAX_WORDS) add(i, "long_sentence_words", cut(s.trim()));
      }
    }
    const h = HISTORY.exec(raw);
    if (h) add(i, "writer_history", h[0]);
    const a = ASKS.exec(raw);
    if (a) {
      const near = lines.slice(Math.max(0, i - 3), i + 4).join("\n");
      if (!CHOICES.test(near)) add(i, "unanswerable", a[1]);
    }
    const bare = raw.replace(QUOTED, "「」");
    const n = NOMINALIZED.exec(bare);
    if (n) add(i, "nominalized_verb", n[0]);
    //   The subject (試験・判定) may be quoted; only the word in question must stand outside 「」 ／ 主語（試験・判定）は「」の中でもよい。外に要るのは問題の語だけ
    for (const s of raw.split("。")) {
      const t = s.replace(QUOTED, "「」");
      if (MACHINE.test(s) && NOTICE.test(t)) add(i, "machine_notices", NOTICE.exec(t)[0]);
      if (VERDICT.test(s) && KIKU.test(t)) add(i, "kiku_verdict", KIKU.exec(t)[0]);
    }
  });
  if (medium) {
    lines.forEach((raw, i) => {
      if (["handwritten", "mail", "word", "message"].includes(medium)) {
        const m = MARKDOWN.exec(raw);
        if (m) add(i, "markdown", m[0].trim() || m[0]);
      }
      if (["handwritten", "message"].includes(medium)) {
        const s = SYMBOL.exec(raw);
        if (s) add(i, "symbol", s[0]);
      }
      if (LINE_MAX[medium] && [...raw].length > LINE_MAX[medium]) add(i, "line_len", cut(raw));
    });
    if (medium === "mail") {
      const first = lines.findIndex((l) => l.trim());
      if (first < 0 || !MAIL_SUBJECT.test(lines[first])) add(Math.max(first, 0), "mail_subject", lines[first] ?? "");
      const filled = lines.map((l, j) => [l, j]).filter(([l]) => l.trim());
      const tail = filled.slice(-3);
      if (!MAIL_CLOSING.test(tail.map(([l]) => l).join("\n"))) {
        const last = filled.length ? filled[filled.length - 1][1] : 0;
        add(last, "mail_closing", lines[last] ?? "");
      }
    }
  }
  findings.sort((x, y) => x.line - y.line);
  return { findings, read, noJapanese };
}

function parseArgs(argv) {
  const out = { json: false, medium: null, files: [], bad: null };
  for (let k = 0; k < argv.length; k++) {
    const a = argv[k];
    if (a === "--json") out.json = true;
    else if (a === "--medium" || a.startsWith("--medium=")) {
      const v = a === "--medium" ? argv[++k] : a.slice("--medium=".length);
      out.medium = mediumOf(v);
      if (!out.medium) out.bad = v ?? "";
    } else out.files.push(a);
  }
  return out;
}

function main(argv) {
  const { json, medium, files, bad } = parseArgs(argv);
  const l = lang();
  if (bad !== null) {
    console.error(msg("bad_medium", { match: bad }, l));
    console.error(msg("usage", {}, l));
    return 2;
  }
  if (files.length === 0) {
    console.error(msg("usage", {}, l));
    return 2;
  }
  const all = [];
  let read = 0;
  let noJapanese = 0;
  for (const f of files) {
    const r = plainLint(readFileSync(f, "utf-8"), { medium });
    for (const x of r.findings) all.push({ file: f, ...x });
    read += r.read;
    noJapanese += r.noJapanese;
  }
  if (json) {
    console.log(JSON.stringify(all, null, 1));
    return 0;
  }
  for (const x of all) {
    const max = x.rule === "line_len" ? LINE_MAX[medium] : x.rule === "long_sentence_words" ? MAX_WORDS : MAX_SENTENCE;
    console.log(`${x.file}:${x.line} [${TYPE[x.rule][l]}] ${msg(x.rule, { match: x.match, max }, l)}`);
  }
  console.log(msg("total", { n: all.length, files: files.length }, l));
  if (noJapanese > 0) console.log(msg("coverage", { lines: read, none: noJapanese }, l));
  return 0;
}

//   Compare real paths: run through a symlink (a linked plugin folder), argv[1] keeps the link while import.meta.url is the target
//   実の道で比べる: symlink を通して走らせると、argv[1] は link のまま、import.meta.url は実体になる
function isEntry() {
  try {
    return !!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntry()) process.exitCode = main(process.argv.slice(2));
