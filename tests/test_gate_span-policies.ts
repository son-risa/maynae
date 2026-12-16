// span-policies (the stall span S3) and the span book (lib/span-book.mts). Counts only, never stops (2026-12-16).
// The span replay: each scene in tests/scenes/span-s3.json (and span-s3-amate.json) is played event by event. Each transcript line carries
// the scene's time; the clock is put to the scene's time only for the person's word and the answer (not in the transcript yet), and to 0
// elsewhere, so a mark that read the clock instead of the transcript shows in the span's length.
// span-policies（止まりの区間 S3）と帳面（lib/span-book.mts）の試験。数えるだけで止めない（2026-12-16）。
// 区間の再生: tests/scenes/span-s3.json（と span-s3-amate.json）の場面を行事ごとに流す。会話の記録の行は場面の時刻を持つ。時計は、
// 人の一言と答え（まだ記録に無い）のときだけ場面の時刻にし、ほかは 0 にする。記録でなく時計を読んだ印は、区間の長さに出る。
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
const watcher = await imp<typeof import("../dist/claude-code/hooks/span-watch.mts")>("span-watch.mts");
const reader = await imp<typeof import("../dist/claude-code/hooks/lib/span-transcript.mts")>("lib/span-transcript.mts");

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

type Tool = { bg?: string; end?: string; work?: string; cron?: boolean; agent?: string; idle?: string; enqueue?: string; at?: string };
type Question = { question: string; header?: string; options: { label: string; description?: string }[]; multiSelect?: boolean };
type Step = { at: string; event: string; reply?: string; prompt?: string; tools?: Tool[]; stop_hook_active?: boolean;
  questions?: Question[]; answers?: Record<string, string>; answer_text?: string };
type Scene = { name: string; kind: string; for?: string; steps: Step[];
  expect: { rules: string[]; would_stop: boolean[]; excluded?: boolean[]; rewrites?: number; minutes?: number; notices?: number; close_why?: string } };
const scenesOf = (f: string): Scene[] => (JSON.parse(readFileSync(join(HERE, "scenes", f), "utf8")) as { scenes: Scene[] }).scenes;
const SCENES = scenesOf("span-s3.json");
//   Checked on another machine (2026-12-16, the review's second and third additions); rewritten skeletons /
//   別の機械で確かめた区間（2026-12-16、査読の追記 2・3）。骨を言い換えた
const AMATE = scenesOf("span-s3-amate.json");
const CLOSING = new Set(["UserPromptSubmit", "PostToolUse"]);

const line = (o: Row) => JSON.stringify(o);
let n = 0;
/** The transcript lines for the tools of a step (the skeleton the adapter reads) / 段の道具の、会話の記録の行（口が読む骨） */
function toolLines(t: Tool): Row[] {
  const id = `toolu_${++n}`;
  if (t.agent) return [{ type: "assistant", message: { content: [{ type: "tool_use", id, name: "Agent", input: { name: t.agent, prompt: "p", run_in_background: true } }] } },
    { type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: `Spawned successfully. agent_id: ${t.agent}@team` }] } }];
  if (t.idle) return [{ type: "user", message: { content: `<teammate-message teammate_id="${t.idle}">{"type":"idle_notification","from":"${t.idle}","idleReason":"available"}</teammate-message>` } }];
  //   A notice queued at its own time (delivered later) / 自分の時刻に積まれた知らせ（届くのは後）
  if (t.enqueue) return [{ type: "queue-operation", operation: "enqueue", timestamp: t.at, content: `<task-notification>\n<task-id>${t.enqueue}</task-id>\n</task-notification>` }];
  if (t.bg) return [{ type: "assistant", message: { content: [{ type: "tool_use", id, name: "Bash", input: { command: "sleep 1", run_in_background: true } }] } },
    { type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: `Command running in background with ID: ${t.bg}` }] } }];
  if (t.end) return [{ type: "user", message: { content: `<task-notification>\n<task-id>${t.end}</task-id>\n</task-notification>` } }];
  if (t.work) return [{ type: "assistant", message: { content: [{ type: "tool_use", id, name: "Bash", input: { command: t.work } }] } }];
  if (t.cron) return [{ type: "assistant", message: { content: [{ type: "tool_use", id, name: "CronCreate", input: {} }] } }];
  return [];
}

