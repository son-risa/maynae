// The npm release-age gate's judgement (2026-10-25; moved into this plugin on 2026-12-02). The hook is hooks/npm-age-guard.mts.
// npm の 3 日待ちの門の判定（2026-10-25。この plugin へは 2026-12-02 に移した）。口は hooks/npm-age-guard.mts。
//
// With npm's `min-release-age` at 3 days or more (this gate takes 3 days as the floor), npm refuses versions younger than 3 days, so a hijacked fresh release is not installed. One flag takes it
// off, and only npm stands in the way, so the AI must not take it off by itself. A Bash command that takes the wait off or
// shortens it is stopped unless the user's own message in this turn contains ALLOW_WORD (the turn is read by lib/turn.mts).
// npm の `min-release-age` を 3 日以上にしておくと（この門は 3 日を下限に見る）、npm が 3 日未満の版を断るので、乗っ取られた出たての版を入れない。旗 1 つで外れ、止めているのは
// npm だけなので、AI が勝手に外さない。待ちを外す・短くする Bash の命令は、そのターンの利用者自身の発言に ALLOW_WORD が
// あるときだけ通す（ターンの読み方は lib/turn.mts）。
//
// The forms (an age under 3 days or one that is not a number, and a --before date that is not at least 3 days old, count as shortening):
//   1. an environment assignment npm_config_min_release_age=V / npm_config_before=D, before the command or after export/declare/typeset/readonly/local
//   2. on npm or npx: --min-release-age=V / --min-release-age V, and --before D
//   3. npm config|c|conf set min-release-age V (or =V) / set before D, npm set …, and npm config delete|rm|unset min-release-age|before
// 形（3 日未満・数でない待ち、3 日より新しい・読めない --before の日付は「短くする」と数える）:
//   1. 環境変数の代入 npm_config_min_release_age=V・npm_config_before=D（命令の前、または export・declare・typeset・readonly・local の後）
//   2. npm・npx の --min-release-age=V・--min-release-age V と --before D
//   3. npm config|c|conf set min-release-age V（=V も）・set before D、npm set …、npm config delete|rm|unset min-release-age|before
//
// How a command is read: as text. A line ending in \ continues on the next line. It is split at ; && || | & ( ) and newlines outside quotes
// ('…', "…", $'…'; a quote may span lines). Text in `…` and $(…) (also inside "…") is read as a command. Words in front of the command are skipped: assignments, the keywords ! { if then do else elif while until, and the wrappers
// (env sudo doas command exec time nohup timeout nice xargs stdbuf ionice caffeinate) with everything after them up to npm or npx. A shell's (bash/sh/zsh/dash/ksh)
// -c string, its <<< string, eval's words, and a heredoc's body fed to a shell (bash/sh/zsh <<X, or cat <<X | bash) are read as commands; other
// heredoc bodies are skipped.
// Limits (kept honest): a string piped into a shell (echo … | bash), a command run from another language (node -e "execSync(…)",
// python3 -c "os.system(…)"), a \ continuation inside a word, wrappers not listed (watch, corepack), a script that builds the flag at run time,
// variables ($FLAG), aliases, functions, and other package managers (pnpm's minimumReleaseAge) are not seen. Editing .npmrc itself is stopped by secret-guard, not here.
// 命令の読み方: 字面で読む。行末の \ は次の行へ続ける。引用符（'…'・"…"・$'…'。行をまたいでもよい）の外の ; && || | & ( ) と改行で区切る。命令の前の語は飛ばす:
// 代入、語 ! { if then do else elif while until、包む命令（env sudo doas command exec time nohup timeout nice xargs stdbuf ionice caffeinate）と、
// その後ろの npm・npx までの語。`…` と $(…) の中（"…" の中でも）は命令として読む。殻（bash・sh・zsh・dash・ksh）の -c の文字列・<<< の文字列・eval の語・殻に渡す heredoc の本文（bash・sh・zsh <<X、cat <<X | bash）は命令として
// 読み、ほかの heredoc の本文は飛ばす。
// 限界: 殻へ流し込む文字列（echo … | bash）・ほかの言語から起こす命令（node -e の execSync・python3 -c の os.system）・語の途中の \ の継続・
// 一覧に無い包む命令（watch・corepack）・走らせてから旗を組み立てる台本・変数（$FLAG）・alias・関数・ほかの道具（pnpm の minimumReleaseAge）は
// 見えない。.npmrc そのものの書き換えは secret-guard が止める。

