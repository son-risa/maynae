// The entry point: hooks.json wires every event to this one file, and registry.json decides which gates it calls. Each gate runs in its
// own worker thread, all of them side by side, and a gate still running after 10 seconds is stopped (a gate waiting on a child command
// cannot be stopped until the child returns).
// 受け口。hooks.json は行事をすべてこの 1 本に配線し、どの門を呼ぶかは registry.json が決める。門は 1 本ずつ別の worker で、全部を並べて
// 走らせ、10 秒を過ぎても走っている門は止める（子の命令を待っている門は、子が返るまで止まらない）。
//
// **Why one entry**: hooks.json is read only at start-up, so every new gate would need a restart. Wiring once and keeping the rules as data
// is how the official hookify plugin solves the same problem.
// **なぜ受け口 1 本か**: hooks.json は起動のときだけ読まれるので、門を足すたびに再起動が要る。配線は一度きり、規則はデータ。公式の hookify と同じ解き方。
//
// **How to stop** (both print JSON on stdout and exit 0): PreToolUse {"hookSpecificOutput": {...deny...}}, other events
// {"decision": "block", "reason": ...}, and nothing when passing. When several gates stop, all their reasons are joined into one
// (printing one and dropping the rest silently reopens the holes the others closed).
// **止め方**（どちらも stdout に JSON を出して終了値 0）: PreToolUse は hookSpecificOutput の deny、ほかの行事は decision: block、
// 通すときは何も出さない。複数の門が止めたら、理由を全部並べて 1 つにする（1 つだけ出すと、ほかの門が塞いだ穴が黙って開く）。
//
// **This file imports nothing from lib/gate.mts**: it is the side that checks that the shared part exists (base_missing), and a checker that
// imports what it checks fails first and passes silently when that part is missing.
// **この file は lib/gate.mts を読み込まない**: 共有の部品が在るかを確かめる側（base_missing）であり、確かめる相手を読み込むと、欠けたときに
// 確かめる側が先に落ちて黙って通る。
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, appendFileSync, readFileSync, writeFileSync, realpathSync, statSync, readdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
//   Python's bool() turned around: an empty object or list is false as well / Python の bool() の逆。空の object・list も偽
const pyFalsy = (v: unknown): boolean =>
  !v || (Array.isArray(v) && v.length === 0) || (isObj(v) && Object.keys(v).length === 0);

const HERE = dirname(fileURLToPath(import.meta.url));
const REGISTRY = join(HERE, "registry.json");
const GATE_LIB = join(HERE, "lib", "gate.mts");

//   **Settings a product writes once, as data** (data/env-defaults.json next to hooks/): a key named MAYNAE_* with a string value is put in
//   the environment when the environment does not have it, before anything below reads it, so the gates (each in a worker that gets this
//   environment) see it too. The environment wins. Other keys are left alone (a "_why" key can explain the file). hooks.json is read only
//   at start-up; this file is read on every call, so a product changes a setting without a restart
//   **製品が 1 度書いておく設定をデータで**（hooks/ の隣の data/env-defaults.json）: MAYNAE_* の名前で値が文字列の鍵を、環境に無いときだけ環境に置く。
//   下で読むより前に置くので、門（この環境を受け取る worker で走る）にも届く。環境が勝つ。ほかの鍵は触らない（「_why」で説明を書ける）。
//   hooks.json は起動時にしか読まれないが、この file は呼ぶたびに読むので、設定を替えても開き直しが要らない
export const ENV_DEFAULTS = join(dirname(HERE), "data", "env-defaults.json");
/** Put the defaults in env; returns why the file could not be read, or null (no file is not an error). With `from`, a relative path in one
 *  of PATH_KEYS is read from that folder /
 *  既定を env に置く。読めなかった理由か null を返す（file が無いのは誤りでない）。`from` を渡すと、PATH_KEYS の相対の道をその folder から読む */
export function envDefaults(path: string, env: NodeJS.ProcessEnv, from: string | null = null): string | null {
  if (!existsSync(path)) return null;
  let v: unknown;
  try { v = JSON.parse(readFileSync(path, "utf8")); } catch (e) { return String(e); }
  if (!isObj(v)) return "not an object";
  for (const [k, x] of Object.entries(v)) {
    if (!/^MAYNAE_[A-Z0-9_]+$/u.test(k) || typeof x !== "string" || env[k] !== undefined) continue;
    env[k] = from !== null && x && PATH_KEYS.includes(k) ? resolve(from, x) : x;
  }
  return null;
}
//   **A second file, named by the environment** (MAYNAE_DEFAULTS_FILE, an absolute path): settings another product keeps for maynae when
//   maynae is installed as a plugin of its own (an update replaces everything under hooks/ and data/, so nothing can be kept there). Read
//   before data/env-defaults.json, so it wins over it; the environment wins over both. A relative path in PATH_KEYS is read from the
//   folder of that file, because the product does not know where maynae is installed. Named but unreadable is not "no settings": the
//   gates would judge with fewer settings than the product asked for, so the end of the turn is stopped once and says so
//   **環境が名指しする 2 つ目の file**（MAYNAE_DEFAULTS_FILE。絶対の道）: maynae を独立した plugin として入れたとき、別の製品が maynae に渡す設定。
//   （更新のたびに hooks/ と data/ は丸ごと入れ替わるので、そこには置けない。）data/env-defaults.json より先に読むので、そちらに勝つ。環境はどちらにも
//   勝つ。PATH_KEYS の相対の道はその file の folder から読む（製品は maynae の置き場を知らない）。名指ししたのに読めないのは「設定が無い」ではない:
//   製品が頼んだより少ない設定で門が判じることになるので、ターンの終わりを 1 度止めて知らせる
export const PATH_KEYS = ["MAYNAE_HANDOFF_TOOL", "MAYNAE_PLAIN_CORE", "MAYNAE_ROUNDS_CORE", "MAYNAE_WORDS_FILE"];
/** Read the file MAYNAE_DEFAULTS_FILE names into env; returns why it could not be used, or null (not set is not an error) /
 *  MAYNAE_DEFAULTS_FILE の file を env に置く。使えなかった理由か null を返す（置いていないのは誤りでない） */
