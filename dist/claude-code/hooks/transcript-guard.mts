// transcript-guard — **do not let the AI write into the conversation transcript** (2026-11-23, the owner's decision).
// transcript-guard —— **会話の記録に、AI に書かせない**（2026-11-23、オーナーの決め）。
//
//   Why: the gates read the user's words (`allow DISCARD`, a standing allow with an end date, `allow NPM` and the rest) from the transcript
//   (~/.claude/projects/<folder>/<session>.jsonl). Only Claude Code writes it. A line the AI appends there in the user's shape would be read
//   as the user's word, and since 2026-11-22 the standing allow is read from the whole transcript, not only its tail.
//   なぜ要るか: 門は利用者の一言（`allow DISCARD`・期限つきの許し・`allow NPM` など）を会話の記録から読む。記録を書くのは Claude Code だけ。
//   AI が利用者の形の行を書き足すと、それが利用者の一言として読まれる。11-22 からは期限つきの許しを記録の全体から読む。
//
//   Stops   Write / Edit / NotebookEdit to a .jsonl under a transcript folder (~/.claude/projects, $CLAUDE_CONFIG_DIR/projects and the
//           folder of this session's transcript_path); a Bash command that writes one: a redirection or tee to it; sed -i / perl -i,
//           truncate, rm, unlink, shred, dd of= on it; mv of it or of a .jsonl into the folder; cp / install / ln / rsync / ditto into the
//           folder (except a memory/ folder); python / node / perl / ruby with inline code naming the folder and a write call
//           a shell's -c, eval, a wrapper's command and a link's target are read too; mv from outside into the folder and rm of a folder stop
//   Passes  reads (cat, grep, tail, a copy out of the folder, python that only opens to read), memory/*.md, a folder renamed inside the folder
//   Skips   a call that names neither the folder nor .jsonl (recorded as skip, for the denominator)
//   止める  記録の置き場（~/.claude/projects・$CLAUDE_CONFIG_DIR/projects・この会話の transcript_path の置き場）の .jsonl への
//           Write・Edit・NotebookEdit。それを書く Bash: そこへのリダイレクトや tee、そこへの sed -i・perl -i・truncate・rm・unlink・shred・dd of=、
//           それの mv・.jsonl をそこへ mv、置き場への cp・install・ln・rsync・ditto（memory/ は除く）、置き場の名と書く関数を含む
//           python・node・perl・ruby の 1 行のコード
//           殻の -c・eval・包む命令の後ろ・リンクの先も読む。外から置き場への mv と folder の rm も止める
//   通す    読むだけ（cat・grep・tail・置き場の外への写し・読むだけの python）、memory/*.md、置き場の中での folder の名の変更
//   見ない  置き場の名も .jsonl も無い呼び出し（判定の記録に skip と書く。分母のため）
//
//   No word lets a stop pass: Claude Code alone writes the transcript, and a session folder is moved as a whole (which passes).
//   Limits: a path held in a variable other than $HOME, and a script file that writes it (python3 x.py), are not seen.
//   通す語は無い: 記録を書くのは Claude Code だけで、会話の folder を移すときは folder ごと動かす（それは通る）。
//   限界: $HOME 以外の変数に入れた道と、記録を書く script の file（python3 x.py）は見えない。
//   If the gate itself fails, it closes (denies), as every gate does (lib/gate.mts run).
//   門そのものが落ちたら閉じる（止める）。どの門も同じ（lib/gate.mts の run）。
// 発見者: Claude（2026-11-22、期限つきの許しを記録の全体から読む直しの査読で、記録に書き足す道が残ると気づいた）／決め: 利用者（2026-11-23）
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, posix, resolve } from "node:path";
import { HEREDOC, deny, isEntry, recorder, run, segments, textOr } from "./lib/gate.mts";

const HOOK = "transcript-guard";

export const DECISIONS = ["crash", "deny", "pass", "skip"] as const;
export const RULES = ["not_transcript", "transcript_write", "hook_crashed", "undeclared", "decision_undeclared"] as const;
export const record = recorder(HOOK, DECISIONS, RULES);   // exported for the contract test (undeclared names) / 契約試験が宣言に無い名前を払い出すため

