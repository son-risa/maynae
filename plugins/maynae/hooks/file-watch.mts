// file-watch — **notice a named file that a tool changed, and keep stopping until it is put back.**
// file-watch —— **名指しした file を道具が書き換えたら気づき、戻すまで止め続ける。**
//
//   Why. A repository can keep a record that the AI must not change on its own: a list of promises, a ledger of decisions. A gate that
//   reads the tool's input before it runs cannot see every way a file is written (a script, a redirection, a tool of another plugin).
//   This gate does not read the input at all: it takes the file's fingerprint before the tool and again after it, and if it changed,
//   it stops. **It never judges the content** (better or worse is not its question); it only asks whether the file changed and whether
//   there is a reason to let the change stand.
//   なぜ。repo には、AI が自分で変えてはいけない記録がある（約束の一覧・決めの台帳など）。道具の入力を走る前に読む門は、file が書かれる
//   道をすべては見られない（台本・リダイレクト・ほかの plugin の道具）。この門は入力を読まない。道具の前と後で file の指紋を取り、変わっていれば
//   止める。**中身の良し悪しは判じない**。変わったかどうかと、その変化を認める理由があるかだけを見る。
//
//   Settings: in the repository's settings file at its root (maynae.json, or a name in MAYNAE_CONFIG_NAMES; the first that is a file):
//   設定: repo の根の設定 file（maynae.json か MAYNAE_CONFIG_NAMES の名前。先に在るもの）に書く:
//     {"file_watch": {"files": [".maynae-ledger/promises.json"], "allow_word": "allow LEDGER"}}
//   files are paths inside the repository. The settings file itself is watched too, so that removing a name from the list is seen.
//   allow_word defaults to "allow FILE". A repository without "file_watch" is not watched (everything passes).
//   files は repo の中の道。設定 file 自身も見張る（一覧から名前を消す書き換えも見えるように）。allow_word の既定は "allow FILE"。
//   "file_watch" の無い repo は見張らない（全部通す）。
//
//   Events / 行事:
//     PreToolUse:       the fingerprints (sha256) of the watched files and each repository's HEAD / 見張る file の指紋（sha256）と repo の HEAD を取る
//     PostToolUse:      take them again; a changed file stops (block) unless a reason lets it stand / 取り直す。変わった file は、認める理由が無ければ止める
//     UserPromptSubmit: take them again at the head of the turn (changes between turns are the person's) / ターンの頭で取り直す（ターンの間の変化は人の手）
//     Stop:             a file not put back, or changed outside a tool, stops the reply once (not on re-entry) /
//                       戻っていない file・道具の外で変わった file があれば、返事を 1 回止める（再入では止めない）
//   Reasons a change stands / 変化を認める理由:
//     restored:     the file is back to the content it had before / 前の中身に戻った
//     user_allowed: the person's own words in this turn hold the allow word (not Claude's text, not a tool's output) /
//                   そのターンの人自身の言葉に許す語がある（Claude の文・道具の出力は数えない）
//     git_moved:    HEAD moved and the file now equals HEAD's, a content already in the history before the move (a checkout of an older version) /
//                   HEAD が動き、file が HEAD の中身になっただけで、その中身が動く前の履歴に在った（前の版の checkout など）
//
//   Limits (written so nobody reads "not stopped" as "not changed") / 限界（「止めなかった」を「変わっていない」と読まないために）:
//     - Read-only tools (Read, Grep, Glob and the like) are not looked at. A tool on that list that does write is not seen in its window
//       (the Stop still sees the change). / 読むだけの道具は見ない。その一覧の道具が書いた場合、道具の窓では見えない（Stop では見える）。
//     - A process left running in the background that writes after the tool ended is seen only at the next tool or Stop, as a change
//       outside a tool. / 道具の後も後ろで走り続けて書く process は、次の道具か Stop で「道具の外の変化」として見える。
//     - A repository is found from the session's folder, the payload's cwd, the paths of file tools and absolute paths written in a Bash
//       command. A path built at run time (a variable, a relative path from a cd) in another repository is not found.
//       repo は、セッションの置き場・cwd・file の道具の道・Bash の命令に字で書かれた絶対の道から探す。走るときに組み立てた道（変数・cd の後の
//       相対の道）で別の repo を書いた場合は見つからない。
//     - A pull or merge that brings a new content of the file stops (the content was never in the history before); the person's word
//       lets it pass. / file の新しい中身を持ち込む pull・merge は止める（その中身は前の履歴に無い）。人の一言で通る。
//     - A rewrite and its putting back inside one tool call are not seen (the fingerprints match). / 1 回の道具の中で書き換えて戻した場合は見えない（指紋が同じ）。
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, normalize } from "node:path";
import { falsy, isEntry, PY_WS, recorder, run, stateDir, tailLines, text, type Payload } from "./lib/gate.mts";
import { lastUserText } from "./lib/turn.mts";

