// list-guard — **a gate that lets a person choose: the AI writes only what is on a list a person decided.**
// list-guard —— **人が選ぶ門: AI が書けるのは、人が決めた一覧に載っているものだけ。**
//
//   The list (MAYNAE_LIST, a JSON file a person keeps) says two things:
//     watch   a regular expression that finds the things the list is about in a file's text; its first group (or the whole match when it
//             has none) is the thing
//     items   the things a person chose
//   For a Write or an Edit, the gate builds the file's text before and after the call and counts each watched thing in both. A thing that is
//   **not on the list and appears more often after the call** stops the call. Only an increase stops: a file that already holds an unlisted
//   thing can still be edited elsewhere.
//   一覧（MAYNAE_LIST。人が持つ JSON の file）は 2 つを決める:
//     watch   file の中から、一覧が扱うものを見つける正規表現。最初の組（組が無ければ当たり全体）がそのもの
//     items   人が選んだもの
//   Write と Edit について、書く前と書いた後の file の中身を組み立て、見張るものをそれぞれ数える。**一覧に無く、書いた後に回数が増える**ものが
//   あれば止める。止めるのは増えるときだけ（一覧に無いものをすでに含む file でも、ほかの所は直せる）。
//
//   **The list is read-only for the AI.** Any Write, Edit or NotebookEdit of the list file, and a Bash command that names it with a write
//   form, is stopped. No word lets it pass: a person edits the list by hand.
//   **一覧は AI にとって読むだけ。** 一覧の file への Write・Edit・NotebookEdit と、一覧の名前と書く形を含む Bash は止める。通す語は無い
//   （一覧を直すのは人の手）。
//
//   Sleeps when MAYNAE_LIST is not set (one idle row per write, so "stopped 0 times" is not read as "looked and found nothing").
//   When it is set but cannot be read or is malformed, the gate tells so after the call and does not stop.
//   MAYNAE_LIST の設定が無いときは寝る（書き込みごとに idle の行を 1 つ。「止めた 0 回」を「見て何も無かった」と読まないように）。
//   設定があるのに読めない・形が違うときは、止めずに結果へ 1 行添えて知らせる。
//
//   Not seen: what a Bash command writes into other files (the gate cannot know the text before it is written), and NotebookEdit's cells.
//   The gate's own files are not guarded: a person who can change the plugin can change the gate.
//   見ないもの: Bash がほかの file に書く中身（書く前に中身を知れない）と、NotebookEdit の cell。門そのものの file は守らない。
//
//   The decision log keeps counts only, never the things themselves (the stop message names them, for the AI to fix the write).
//   判定の記録には数だけを書き、もの自体は書かない（止める文には名前を出す。AI が書き込みを直せるように）。
import { lstatSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { deny, isEntry, recorder, run, text, type Payload } from "./lib/gate.mts";

const HOOK = "list-guard";

export const DECISIONS = [
  "crash",   // the mechanism could not do its work / 機構が仕事をできなかった
  "deny",    // stopped / 止めた
  "idle",    // the premise does not hold (no list set, or unreadable) / 前提が立たない（一覧の設定が無い・読めない）
  "note",    // counted only (not judged) / 数えただけ（判定していない）
  "pass",    // judged and passed / 判定して通した
  "skip",    // out of scope (not judged) / 管轄外（判定しなかった）
] as const;
export const RULES = [
  "clear",             // nothing unlisted was added / 一覧に無いものは増えていない
  "unlisted",          // something not on the list was added / 一覧に無いものが増える
  "list_readonly",     // a write to the list itself / 一覧そのものへの書き込み
  "no_list",           // MAYNAE_LIST is not set / MAYNAE_LIST の設定が無い
  "list_unreadable",   // set, but cannot be read or is malformed / 設定があるのに読めない・形が違う
  "not_applied",       // an Edit that cannot apply (old_string not found) / 当てられない Edit（old_string が無い）
  "not_write",         // not a write this gate reads / この門が読む書き込みでない
  "undeclared",        // a spelling outside the declaration / 宣言に無い綴りが来たとき
  "decision_undeclared",
  "hook_crashed",
] as const;
export const record = recorder(HOOK, DECISIONS, RULES);

export interface List { watch: RegExp; items: Set<string> }

/** NFKC, then drop whitespace, so a re-spaced or full-width copy is the same thing / NFKC で正規化し空白を落とす（空白や全角の違いを同じものと読む） */
export function normalize(s: string): string {
  return s.normalize("NFKC").replace(/\s/gu, "");
}

/** Read the list. Throws with a reason when it cannot be read or does not have the expected shape /
 *  一覧を読む。読めない・形が違うときは理由つきで例外 */
export function parseList(raw: string): List {
  const v = JSON.parse(raw) as unknown;
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("the list is not a JSON object");
  const o = v as Record<string, unknown>;
  if (typeof o.watch !== "string" || !o.watch) throw new Error('"watch" is not a non-empty string');
  if (!Array.isArray(o.items) || !o.items.every((x) => typeof x === "string")) throw new Error('"items" is not a list of strings');
  return { watch: new RegExp(o.watch, "gu"), items: new Set((o.items as string[]).map(normalize)) };
}

/** How often each watched thing appears in the text / 見張るものが、文の中に何回現れるか */
export function countWatched(s: string, watch: RegExp): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of s.matchAll(watch)) {
    const v = m.length > 1 ? m[1] : m[0];
    if (v === undefined || v === "") continue;
    const k = normalize(v);
    if (k) out.set(k, (out.get(k) ?? 0) + 1);
  }
  return out;
}

