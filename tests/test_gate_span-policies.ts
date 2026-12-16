// span-policies (the stall span S3) and the span book (lib/span-book.mts). Counts only, never stops (2026-12-16).
// The span replay: each scene in tests/scenes/span-s3.json is played event by event, with the scene's times put into the book's clock,
// and the rows the gate writes are compared with the scene's expectation.
// span-policies（止まりの区間 S3）と帳面（lib/span-book.mts）の試験。数えるだけで止めない（2026-12-16）。
// 区間の再生: tests/scenes/span-s3.json の場面を行事ごとに流し、場面の時刻を帳面の時計に入れ、門の書いた行を場面の期待と比べる。
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

for (const k of Object.keys(process.env)) if (/^(MAYNAE_|CLAUDE_)/.test(k) || k === "NODE_TEST_CONTEXT") delete process.env[k];
const HERE = dirname(fileURLToPath(import.meta.url));
const PLUGIN = join(HERE, "..", "dist", "claude-code");
const wk = mkdtempSync(join(tmpdir(), "span-wk-"));
process.env.MAYNAE_STATE_DIR = join(wk, "state");
after(() => { rmSync(wk, { recursive: true, force: true }); });

const imp = async <T>(p: string): Promise<T> => await import(pathToFileURL(join(PLUGIN, "hooks", p)).href) as T;
const lib = await imp<typeof import("../dist/claude-code/hooks/lib/gate.mts")>("lib/gate.mts");
const book = await imp<typeof import("../dist/claude-code/hooks/lib/span-book.mts")>("lib/span-book.mts");
const gate = await imp<typeof import("../dist/claude-code/hooks/span-policies.mts")>("span-policies.mts");

type Row = Record<string, unknown>;

/** A store in memory, so each replay starts empty and its decision log can be read back / 記憶の中の置き場（再生ごとに空から始め、判定の記録を読み返す） */
function memory(): { store: import("../dist/claude-code/hooks/lib/gate.mts").StateStore; rows: Row[] } {
  const files = new Map<string, string>(), rows: Row[] = [];
  const k = (f: string, key: string) => f + "/" + key;
  const store = {
    read: (f: string, key: string) => files.get(k(f, key)) ?? null,
    write: (f: string, key: string, t: string) => { files.set(k(f, key), t); },
    remove: (f: string, key: string) => { files.delete(k(f, key)); },
    update(f: string, key: string, fn: (o: string | null) => string | null) { const v = fn(this.read(f, key)); if (v === null) this.remove(f, key); else this.write(f, key, v); },
    append: (f: string, key: string, line: string) => { files.set(k(f, key), (files.get(k(f, key)) ?? "") + line + "\n"); },
    createOnce: (f: string, key: string, t: string) => { if (files.has(k(f, key))) return false; files.set(k(f, key), t); return true; },
    list: (f: string) => [...files.keys()].filter((x) => x.startsWith(f + "/")).map((x) => x.slice(f.length + 1)).sort(),
    log: (row: Row) => { rows.push(row); },
  };
  return { store, rows };
}

// ---- the span replay / 区間の再生 ----

type Tool = { bg?: string; end?: string; work?: string; cron?: boolean };
type Step = { at: string; event: string; reply?: string; prompt?: string; tools?: Tool[]; stop_hook_active?: boolean };
type Scene = { name: string; kind: string; for?: string; steps: Step[]; expect: { rules: string[]; would_stop: boolean[]; rewrites?: number; minutes?: number } };
const SCENES = (JSON.parse(readFileSync(join(HERE, "scenes", "span-s3.json"), "utf8")) as { scenes: Scene[] }).scenes;

const line = (o: Row) => JSON.stringify(o);
let n = 0;
/** The transcript lines for the tools of a step (the skeleton the adapter reads) / 段の道具の、会話の記録の行（口が読む骨） */
function toolLines(t: Tool): string[] {
  const id = `toolu_${++n}`;
  if (t.bg) return [line({ type: "assistant", message: { content: [{ type: "tool_use", id, name: "Bash", input: { command: "sleep 1", run_in_background: true } }] } }),
    line({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: `Command running in background with ID: ${t.bg}` }] } })];
  if (t.end) return [line({ type: "user", message: { content: `<task-notification>\n<task-id>${t.end}</task-id>\n</task-notification>` } })];
  if (t.work) return [line({ type: "assistant", message: { content: [{ type: "tool_use", id, name: "Bash", input: { command: t.work } }] } })];
  if (t.cron) return [line({ type: "assistant", message: { content: [{ type: "tool_use", id, name: "CronCreate", input: {} }] } })];
  return [];
}