const HOOK = "file-watch";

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
  "not_applicable",     // another event, or a read-only tool / ほかの行事・読むだけの道具
  "not_watched",        // no repository here names a file to watch / 見張る file を名指す repo が無い
  "config_bad",         // the settings file cannot be read as JSON (nothing is watched in that repository) / 設定 file が JSON として読めない（その repo は見張らない）
  "snapshot",           // fingerprints taken / 指紋を取った
  "no_snapshot",        // after a tool, but its before was not taken / 道具の後だが、前の指紋が無い
  "unchanged",          // compared, nothing changed / 比べて、変わっていなかった
  "restored",           // a changed file is back to its content before / 変わった file が前の中身に戻った
  "user_allowed",       // the person's allow word / 人の許す語
  "git_moved",          // HEAD moved to a content already in the history / HEAD が履歴に在った中身へ動いた
  "unwatched_change",   // changed by a tool with no reason: stopped / 理由なく道具が変えた: 止めた
  "stop_unresolved",    // at the end of the reply, a file not put back: stopped / 返事の終わりに戻っていない file: 止めた
  "stop_reentry",       // the same, on re-entry: not stopped again / 同じだが再入: もう止めない
  "undeclared",            // a spelling outside the declaration / 宣言に無い綴りが来たとき
  "decision_undeclared",   // every gate declares the cross-cutting branches / 横断する枝は、どの門も宣言する
  "hook_crashed",
] as const;
export const record = recorder(HOOK, DECISIONS, RULES);   // exported for the tests / 試験が使うため

export const DEFAULT_WORD = "allow FILE";
//   Tools that do not change files (neither fingerprinted nor compared) / file を変えない道具（指紋も比べもしない）
export const READ_ONLY = new Set(["Read", "Grep", "Glob", "LS", "WebFetch", "WebSearch", "TodoWrite", "ToolSearch",
  "TaskOutput", "BashOutput", "ExitPlanMode"]);
const MAX_ROOTS = 8;            // repositories watched at once at most / 1 回に見張る repo の数の上限
const SNAP_TTL_MS = 3600_000;   // a before whose after never came (another gate stopped the call) is cleared after this / 後が来なかった控えを消すまで
const LOCK_WAIT_MS = 4000, LOCK_STALE_MS = 15_000;

type Fp = string | null;   // sha256, null when the file does not exist, "unreadable" when it cannot be read / 無い file は null、読めない file は "unreadable"
type Watch = { root: string; rel: string; word: string };
type Waiting = { before: Fp; tool: string; root: string; rel: string; word: string };
type State = { seen: Record<string, Fp>; heads: Record<string, string | null>; pending: Record<string, Waiting>; roots: string[] };

// ---- the repositories and their settings / repo と設定 ----