export function namedDefaults(env: NodeJS.ProcessEnv): string | null {
  const p = env.MAYNAE_DEFAULTS_FILE;
  if (p === undefined) return null;
  if (!isAbsolute(p)) return "not an absolute path";
  if (!existsSync(p)) return "not there";
  return envDefaults(p, env, dirname(p));
}
const NAMED_DEFAULTS_BAD = namedDefaults(process.env);
const ENV_DEFAULTS_BAD = envDefaults(ENV_DEFAULTS, process.env);
export const PER_GUARD_TIMEOUT_MS = 10_000;   // the value hooks.json gave each gate before the entry existed / 受け口の前に hooks.json が門ごとに与えていた値

let RAW = "";
let D: Obj = {};
let EVENT = "PreToolUse";
let NATIVE_EVENT = "PreToolUse";
let TOOL = "";
let STOP_ACTIVE = false;

//   The state folder can be changed (MAYNAE_STATE_DIR, then XDG_STATE_HOME); the decision log can be pointed elsewhere (MAYNAE_GUARD_LOG)
//   置き場は設定で差し替えられる（MAYNAE_STATE_DIR、次に XDG_STATE_HOME）。判定の記録は MAYNAE_GUARD_LOG で別の場所に向けられる
const STATE = process.env.MAYNAE_STATE_DIR || join(process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "maynae");
const LOG = process.env.MAYNAE_GUARD_LOG ?? join(STATE, "guard.jsonl");
//   The compile cache: next to the decision log (tests point only the decision log elsewhere); a folder the user set wins / 読み込みの控え: 判定の記録の隣。利用者が決めた置き場があればそれ
const COMPILE_CACHE = process.env.NODE_COMPILE_CACHE || join(dirname(LOG), "node-compile-cache");

//   **The observe flag's value is an end date** (MAYNAE_OBSERVE=YYYY-MM-DD). Until then the entry runs every gate but stops nothing and
//   writes only to the decision log. "1" (no date) is honoured for one minor version only (UNDATED_LAST) and leaves one row at Stop. Any other
//   value is "expired": it stops as usual and leaves one row at Stop (a flag left on must not switch the gates off for good). The same
//   reading as lib/gate.mts
//   **観測の旗の値は終わりの日付**（MAYNAE_OBSERVE=YYYY-MM-DD）。その日までは受け口が門を全部走らせるが止めず、判定の記録にだけ書く。日付の無い「1」は
//   1 つの版（UNDATED_LAST）の間だけ効き、Stop で 1 行残す。ほかの値は「期限切れ」で、ふつうに止め、Stop で 1 行残す（立てたままの旗が
//   門を黙って止め続けないように）。lib/gate.mts と同じ読み方
export const UNDATED_LAST = "0.65";

function pluginVersion(): string | null {
  try {
    const v = JSON.parse(readFileSync(join(dirname(HERE), ".claude-plugin", "plugin.json"), "utf8"))?.version;
    return typeof v === "string" ? v : null;
  } catch { return null; }
}

const today = (): string => {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
};

/** "off" (not raised) / "on" (until the date) / "undated" ("1", only while the version starts with UNDATED_LAST) / "expired" (stops as
 *  usual). The date is local and inclusive; ASCII digits only /
 *  "off"（立っていない）／"on"（日付まで）／"undated"（日付の無い「1」。版が UNDATED_LAST で始まる間だけ）／"expired"（期限切れ。ふつうに止める）。
 *  日付は手元の日付で、その日を含む。数字は半角だけ */
export function observeMode(v: string | undefined = process.env.MAYNAE_OBSERVE, day: string = today(), ver: string | null | undefined = undefined): string {
  if (!v) return "off";
  if (/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/u.test(v)) return day <= v ? "on" : "expired";
  if (v === "1") {
    const pv = ver === undefined ? pluginVersion() : ver;
    return typeof pv === "string" && pv.startsWith(UNDATED_LAST + ".") ? "undated" : "expired";
  }
  return "off";
}

const OBSERVE_MODE = observeMode();
const OBSERVE = OBSERVE_MODE === "on" || OBSERVE_MODE === "undated";

/** **The observe flag for named gates**: `END:gate,gate` (END is a date, required). Until END the named gates stop nothing and their
 *  stops are written as "would have stopped"; the other gates stop as usual. Use it to find gates that are no longer needed.
 *  No date, a bad form, a date that is not on the calendar or more than 31 days ahead, or a past date: every gate stops (a knob left
 *  behind must not switch a gate off unseen). The same reading as lib/gate.mts observeGates /
 *  **名指しの門だけの観測の旗**: `終わりの日付:門,門`（日付は必須）。日付までは名指しの門は止めず、止めたはずの回を残す。ほかの門はふつうに止める。
 *  要らなくなった門を探すのに使う。日付が無い・形が違う・暦に無い日付や 31 日より先・日付を過ぎた: どの門も止める（置き忘れた摘みが黙って門を切らない）。
 *  lib/gate.mts の observeGates と同じ読み方 */