/** The things not on the list that appear more often after the call, sorted / 一覧に無く、書いた後に回数が増えるもの（並べて返す） */
export function raisedUnlisted(before: string, after: string, list: List): string[] {
  const b = countWatched(before, list.watch), a = countWatched(after, list.watch);
  return [...a].filter(([k, n]) => !list.items.has(k) && n > (b.get(k) ?? 0)).map(([k]) => k).sort();
}

/** The file's text after a Write or an Edit, or null when the call is not one the gate reads (or the Edit cannot apply) /
 *  Write・Edit の後の file の中身。門が読まない呼び出し（または当てられない Edit）なら null */
export function textAfter(tool: string, input: Record<string, unknown>, before: string | null): string | null {
  if (tool === "Write") return typeof input.content === "string" ? input.content : null;
  if (tool !== "Edit" || before === null) return null;
  const from = input.old_string, to = input.new_string;
  if (typeof from !== "string" || typeof to !== "string" || from === "") return null;
  //   Slices, not String.replace: a `$&` in new_string would otherwise be expanded / String.replace でなく切り貼り（new_string の `$&` が展開されないように）
  if (input.replace_all === true) return before.split(from).join(to);
  const i = before.indexOf(from);
  return i < 0 ? null : before.slice(0, i) + to + before.slice(i + from.length);
}

/** The path with its existing ancestors resolved (realpath), lowercased: a path through a symlink, or one that differs only in case on a
 *  case-insensitive disk, reads as the same file. The file itself need not exist /
 *  在る祖先まで realpath で解き、小文字にそろえた道（symlink を通る道や、大文字小文字だけ違う道も同じ file と読む）。file そのものは無くてよい */
export function real(path: string): string {
  let p = resolve(path === "~" || path.startsWith("~/") ? homedir() + path.slice(1) : path);
  let head = p, rest = "";
  for (let hops = 0; ;) {
    try { return join(realpathSync(head), rest).toLowerCase(); } catch { /* not there yet / まだ無い */ }
    let link = "";
    try { if (lstatSync(head).isSymbolicLink()) link = readlinkSync(head); } catch { /* not there / 無い */ }
    if (link && hops++ < 40) {   // a link whose target is missing: follow it (at most 40, against a loop) / 先の無い link は辿る（輪に備えて 40 回まで）
      p = join(resolve(dirname(head), link), rest);
      head = p; rest = "";
      continue;
    }
    const up = dirname(head);
    if (up === head) return p.toLowerCase();
    rest = rest ? join(basename(head), rest) : basename(head);
    head = up;
  }
}