//   MAYNAE_CONFIG_NAMES adds names (comma-separated) next to maynae.json; a name with "/" or ".." is dropped (a name at the root, not a path),
//   the same reading as branch-guard / MAYNAE_CONFIG_NAMES は maynae.json の隣に名前を足す。「/」「..」を含む名前は捨てる（branch-guard と同じ読み方）
const configNames = (): string[] => ["maynae.json", ...(process.env.MAYNAE_CONFIG_NAMES ?? "").split(",").map((s) => s.trim())
  .filter((s) => s && !s.includes("/") && !s.includes(".."))];

const isFile = (p: string): boolean => { try { return statSync(p).isFile(); } catch { return false; } };
const isDir = (p: string): boolean => { try { return statSync(p).isDirectory(); } catch { return false; } };

/** The root of the git tree holding p (a folder with .git), real path; null when none / p を含む git の木の根（.git を持つ folder）。実の道 */
function repoRoot(p0: string): string | null {
  let p = p0.startsWith("~") ? join(homedir(), p0.slice(1)) : p0;
  if (!isAbsolute(p)) return null;
  p = normalize(p);
  if (!isDir(p)) p = dirname(p);
  for (let n = 0; n < 64; n++) {
    if (existsSync(join(p, ".git"))) { try { return realpathSync(p); } catch { return null; } }
    const up = dirname(p);
    if (up === p) return null;
    p = up;
  }
  return null;
}

/** The watched files of one repository: [] when it names none, "bad" when its settings file cannot be read /
 *  repo 1 つの見張る file。名指しが無ければ []、設定 file が読めなければ "bad" */
export function watchesOf(root: string): Watch[] | "bad" {
  for (const name of configNames()) {
    const cfgPath = join(root, name);
    if (!isFile(cfgPath)) continue;
    let cfg: unknown;
    try { cfg = JSON.parse(readFileSync(cfgPath, "utf8")); } catch { return "bad"; }
    const fw = cfg && typeof cfg === "object" && !Array.isArray(cfg) ? (cfg as Payload).file_watch : undefined;
    if (!fw || typeof fw !== "object" || Array.isArray(fw)) return [];
    const files = (fw as Payload).files, w = (fw as Payload).allow_word;
    const word = typeof w === "string" && w.trim() ? w.trim() : DEFAULT_WORD;
    const rels = new Set<string>();
    for (const f of Array.isArray(files) ? files : []) {
      if (typeof f !== "string" || !f.trim() || isAbsolute(f)) continue;
      const rel = normalize(f.trim());
      if (rel === "." || rel === ".." || rel.startsWith("../")) continue;   // outside the repository / repo の外
      rels.add(rel);
    }
    if (!rels.size) return [];
    rels.add(name);   // the settings file itself / 設定 file 自身
    return [...rels].map((rel) => ({ root, rel, word }));
  }
  return [];
}

//   Absolute and "~" paths written in a Bash command / Bash の命令に字で書かれた絶対の道と「~」の道
const PATH_IN_CMD = new RegExp(`(?:^|(?<=[${PY_WS}='"(:]))((?:~|/)[^${PY_WS}'"\`;|&<>()$]*)`, "gu");

/** The repositories to look at: those kept in the state, the session's folder, cwd, and the paths in the tool's input /
 *  見る repo: 状態に控えたもの・セッションの置き場・cwd・道具の入力の道 */
function rootsOf(d: Payload, kept: string[] = []): string[] {
  const cands: string[] = [...kept, process.env.CLAUDE_PROJECT_DIR ?? "", typeof d.cwd === "string" ? d.cwd : ""];
  const inp = d.tool_input;
  if (inp && typeof inp === "object" && !Array.isArray(inp)) {
    const o = inp as Payload;
    for (const k of ["file_path", "notebook_path", "path"]) if (typeof o[k] === "string") cands.push(o[k] as string);
    if (typeof o.command === "string") cands.push(...[...o.command.matchAll(PATH_IN_CMD)].map((m) => m[1]).slice(0, 64));
  }
  const out: string[] = [];
  for (const c of cands) {
    const r = c ? repoRoot(c) : null;
    if (r && !out.includes(r)) out.push(r);
  }
  return out;
}