export function observeGates(v: string | undefined = process.env.MAYNAE_OBSERVE_GATES, day: string = today()): { mode: "off" | "on" | "expired" | "bad"; gates: Set<string> } {
  if (!v) return { mode: "off", gates: new Set() };
  const m = /^([0-9]{4}-[0-9]{2}-[0-9]{2}):([a-z0-9-]+(?:,[a-z0-9-]+)*)$/u.exec(v);
  if (!m || !gatesDateOk(m[1], day)) return { mode: "bad", gates: new Set() };
  return day <= m[1] ? { mode: "on", gates: new Set(m[2].split(",")) } : { mode: "expired", gates: new Set() };
}
/** A real calendar date no more than 31 days after day (a knob left behind ends within a month). A past date is fine here (it reads
 *  as expired) / 暦に在る日付で、今日から 31 日より先でない（置き忘れた摘みも 1 か月で切れる）。過ぎた日付はここでは通す（期限切れと読む） */
export function gatesDateOk(end: string, day: string): boolean {
  const t = Date.parse(end + "T00:00:00Z"), d = Date.parse(day + "T00:00:00Z");
  if (Number.isNaN(t) || Number.isNaN(d) || new Date(t).toISOString().slice(0, 10) !== end) return false;
  return t - d <= 31 * 864e5;
}
const OBS_GATES = observeGates();
/** The gate's name from its script (hooks/cut-note.mts → cut-note) / 門の file の名前から門の名前 */
const gateName = (script: string): string => basename(script).replace(/\.[^.]+$/u, "");

//   **The six decision words, shared by every gate** / **結果は 6 語。全部の門に共通**
export const DECISIONS = new Set(["crash", "deny", "idle", "note", "pass", "skip"]);
//   **The branches this entry has** (the rule column; a name passed in a variable is hidden from the checks, so the names are declared)
//   **この受け口が持つ枝**（rule 欄。名前を変数で渡すと検査から見えないので宣言する）
export const RULES = [
  "base_missing",        // the shared part lib/gate.mts is missing / 共有の部品 lib/gate.mts が無い
  "base_missing_pass",   // the same, on an event that passes (not a deny, but not silent) / 同じ欠けを、通す行事で見た
  "block",
  "crashed",
  "gate_version",        // the gate version in use changed / いま動いている門の版が変わった
  "guard_broken",
  "killed_stragglers",   // the children a timed-out gate left waiting were killed at exit / 時間切れの門が待たせた子を出口で殺した
  "missing_script",
  "observe_crashed",
  "observe_expired",     // the observe flag is past its date (one row at Stop) / 観測の旗の期限が切れている
  "observe_gate_pass",   // a named gate under MAYNAE_OBSERVE_GATES would have stopped / 名指しの門が止めたはずの回
  "observe_gates_bad",   // MAYNAE_OBSERVE_GATES has no date or a bad form (one row at Stop) / 名指しの旗に日付が無い・形が違う
  "observe_gates_expired", // MAYNAE_OBSERVE_GATES is past its date (one row at Stop) / 名指しの旗の期限が切れている
  "observe_pass",
  "observe_undated",     // the observe flag has no date (one row at Stop) / 観測の旗に日付が無い
  "spawn_failed",
  "timeout",
  "translated",          // PostToolUseFailure translated into the after-tool form / PostToolUseFailure を道具の後の形に訳した
  "undeclared",
  "decision_undeclared",
  "defaults_file_bad",   // MAYNAE_DEFAULTS_FILE names a file that cannot be used / MAYNAE_DEFAULTS_FILE の file が使えない
  "hook_crashed",
  "env_defaults_bad",    // data/env-defaults.json is there but is not a JSON object (the defaults are not used) / 既定の file が在るが JSON の object でない
] as const;   // the same form as the gates / 門と同じ形
const RULE_SET = new Set<string>(RULES);