import { lastUserText } from "./turn.mts";

export const ALLOW_WORD = "allow NPM";
//   The floor in days (a newer version for a security fix goes in only by the user's ALLOW_WORD)
//   下限の日数（安全の直しで新しい版を入れるときも、そのつど利用者の ALLOW_WORD で入れる）
export const MIN_DAYS = 3;
const DAY_MS = 86_400_000;
export const NESTED_TOO_DEEP = "(nesting too deep to read / 読めないほど深い入れ子)";

const SHELLS = new Set(["bash", "sh", "zsh", "dash", "ksh"]);
const NPM = new Set(["npm", "npx"]);
const WRAPPERS = new Set(["env", "sudo", "doas", "command", "exec", "time", "nohup", "timeout", "nice", "xargs", "stdbuf", "ionice", "caffeinate"]);
const KEYWORDS = new Set(["!", "{", "if", "then", "do", "else", "elif", "while", "until"]);
const DECLARERS = new Set(["export", "declare", "typeset", "readonly", "local"]);
const ASSIGN = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s;
const PIPED_SHELL = /(?<![|])\|(?![|])\s*(?:sudo\s+)?(?:\S*\/)?(?:bash|sh|zsh|dash|ksh)\b/;

const base = (w: string): string => w.split("/").pop() ?? "";

/** Split a command into segments of words, quotes removed / 命令を区切りごとの語の並びに分ける（引用符は外す） */
export function segments(command: string): string[][] {
  const out: string[][] = [];
  //   A quote stays open across newlines (a multi-line commit message is one word) / 引用符は改行をまたいで続く（複数行のコミットの文は 1 語）
  const s = command.replace(/\\\r?\n/g, " ");
  let words: string[] = [];
  let word = "";
  let inWord = false;
  let q: string | null = null;
  let heredocs: { tag: string; shell: boolean }[] = [];
  const endWord = () => { if (inWord) words.push(word); word = ""; inWord = false; };
  const endSeg = () => { endWord(); if (words.length) out.push(words); words = []; };
  const lineEnd = (i: number) => { const e = s.indexOf("\n", i); return e < 0 ? s.length : e; };
  //   `…` and "$(…)" run their text as a command: read it, and keep the word going / `…` と "$(…)" の中は命令として読み、語は続ける
  const substitution = (i: number): number => {
    if (s[i] === "`") {
      const e = s.indexOf("`", i + 1);
      const end = e < 0 ? s.length : e;
      out.push(...segments(s.slice(i + 1, end)));
      return end;
    }
    let depth = 0;
    let j = i + 1;
    for (; j < s.length; j++) {
      if (s[j] === "(") depth++;
      else if (s[j] === ")" && --depth === 0) break;
    }
    out.push(...segments(s.slice(i + 2, j)));
    return j;
  };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (q === '"' && (ch === "`" || (ch === "$" && s[i + 1] === "("))) i = substitution(i);
      else if (ch === "\\" && (q === '"' || q === "$'") && i + 1 < s.length) word += s[++i];
      else if (ch === (q === "$'" ? "'" : q)) q = null;
      else word += ch;
      continue;
    }
    if (ch === "\n") {
      endSeg();
      //   Heredoc bodies follow this line: read a shell's body as commands, skip the others / heredoc の本文: 殻の本文は命令として読み、ほかは飛ばす
      let j = i + 1;
      for (const h of heredocs) {
        const body: string[] = [];
        while (j < s.length) {
          const e = lineEnd(j);
          const line = s.slice(j, e);
          j = e + 1;
          if (line.trim() === h.tag) break;
          body.push(line);
        }
        if (h.shell) out.push(...segments(body.join("\n")));
      }
      heredocs = [];
      i = j - 1;
      continue;
    }
    if (ch === "$" && s[i + 1] === "'") { q = "$'"; inWord = true; i++; continue; }
    if (ch === "'" || ch === '"') { q = ch; inWord = true; continue; }
    if (ch === "`") { i = substitution(i); inWord = true; continue; }
    if (ch === "\\" && i + 1 < s.length) { word += s[++i]; inWord = true; continue; }
    if (s.startsWith("<<<", i)) { endWord(); words.push("<<<"); i += 2; continue; }
    const hd = ch === "<" && s[i + 1] === "<" ? /^<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1/.exec(s.slice(i, lineEnd(i))) : null;
    if (hd) {
      endWord();
      const head = words.find((w) => !ASSIGN.test(w) && !WRAPPERS.has(w)) ?? "";
      heredocs.push({ tag: hd[2], shell: SHELLS.has(base(head)) || PIPED_SHELL.test(s.slice(i, lineEnd(i))) });
      i += hd[0].length - 1;
      continue;
    }
    if (ch === "#" && !inWord) { i = lineEnd(i) - 1; continue; }
    if (ch === ";" || ch === "|" || ch === "&" || ch === "(" || ch === ")") { endSeg(); continue; }
    if (ch === " " || ch === "\t") { endWord(); continue; }
    word += ch; inWord = true;
  }
  endSeg();
  return out;
}