/** The watched files under the roots, keyed by absolute path; the roots whose settings are broken / 根の下の見張る file（絶対の道で引く）と、設定の壊れた根 */
function watched(roots: string[]): { map: Map<string, Watch>; roots: string[]; bad: string[] } {
  const map = new Map<string, Watch>(), used: string[] = [], bad: string[] = [];
  for (const r of roots) {
    const ws = watchesOf(r);
    if (ws === "bad") { bad.push(r); continue; }
    if (!ws.length) continue;
    if (used.length >= MAX_ROOTS) break;
    used.push(r);
    for (const w of ws) map.set(join(r, w.rel), w);
  }
  return { map, roots: used, bad };
}

// ---- fingerprints and git / 指紋と git ----

function sha(path: string): Fp {
  try { return createHash("sha256").update(readFileSync(path)).digest("hex"); } catch (e) {
    return (e as { code?: string })?.code === "ENOENT" ? null : "unreadable";
  }
}
const fingerprints = (paths: Iterable<string>): Record<string, Fp> => Object.fromEntries([...paths].map((p) => [p, sha(p)]));

function git(root: string, args: string[]): { rc: number | null; out: string } {
  const r = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "pipe"] });
  return { rc: r.error ? null : r.status, out: (r.stdout ?? "").trim() };
}
function headOf(root: string): string | null {
  const r = git(root, ["rev-parse", "-q", "--verify", "HEAD"]);
  return r.rc === 0 && r.out ? r.out : null;
}
const headsOf = (roots: string[]): Record<string, string | null> => Object.fromEntries(roots.map((r) => [r, headOf(r)]));

/** HEAD moved from head0 to head1, and the file now is HEAD's content, one that was already in head0's history (absent in both counts
 *  only when head1 is behind head0) / HEAD が head0 から head1 へ動き、file が HEAD の中身で、それが head0 の履歴に既に在った
 *  （両方に無い場合は、head1 が head0 の祖先のときだけ） */
export function cameFromHistory(root: string, rel: string, path: string, head0: string | null | undefined, head1: string | null | undefined): boolean {
  if (!head0 || !head1 || head0 === head1) return false;
  const blob = git(root, ["rev-parse", "-q", "--verify", `${head1}:${rel}`]);
  if (blob.rc !== 0 || !blob.out) {
    return !existsSync(path) && git(root, ["merge-base", "--is-ancestor", head1, head0]).rc === 0;
  }
  const now = git(root, ["hash-object", "--", path]);
  if (now.rc !== 0 || now.out !== blob.out) return false;
  //   Every content the file had in head0's history: the new side of each change (`--raw` lines ":mode mode old new status\tpath") /
  //   head0 の履歴で file が持った中身すべて: 変更ごとの新しい側（`--raw` の行）
  const log = git(root, ["log", "--format=", "--raw", "--no-abbrev", "--no-renames", head0, "--", rel]);
  if (log.rc !== 0) return false;
  return log.out.split("\n").some((l) => l.startsWith(":") && l.split(/\s+/u)[3] === blob.out);
}

// ---- the person's words / 人の言葉 ----

const LETTER = "[\\p{L}\\p{N}_]";
/** Whether the words hold the allow word as a word of its own (spaces in the word match any run of spaces) /
 *  言葉に許す語が単独の語としてあるか（語の中の空白は、空白の並びのどれにも当たる） */