const low = (p: string) => posix.normalize(p.replace(/\\/g, "/")).toLowerCase().replace(/\/+$/u, "");

/** The transcript folders, lower case without a trailing slash, real paths too / 記録の置き場（小文字・末尾の / 無し。実の道も） */
export function roots(transcriptPath: unknown, env: Record<string, string | undefined> = process.env): string[] {
  const out = new Set<string>();
  const add = (p: string) => {
    out.add(low(p));
    try { out.add(low(realpathSync(p))); } catch { /* not there / 無い */ }
  };
  add(join(homedir(), ".claude", "projects"));
  if (env.CLAUDE_CONFIG_DIR) add(join(env.CLAUDE_CONFIG_DIR, "projects"));
  //   The folder of this session's transcript: <projects>/<folder>/<session>.jsonl / この会話の記録の置き場
  if (typeof transcriptPath === "string" && transcriptPath && basename(dirname(dirname(transcriptPath))) === "projects") add(dirname(dirname(transcriptPath)));
  return [...out];
}

const expand = (w: string): string => w.replace(/^~(?=$|\/)/u, homedir()).replace(/^\$\{?HOME\}?(?=$|\/)/u, homedir());
const rawAbs = (w: string, cwd: string): string => { const e = expand(w); return isAbsolute(e) ? resolve(e) : resolve(cwd, e); };
/** The real path of the longest part that exists, with the rest put back (a link into the folder is seen; review, 2026-11-23) /
 *  在る所までを実の道に直し、残りを足し戻す（置き場を指すリンクも見る。査読、2026-11-23） */