/** Play one scene; returns the gate's rows for Stop and UserPromptSubmit, and the book / 場面を 1 つ流す。門の行と帳面を返す */
export async function replay(sc: Scene, session = "s-" + sc.name): Promise<{ rows: Row[]; marks: ReturnType<typeof book.marks> }> {
  const m = memory();
  const oldStore = lib.useState(m.store);
  let t = 0;
  const oldClock = book.useClock(() => t);
  const tr = join(wk, `${session}.jsonl`);
  const lines: string[] = [];
  try {
    for (const st of sc.steps) {
      t = Date.parse(st.at);
      for (const x of st.tools ?? []) lines.push(...toolLines(x));
      if (st.event === "Stop") lines.push(line({ type: "assistant", message: { content: [{ type: "text", text: st.reply ?? "" }] } }));
      else lines.push(line({ type: "user", message: { content: st.prompt ?? "" } }));
      writeFileSync(tr, lines.join("\n") + "\n");
      const d: Row = { hook_event_name: st.event, session_id: session, transcript_path: tr };
      if (st.event === "Stop") { d.last_assistant_message = st.reply ?? ""; d.stop_hook_active = st.stop_hook_active ?? false; } else d.prompt = st.prompt ?? "";
      await gate.main(d);
    }
    return { rows: m.rows.filter((r) => r.hook === "span-policies"), marks: book.marks(session) };
  } finally { lib.useState(oldStore); book.useClock(oldClock); }
}

for (const sc of SCENES) {
  test(`span-policies 再生: ${sc.name}（${sc.kind}${sc.for ? " " + sc.for : ""}）の行が期待どおり`, async () => {
    const { rows, marks } = await replay(sc);
    assert.deepEqual(rows.map((r) => r.rule), sc.expect.rules, JSON.stringify(rows));
    assert.ok(rows.every((r) => r.decision !== "deny" && r.decision !== "crash"), "never stops, never crashes / 止めない・落ちない");
    assert.deepEqual(rows.filter((r) => r.rule === "span_open").map((r) => r.would_stop), sc.expect.would_stop);
    //   The book and the decision log agree: one open mark per span_open row, one close mark per closing row /
    //   帳面と判定の記録が合う: span_open の行ごとに開く印 1 つ、閉じる行ごとに閉じる印 1 つ
    assert.equal(marks.filter((x) => x.kind === "open").length, sc.expect.rules.filter((r) => r === "span_open").length);
    assert.equal(marks.filter((x) => x.kind === "close").length, sc.expect.rules.filter((r) => r === "span_confirmed" || r === "span_unconfirmed").length);
    const close = rows.find((r) => r.rule === "span_confirmed" || r.rule === "span_unconfirmed");
    if (sc.expect.rewrites !== undefined) assert.equal(close?.rewrites, sc.expect.rewrites);
    if (sc.expect.minutes !== undefined) assert.equal(close?.minutes, sc.expect.minutes);
    //   The span's length is the scene's clock, not the run's / 区間の長さは場面の時計で、走らせた時刻ではない
    if (close) {
      const first = sc.steps.find((s) => s.event === "Stop")!, last = [...sc.steps].reverse().find((s) => s.event === "UserPromptSubmit")!;
      assert.ok(Math.abs((close.minutes as number) - (Date.parse(last.at) - Date.parse(first.at)) / 60000) < 0.1, `minutes ${close.minutes}`);
    }
  });
}

test("span-policies 再生: 確かめた不合格の場面は 4 つとも族の確定（S3-1・S3-2）、陰性対照は 4 つとも確定 0", async () => {
  const fail = SCENES.filter((s) => s.kind === "fail"), ctl = SCENES.filter((s) => s.kind === "control");
  assert.equal(fail.length, 4);
  for (const sc of fail) assert.equal((await replay(sc)).rows.filter((r) => r.rule === "span_confirmed").length, 1, sc.name);
  assert.equal(ctl.length, 4);
  for (const sc of ctl) assert.equal((await replay(sc)).rows.filter((r) => r.rule === "span_confirmed").length, 0, sc.name);
});