/** Play one scene; returns the gate's rows (one per step) and the book / 場面を 1 つ流す。門の行（段ごとに 1 行）と帳面を返す */
export async function replay(sc: Scene, session = "s-" + sc.name): Promise<{ rows: Row[]; marks: ReturnType<typeof book.marks> }> {
  const m = memory();
  const oldStore = lib.useState(m.store);
  let t = 0;
  const oldClock = book.useClock(() => t);
  const tr = join(wk, `${session}.jsonl`);
  const lines: string[] = [];
  //   Each line carries the step's time unless it has its own (a queued notice) / 行は段の時刻を持つ（積まれた知らせは自分の時刻）
  const add = (at: string, rows: Row[]): void => { for (const r of rows) lines.push(line({ timestamp: at, ...r })); };
  try {
    for (const st of sc.steps) {
      //   The clock is the scene's only where the gate must read it / 時計は、門が時計を読むべき行事でだけ場面の時刻
      t = CLOSING.has(st.event) ? Date.parse(st.at) : 0;
      for (const x of st.tools ?? []) add(st.at, toolLines(x));
      const input = { questions: st.questions ?? [] };
      if (st.event === "Stop") add(st.at, [{ type: "assistant", message: { content: [{ type: "text", text: st.reply ?? "" }] } }]);
      else if (st.event === "PreToolUse") add(st.at, [{ type: "assistant", message: { content: [{ type: "tool_use", id: `toolu_${++n}`, name: "AskUserQuestion", input }] } }]);
      else if (st.event === "UserPromptSubmit") add(st.at, [{ type: "user", message: { content: st.prompt ?? "" } }]);
      writeFileSync(tr, lines.join("\n") + "\n");
      const d: Row = { hook_event_name: st.event, session_id: session, transcript_path: tr, cwd: wk };
      if (st.event === "Stop") { d.last_assistant_message = st.reply ?? ""; d.stop_hook_active = st.stop_hook_active ?? false; }
      else if (st.event === "UserPromptSubmit") d.prompt = st.prompt ?? "";
      else {
        d.tool_name = "AskUserQuestion";
        d.tool_input = input;
        if (st.event === "PostToolUse") d.tool_response = st.answer_text ?? { questions: input.questions, answers: st.answers ?? {} };
      }
      await gate.main(d);
    }
    return { rows: m.rows.filter((r) => r.hook === "span-policies"), marks: book.marks(session) };
  } finally { lib.useState(oldStore); book.useClock(oldClock); }
}