function realOf(p: string): string {
  let head = p, rest = "";
  for (let n = 0; n < 64 && head !== dirname(head); n++) {
    try { return join(realpathSync(head), rest); } catch { rest = rest ? join(basename(head), rest) : basename(head); head = dirname(head); }
  }
  return p;
}
/** The path as written and as real, both lower case / 書いたままの道と実の道（どちらも小文字） */
const absOf = (w: string, cwd: string): string[] => { const r = rawAbs(w, cwd); return [low(r), low(realOf(r))]; };
const under = (as: readonly string[], rs: readonly string[]): boolean => as.some((a) => rs.some((r) => a.startsWith(r + "/")));
const GLOB = /[*?[{]/u;
//   Behind a variable this gate cannot expand, the literal folder name / 展開できない変数の後ろは、置き場の名を字で見る
const LITERAL = /\$.*\.claude\/projects\//iu;
//   A glob in the middle of a path under the home that may reach the folder (`~/.claude/proj*/…`) / 家の下で置き場に届きうる途中の glob
const homeGlob = (w: string): boolean => GLOB.test(w) && low(expand(w)).startsWith(low(homedir()) + "/.c");

/** Inside <projects>/<folder>/memory/, as written and as real, with no way out: no `..`, no .jsonl, no glob in the folder's name (a brace
 *  there may name another place), no variable in the directory. A sed expression read as a word there is not a glob that reaches a transcript
 *  (2026-12-22: `cd …/memory && sed -i 's/^- \[x\]…/' MEMORY.md` was stopped) /
 *  <projects>/<folder>/memory/ の中（書いたままの道も実の道も）で、外へ出る道が無い物: `..`・.jsonl・folder の名の glob（波括弧は別の所も
 *  名指せる）・今いる所の変数が無い。そこで語として読んだ sed の式は、記録に届く glob ではない */
function inMemory(w: string, cwd: string, rs: readonly string[]): boolean {
  if (w.includes("..") || cwd.includes("$")) return false;
  return absOf(w, cwd).every((a) => !a.includes(".jsonl") && rs.some((r) => a.startsWith(r + "/") && /^[^/*?[{]+\/memory\/./u.test(a.slice(r.length + 1))));
}
/** A transcript file (or a glob that may reach one) / 記録の file（か、それに届きうる glob） */
function isLog(w: string, cwd: string, rs: readonly string[]): boolean {
  if (inMemory(w, cwd, rs)) return false;
  if (LITERAL.test(w) && /\.jsonl$|\*$/iu.test(w)) return true;
  if (homeGlob(w) && /\.jsonl\}?$|\*\}?$/iu.test(w)) return true;
  const as = absOf(w, cwd);
  return under(as, rs) && (as.some((a) => a.endsWith(".jsonl")) || GLOB.test(w));
}
/** One of the transcript folders itself / 記録の置き場そのもの */
const atRoot = (w: string, cwd: string, rs: readonly string[]): boolean => absOf(w, cwd).some((a) => rs.includes(a));
/** A place inside the transcript folders other than memory/ / 記録の置き場の中で memory/ でない所 */
function intoFolder(w: string, cwd: string, rs: readonly string[]): boolean {
  if (LITERAL.test(w) || homeGlob(w)) return true;
  const as = absOf(w, cwd);
  return under(as, rs) && !as.some((a) => a.includes("/memory/") || a.endsWith("/memory"));
}

const WRAPPERS = new Set(["sudo", "doas", "env", "command", "builtin", "nohup", "time", "exec", "nice", "ionice", "timeout", "gtimeout", "caffeinate", "xargs", "stdbuf", "chronic"]);
//   Wrapper options that take a value, per wrapper / 包む命令ごとの、値を取る旗
const WRAP_VALUE: Record<string, string[]> = {
  sudo: ["-u", "-g", "-C", "-p", "-U", "-h", "-r", "-t"], doas: ["-u", "-C"], env: ["-u", "-C", "-S", "-P"], nice: ["-n"],
  ionice: ["-c", "-n", "-p"], timeout: ["-s", "-k"], gtimeout: ["-s", "-k"], xargs: ["-I", "-L", "-n", "-P", "-d", "-E", "-s", "-a"],
  stdbuf: ["-i", "-o", "-e"],
};
const ANY_ARG = new Set(["tee", "truncate", "rm", "unlink", "shred", "sponge", "patch", "touch"]);
const MOVERS = new Set(["mv", "gmv"]);
const COPIERS = new Set(["cp", "gcp", "install", "ginstall", "ln", "gln", "rsync", "ditto", "scp"]);
const SHELLS = new Set(["bash", "sh", "zsh", "dash", "ksh", "fish"]);
const INTERP = /^(python[0-9.]*|node|bun|deno|perl|ruby|php|osascript)$/u;
/** Whether an argument starts inline code (`-c`, `-e`, `-Ic`, `--eval=…`, deno's `eval`) / 1 行のコードを始める引数か */
const codeFlag = (a: string): boolean => /^-[A-Za-z]*[ceE]$/u.test(a) || a === "--eval" || a === "-p" || a === "eval" || /^--eval=/u.test(a);
//   Write calls in inline code (Python, JS, Perl, Ruby, PHP). Bounded, so a long command cannot slow the gate (review, 2026-11-23) /
//   1 行のコードの書く呼び出し。長さに上限を置く（長い命令で門を遅くさせない。査読、2026-11-23）
const WRITE_CODE = new RegExp([
  String.raw`\bopen\s*\([^,()]{0,300},\s*(?:mode\s*=\s*)?['"][rbt]*[wax+]`,
  String.raw`\bopen\s*\([^()]{0,300}?['"]\+?(?:>>?|\+<)`,
  String.raw`\b(?:appendFile|writeFile|appendFileSync|writeFileSync|createWriteStream|openSync|writeSync|copyFile|copyFileSync|cpSync|rename|renameSync|rmSync|unlink|unlinkSync|truncate|truncateSync|symlink|symlinkSync|write_text|write_bytes|file_put_contents|fopen|IO\.write|File\.write|File\.open)\b`,
  String.raw`\b(?:shutil\.(?:copy\w*|move|rmtree)|os\.(?:open|write|remove|unlink|rename|replace|symlink))\b`,
].join("|"), "u");
const REDIRECT = /^(?:[0-9]*|&)(?:>{1,2}|<>)[|&]?$/u;
//   Code that names the folder (a string or a join of its parts) / 置き場を名指すコード（字か、部品の join）
const namesFolder = (code: string, rs: readonly string[]): boolean =>
  /\.claude\W{1,8}projects/iu.test(code) || rs.some((r) => code.toLowerCase().includes(r));
/** Inline code with the paths into a memory/ folder taken out, so only another place in the folder counts as naming it. Left as it is when the
 *  code has .jsonl or a way up out of memory/ / 1 行のコードから memory/ への道を除く（置き場の別の所を名指すときだけ当てる）。
 *  .jsonl か、memory/ から上へ出る形があれば、除かずに見る */
function withoutMemory(code: string, rs: readonly string[]): string {
  if (/\.jsonl|\.\.|\bdirname\b|\bpardir\b|\.parents?\b/iu.test(code)) return code;
  const at = ["\\.claude/projects", ...rs.map((r) => r.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"))].sort((a, b) => b.length - a.length).join("|");
  return code.replace(new RegExp(`(?:${at})/[^/\\s'"\`*?{[]+/memory(?=[/'"\`\\s]|$)`, "giu"), "");
}
const bodies = (cmd: string): string => [...cmd.matchAll(HEREDOC)].map((m) => m[3]).join("\n");

/** The words of a Bash command that write a transcript (empty: none) / Bash の命令の中で、記録に書く語（空なら無い） */
export function bashHits(cmd: string, cwd: string, rs: readonly string[], depth = 0): string[] {
  const hits: string[] = [];
  //   Too deep to read: close when it names the folder / 読めないほど深い: 置き場を名指せば閉じる
  if (depth > 4) return namesFolder(cmd, rs) || /\.jsonl/iu.test(cmd) ? ["(nested too deep / 入れ子が深すぎる)"] : [];
  //   Process substitution: read what is inside as a command of its own / プロセス置換の中は、それだけで命令として読む
  for (const m of cmd.matchAll(/[<>]\(([^()]{0,4000})\)/gu)) hits.push(...bashHits(m[1], cwd, rs, depth + 1));
  const segs = segments(cmd, { newline: true, nested: true });
  if (segs === null) {
    //   Unreadable: close when it names a transcript and looks like a write / 読めない: 記録を名指し、書く形に見えれば閉じる
    return namesFolder(cmd, rs) && /(>|\btee\b|\bsed\b.*-i|\b(mv|cp|rm|ln|truncate)\b|\bwrite)/u.test(cmd) ? ["(unreadable / 読めない命令)"] : [];
  }
  let here = cwd;
  for (const seg of segs) {
    //   Redirections: the word after > or >> is a write target / リダイレクトの先は書く先
    const words: string[] = [];
    for (let i = 0; i < seg.length; i++) {
      if (REDIRECT.test(seg[i])) {
        const t = seg[i + 1];
        if (t !== undefined && t !== "&" && !/^&?[0-9-]$/u.test(t) && isLog(t, here, rs)) hits.push(`${seg[i]} ${t}`);
        i += 1;
        continue;
      }
      if (seg[i] === "<" || seg[i] === "<<<" || seg[i] === "<<" || seg[i] === "<<-") { i += 1; continue; }
      words.push(seg[i]);
    }
    //   Assignments and wrappers with their options are not the command's name / 代入と包む命令（とその旗）は命令の名ではない
    let k = 0, viaXargs = false;
    while (k < words.length) {
      if (/^[A-Za-z_][A-Za-z0-9_]*=/u.test(words[k])) { k += 1; continue; }
      const w = basename(words[k]);
      if (!WRAPPERS.has(w)) break;
      if (w === "xargs") viaXargs = true;
      k += 1;
      while (k < words.length && (words[k].startsWith("-") || /^[A-Za-z_][A-Za-z0-9_]*=/u.test(words[k]) || /^[0-9.]+[smhd]?$/u.test(words[k]))) {
        k += (WRAP_VALUE[w] ?? []).includes(words[k]) ? 2 : 1;
      }
    }
    const name = basename(words[k] ?? "");
    const args = words.slice(k + 1);
    const plain = args.filter((a) => !a.startsWith("-"));
    //   xargs takes the paths from its input, which this gate cannot see: a writing command behind it closes when the command names the folder /
    //   xargs は道を入力から取り、門には見えない: その後ろの書く命令は、命令が置き場を名指せば閉じる
    if (viaXargs && (ANY_ARG.has(name) || MOVERS.has(name) || COPIERS.has(name) || ["sed", "gsed", "perl", "dd"].includes(name)) && (namesFolder(cmd, rs) || /\.jsonl/iu.test(cmd))) {
      hits.push(`xargs ${name}`);
      continue;
    }
    const optVal = (...flags: string[]): string[] => args.flatMap((a, j) => flags.includes(a) ? [args[j + 1] ?? ""]
      : flags.filter((f) => f.startsWith("--") && a.startsWith(f + "=")).map((f) => a.slice(f.length + 1)));
    if (name === "cd" || name === "pushd") { here = rawAbs(plain[0] ?? "~", here); continue; }
    if (SHELLS.has(name) || name === "eval") {
      //   A shell's -c text, eval's words, or a heredoc fed to the shell: read as a command / 殻の -c・eval の語・殻に流す heredoc を命令として読む
      const i = args.findIndex((a) => /^-[A-Za-z]*c$/u.test(a));
      const inner = name === "eval" ? args.join(" ") : i >= 0 ? (args[i + 1] ?? "") : plain.length === 0 ? bodies(cmd) : "";
      if (inner) hits.push(...bashHits(inner, here, rs, depth + 1));
      continue;
    }
    if (ANY_ARG.has(name)) {
      for (const a of plain) if (isLog(a, here, rs) || (name === "rm" && (intoFolder(a, here, rs) || atRoot(a, here, rs)))) hits.push(`${name} ${a}`);
      continue;
    }
    if (name === "sed" || name === "gsed" || name === "perl") {
      if (args.some((a) => (/^-[a-zA-Z]*i/u.test(a) && !a.startsWith("-M")) || a.startsWith("--in-place"))) for (const a of plain) if (isLog(a, here, rs)) hits.push(`${name} -i ${a}`);
    }
    if (name === "dd") { for (const a of args) if (a.startsWith("of=") && isLog(a.slice(3), here, rs)) hits.push(`dd ${a}`); continue; }
    //   Commands that write to the file named by an option / 旗で名指した file に書く命令
    for (const v of optVal("-o", "--output", "-O", "--output-document")) {
      if (["sort", "gsort", "curl", "wget", "uniq", "shuf"].includes(name) && v && isLog(v, here, rs)) hits.push(`${name} -o ${v}`);
    }
    if ((name === "uniq") && plain.length > 1 && isLog(plain[plain.length - 1], here, rs)) hits.push(`uniq → ${plain[plain.length - 1]}`);
    //   Unpacking into the folder / 置き場の中へ展開する
    if (["tar", "gtar", "bsdtar", "unzip", "ditto", "7z"].includes(name)) {
      for (const v of optVal("-C", "--directory", "-d")) if (v && intoFolder(v, here, rs)) hits.push(`${name} → ${v}`);
    }
    if (name === "find" && args.some((a) => ["-delete", "-exec", "-execdir", "-ok", "-fprint"].includes(a)) && plain.some((a) => intoFolder(a, here, rs) || isLog(a, here, rs) || atRoot(a, here, rs))) {
      hits.push(`find ${plain[0] ?? ""}`);
    }
    if (["awk", "gawk", "mawk", "nawk"].includes(name) && args.some((a) => /[>|]/u.test(a) && (namesFolder(a, rs) || /\.jsonl/iu.test(a)))) hits.push(`${name} (code / コード)`);
    if (MOVERS.has(name)) {
      //   A transcript moved, or something from outside put into the folder (a whole session folder renamed inside it passes) /
      //   記録を動かすか、外の物を置き場に入れる（置き場の中で folder の名を変えるのは通す）
      const tIdx = args.findIndex((a) => a === "-t" || a === "--target-directory");
      const dest = tIdx >= 0 ? args[tIdx + 1] : plain[plain.length - 1];
      const srcs = tIdx >= 0 ? plain.filter((a) => a !== dest) : plain.slice(0, -1);
      for (const a of plain) if (isLog(a, here, rs) || atRoot(a, here, rs)) hits.push(`${name} ${a}`);
      if (dest !== undefined && srcs.length && intoFolder(dest, here, rs) && srcs.some((a) => !intoFolder(a, here, rs))) hits.push(`${name} → ${dest}`);
      continue;
    }
    if (COPIERS.has(name)) {
      const tIdx = args.findIndex((a) => a === "-t" || a === "--target-directory");
      const dest = tIdx >= 0 ? args[tIdx + 1] : plain[plain.length - 1];
      if (dest !== undefined && plain.length > (tIdx >= 0 ? 0 : 1) && intoFolder(dest, here, rs)) hits.push(`${name} → ${dest}`);
      //   A link that points into the folder lets a later write in the same command reach it / 置き場を指すリンクは、同じ命令の後の書き込みを届かせる
      if ((name === "ln" || name === "gln") && plain.some((a) => intoFolder(a, here, rs) || isLog(a, here, rs))) hits.push(`${name} ${plain.join(" ")}`);
      continue;
    }
    if (INTERP.test(name)) {
      //   Inline code, or a heredoc fed to the interpreter (segments masks heredoc bodies, so take them from the command) /
      //   1 行のコードか、解釈器に流す heredoc（segments は heredoc の本文を伏せるので、命令から取り出す）
      const i = args.findIndex(codeFlag);
      const eq = i >= 0 && args[i].startsWith("--eval=") ? args[i].slice(7) : null;
      const whole = eq ?? (i >= 0 ? (args[i + 1] ?? "") : plain.length === 0 || plain[0] === "-" || args.includes("-") ? bodies(cmd) : "");
      const code = withoutMemory(whole, rs);
      if (code && namesFolder(code, rs) && WRITE_CODE.test(code)) hits.push(`${name} (code / コード)`);
    }
  }
  return hits;
}

/** The hits of one tool call (empty: pass) / 道具の呼び出し 1 回の当たり（空なら通す） */
export function callHits(tool: string, inp: Record<string, unknown>, cwd: string, rs: readonly string[]): string[] {
  if (tool === "Bash") return typeof inp.command === "string" ? bashHits(inp.command, cwd, rs) : [];
  const p = inp.file_path ?? inp.notebook_path;
  return typeof p === "string" && p && under(absOf(p, cwd), rs) && absOf(p, cwd).some((a) => a.endsWith(".jsonl")) ? [p] : [];
}

async function main(d: Record<string, unknown>): Promise<void> {
  const tool = String(d.tool_name ?? "");
  if (d.hook_event_name !== "PreToolUse" || !["Bash", "Write", "Edit", "NotebookEdit"].includes(tool)) return;
  const inp = (d.tool_input && typeof d.tool_input === "object" ? d.tool_input : {}) as Record<string, unknown>;
  const rs = roots(d.transcript_path);
  const hits = callHits(tool, inp, String(d.cwd || process.cwd()), rs);
  if (!hits.length) { record(d, "skip", "not_transcript", { tool }); return; }
  record(d, "deny", "transcript_write", { tool, hits });
  deny(textOr("**会話の記録（~/.claude/projects の .jsonl）に書く呼び出しです。**\n\n当たった所: {{hits}}\n\n記録を書くのは Claude Code だけです。門は利用者の一言を記録から読むので、AI が行を書き足すと利用者の一言を作れてしまいます。記録を読むだけの呼び出しは通ります。",
    "transcript-guard.transcript_write", { hits: hits.join(" ／ ") }));
}

export { main };   // for the checks / 試験のため

//   Run only as the entry (lib/gate.mts compares the real paths). A crash closes (lib/gate.mts run)
//   入口のときだけ走る（実の道で比べるのは lib/gate.mts）。落ちたら閉じる（lib/gate.mts の run）
if (isEntry(import.meta.url)) await run(HOOK, main);