const stamp = (): string => {
  const t = new Date(), p = (n: number) => String(n).padStart(2, "0");
  const off = -t.getTimezoneOffset(), s = off >= 0 ? "+" : "-", a = Math.abs(off);
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}T${p(t.getHours())}:${p(t.getMinutes())}:${p(t.getSeconds())}${s}${p(Math.floor(a / 60))}${p(a % 60)}`;
};

/** Write one row to the decision log. **A failed write stops nothing** (the record must not kill the mechanism). A name not declared is written
 *  as decision_undeclared (written as is, it would fall out of the tables and "0 rows" would read two ways) /
 *  判定の記録に 1 行残す。**残せなくても止めない**。宣言に無い名前は decision_undeclared として残す（そのまま書くと表から漏れ、「0 件」が 2 通りに読める） */
export function record(decision: string, rule: string, extra: Obj = {}): void {
  if (!DECISIONS.has(decision) || !RULE_SET.has(rule)) {
    extra = { ...extra, undeclared: decision, undeclared_rule: rule };
    decision = "decision_undeclared";
    rule = "undeclared";
  }
  try {
    mkdirSync(dirname(LOG), { recursive: true });
    const row: Obj = { at: stamp(), event: NATIVE_EVENT, tool: TOOL, session: D.session_id ?? null, hook: "dispatch", decision, rule, ...extra };
    row.observe = OBSERVE;   // **on every row**, false too, so a row without the column is told apart / **全行に写す**
    appendFileSync(LOG, JSON.stringify(row) + "\n");
  } catch { /* the decision log is best effort / 判定の記録は残せる限り */ }
}

//   **The events that close** (the same as lib/gate.mts CLOSE_ON; copied, because this file must work when that part is missing; the tests
//   check the two agree) / **閉じる行事**（lib/gate.mts の CLOSE_ON と同じ並び。部品が無いときも引けるよう写す。試験が突き合わせる）
export const CLOSE_EVENTS = ["PreToolUse", "Stop", "SubagentStop", "UserPromptSubmit"];

function lang(): "ja" | "en" {
  const v = (process.env.MAYNAE_LANG ?? "").trim().toLowerCase();
  if (v) return v.startsWith("ja") ? "ja" : "en";
  for (const k of ["LC_ALL", "LC_MESSAGES", "LANG"]) {
    const w = (process.env[k] ?? "").trim().toLowerCase();
    if (w) return w.startsWith("ja") ? "ja" : "en";
  }
  return "en";
}

/** A gate message from the table, or the fallback when the table cannot be read. **Never throws** (used when lib/gate.mts is missing too) /
 *  門の文を表から引く。表が読めなければ fallback。**例外を出さない**（lib/gate.mts が無い回にも使う） */
export function say(key: string, fallback: string, vals: Obj = {}): string {
  let s = fallback;
  try {
    const m = JSON.parse(readFileSync(join(dirname(HERE), "data", "gate_messages.json"), "utf8"))[key];
    const v = m?.[lang()] || m?.ja;
    if (typeof v === "string") s = v;
  } catch { /* fallback / 元の文 */ }
  for (const [k, v] of Object.entries(vals)) s = s.split("{{" + k + "}}").join(String(v));
  return s;
}

/** Print and leave, waiting for stdout to drain (a pipe write is asynchronous; exiting at once can cut it) /
 *  書いてから出る。stdout が流れきるのを待つ（パイプへの書き込みは非同期で、すぐ出ると切れうる） */
function emit(out = ""): void {
  if (out) process.stdout.write(out + "\n", () => leave());
  else leave();
}
function leave(): never {
  if (timedOut) killStragglers();
  process.exit(0);
}

/** Gates cut off by the 10-second timer; counted so the exit knows whether anything is left behind / 10 秒で切った門の数。出口が置き去りを知るため */
let timedOut = 0;
/** **Kill what the timed-out gates left waiting**: a worker blocked in spawnSync/execFileSync (git, gh) cannot be
 *  terminated, and process.exit waits for it, so one slow git would hold every other gate's verdict past hooks.json's limit. When the
 *  entry leaves, every gate that finished has finished, so the descendants still alive belong only to timed-out gates; killing them
 *  returns the blocked call and lets the worker end. **This holds while gates use only synchronous child calls** (a child left running
 *  in the background would be killed too). No ps (an unusual machine): the old wait, nothing worse /
 *  **時間切れの門が待たせている子を殺す**。spawnSync・execFileSync（git・gh）で止まった worker は terminate できず、process.exit も
 *  それを待つので、遅い git が 1 本あるとほかの門の判定まで hooks.json の上限を越えて抱え込む。受け口が出る時点では、終わった門はすべて終わっているので、
 *  まだ生きている子孫は時間切れの門のものだけ。殺せば止まった呼び出しが戻り、worker も終われる。**これは門が同期の子の呼び出しだけを使う間だけ成り立つ**
 *  （背景に残した子も殺される）。ps が無い機械では、いままでどおり待つだけ */
function killStragglers(): void {
  try {
    const r = spawnSync("ps", ["-A", "-o", "pid=,ppid="], { encoding: "utf8", timeout: 3000 });
    if (r.status !== 0 || !r.stdout) throw new Error(`ps: rc=${r.status} ${String(r.error ?? r.stderr ?? "").slice(0, 120)}`);
    const pairs = r.stdout.split("\n").map((l) => l.trim().split(/\s+/).map(Number)).filter((x) => x.length === 2 && x.every(Number.isInteger));
    const kids: number[] = [];
    const q = [process.pid];
    //   ps itself has been reaped by now; its pid is left out so a reused pid is never hit / ps 自身はもう回収済み。使い回された pid に当てないよう外す
    while (q.length) { const x = q.shift(); for (const [p, pp] of pairs) if (pp === x && p !== r.pid && !kids.includes(p)) { kids.push(p); q.push(p); } }
    //   SIGTERM first, so a git can drop its index.lock; SIGKILL only what is still there after a short wait /
    //   先に SIGTERM（git が index.lock を片づけられるように）。少し待って、まだ居るものだけ SIGKILL
    const alive = (k: number): boolean => { try { process.kill(k, 0); return true; } catch { return false; } };
    for (const k of kids) { try { process.kill(k, "SIGTERM"); } catch { /* already gone / もう居ない */ } }
    for (let i = 0; i < 10 && kids.some(alive); i++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30);
    const hard = kids.filter(alive);
    for (const k of hard) { try { process.kill(k, "SIGKILL"); } catch { /* already gone / もう居ない */ } }
    record("note", "killed_stragglers", { n: kids.length, hard: hard.length });
  } catch (e) {
    //   No ps (a sandbox, an unusual machine): the old wait, but written so it can be told apart / ps が動かない: いままでどおり待つが、見分けられるよう残す
    record("note", "killed_stragglers", { n: 0, failed: (e instanceof Error ? e.message : String(e)).slice(0, 200) });
  }
}
/** emit, then keep main from running on until the write ends (main's catch ignores the signal) / emit してから、書き終えるまで main を先へ進ませない */
function finish(out = ""): never {
  emit(out);
  throw new ExitSignal();
}
class ExitSignal extends Error {}

/** Stop in the form the event takes. **No event check here**: the real verdicts pass through here as well (a check here would empty stdout
 *  on PostToolUse while the decision log said deny) /
 *  行事に合った形で止める。**ここに行事の判定を置かない**（本物の判定もここを通る。ここに置くと、PostToolUse で stdout が空なのに判定の記録は deny と言う） */
export function blockJson(reason: string, event: string = EVENT): string {
  return event === "PreToolUse"
    ? JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } })
    : JSON.stringify({ decision: "block", reason });
}

/** **When the entry crashes, every gate vanishes at once**, so it closes. Not on Stop re-entry (it could never end); PostToolUse passes (the next
 *  PreToolUse cannot judge and denies). Under the observe flag it stops nothing, but the crash is written /
 *  **受け口が落ちたら、門がまとめて消える**ので閉じる。Stop の再入では止めない（終われなくなる）。PostToolUse は通す（次の PreToolUse が判定できずに拒否する）。
 *  観測の旗の下では止めないが、落ちたことは残す */
function failClosed(e: unknown): void {
  if (e instanceof ExitSignal) return;
  const why = (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, 300);
  if (OBSERVE) {
    record("crash", "observe_crashed", { why: why.slice(0, 200) });
    return emit();
  }
  record("crash", "crashed", { why });
  if (EVENT === "Stop" && STOP_ACTIVE) return emit();
  if (CLOSE_EVENTS.includes(EVENT)) {
    return emit(blockJson(say("dispatch.crashed",
      "**フックの受け口が落ちた。** 落ちた受け口は、通した受け口と区別が付かない。**登録した門がまとめて止まる**ので、通さない。\n\n  {{why}}\n\n" +
      "**`hooks/dispatch.mts` か `hooks/registry.json` を直してから続けること。**", { why })));
  }
  emit();
}

/** Choose by tool name. "*" and no matcher take every tool (Python's re.fullmatch; a broken pattern takes none) /
 *  道具の名前で選ぶ。「*」と無指定は全部に当たる（Python の re.fullmatch。壊れた式は何にも当たらない） */
export function matches(matcher: unknown, tool: string): boolean {
  if (matcher === undefined || matcher === null || matcher === "" || matcher === "*") return true;
  try { return new RegExp(`^(?:${String(matcher)})$`, "u").test(tool); } catch { return false; }
}

function loadWiring(): string[] {
  const reg = JSON.parse(readFileSync(REGISTRY, "utf8"));
  //   **A misshapen registry closes; it does not pass**: skipping it quietly would drop every gate of the event /
  //   **形の崩れた registry は通さずに閉じる**（黙って飛ばすと、その行事の門がまとめて消える）
  if (!isObj(reg)) throw new TypeError("registry.json: top level is not an object");
  const rows = reg[EVENT] ?? [];
  if (!Array.isArray(rows)) throw new TypeError(`registry.json: ${EVENT} is not a list`);
  const out: string[] = [];
  for (const row of rows as unknown[]) {
    if (!isObj(row) || typeof row.script !== "string" || !row.script) throw new TypeError(`registry.json: a row of ${EVENT} has no script`);
    //   **A translated failure goes only to gates marked on_failure**: most after-tool gates assume success
    //   **失敗を訳した回は、on_failure の印の付いた門だけに配る**（道具の後の門の多くは成功を前提にしている）
    if (NATIVE_EVENT !== EVENT && !row.on_failure) continue;
    if (matches(row.matcher, TOOL)) out.push(String(row.script));
  }
  return out;
}

/** Run one gate in its own worker; **one failing does not take the others with it**. Returns its stdout, or null /
 *  門を 1 本、別の worker で走らせる。**落ちても他を巻き込まない**。標準出力か null を返す */
function runOne(script: string): Promise<string | null> {
  const path = join(HERE, script);
  if (!existsSync(path)) { record("crash", "missing_script", { script }); return Promise.resolve(null); }
  return new Promise((resolve) => {
    let w: Worker;
    try {
      //   **The compile cache reaches a worker only through its env** (enableCompileCache in this thread does not cover the gates) /
      //   **読み込みの控えは worker の env で渡したときだけ効く**（この thread の enableCompileCache は門に効かない）
      w = new Worker(path, { workerData: { gate: path, raw: RAW }, stdout: true, stderr: true, env: { ...process.env, NODE_COMPILE_CACHE: COMPILE_CACHE } });
    } catch (e) {
      record("crash", "spawn_failed", { script, why: String(e) });
      resolve(null);
      return;
    }
    let out = "", err = "", errored = "", done = false;
    w.stdout.setEncoding("utf8"); w.stderr.setEncoding("utf8");
    w.stdout.on("data", (c: string) => { out += c; });
    w.stderr.on("data", (c: string) => { err += c; });
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      record("crash", "timeout", { script });
      timedOut++;
      void w.terminate();
      resolve(null);
    }, PER_GUARD_TIMEOUT_MS);
    //   An error the gate did not catch (an import that fails, a syntax error): written, **not stopped** (stopping here would stop everything
    //   for the instant an edit is half saved; first make it visible). The same branch as a non-zero exit
    //   門が捕まえなかった例外（読み込みの失敗・構文の誤り）: 残すが**止めない**（ここで止めると、編集の保存が半端な一瞬に全部が止まる。まず見えるようにする）。
    //   終了値が 0 でないときと同じ枝
    w.on("error", (e) => { errored = e instanceof Error ? `${e.name}: ${e.message}` : String(e); });
    w.on("exit", (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      //   Wait for the streams to end so nothing written last is lost / 最後に書かれた分を落とさないよう、流れの終わりを待つ
      const fin = () => {
        if (code !== 0 || errored) record("crash", "guard_broken", { script, rc: code, why: (errored || err).slice(-300) });
        if (err) process.stderr.write(err);
        resolve(out);
      };
      let left = 2;
      const one = () => { if (--left === 0) fin(); };
      if (w.stdout.readableEnded) one(); else w.stdout.once("end", one);
      if (w.stderr.readableEnded) one(); else w.stderr.once("end", one);
    });
  });
}

/** The reason a gate stopped, from its JSON, or null / 門の JSON から止めた理由を取り出す。止めていなければ null */
export function reasonOf(obj: unknown): string | null {
  if (!isObj(obj)) return null;
  const h = obj.hookSpecificOutput;
  if (isObj(h) && (h.permissionDecision === "deny" || h.permissionDecision === "ask")) return String(h.permissionDecisionReason || "(理由なし)");
  if (obj.decision === "block") return String(obj.reason || "(理由なし)");
  return null;
}

/** The gate version in use: the first 12 characters of HEAD's commit when the copy is a git tree (reads .git, starts no git), else
 *  "v" + plugin.json's version, else null / いま動いている門の版。写しが git の木なら HEAD の頭 12 字（.git を読むだけ）、でなければ plugin.json の版 */
export function gateVersion(): string | null {
  const repo = dirname(dirname(dirname(HERE)));
  let g = join(repo, ".git");
  const read = (p: string) => readFileSync(p, "utf8");
  try {
    if (statSync(g).isFile()) g = read(g).split("gitdir:", 2)[1].trim();   // a worktree's .git is a file / 作業木の .git は file
    const head = read(join(g, "HEAD")).trim();
    if (!head.startsWith("ref: ")) return head.slice(0, 12) || null;
    const ref = head.slice(5).trim();
    for (const base of [g, g.includes("worktrees") ? join(g, "..", "..") : g]) {
      try { return read(join(base, ref)).trim().slice(0, 12) || null; } catch { /* next / 次へ */ }
      try {
        for (const line of read(join(base, "packed-refs")).split("\n")) if (line.trimEnd().endsWith(" " + ref)) return line.split(/\s+/u)[0].slice(0, 12);
      } catch { /* next / 次へ */ }
    }
  } catch { /* fall back / 版へ */ }
  const v = pluginVersion();
  return v ? "v" + v : null;
}

/** When the version differs from the one seen last, write a gate_version row. The mark lives next to the decision log /
 *  前に見た版と違えば gate_version の行を書く。印の置き場は判定の記録の隣 */
function noteVersion(): void {
  try {
    const v = gateVersion();
    if (!v) return;
    const p = LOG + ".version";
    let prev: string | null = null;
    try { prev = readFileSync(p, "utf8").trim(); } catch { prev = null; }
    if (prev === v) return;
    record("note", "gate_version", { version: v, prev });
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, v);
  } catch { /* best effort / 残せる限り */ }
}

/** **A gate's plain-text output becomes a note the model reads** on the events where Claude Code does not hand plain stdout to the
 *  model (PreToolUse, PostToolUse: it goes only to the transcript). Without this, pr-guard's "no review record, not stopped" reached
 *  the transcript but not the model (2026-12-04, found by running a fresh session with the published plugin). Other events keep
 *  plain text as it is (UserPromptSubmit and SessionStart hand it to the model) /
 *  **門の素の文の出力を、モデルが読む注記にする**。Claude Code が素の stdout をモデルに渡さない行事（PreToolUse・PostToolUse。会話の記録にだけ残る）で。
 *  これが無いと、pr-guard の「査読の記録なし・止めていない」は会話の記録に残るだけでモデルに届かなかった（2026-12-04、公開版を入れた試しの会話で見つけた）。
 *  ほかの行事では素の文のまま（UserPromptSubmit・SessionStart はモデルに渡す） */
export const PLAIN_TO_CONTEXT = new Set(["PreToolUse", "PostToolUse"]);
export function wrapPlain(lines: string[], event: string = EVENT): string[] {
  if (!PLAIN_TO_CONTEXT.has(event)) return lines;
  return lines.map((line) => {
    try { JSON.parse(line); return line; } catch { /* plain text / 素の文 */ }
    return JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: line } });
  });
}

/** **Two or more JSON lines with a note, a user message or a hookSpecificOutput are merged into one**: two JSON lines may
 *  not be read. Notes join with "\n\n", user messages with "\n"; other fields keep the first; hookEventName is the event /
 *  **注記・利用者向けの知らせ・hookSpecificOutput を出す JSON が 2 つ以上なら 1 つに束ねる**（2 行の JSON は読まれない恐れ）。注記は "\n\n"、知らせは改行で連結し、
 *  ほかの欄は先に出た方を残す。hookEventName は行事 */
export function mergeContexts(lines: string[], event: string = EVENT): string[] {
  const objs: [number, Obj][] = [];
  lines.forEach((line, i) => {
    let o: unknown;
    try { o = JSON.parse(line); } catch { return; }
    if (isObj(o) && (isObj(o.hookSpecificOutput) || o.systemMessage)) objs.push([i, o]);
  });
  if (objs.length < 2) return lines;
  const merged: Obj = {}, hso: Obj = {}, ctxs: string[] = [];
  for (const [, o] of objs) {
    for (const [k, v] of Object.entries(o)) if (k !== "hookSpecificOutput" && !(k in merged)) merged[k] = v;
    const h = o.hookSpecificOutput;
    if (!isObj(h)) continue;
    for (const [k, v] of Object.entries(h)) if (k !== "additionalContext" && k !== "hookEventName" && !(k in hso)) hso[k] = v;
    if (h.additionalContext) ctxs.push(String(h.additionalContext));
  }
  const msgs = objs.filter(([, o]) => o.systemMessage).map(([, o]) => String(o.systemMessage));
  if (msgs.length) merged.systemMessage = msgs.join("\n");
  if (ctxs.length) hso.additionalContext = ctxs.join("\n\n");
  if (Object.keys(hso).length) { hso.hookEventName = event; merged.hookSpecificOutput = hso; }
  const drop = new Set(objs.map(([i]) => i));
  const out: string[] = [];
  lines.forEach((line, i) => {
    if (i === objs[0][0]) out.push(JSON.stringify(merged));
    else if (!drop.has(i)) out.push(line);
  });
  return out;
}

/** **"maynae is running in this conversation"**: <state>/entry/<session id>, written anew on every event, holding the version. Another
 *  product that carries its own copies of these gates reads the time of this file and rests its copies while maynae runs them; when the
 *  file stops being fresh (maynae turned off, or not loaded), the copies work again. Written after the wiring was read and only
 *  with the shared part in place: an entry that cannot call its gates leaves no mark. It stops nothing /
 *  **「この会話で maynae が動いている」の印**: <state>/entry/<session id>。行事のたびに書き直し、中身は版。同じ門の写しを持つ別の製品が、この file の時刻を見て、
 *  maynae が門を走らせている間は自分の写しを休ませる。時刻が古くなれば（maynae を切った・読み込まれていない）、写しがまた働く。配線を読んだ後、
 *  共有の部品が在るときだけ書く。門を呼べない入口は印を残さない。何も止めない */
export const ENTRY_MARKS = join(STATE, "entry");
const MARK_DAYS = 7;
export function markEntry(dir: string = ENTRY_MARKS, session: unknown = D.session_id, event: string = EVENT): void {
  const sid = typeof session === "string" ? session.replace(/[^A-Za-z0-9_-]/gu, "") : "";
  if (!sid) return;
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, sid), (pluginVersion() ?? "") + "\n");
    if (event !== "SessionStart") return;
    for (const f of readdirSync(dir)) try { if (Date.now() - statSync(join(dir, f)).mtimeMs > MARK_DAYS * 864e5) rmSync(join(dir, f), { force: true }); } catch { /* the next one / 次へ */ }
  } catch { /* best effort: without the mark the other product's copies run as well / 残せる限り。印が無ければ、別の製品の写しも走るだけ */ }
}

async function main(): Promise<void> {
  RAW = readFileSync(0, "utf8");
  try {
    const v = JSON.parse(RAW || "{}");
    D = isObj(v) ? v : {};
  } catch { D = {}; }
  //   The gates default the event to PreToolUse; the entry does too / 門は行事の既定を PreToolUse に置いている。受け口も揃える
  EVENT = typeof D.hook_event_name === "string" && D.hook_event_name ? D.hook_event_name : "PreToolUse";
  TOOL = typeof D.tool_name === "string" ? D.tool_name : "";
  NATIVE_EVENT = EVENT;
  //   **A failed tool is translated into the after-tool form**: Claude Code raises PostToolUseFailure, not PostToolUse, when a tool fails,
  //   and without this no after-tool gate would see failed commands
  //   **道具の失敗を、道具の後の形に訳す**: 道具が失敗すると PostToolUse でなく PostToolUseFailure が来るので、訳さないと道具の後の門が 1 本も掛からない
  if (EVENT === "PostToolUseFailure") {
    const err = String(D.error ?? "");
    const m = /^Exit code (\d+)/u.exec(err);
    D = { ...D, hook_event_name: "PostToolUse", maynae_event: "PostToolUseFailure",
      tool_response: { stdout: "", stderr: err, exit_code: m ? Number(m[1]) : null, interrupted: !!D.is_interrupt, is_error: true } };
    RAW = JSON.stringify(D);
    EVENT = "PostToolUse";
  }
  STOP_ACTIVE = !pyFalsy(D.stop_hook_active);

  noteVersion();
  //   A broken defaults file is not silent: the settings it meant are missing from every gate / 壊れた既定の file は黙らない（意図した設定がどの門にも無い）
  if (ENV_DEFAULTS_BAD) record("note", "env_defaults_bad", { path: ENV_DEFAULTS, why: ENV_DEFAULTS_BAD });
  if (NAMED_DEFAULTS_BAD) record("note", "defaults_file_bad", { path: process.env.MAYNAE_DEFAULTS_FILE, why: NAMED_DEFAULTS_BAD });
  const scripts = loadWiring();
  if (existsSync(GATE_LIB)) markEntry();
  if (!scripts.length) finish();

  //   **Without the shared part, close without calling the gates**: every gate takes its way of closing on a crash from
  //   lib/gate.mts; called without it, each fails to load and is only written as guard_broken, so all of them pass silently.
  //   A verdict, not an accident; on an event that passes it is written as skip, not deny
  //   **共有の部品が無いなら、門を呼ばずに閉じる**: 門は落ちたときの閉じ方を lib/gate.mts から取り込む。無いまま呼ぶと、どの門も読み込みで落ちて
  //   guard_broken と残るだけで、全部が黙って通る。事故ではなく判定。通す行事では deny でなく skip で残す
  if (!existsSync(GATE_LIB)) {
    if (!CLOSE_EVENTS.includes(EVENT)) {
      record("skip", "base_missing_pass", { path: GATE_LIB, why: "通す行事" });
      finish();
    }
    record("deny", "base_missing", { path: GATE_LIB });
    finish(blockJson(say("dispatch.base_missing",
      "**土台の `hooks/lib/gate.mts` が無い。** 門は落ちたときの閉じ方をそこから取り込むので、無いまま呼ぶと**落ちても黙って通る。**\n\n" +
      "  配布物が欠けている。**`hooks/lib/gate.mts` を戻してから続けること。**")));
  }

  //   **Run all, then merge.** Stopping at the first would drop the decision log writes the later gates make / **全部走らせてから束ねる**
  const outs = await Promise.all(scripts.map(runOne));

  let reasons: [string, string][] = [];
  let passthru: string[] = [];
  scripts.forEach((script, i) => {
    const out = outs[i];
    if (!(out ?? "").trim()) return;
    let obj: unknown;
    try { obj = JSON.parse(out!); } catch { passthru.push(out!.replace(/\n+$/u, "")); return; }   // not JSON: passed through / JSON でない出力は素通し
    const why = reasonOf(obj);
    if (why !== null) reasons.push([script, why]);
    else passthru.push(out!.replace(/\n+$/u, ""));
  });

  //   Once per turn: on re-entry it passes, or a wrong path could never be reported to the person /
  //   ターンに 1 度だけ。再入では通す（止め続けると、道の誤りを人に伝えられない）
  if (NAMED_DEFAULTS_BAD && EVENT === "Stop" && !STOP_ACTIVE) reasons.push(["dispatch.mts", say("dispatch.defaults_file",
    "**The settings file named by MAYNAE_DEFAULTS_FILE cannot be used** ({{why}}): {{path}}. The gates are running without those settings. " +
    "**Tell the person, so they can fix the path or the file.**", { why: NAMED_DEFAULTS_BAD, path: process.env.MAYNAE_DEFAULTS_FILE ?? "" })]);

  //   **Observe mode**: runs, stops nothing, and writes only to the decision log (stdout would be read by the model). The flag's notices go to the
  //   decision log only / **観測**: 走るが止めない。判定の記録にだけ残す（stdout に書くとモデルが読む）。旗の知らせも判定の記録にだけ書く
  if (EVENT === "Stop" && OBSERVE_MODE === "undated") record("note", "observe_undated", { knob: process.env.MAYNAE_OBSERVE });
  if (EVENT === "Stop" && OBSERVE_MODE === "expired") record("note", "observe_expired", { knob: process.env.MAYNAE_OBSERVE });
  if (EVENT === "Stop" && OBS_GATES.mode === "bad") record("note", "observe_gates_bad", { knob: process.env.MAYNAE_OBSERVE_GATES });
  if (EVENT === "Stop" && OBS_GATES.mode === "expired") record("note", "observe_gates_expired", { knob: process.env.MAYNAE_OBSERVE_GATES });
  if (OBS_GATES.mode === "on" && !OBSERVE) {
    const held = reasons.filter(([s]) => OBS_GATES.gates.has(gateName(s)));
    if (held.length) {
      record("note", "observe_gate_pass", { would_block: held.map(([s]) => s) });
      reasons = reasons.filter(([s]) => !OBS_GATES.gates.has(gateName(s)));
    }
  }
  if (OBSERVE) {
    //   note (counted only), not crash: crash means the mechanism could not do its work / crash でなく note
    record("note", "observe_pass", { would_block: reasons.map(([s]) => s), passthru: passthru.length });
    finish();
  }

  //   **Translated back**: PostToolUseFailure has no way to stop (the official docs), so the reasons go as a note under the event's own name
  //   **訳し戻す**: PostToolUseFailure は止める形を持たないので、理由は注記として渡し、hookEventName は元の出来事の名前に直す
  if (NATIVE_EVENT !== EVENT) {
    const ctx = reasons.map(([, w]) => w);
    for (const line of passthru) {
      try {
        const o = JSON.parse(line);
        const h = isObj(o) ? o.hookSpecificOutput : null;
        if (isObj(h) && h.additionalContext) ctx.push(String(h.additionalContext));
      } catch { /* not JSON / JSON でない */ }
    }
    record(ctx.length ? "note" : "pass", "translated", { native: NATIVE_EVENT, notes: ctx.length });
    finish(ctx.length ? JSON.stringify({ hookSpecificOutput: { hookEventName: NATIVE_EVENT, additionalContext: ctx.join("\n\n") } }) : "");
  }

  if (reasons.length) {
    record("deny", "block", { by: reasons.map(([s]) => s) });
    if (reasons.length === 1) finish(blockJson(reasons[0][1]));
    const head = `**${reasons.length}つの機構が同時に止めた。** 全部に応えること。\n`;
    finish(blockJson(head + reasons.map(([s, w], i) => `\n────────── ${i + 1}/${reasons.length}  ${s}\n\n${w}`).join("\n")));
  }

  passthru = mergeContexts(wrapPlain(passthru));
  finish(passthru.join("\n"));
}

//   Run only as the program node was started with (tests import the functions) / node の入口のときだけ走る（試験は関数を読み込む）
const isMain = (() => {
  try { return !!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
})();
if (isMain) {
  process.on("uncaughtException", failClosed);
  main().catch(failClosed);
}