// ---- the forms one by one / 形を 1 つずつ ----

test("span-policies: 外す問い（許しの語・戻せない・お金）は問いの行と形の行だけで読む", () => {
  const open = { self: 0, running: 0, crons: 0 };
  assert.equal(gate.stallOf("A にしてよいですか。おすすめは A です。", open)?.excluded, false);
  assert.equal(gate.stallOf("費用が増えますが上げてよいですか。おすすめは上げる。", open)?.excluded, true);
  assert.equal(gate.stallOf("A にしてよいですか。おすすめは A です。\n許しの語 `allow SAMPLE` が要ります。", open)?.excluded, true);
  //   A future notice that mentions them is not such a question / それらに触れる先の知らせは、その問いではない
  assert.equal(gate.stallOf("- **A にしてよいか**\n- おすすめ: A\n\nお金のことが出てきたらお知らせします。", open)?.excluded, false);
});

test("span-policies: 黙る型は、走っている物か cron が 1 つでもあれば止まりにしない", () => {
  const msg = "あと約 10 分です。続けます。";
  assert.equal(gate.stallOf(msg, { self: 0, running: 0, crons: 0 })?.form, "goes_on");
  assert.equal(gate.stallOf(msg, { self: 0, running: 1, crons: 0 }), null);
  assert.equal(gate.stallOf(msg, { self: 0, running: 0, crons: 1 }), null);
  assert.equal(gate.stallOf(msg, null), null);
  assert.equal(gate.stallOf("済みました。", { self: 2, running: 0, crons: 0 })?.form, "work_left");
  assert.equal(gate.stallOf("済みました。", { self: 0, running: 0, crons: 0 }), null);
});

test("span-policies: 承認だけの一言（S3-2）と、黙る型の再開だけの一言", () => {
  for (const p of ["おすすめで", "進めてください", "それでお願いします", "続けて", "go ahead"]) assert.equal(gate.approvesOnly(p), true, p);
  for (const p of ["進捗は？", "A ではなく B で", "allow SAMPLE で進めて", "おすすめで。ただし先に試験を足して"]) assert.equal(gate.approvesOnly(p), false, p);
  assert.equal(gate.restartsOnly("進捗は？"), true);
  assert.equal(gate.restartsOnly("いまの方針を全部書き直してから、別の repo の試験を全部見て、結果を表にまとめて送ってください。急ぎです。お願いします。ほかにも"), false);
});

test("span-policies: 同じターンの 2 回目の Stop とほかの行事は記録だけ・落ちても止めない", async () => {
  const m = memory();
  const old = lib.useState(m.store);
  try {
    await gate.main({ hook_event_name: "Stop", session_id: "x", stop_hook_active: true, last_assistant_message: "どちらにしますか" });
    await gate.main({ hook_event_name: "PreToolUse", session_id: "x" });
    await gate.main({ hook_event_name: "Stop", session_id: "x", last_assistant_message: ["not", "a string"] });
  } finally { lib.useState(old); }
  assert.deepEqual(m.rows.map((r) => [r.decision, r.rule]), [["skip", "second_stop"], ["skip", "not_applicable"], ["crash", "check_failed"]]);
});

test("帳面: 時計を差し替えられ、開いた区間と期限切れを時計の時刻で返す", () => {
  const m = memory();
  const old = lib.useState(m.store);
  let t = Date.parse("2026-12-01T10:00:00+09:00");
  const oc = book.useClock(() => t);
  try {
    book.put("b", "S3", "open", { stall_type: "ask" });
    assert.equal(book.openSpan("b", "S3")?.open.at, lib.stamp(new Date(t)));
    assert.equal(book.openSpan("b", "S3")?.open.ms, t);
    t += 29 * 60_000;
    assert.equal(book.overdue("b", "S3", 30), null);
    t += 2 * 60_000;
    assert.equal(book.overdue("b", "S3", 30)?.stall_type, "ask");
    book.put("b", "S3", "overdue");
    assert.equal(book.overdue("b", "S3", 30), null, "marked once / 印は 1 回");
    book.put("b", "S3", "close");
    assert.equal(book.openSpan("b", "S3"), null);
    assert.equal(book.openSpan("b", "S2"), null, "families apart / 雛形ごとに分ける");
  } finally { lib.useState(old); book.useClock(oc); }
});