export function allowed(word: string, said: string): boolean {
  const body = word.trim().split(/\s+/u).map((s) => s.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")).join("\\s+");
  return !!body && new RegExp(`(?<!${LETTER})${body}(?!${LETTER})`, "u").test(said);
}

// ---- the state, per session / セッションごとの状態 ----

const sessionDir = (d: Payload): string =>
  join(stateDir(), HOOK, (typeof d.session_id === "string" ? d.session_id : "").replace(/[^A-Za-z0-9_-]/gu, "_") || "none");
const statePath = (d: Payload): string => join(sessionDir(d), "state.json");
const snapPath = (d: Payload): string =>
  join(sessionDir(d), "snap-" + ((typeof d.tool_use_id === "string" ? d.tool_use_id : "").replace(/[^A-Za-z0-9_-]/gu, "") || "none") + ".json");

function loadJson(p: string): Payload {
  try { const v = JSON.parse(readFileSync(p, "utf8")); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; }
}
function saveJson(p: string, v: unknown): void {
  mkdirSync(dirname(p), { recursive: true });
  const tmp = `${p}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  writeFileSync(tmp, JSON.stringify(v));
  renameSync(tmp, p);   // a reader never sees half a file / 読み手は書きかけを見ない
}
const obj = <T,>(v: unknown): Record<string, T> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, T> : {});
function loadState(d: Payload): State {
  const s = loadJson(statePath(d));
  return { seen: obj<Fp>(s.seen), heads: obj<string | null>(s.heads), pending: obj<Waiting>(s.pending),
    roots: Array.isArray(s.roots) ? s.roots.filter((r): r is string => typeof r === "string") : [] };
}

const SLEEP = new Int32Array(new SharedArrayBuffer(4));
/** Run body holding the session's lock (tools called in parallel end at the same time). A lock left by a dead process is taken after
 *  LOCK_STALE_MS; one not freed in LOCK_WAIT_MS throws (the crash is written to the ledger) /
 *  セッションの鍵を持って body を走らせる（並べて呼んだ道具は同時に終わる）。死んだ process の残した鍵は LOCK_STALE_MS で取る。
 *  LOCK_WAIT_MS で空かなければ落ちる（台帳に残る） */
function withLock<T>(d: Payload, body: () => T): T {
  const lock = join(sessionDir(d), "lock");
  mkdirSync(sessionDir(d), { recursive: true });
  const end = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    try { mkdirSync(lock); break; } catch (e) {
      if ((e as { code?: string })?.code !== "EEXIST") throw e;
      try { if (Date.now() - statSync(lock).mtimeMs > LOCK_STALE_MS) { rmdirSync(lock); continue; } } catch { continue; }
      if (Date.now() > end) throw new Error("file-watch: the session lock was not freed");
      Atomics.wait(SLEEP, 0, 0, 25);
    }
  }
  try { return body(); } finally { try { rmdirSync(lock); } catch { /* gone / 無い */ } }
}

// ---- the messages / 文 ----

function show(paths: string[], info: (p: string) => { rel: string } | undefined): string {
  return paths.map((p) => { const w = info(p); return "  - " + (w ? w.rel : p); }).join("\n");
}
const wordsOf = (ws: string[]): string => [...new Set(ws)].map((w) => "`" + w + "`").join(" / ");

// ---- the gate / 門 ----

function main(d: Payload): void {
  const event = typeof d.hook_event_name === "string" ? d.hook_event_name : "";
  const tool = typeof d.tool_name === "string" ? d.tool_name : "";
  const stopActive = !falsy(d.stop_hook_active);
  const prePost = event === "PreToolUse" || event === "PostToolUse";
  if (!["PreToolUse", "PostToolUse", "UserPromptSubmit", "Stop"].includes(event) || (prePost && READ_ONLY.has(tool))) {
    record(d, "skip", "not_applicable", { tool });
    return;
  }
  //   The person's words in this turn, read once and only when needed (the transcript can be large) / そのターンの人の言葉。要るときだけ 1 度読む
  let saidOnce: string | null = null;
  const said = (): string => (saidOnce ??= lastUserText(tailLines(d.transcript_path)));
  const relOf = (p: string, w?: { rel: string }) => w?.rel ?? p;

  if (event === "PreToolUse") {
    const st = loadState(d);
    const w = watched(rootsOf(d, st.roots));
    for (const r of w.bad) record(d, "idle", "config_bad", { tool, root: r });
    if (!w.map.size) { record(d, "skip", "not_watched", { tool }); return; }
    saveJson(snapPath(d), { t: Date.now(), tool, files: fingerprints(w.map.keys()), heads: headsOf(w.roots), roots: w.roots,
      watch: Object.fromEntries(w.map) });
    record(d, "note", "snapshot", { tool, files: w.map.size });
    return;
  }

  if (event === "UserPromptSubmit") {
    //   Changes between turns are the person's hand (or a terminal's git): taken as they are. Files waiting to be put back keep waiting /
    //   ターンの間の変化は人の手（端末の git も）なので、そのまま受け取る。戻すのを待つ file は待ち続ける
    const n = withLock(d, () => {
      const st = loadState(d);
      const w = watched(rootsOf(d, st.roots));
      st.seen = fingerprints(w.map.keys());
      st.heads = headsOf(w.roots);
      st.roots = w.roots;
      saveJson(statePath(d), st);
      return w.map.size;
    });
    record(d, n ? "note" : "skip", n ? "snapshot" : "not_watched", { files: n });
    return;
  }

  if (event === "PostToolUse") {
    const sp = snapPath(d);
    const snap = loadJson(sp);
    try { unlinkSync(sp); } catch { /* none / 無い */ }
    const before = obj<Fp>(snap.files);
    if (!Object.keys(before).length) {
      const n = watched(rootsOf(d, loadState(d).roots)).map.size;
      record(d, n ? "idle" : "skip", n ? "no_snapshot" : "not_watched", { tool });
      return;
    }
    const info = obj<Watch>(snap.watch);
    const roots = Array.isArray(snap.roots) ? snap.roots.filter((r): r is string => typeof r === "string") : [];
    const heads0 = obj<string | null>(snap.heads), heads1 = headsOf(roots);
    const now = fingerprints(Object.keys(before));
    const ok: [string, string][] = [], bad: string[] = [];
    let pendingWords: string[] = [];
    /** The reason a change stands, or null / 変化を認める理由。無ければ null */
    const judge = (p: string, w: Watch, h0: Record<string, string | null>): string | null => {
      if (allowed(w.word, said())) return "user_allowed";
      if (cameFromHistory(w.root, w.rel, p, h0[w.root], heads1[w.root])) return "git_moved";
      return null;
    };
    withLock(d, () => {
      const st = loadState(d);
      for (const [p, h0] of Object.entries(before)) {
        const w = info[p];
        if (!w) continue;
        const h1 = now[p];
        //   Changed after the last look and before this tool (a process in the background): judged as a change outside a tool /
        //   前に見た後・この道具の前に変わっていた（後ろで走る process など）: 道具の外の変化として判じる
        if (!st.pending[p] && Object.hasOwn(st.seen, p) && st.seen[p] !== h0) {
          const s0 = st.seen[p];
          if (h1 === s0) { ok.push([p, "restored"]); continue; }
          if (!judge(p, w, st.heads)) {
            st.pending[p] = { before: s0, tool: "(outside)", root: w.root, rel: w.rel, word: w.word };
            bad.push(p);
            continue;
          }
        }
        if (st.pending[p] && h1 === st.pending[p].before) { delete st.pending[p]; ok.push([p, "restored"]); continue; }
        if (h1 === h0) continue;
        const why = judge(p, w, heads0);
        if (why) { delete st.pending[p]; ok.push([p, why]); continue; }
        bad.push(p);
        st.pending[p] ??= { before: h0, tool, root: w.root, rel: w.rel, word: w.word };
      }
      Object.assign(st.seen, now);
      st.heads = { ...st.heads, ...heads1 };
      st.roots = [...new Set([...roots, ...st.roots])].slice(0, MAX_ROOTS);
      saveJson(statePath(d), st);
      pendingWords = bad.map((p) => st.pending[p]?.word ?? DEFAULT_WORD);
    });
    for (const [p, why] of ok) record(d, "pass", why, { tool, file: relOf(p, info[p]) });
    if (!bad.length) {
      if (!ok.length) record(d, "pass", "unchanged", { tool, files: Object.keys(before).length });
      return;
    }
    record(d, "deny", "unwatched_change", { tool, files: bad.map((p) => relOf(p, info[p])) });
    process.stdout.write(JSON.stringify({ decision: "block",
      reason: text("file-watch.changed", { files: show(bad, (p) => info[p]), word: wordsOf(pendingWords) }) }) + "\n");
    return;
  }

  // ---- Stop: files not put back, and files changed outside a tool / 戻っていない file と、道具の外で変わった file ----
  const ok: [string, string][] = [], bad: string[] = [];
  const names = new Map<string, { rel: string; word: string }>();
  let watching = 0;
  withLock(d, () => {
    const st = loadState(d);
    const w = watched(rootsOf(d, st.roots));
    for (const [p, x] of [...w.map, ...Object.entries(st.pending)]) names.set(p, { rel: x.rel, word: x.word });
    watching = w.map.size + Object.keys(st.pending).length;
    const now = fingerprints(new Set([...w.map.keys(), ...Object.keys(st.pending)]));
    const heads1 = headsOf(w.roots);
    for (const [p, wait] of Object.entries(st.pending)) {
      if (now[p] === wait.before) { delete st.pending[p]; ok.push([p, "restored"]); }
      else if (allowed(wait.word, said())) { delete st.pending[p]; ok.push([p, "user_allowed"]); }
      else bad.push(p);
    }
    for (const [p, x] of w.map) {
      if (st.pending[p] || ok.some(([q]) => q === p) || !Object.hasOwn(st.seen, p) || st.seen[p] === now[p]) continue;
      if (allowed(x.word, said())) ok.push([p, "user_allowed"]);
      else if (cameFromHistory(x.root, x.rel, p, st.heads[x.root], heads1[x.root])) ok.push([p, "git_moved"]);
      else { st.pending[p] = { before: st.seen[p], tool: "(stop)", root: x.root, rel: x.rel, word: x.word }; bad.push(p); }
    }
    Object.assign(st.seen, now);
    st.heads = { ...st.heads, ...heads1 };
    st.roots = [...new Set([...w.roots, ...st.roots])].slice(0, MAX_ROOTS);
    saveJson(statePath(d), st);
    //   Clear befores whose after never came / 後が来なかった控えを片づける
    try {
      for (const f of readdirSync(sessionDir(d))) {
        const fp = join(sessionDir(d), f);
        if (f.startsWith("snap-") && Date.now() - statSync(fp).mtimeMs > SNAP_TTL_MS) unlinkSync(fp);
      }
    } catch { /* best effort / できる限り */ }
  });
  for (const [p, why] of ok) record(d, "pass", why, { file: names.get(p)?.rel ?? p });
  if (!bad.length) {
    if (!ok.length) record(d, watching ? "pass" : "skip", watching ? "unchanged" : "not_watched", {});
    return;
  }
  const files = bad.map((p) => names.get(p)?.rel ?? p);
  if (stopActive) {
    //   **No stop on re-entry** (it would never end). The files wait for the next Stop / **再入では止めない**（終われなくなる）。次の Stop でまた見る
    record(d, "note", "stop_reentry", { files });
    return;
  }
  record(d, "deny", "stop_unresolved", { files });
  process.stdout.write(JSON.stringify({ decision: "block",
    reason: text("file-watch.stop", { files: show(bad, (p) => names.get(p)), word: wordsOf(bad.map((p) => names.get(p)?.word ?? DEFAULT_WORD)) }) }) + "\n");
}
export { main };

//   Run only as the entry (lib/gate.mts compares the real paths). A crash closes (lib/gate.mts run)
//   入口のときだけ走る（実の道で比べるのは lib/gate.mts）。落ちたら閉じる（lib/gate.mts の run）
if (isEntry(import.meta.url)) await run(HOOK, main);
