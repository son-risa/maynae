// evaluate: calling a gate as a function, for a harness that runs gates in its own process (docs/design/harness-neutral.md, step 2).
// The store here is in memory, as a database-backed one would be: nothing is written under the state folder, nothing to stdout.
// evaluate: 門を関数として呼ぶ（自分の process で門を走らせるハーネスのため。設計の文書の段 2）。
// 置き場はメモリの中（データベースの置き場と同じく、状態の folder にも標準出力にも何も書かない）。
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

for (const k of Object.keys(process.env)) if (/^(MAYNAE_|CLAUDE_)/.test(k) || k === "NODE_TEST_CONTEXT") delete process.env[k];
const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
const wk = mkdtempSync(join(tmpdir(), "evaluate-wk-"));
const STATE = join(wk, "state");
process.env.CLAUDE_PLUGIN_ROOT = PLUGIN;
process.env.MAYNAE_STATE_DIR = STATE;
process.env.MAYNAE_LANG = "en";
after(() => { rmSync(wk, { recursive: true, force: true }); });

type Row = Record<string, unknown>;
type Store = {
  read(f: string, k: string): string | null; write(f: string, k: string, t: string): void; remove(f: string, k: string): void;
  update(f: string, k: string, fn: (o: string | null) => string | null): void; append(f: string, k: string, l: string): void;
  createOnce(f: string, k: string, t: string): boolean; list(f: string): string[]; log(row: Row): void;
};
type Verdict = { deny?: string; block?: string; note?: unknown; tell?: string };
const { evaluate } = await import(pathToFileURL(join(PLUGIN, "hooks", "lib", "evaluate.mts")).href) as {
  evaluate: (gate: string, d: Row, ports?: { state?: Store }) => Promise<{ verdicts: Verdict[]; crashed: boolean }>;
};
const { main: rcMain } = await import(pathToFileURL(join(PLUGIN, "hooks", "rc-guard.mts")).href) as { main: (d: Row) => void };

/** A store in memory, written as a class (methods on the prototype) / メモリの置き場。class で書く（関数は prototype に在る） */
class Mem implements Store {
  m = new Map<string, string>();
  rows: Row[] = [];
  readAs: ((f: string, k: string) => string | null) | null;
  constructor(readAs: ((f: string, k: string) => string | null) | null = null) { this.readAs = readAs; }
  read(f: string, k: string) { return this.readAs ? this.readAs(f, k) : this.m.get(f + "/" + k) ?? null; }
  write(f: string, k: string, t: string) { this.m.set(f + "/" + k, t); }
  remove(f: string, k: string) { this.m.delete(f + "/" + k); }
  update(f: string, k: string, fn: (o: string | null) => string | null) { const v = fn(this.read(f, k)); if (v === null) this.remove(f, k); else this.write(f, k, v); }
  append(f: string, k: string, l: string) { this.m.set(f + "/" + k, (this.m.get(f + "/" + k) ?? "") + l + "\n"); }
  createOnce(f: string, k: string, t: string) { if (this.m.has(f + "/" + k)) return false; this.m.set(f + "/" + k, t); return true; }
  list(f: string) { return [...this.m.keys()].filter((x) => x.startsWith(f + "/")).map((x) => x.slice(f.length + 1)).sort(); }
  log(row: Row) { this.rows.push(row); }
}

const piped = { hook_event_name: "PreToolUse", tool_name: "Bash", session_id: "T-ev", tool_input: { command: 'python3 x.py | tail -4; echo "rc=$?"' } };
const plain = { hook_event_name: "PreToolUse", tool_name: "Bash", session_id: "T-ev", tool_input: { command: "python3 x.py; echo $?" } };

/** Run fn with what the plugin writes to stdout caught. The test runner prints the earlier results in the same process while fn waits; those go
 *  through, or their "ok" and "not ok" lines would be lost /
 *  門の側が標準出力に書く物を拾って fn を走らせる。fn が待つ間に、試験の走らせ役が同じ過程で前の結果を刷る。それは通す（拾うと「ok」「not ok」の行が消える） */
async function quiet<T>(fn: () => Promise<T>): Promise<[T, string]> {
  let out = "";
  const write = process.stdout.write;
  process.stdout.write = ((s: string | Uint8Array, ...rest: never[]) => {
    if (!(new Error().stack ?? "").includes("/hooks/")) return write.call(process.stdout, s, ...rest);
    out += String(s);
    return true;
  }) as typeof process.stdout.write;
  try { return [await fn(), out]; } finally { process.stdout.write = write; }
}