/** Does this age shorten the wait (under MIN_DAYS, or not a number)? / この待ちは短いか（MIN_DAYS 未満、または数でない） */
function shortens(v: string | undefined): boolean {
  if (v === undefined || v.trim() === "") return true;
  const n = Number(v);
  return !Number.isFinite(n) || n < MIN_DAYS;
}

/** Does this --before date let in a version younger than MIN_DAYS (newer than that, or unreadable)? / この日付は 3 日未満の版を入れるか（それより新しい・読めない） */
function beforeShortens(v: string | undefined, now: number): boolean {
  const t = v === undefined ? NaN : Date.parse(v);
  return !Number.isFinite(t) || t > now - MIN_DAYS * DAY_MS;
}

const AGE_ENV = /^npm_config_min[-_]release[-_]age$/i;
const BEFORE_ENV = /^npm_config_before$/i;

function assignmentHit(w: string, now: number): string | null {
  const m = ASSIGN.exec(w);
  if (!m) return null;
  if (AGE_ENV.test(m[1]) && shortens(m[2])) return w;
  if (BEFORE_ENV.test(m[1]) && beforeShortens(m[2], now)) return w;
  return null;
}

/** The forms in one command that take the wait off or shorten it ([] when none) / 1 つの命令の中の、待ちを外す・短くする形 */
export function bypasses(command: string, now: number = Date.now()): string[] {
  const hits: string[] = [];
  for (const seg of segments(command)) {
    //   Words in front of the command: assignments, keywords, wrappers and what follows them up to npm/npx, a shell, or eval
    //   命令の前の語: 代入・語・包む命令と、その後ろの npm・npx・殻・eval までの語
    let i = 0;
    let wrapped = false;
    while (i < seg.length) {
      const w = seg[i];
      if (ASSIGN.test(w) || KEYWORDS.has(w)) { i++; continue; }
      if (WRAPPERS.has(base(w))) { wrapped = true; i++; continue; }
      if (wrapped && !NPM.has(base(w)) && !SHELLS.has(base(w)) && w !== "eval") { i++; continue; }
      break;
    }
    for (const w of seg.slice(0, i)) { const h = assignmentHit(w, now); if (h) hits.push(h); }
    if (i >= seg.length) continue;
    const cmd = base(seg[i]);
    const args = seg.slice(i + 1);
    if (DECLARERS.has(seg[i])) {
      for (const w of args) { const h = assignmentHit(w, now); if (h) hits.push(h); }
      continue;
    }
    //   A shell's -c string and <<< string, and eval's words, are commands too / 殻の -c と <<< の文字列、eval の語も命令
    if (SHELLS.has(cmd)) {
      for (let k = 0; k < args.length; k++) {
        if ((/^-[A-Za-z]*c[A-Za-z]*$/.test(args[k]) || args[k] === "<<<") && args[k + 1] !== undefined) hits.push(...bypasses(args[k + 1], now));
      }
      continue;
    }
    if (cmd === "eval") { hits.push(...bypasses(args.join(" "), now)); continue; }
    if (!NPM.has(cmd)) continue;
    for (let k = 0; k < args.length; k++) {
      const a = args[k];
      const [flag, inline] = a.includes("=") ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a, undefined];
      const v = inline ?? args[k + 1];
      const shown = inline !== undefined ? a : `${a} ${v ?? ""}`.trim();
      if (flag === "--min-release-age" && shortens(v)) hits.push(shown);
      if (flag === "--before" && beforeShortens(v, now)) hits.push(shown);
    }
    //   npm config|c|conf set|delete|rm|unset <key> …, and npm set <key> … / npm の設定の書き換え
    if (cmd !== "npm") continue;
    const rest = args.filter((a) => !a.startsWith("-"));
    const [verb, keys, prefix] = ["config", "c", "conf"].includes(rest[0]) ? [rest[1], rest.slice(2), `npm ${rest[0]} ${rest[1]}`]
      : rest[0] === "set" ? ["set", rest.slice(1), "npm set"] : [undefined, [], ""];
    for (let k = 0; k < keys.length; k++) {
      const [key, inline] = keys[k].includes("=") ? [keys[k].slice(0, keys[k].indexOf("=")), keys[k].slice(keys[k].indexOf("=") + 1)] : [keys[k], undefined];
      const isAge = key === "min-release-age" || key === "min_release_age";
      const isBefore = key === "before";
      if (!isAge && !isBefore) continue;
      const v = inline ?? keys[k + 1];
      if (verb === "delete" || verb === "rm" || verb === "unset") hits.push(`${prefix} ${key}`);
      else if (verb === "set" && (isAge ? shortens(v) : beforeShortens(v, now))) hits.push(`${prefix} ${keys[k]}${inline === undefined && v !== undefined ? " " + v : ""}`);
    }
  }
  return hits;
}

export interface Verdict { decision: "pass" | "deny" | "skip"; rule: "not_npm_age" | "allow_npm" | "npm_age_bypass"; hits?: string[] }

/** The gate's verdict for one tool call / 道具の呼び出し 1 回への門の判定 */
export function judge(tool: string, input: Record<string, unknown>, transcript: string[], now: number = Date.now()): Verdict {
  if (tool !== "Bash" || typeof input.command !== "string") return { decision: "skip", rule: "not_npm_age" };
  let hits: string[];
  //   Nesting too deep to read (thousands of eval or heredoc levels) is stopped as a form, not as a crash / 読めないほど深い入れ子は、落ちたのでなく形として止める
  try { hits = bypasses(input.command, now); } catch (e) {
    if (!(e instanceof RangeError)) throw e;
    hits = [NESTED_TOO_DEEP];
  }
  if (!hits.length) return { decision: "skip", rule: "not_npm_age" };
  if (lastUserText(transcript).includes(ALLOW_WORD)) return { decision: "pass", rule: "allow_npm", hits };
  return { decision: "deny", rule: "npm_age_bypass", hits };
}