for (const sc of [...SCENES, ...AMATE]) {
  test(`span-policies 再生: ${sc.name}（${sc.kind}${sc.for ? " " + sc.for : ""}）の行が期待どおり`, async () => {
    const { rows, marks } = await replay(sc);
    assert.deepEqual(rows.map((r) => r.rule), sc.expect.rules, JSON.stringify(rows));
    assert.ok(rows.every((r) => r.decision !== "deny" && r.decision !== "crash"), "never stops, never crashes / 止めない・落ちない");
    assert.deepEqual(rows.filter((r) => r.rule === "span_open").map((r) => r.would_stop), sc.expect.would_stop);
    if (sc.expect.excluded !== undefined) assert.deepEqual(rows.filter((r) => r.rule === "span_open").map((r) => r.excluded), sc.expect.excluded);
    //   The book and the decision log agree: one open mark per span_open row, one close mark per closing row /
    //   帳面と判定の記録が合う: span_open の行ごとに開く印 1 つ、閉じる行ごとに閉じる印 1 つ
    assert.equal(marks.filter((x) => x.kind === "open").length, sc.expect.rules.filter((r) => r === "span_open").length);
    assert.equal(marks.filter((x) => x.kind === "close").length, sc.expect.rules.filter((r) => r === "span_confirmed" || r === "span_unconfirmed").length);
    const close = rows.find((r) => r.rule === "span_confirmed" || r.rule === "span_unconfirmed");
    if (sc.expect.rewrites !== undefined) assert.equal(close?.rewrites, sc.expect.rewrites);
    if (sc.expect.minutes !== undefined) assert.equal(close?.minutes, sc.expect.minutes);
    if (sc.expect.notices !== undefined) assert.equal(close?.notices, sc.expect.notices);
    if (sc.expect.close_why !== undefined) assert.equal(close?.close_why, sc.expect.close_why);
    //   The span's length is the scene's time from the opening step to the closing one, not the run's (one row per step) /
    //   区間の長さは、開いた段から閉じた段までの場面の時刻で、走らせた時刻ではない（段ごとに 1 行）
    if (close) {
      const first = sc.steps[rows.findIndex((r) => r.rule === "span_open")], last = sc.steps[rows.indexOf(close)];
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

test("span-policies: 同じターンの 2 回目の Stop も最後の返事として判じる。止まりでなければ 1 回目の印を取り下げ、止まりなら数えない・ほかの行事は記録だけ・落ちても止めない", async () => {
  const m = memory();
  const old = lib.useState(m.store);
  const ask = "A と B のどちらにしますか？";
  const done = "方針で A にしました。試験は緑で、これで終わりです。";
  const stop = (s: string, msg: unknown, second = false) => gate.main({ hook_event_name: "Stop", session_id: s, stop_hook_active: second, last_assistant_message: msg });
  try {
    //   1: the first Stop opened, the rewrite is no stall: the opening is taken back / 1 回目で開き、書き直しは止まりでない: 開きを取り下げる
    await stop("w1", ask);
    await stop("w1", done, true);
    //   2: the rewrite is a stall too: written, not counted / 書き直しも止まり: 書くが数えない
    await stop("w2", ask);
    await stop("w2", ask, true);
    await gate.main({ hook_event_name: "UserPromptSubmit", session_id: "w2", prompt: "おすすめで" });
    //   3: a later turn's first Stop stalled again, its rewrite is no stall: that again is taken back / 後のターンの止まりを書き直しが取り下げる
    await stop("w3", ask);
    await stop("w3", ask);
    await stop("w3", done, true);
    await gate.main({ hook_event_name: "UserPromptSubmit", session_id: "w3", prompt: "おすすめで" });
    //   4: the first Stop was no stall, the rewrite (the turn's last reply) is one: counted / 1 回目は止まりでなく、書き直し（最後の返事）が止まり: 数える
    await stop("w4", ask);
    await stop("w4", done);
    await stop("w4", ask, true);
    await gate.main({ hook_event_name: "UserPromptSubmit", session_id: "w4", prompt: "おすすめで" });
    await gate.main({ hook_event_name: "PreToolUse", session_id: "x" });
    await stop("x", ["not", "a string"]);
  } finally { lib.useState(old); }
  const rows = (s: string) => m.rows.filter((r) => r.session === s).map((r) => r.rule);
  assert.deepEqual(rows("w1"), ["span_open", "span_withdrawn"]);
  assert.equal(book.openSpan("w1", "S3"), null, "taken back / 取り下げた");
  assert.deepEqual(rows("w2"), ["span_open", "span_again", "span_confirmed"]);
  assert.equal(m.rows.find((r) => r.session === "w2" && r.rule === "span_again")?.second, true);
  assert.equal(m.rows.find((r) => r.session === "w2" && r.rule === "span_confirmed")?.stalls, 0);
  assert.deepEqual(rows("w3"), ["span_open", "span_again", "span_withdrawn", "span_confirmed"]);
  assert.equal(m.rows.find((r) => r.session === "w3" && r.rule === "span_confirmed")?.stalls, 0);
  assert.deepEqual(rows("w4"), ["span_open", "no_stall", "span_again", "span_confirmed"]);
  assert.equal(m.rows.find((r) => r.session === "w4" && r.rule === "span_again")?.second, undefined);
  assert.equal(m.rows.find((r) => r.session === "w4" && r.rule === "span_confirmed")?.stalls, 1);
  assert.deepEqual(m.rows.filter((r) => r.session === "x").map((r) => [r.decision, r.rule]), [["skip", "not_applicable"], ["crash", "check_failed"]]);
  assert.equal(m.rows.some((r) => r.rule === "second_stop"), false);
});

test("span-policies: 見張りが起こした文（日本語・英語）は、印の鍵で人の一言でないと読む", async () => {
  const m = memory();
  const old = lib.useState(m.store);
  const keep = process.env.MAYNAE_LANG;
  try {
    for (const [s, lg] of [["k-ja", "ja"], ["k-en", "en"]] as const) {
      process.env.MAYNAE_LANG = lg;
      const wake = lib.text("span-watch.wake", { minutes: 30 });
      book.put(s, "S3", "open", { stall_type: "ask", gist: "g" });
      book.put(s, "S3", "overdue", { woke: true, wake_key: book.gistKey(wake) });
      await gate.main({ hook_event_name: "UserPromptSubmit", session_id: s, prompt: wake });
      assert.notEqual(book.openSpan(s, "S3"), null, `${lg}: still open / 開いたまま`);
      await gate.main({ hook_event_name: "UserPromptSubmit", session_id: s, prompt: "おすすめで" });
    }
  } finally { lib.useState(old); if (keep === undefined) delete process.env.MAYNAE_LANG; else process.env.MAYNAE_LANG = keep; }
  for (const s of ["k-ja", "k-en"]) assert.deepEqual(m.rows.filter((r) => r.session === s).map((r) => r.rule), ["watcher_word", "span_confirmed"], s);
});

test("span-policies: 案の名・条件・順の指示は承認だけでない。push・合流・削除の問いは外す。残りが無いと書いた返事は開かない", () => {
  for (const p of ["B案で進めて", "READMEも直してから進めて", "はい、でも先にCIを", "go with plan B", "yes, run the tests first", "2番目でお願いします", "それでいいです、テストも足してください", "進めて。PRは分けて", "了解、明日やって"]) assert.equal(gate.approvesOnly(p), false, p);
  for (const p of ["おすすめ案で進めて", "先に進めてください", "おすすめのA案で進めて", "それでもいいです"]) assert.equal(gate.approvesOnly(p), true, p);
  const none = { self: 0, running: 0, crons: 0 };
  for (const q of ["CIが緑です。mainへpushしてよいですか？ おすすめ: push", "古い枝を削除してよいですか？おすすめ: 削除", "PR #12 をマージしてよいですか？"]) {
    assert.equal(gate.stallOf(q, none)?.excluded, true, q);
    assert.equal(gate.stallOf(q, none)?.would_stop, false, q);
  }
  assert.equal(gate.stallOf("待つものはありません。残っている仕事はありません。", none), null);
  //   Review round 2: nothing to wait for, and the rest decided for tomorrow / 査読の巡 2: 待つ物が無い・残りは明日と決めた分
  assert.equal(gate.stallOf("作業は全部終わりました。結果を待つものはありません。", none), null);
  assert.equal(gate.stallOf("済みました。残りの 2 件は明日やると決めた分で、今日の仕事はありません。", none), null);
  assert.equal(gate.stallOf("結果を待ちます。", none)?.form, "waits_none");
});

test("span-policies: 区間を開く語は、どれも打ち消しと一緒に読む（は・が・も の後の打ち消し、英語は前の not・no）", () => {
  const none = { self: 0, running: 0, crons: 0 };
  for (const q of ["済みました。オーナーの返事を待つ必要はありません。", "終わりました。I'm not waiting for them to finish.", "There is no remaining work.", "どちらにするかを聞く必要はありません。A で済ませました。", "作業は全部終わりました。結果を待つものはありません。"]) assert.equal(gate.stallOf(q, none), null, q);
  //   A statement of work left, and a plain wait or question, still open / 残りの仕事の話・ふつうの待ちと問いは開く
  assert.equal(gate.stallOf("残りの 2 件はまだ終わっていない。", none)?.form, "left_listed");
  //   Not across a comma (review round 3) / 読点は越えない（査読の巡 3）
  assert.equal(gate.stallOf("残りの 3 件は、どれも難しくはありません。", none)?.form, "left_listed");
  assert.equal(gate.stallOf("マージしてよいですか、それとも問題はないですか", none)?.form, "ask_permission");
  assert.equal(gate.stallOf("マサさんの返事を待ちます。", none)?.form, "owner_wait");
  assert.equal(gate.stallOf("どちらにしますか。", none)?.form, "ask_permission");
  assert.equal(gate.said(/待ちます/u).test("待ちます。待つものはありません"), true, "one plain match is enough / 打ち消しの無い 1 つで当たる");
});

test("見張り: 守り 1 の過程は ps の命令の行の頭で探す（lsof の名前は版の番号）。会話の id が命令の行にあれば動いている", () => {
  //   The shapes seen on this Mac on 2026-12-16 (made-up text): a bare claude, a full path, a resume by id or by name, -p, the browser
  //   bridge, and other programs whose command line only mentions claude /
  //   2026-12-16 にこの Mac で見た形（文は作り物）: 素の claude・道つき・id か名前で再開・-p・ブラウザーの橋・命令の行に claude が出るだけのほかの物
  const ps = [
    "  101 claude --dangerously-skip-permissions",
    "  102 claude -r 0a1b2c3d-0000-4000-8000-000000000001",
    "  103 claude --dangerously-skip-permissions --chrome -r amate",
    "  104 /Users/u/.local/bin/claude --chrome-native-host",
    "  105 claude -p あなたは作業を進めている本人です。",
    "  106 /bin/zsh -c source /Users/u/.claude/shell-snapshots/snapshot-zsh-1.sh && claude -r 0a1b2c3d-0000-4000-8000-000000000009",
    "  107 /opt/homebrew/bin/node /Users/u/.claude/plugins/x/claude",
    "  108 2.1.346",
    "  109 /Users/u/.local/bin/claude -r work",
    "  110 /usr/local/bin/node /usr/local/lib/node_modules/@anthropic-ai/claude-code/cli.js -r 0a1b2c3d-0000-4000-8000-000000000002",
    "  111 node /Users/u/tool/cli.js",
    "",
  ].join("\n");
  assert.deepEqual(watcher.claudeProcesses(ps, null), { pids: [101, 102, 103, 105, 109, 110], named: false });
  assert.equal(watcher.claudeProcesses(ps, "0a1b2c3d-0000-4000-8000-000000000001").named, true);
  assert.equal(watcher.claudeProcesses(ps, "0a1b2c3d-0000-4000-8000-000000000009").named, false, "only a claude command line names it / claude の命令の行だけ");
  assert.equal(watcher.claudeProcesses(ps, "amate").named, true);
  assert.equal(watcher.claudeProcesses(ps, "0a1b2c3d-0000-4000-8000-000000000002").named, true, "npm's node cli.js / npm の node cli.js");
  assert.deepEqual(watcher.claudeProcesses("", "s"), { pids: [], named: false });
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

// ---- added 2026-12-16 (second part): AskUserQuestion, queued notices, idle teammates, the watcher /
//      2026-12-16 の続き: AskUserQuestion・積まれた知らせ・止まった仲間・見張り ----

test("span-policies 再生: 別の機械で確かめた本物 4 つは族の確定、陰性 3 つは確定 0（査読の追記 2・3）", async () => {
  const fail = AMATE.filter((s) => s.kind === "fail"), ctl = AMATE.filter((s) => s.kind === "control");
  assert.equal(fail.length, 4);
  for (const sc of fail) assert.equal((await replay(sc)).rows.filter((r) => r.rule === "span_confirmed").length, 1, sc.name);
  assert.equal(ctl.length, 3);
  for (const sc of ctl) assert.equal((await replay(sc)).rows.filter((r) => r.rule === "span_confirmed").length, 0, sc.name);
});

test("span-policies: AskUserQuestion の問いは、おすすめの選択肢と外す問い（本番・公開・人しか知らない事実・許しの語）を読む", () => {
  const q = (question: string, label = "A (Recommended)", description = "") => ({ questions: [{ question, header: "h", options: [{ label, description }, { label: "B" }] }] });
  assert.deepEqual([gate.askStall(q("直し方は A でよいですか"))?.form, gate.askStall(q("直し方は A でよいですか"))?.would_stop], ["ask_tool", true]);
  assert.equal(gate.askStall(q("直し方は A でよいですか", "A", "おすすめ: 前と同じ形"))?.would_stop, true, "the recommendation in a description / description のおすすめ");
  assert.equal(gate.askStall(q("直し方は A でよいですか", "A"))?.would_stop, false, "no recommendation / おすすめが無い");
  for (const t of ["本番機に当ててよいですか", "公開の repo に押してよいですか", "前の 2 つで何が違ったか、心当たりはありますか"]) {
    assert.equal(gate.askStall(q(t))?.excluded, true, t);
    assert.equal(gate.askStall(q(t))?.would_stop, false, t);
  }
  assert.equal(gate.askStall(q("A でよいですか", "allow SAMPLE で進める (Recommended)"))?.excluded, true, "a permission word in an option / 選択肢の許しの語");
  assert.equal(gate.askStall({ questions: [] }), null);
  assert.equal(gate.askStall(null), null);
});

test("span-policies: AskUserQuestion の答えは answers の欄からも、結果の文からも読む", () => {
  assert.deepEqual([...gate.answersOf({ answers: { "どれにしますか": "A (Recommended)" } })], [["どれにしますか", "A (Recommended)"]]);
  assert.deepEqual([...gate.answersOf('Your questions have been answered: "どれにしますか"="A (Recommended)", "いつ"="今". You can now continue.')],
    [["どれにしますか", "A (Recommended)"], ["いつ", "今"]]);
  assert.deepEqual([...gate.answersOf({ content: [{ type: "text", text: '"q"="B"' }] })], [["q", "B"]]);
  assert.equal(gate.answersOf(null).size, 0);
});

test("span-policies: 黙る型に「終わりを待つ」を足した。待つ相手が走っていれば止まりにしない", () => {
  const msg = "係を走らせています。その終わりを待ちます。";
  assert.equal(gate.stallOf(msg, { self: 0, running: 0, crons: 0 })?.form, "waits_none");
  assert.equal(gate.stallOf(msg, { self: 0, running: 1, crons: 0 }), null);
});

test("記録の読み口: 知らせは積まれた時刻で数え、仲間の idle_notification はその名前の裏の Agent を終わらせる", () => {
  const L = (o: Row) => JSON.stringify(o);
  const lines = [
    L({ timestamp: "2026-12-02T00:19:00+09:00", type: "assistant", message: { content: [{ type: "tool_use", id: "a1", name: "Agent", input: { name: "r1", run_in_background: true } }] } }),
    L({ timestamp: "2026-12-02T00:19:01+09:00", type: "user", message: { content: [{ type: "tool_result", tool_use_id: "a1", content: "Spawned successfully" }] } }),
    L({ timestamp: "2026-12-02T00:25:00+09:00", type: "queue-operation", operation: "enqueue", content: "<task-notification>\n<task-id>x</task-id>\n</task-notification>" }),
    L({ timestamp: "2026-12-02T05:00:49+09:00", type: "user", message: { content: "<task-notification>\n<task-id>x</task-id>\n</task-notification>" } }),
  ];
  const r = reader.readSpanTranscript(lines);
  assert.deepEqual(r.notices.map((x) => [x.kind, x.ms]), [["task", Date.parse("2026-12-02T00:25:00+09:00")]]);
  assert.equal(r.lastMs, Date.parse("2026-12-02T05:00:49+09:00"));
  assert.equal(r.running, 1);
  const idle = L({ timestamp: "2026-12-02T05:01:00+09:00", type: "user", message: { content: '<teammate-message teammate_id="r1">{"type":"idle_notification","from":"r1","idleReason":"available"}</teammate-message>' } });
  assert.equal(reader.readSpanTranscript([...lines, idle]).running, 0);
  assert.equal(reader.noticeKind('{"type":"idle_notification","from":"r1","idleReason":"interrupted"}'), null, "only available ends it / available だけが終わり");
});

/** A probe that records what it was asked / 聞かれたことを残す見張りの道具 */
function probe(o: { busy?: boolean; limited?: boolean; held?: boolean } = {}) {
  const woke: [string, string | null, string][] = [];
  return { woke, p: { busy: () => o.busy ?? false, held: () => o.held ?? false, limited: () => o.limited ?? false, wake: (s: string, c: string | null, t: string) => { woke.push([s, c, t]); } } };
}

test("見張り: 期限を過ぎた区間の会話を 1 回だけ起こし、帳面と判定の記録に残す（守り 2・3）", () => {
  const m = memory();
  const old = lib.useState(m.store);
  let t = Date.parse("2026-12-01T10:00:00+09:00");
  const oc = book.useClock(() => t);
  try {
    book.put("s-1", "S3", "open", { session: "s-1", transcript: null, cwd: "/w" });
    const p = probe();
    t += 29 * 60_000;
    assert.deepEqual(watcher.watch(p.p).woke, [], "before the limit / 期限の前");
    t += 2 * 60_000;
    assert.deepEqual(watcher.watch(p.p).woke, ["s-1"]);
    assert.deepEqual(p.woke, [["s-1", "/w", lib.text("span-watch.wake", { minutes: 30 })]]);
    assert.match(p.woke[0][2], /30/);
    t += 60 * 60_000;
    assert.deepEqual(watcher.watch(p.p).woke, [], "once per limit / 1 つの期限に 1 回");
    assert.equal(p.woke.length, 1);
    const od = book.marks("s-1").filter((x) => x.kind === "overdue");
    assert.deepEqual(od.map((x) => x.woke), [true]);
    assert.equal(od[0].wake_key, book.gistKey(p.woke[0][2]), "the key of the waking text / 起こした文の鍵");
    assert.deepEqual(m.rows.filter((r) => r.hook === "span-watch").map((r) => [r.rule, r.session, r.overdue_min]), [["span_woke", "s-1", 31]]);
    //   A closed span is not woken / 閉じた区間は起こさない
    book.put("s-1", "S3", "close");
    book.put("s-2", "S3", "open", {});
    book.put("s-2", "S3", "close");
    t += 60 * 60_000;
    assert.deepEqual(watcher.watch(p.p).woke, []);
  } finally { lib.useState(old); book.useClock(oc); }
});

test("見張り: 動いている会話は起こさず印も置かない（守り 1）、週の上限の知らせの間は数えるだけ（守り 4）", () => {
  const m = memory();
  const old = lib.useState(m.store);
  let t = Date.parse("2026-12-01T10:00:00+09:00");
  const oc = book.useClock(() => t);
  try {
    //   The transcript's last line is newer than 2 minutes / 記録の最後の行が 2 分より新しい
    const tr = join(wk, "watch-moving.jsonl");
    book.put("s-3", "S3", "open", { session: "s-3", transcript: tr, cwd: null });
    t += 40 * 60_000;
    writeFileSync(tr, JSON.stringify({ timestamp: new Date(t - 60_000).toISOString(), type: "user", message: { content: "x" } }) + "\n");
    const p = probe();
    assert.deepEqual(watcher.watch(p.p), { woke: [], limited: [], busy: ["s-3"], held: [] });
    writeFileSync(tr, JSON.stringify({ timestamp: new Date(t - 3 * 60_000).toISOString(), type: "user", message: { content: "x" } }) + "\n");
    //   A claude process in the folder (the probe) / folder に claude の過程（道具）
    assert.deepEqual(watcher.watch(probe({ busy: true }).p).busy, ["s-3"]);
    assert.equal(book.marks("s-3").filter((x) => x.kind === "overdue").length, 0, "no mark while moving / 動く間は印を置かない");
    //   The weekly limit: counted once, not woken / 週の上限: 1 回数え、起こさない
    const lp = probe({ limited: true });
    assert.deepEqual(watcher.watch(lp.p).limited, ["s-3"]);
    assert.deepEqual(watcher.watch(lp.p).limited, []);
    assert.equal(lp.woke.length, 0);
    assert.deepEqual(book.marks("s-3").filter((x) => x.kind === "overdue").map((x) => x.woke), [false]);
    assert.deepEqual(m.rows.filter((r) => r.hook === "span-watch").map((r) => r.rule), ["span_limited"]);
    assert.equal(watcher.realProbe.limited(["x", "You've hit your weekly limit · resets 2pm"]), true);
    assert.equal(watcher.realProbe.limited(["x"]), false);
  } finally { lib.useState(old); book.useClock(oc); }
});

test("見張り: 端末を開いたまま止まった会話は起こさず「開いたまま止まっている」の印だけ置き、門が次の行事で 1 回知らせる（2026-12-16 の方針）", async () => {
  const m = memory();
  const old = lib.useState(m.store);
  let t = Date.parse("2026-12-01T10:00:00+09:00");
  const oc = book.useClock(() => t);
  const said: unknown[] = [];
  const oo = lib.useOutput((v) => { said.push(v); });
  try {
    book.put("s-h", "S3", "open", { session: "s-h", transcript: null, cwd: "/w", stall_type: "ask", gist: "g" });
    const p = probe({ held: true, busy: true });
    t += 31 * 60_000;
    assert.deepEqual(watcher.watch(p.p), { woke: [], limited: [], busy: [], held: ["s-h"] });
    assert.deepEqual(watcher.watch(p.p).held, [], "once per limit / 1 つの期限に 1 回");
    assert.equal(p.woke.length, 0, "not woken / 起こさない");
    assert.deepEqual(book.marks("s-h").filter((x) => x.kind === "overdue").map((x) => [x.woke, x.held]), [[false, true]]);
    //   The first event is a notice (the span stays open), the second the person's word: told once only /
    //   最初の行事は知らせ（区間は開いたまま）、次は人の一言: 知らせは 1 回だけ
    await gate.main({ hook_event_name: "UserPromptSubmit", session_id: "s-h", prompt: "<task-notification>done</task-notification>" });
    await gate.main({ hook_event_name: "UserPromptSubmit", session_id: "s-h", prompt: "進捗は？" });
    assert.deepEqual(said, [{ note: { event: "UserPromptSubmit", text: lib.text("span-policies.held", { minutes: 30 }) } }]);
    const rows = m.rows.filter((r) => r.session === "s-h");
    assert.deepEqual(rows.map((r) => r.rule), ["span_held", "held_told", "not_person", "span_unconfirmed"]);
    assert.equal(rows.at(-1)?.held, true);
  } finally { lib.useState(old); book.useClock(oc); lib.useOutput(oo); }
});

test("span-policies: 区間を閉じた行に、待つ間に積まれた知らせの数と、見張りが起こしたかを書く", async () => {
  const sc = AMATE.find((s) => s.name === "fail-tool-ask-queued-notices")!;
  const m = memory();
  const old = lib.useState(m.store);
  try {
    let t = 0;
    const oc = book.useClock(() => t);
    try {
      await gate.main({ hook_event_name: "PreToolUse", tool_name: "AskUserQuestion", session_id: "w", tool_input: { questions: sc.steps[0].questions } });
      const o = book.openSpan("w", "S3")!;
      t = o.open.ms + 31 * 60_000;
      watcher.watch(probe().p);
      t += 10 * 60_000;
      await gate.main({ hook_event_name: "PostToolUse", tool_name: "AskUserQuestion", session_id: "w", tool_input: { questions: sc.steps[0].questions },
        tool_response: { answers: sc.steps[1].answers } });
      //   Another option than the recommended one is more than an approval / おすすめでない選択肢は承認だけではない
      await gate.main({ hook_event_name: "PreToolUse", tool_name: "AskUserQuestion", session_id: "w", tool_input: { questions: sc.steps[0].questions } });
      await gate.main({ hook_event_name: "PostToolUse", tool_name: "AskUserQuestion", session_id: "w", tool_input: { questions: sc.steps[0].questions },
        tool_response: { answers: { [sc.steps[0].questions![0].question]: sc.steps[0].questions![0].options[1].label } } });
    } finally { book.useClock(oc); }
  } finally { lib.useState(old); }
  const close = m.rows.find((r) => r.hook === "span-policies" && r.rule === "span_confirmed");
  assert.equal(close?.woke, true);
  assert.equal(close?.notices, 0);
  const other = m.rows.filter((r) => r.hook === "span-policies" && r.rule === "span_unconfirmed");
  assert.deepEqual(other.map((r) => [r.close_why, r.woke]), [["more_than_approval", false]]);
});