test("evaluate: **門の判定を値で返し、標準出力にも状態の folder にも書かない**。判定の記録は渡した置き場に入る", async () => {
  const mem = new Mem();
  const [r, out] = await quiet(() => evaluate("rc-guard", piped, { state: mem }));
  assert.equal(out, "");
  assert.equal(r.crashed, false);
  assert.equal(r.verdicts.length, 1);
  assert.match(r.verdicts[0].deny ?? "", /\S/u);
  assert.deepEqual(mem.rows.map((x) => [x.hook, x.decision]), [["rc-guard", "deny"]]);
  assert.equal(existsSync(STATE), false, "nothing under the state folder / 状態の folder に何も書かない");
});

test("evaluate: 通す入力では判定が空", async () => {
  const mem = new Mem();
  const [r, out] = await quiet(() => evaluate("rc-guard", plain, { state: mem }));
  assert.deepEqual([r.verdicts, r.crashed, out], [[], false, ""]);
});

test("evaluate: **門が落ちたら crashed、判定はイベントに合った閉じ方**（返事の終わりなら差し戻す）。落ちた行は置き場の記録に入る", async () => {
  //   Every read returns "{}": hearsay's turn notebook must be a list, so the gate throws / 読むと必ず「{}」。hearsay の帳面は並びでなければならず、門が落ちる
  const mem = new Mem(() => "{}");
  const [r, out] = await quiet(() => evaluate("hearsay-guard",
    { hook_event_name: "Stop", session_id: "T-ev", transcript_path: "", last_assistant_message: "done" }, { state: mem }));
  assert.equal(out, "");
  assert.equal(r.crashed, true);
  assert.equal(r.verdicts.length, 1);
  assert.match(r.verdicts[0].block ?? "", /hearsay-guard/u);
  assert.ok(mem.rows.some((x) => x.hook === "hearsay-guard" && x.decision === "crash"));
});

test("evaluate: **同時に呼んでも判定が混ざらない**（1 つずつ走る）", async () => {
  const a = new Mem(), b = new Mem();
  const [[ra, rb], out] = await quiet(() => Promise.all([evaluate("rc-guard", piped, { state: a }), evaluate("rc-guard", plain, { state: b })]));
  assert.equal(out, "");
  assert.deepEqual([ra.verdicts.length, rb.verdicts.length], [1, 0]);
  assert.deepEqual([a.rows.map((x) => x.decision), b.rows.some((x) => x.decision === "deny")], [["deny"], false]);
  //   Without the queue the two calls restore the sink out of order and Claude Code's stdout stays replaced / 列が無いと戻す順が崩れ、標準出力が差し替わったまま残る
  const [, after2] = await quiet(async () => { rcMain(piped); });
  assert.match(after2, /"permissionDecision":"deny"/u, "the sink is back after calls that came together / 同時の呼び出しの後も受け口が戻る");
});

test("evaluate: **呼んだ後は元に戻る**（門を直に呼べば、また Claude Code の形で標準出力へ。置き場も既定の file に戻る）", async () => {
  await quiet(() => evaluate("rc-guard", piped, { state: new Mem() }));
  const [, out] = await quiet(async () => { rcMain(piped); });
  assert.match(out, /"permissionDecision":"deny"/u);
  assert.equal(existsSync(join(STATE, "guard.jsonl")), true, "the default store again / 既定の置き場に戻った");
});

test("evaluate: 門の名前でない文字列は呼び手への例外（hooks/ の外を指させない）", async () => {
  await assert.rejects(evaluate("../x", plain), TypeError);
  await assert.rejects(evaluate("lib/gate", plain), TypeError);
  await assert.rejects(evaluate("no-such-gate", plain));
  const [r] = await quiet(() => evaluate("rc-guard", plain, { state: new Mem() }));
  assert.equal(r.crashed, false, "a rejected call does not block the queue / 断った呼び出しで列が止まらない");
});