//   Write forms of a shell command / シェルの命令の書く形
const WRITE_FORMS = [
  /\b(tee|sponge|truncate|install|rsync|unlink|shred)\b/, /\bsed\b.*\s(-[a-zA-Z]*i|--in-place)\b/, /\bperl\b.*\s-[a-zA-Z]*i/,
  /\b(mv|cp|rm|ln)\s/, /\bdd\b.*\bof=/, /\s--write\b/,
  /\bgit\s+(checkout|restore|rm|mv|reset|stash|apply|am|cherry-pick|revert)\b/,
  /\b(writeFile|writeFileSync|appendFile|appendFileSync|copyFile|copyFileSync|cpSync|rename|renameSync|unlink|unlinkSync|rmSync|truncateSync)\s*\(/,
  /\bopen\([^)]*['"][wax]b?\+?['"]/, /\.(write_text|write_bytes|write|unlink|rename|replace|touch)\(/, /\bjson\.dump\(/,
  /\b(shutil\.(copy\w*|move|rmtree)|os\.(remove|unlink|rename|replace))\(/,
];

/** Whether a Bash command writes the list: it names the list's file and has a write form, or redirects into it /
 *  Bash の命令が一覧を書くか: 一覧の file の名前と書く形を含むか、そこへ書き出すか */
export function bashWritesList(cmd: string, listPath: string): boolean {
  const name = basename(listPath);
  if (!name || !cmd.includes(name)) return false;
  if (WRITE_FORMS.some((re) => re.test(cmd))) return true;
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`>{1,2}\\s*["']?[^\\s;&|"']*${esc}`).test(cmd);
}

/** The file's text, or null when it does not exist. Other errors throw (the gate closes) / file の中身。無ければ null。ほかの誤りは例外（門は閉じる） */
function readOrNull(p: string): string | null {
  try { return readFileSync(p, "utf8"); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

const SHOWN = 5;
const cut = (s: string, n: number): string => { const a = Array.from(s); return a.length > n ? a.slice(0, n).join("") + "…" : s; };

function main(d: Payload): void {
  const event = String(d.hook_event_name ?? "");
  const tool = String(d.tool_name ?? "");
  if (event !== "PreToolUse" || !["Bash", "Write", "Edit", "NotebookEdit"].includes(tool)) return;
  //   A broken tool_input falls and closes / 壊れた tool_input は落ちて閉じる
  if (d.tool_input && (typeof d.tool_input !== "object" || Array.isArray(d.tool_input))) throw new TypeError("tool_input is not an object");
  const inp = (d.tool_input || {}) as Record<string, unknown>;
  const listPath = process.env.MAYNAE_LIST || "";
  const base = typeof d.cwd === "string" && d.cwd ? d.cwd : process.cwd();
  const raw = String((tool === "Bash" ? "" : inp.file_path || inp.notebook_path) ?? "");
  const target = raw ? (isAbsolute(raw) || raw.startsWith("~") ? raw : join(base, raw)) : "";

  //   **The list itself, by any tool that writes**: always stopped / **一覧そのものへの書き込みは、書くどの道具でも**いつも止める
  if (listPath) {
    const hit = tool === "Bash" ? bashWritesList(String(inp.command ?? ""), listPath) : !!target && real(target) === real(listPath);
    if (hit) {
      record(d, "deny", "list_readonly", { tool });
      deny(text("list-guard.list_readonly", { file: basename(listPath) }));
      return;
    }
  }
  if (tool !== "Write" && tool !== "Edit") { record(d, "skip", "not_write", { tool }); return; }
  if (!listPath) { record(d, "idle", "no_list", { tool }); return; }

  let list: List;
  try {
    list = parseList(readFileSync(listPath, "utf8"));
  } catch (e) {
    record(d, "idle", "list_unreadable", { tool, why: (e instanceof Error ? e.message : String(e)).slice(0, 200) });
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: text("list-guard.list_unreadable") } }) + "\n");
    return;
  }
  const before = target ? readOrNull(target) : null;
  const after = textAfter(tool, inp, before);
  if (after === null) { record(d, "skip", "not_applied", { tool }); return; }
  const added = raisedUnlisted(before ?? "", after, list);
  if (!added.length) { record(d, "pass", "clear", { tool }); return; }
  record(d, "deny", "unlisted", { tool, n: added.length });
  const named = added.slice(0, SHOWN).map((x) => "`" + cut(x, 60) + "`").join(", ") + (added.length > SHOWN ? ` (+${added.length - SHOWN})` : "");
  deny(text("list-guard.unlisted", { items: named }));
}
export { main };

if (isEntry(import.meta.url)) await run(HOOK, main);