//   2026-12-09: no answer in time passes (decided that day). The harness then acts on its own rules only /
//   2026-12-09: 時間内に答えなければ通す（その日の決め）。ハーネスはそのとき自分の決まりだけで動く
const ev2 = await import(pathToFileURL(join(PLUGIN, "hooks", "lib", "evaluate.mts")).href) as {
  evaluateWith: (gate: string, main: (d: Row) => void | Promise<void>, d: Row, ports?: { state?: Store; timeoutMs?: number }) =>
    Promise<{ verdicts: Verdict[]; crashed: boolean; timedOut: boolean }>;
  TIMEOUT_MS: number;
};
const { emit } = await import(pathToFileURL(join(PLUGIN, "hooks", "lib", "gate.mts")).href) as { emit: (v: Verdict) => void };
const wait = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms); });

test("evaluate: **門を渡して呼べる**（evaluateWith。束ねた組み立てのため）", async () => {
  const [r, out] = await quiet(() => ev2.evaluateWith("own-gate", () => { emit({ deny: "no" }); }, plain, { state: new Mem() }));
  assert.deepEqual([r.verdicts, r.crashed, r.timedOut, out], [[{ deny: "no" }], false, false, ""]);
});

test("evaluate: **時間内に答えない門は、判定なしの timedOut で通す**。置き場の記録に 1 行。後から出た判定は次の呼び出しに混ざらない", async () => {
  assert.equal(ev2.TIMEOUT_MS, 10_000);
  const mem = new Mem();
  const slow = async () => { await wait(150); emit({ deny: "late" }); };
  const [r, out] = await quiet(() => ev2.evaluateWith("slow-gate", slow, piped, { state: mem, timeoutMs: 30 }));
  assert.deepEqual([r.verdicts, r.crashed, r.timedOut], [[], false, true]);
  assert.deepEqual(mem.rows.map((x) => [x.hook, x.decision, x.rule, x.ms]), [["slow-gate", "timeout", "evaluate_timeout", 30]]);
  //   The next call waits for the slow gate to finish, then gets only its own verdicts / 次の呼び出しは遅い門が終わるのを待ち、自分の判定だけを受け取る
  const [r2, out2] = await quiet(() => evaluate("rc-guard", plain, { state: new Mem() }));
  assert.deepEqual([r2.verdicts, r2.timedOut], [[], false]);
  assert.doesNotMatch(out + out2, /permissionDecision|"decision"|late/u);
});

//   A harness without a transcript file gives the person's words itself (humanWords). The allow word is built here, never written whole /
//   記録の file の無いハーネスは、人の言葉を自分で渡す（humanWords）。許しの語はここで組み立てる（丸ごとは書かない）
const ev3 = await import(pathToFileURL(join(PLUGIN, "hooks", "lib", "evaluate.mts")).href) as {
  evaluate: (gate: string, d: Row, ports?: { state?: Store; humanWords?: (d: Row) => string }) =>
    Promise<{ verdicts: Verdict[]; crashed: boolean; timedOut: boolean }>;
};
const turnLib = await import(pathToFileURL(join(PLUGIN, "hooks", "lib", "turn.mts")).href) as { humanWords: (d: Row) => string };
const ALLOW_WORD = "allow" + " " + "SEC" + "RET";
const readSecret: Row = { hook_event_name: "PreToolUse", session_id: "s-hw", tool_name: "Read",
  tool_input: { file_path: join(wk, "proj", "." + "env") } };

test("evaluate: **人の言葉を渡せる**（humanWords）。渡した言葉に許しの語があれば secret が通り、無ければ止める。呼んだ後は既定の読み方に戻る", async () => {
  const [denied] = await quiet(() => ev3.evaluate("secret-guard", readSecret, { state: new Mem(), humanWords: () => "please read it" }));
  assert.equal(denied.verdicts.length, 1);
  assert.ok(denied.verdicts[0].deny, JSON.stringify(denied.verdicts));
  const mem = new Mem();
  const [opened] = await quiet(() => ev3.evaluate("secret-guard", readSecret, { state: mem, humanWords: () => "ok, " + ALLOW_WORD }));
  assert.deepEqual([opened.verdicts, opened.crashed], [[], false]);
  assert.deepEqual(mem.rows.map((x) => [x.decision, x.rule]), [["pass", "allow_secret"]]);
  //   The default reader is back: this payload has no transcript, so it reads nothing / 既定の読み方に戻る。この入力に記録は無いので何も読まない
  assert.equal(turnLib.humanWords(readSecret), "");
});
