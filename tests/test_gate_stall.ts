// stall-watch and its core (lib/watch-core.mts). Stage 0: counts only, never stops (2026-12-02).
// stall-watch と芯（lib/watch-core.mts）の試験。段 0: 数えるだけで止めない（2026-12-02）。
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

for (const k of Object.keys(process.env)) if (/^(MAYNAE_|CLAUDE_)/.test(k) || k === "NODE_TEST_CONTEXT") delete process.env[k];
const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
const wk = mkdtempSync(join(tmpdir(), "stall-wk-"));
const LOG = join(wk, "state", "guard.jsonl");
process.env.MAYNAE_STATE_DIR = join(wk, "state");
after(() => { rmSync(wk, { recursive: true, force: true }); });

const core = await import(pathToFileURL(join(PLUGIN, "hooks", "lib", "watch-core.mts")).href) as typeof import("../dist/claude-code/hooks/lib/watch-core.mts");
const gate = await import(pathToFileURL(join(PLUGIN, "hooks", "stall-watch.mts")).href) as typeof import("../dist/claude-code/hooks/stall-watch.mts");

type Row = Record<string, unknown>;
const tableOf = (...cmds: string[]) => {
  const t = new Map<string, import("../dist/claude-code/hooks/lib/watch-core.mts").Work>();
  for (const c of cmds) core.applyCommand(t, c);
  return [...t.values()];
};

// ---- the core / 芯 ----

test("stall-watch 芯: self の行が残り、走っている物が 0 なら止める側（would_stop）", () => {
  const v = core.judge(tableOf(': work add a "Aを直す"'), 0);
  assert.equal(v.stop, true);
  assert.equal(v.rule, "would_stop");
  assert.deepEqual(v.left.map((w) => w.what), ["Aを直す"]);
});

test("stall-watch 芯: 裏で 1 つでも走っていれば通す / 人と相手の待ちだけなら通す / 行が無ければ通す", () => {
  assert.equal(core.judge(tableOf(": work add a x"), 1).rule, "ok_running");
  assert.equal(core.judge(tableOf(": work add a x\n: work wait a human"), 0).rule, "ok_waiting");
  assert.equal(core.judge(tableOf(": work add a x\n: work wait a peer"), 0).rule, "ok_waiting");
  assert.equal(core.judge([], 0).rule, "no_rows");
});

test("stall-watch 芯: done で閉じる・wait self で戻す・形の悪い行は数えて落とさない", () => {
  assert.equal(tableOf(": work add a x", ": work done a").length, 0);
  assert.equal(core.judge(tableOf(": work add a x", ": work wait a human", ": work wait a self"), 0).rule, "would_stop");
  const t = new Map();
  assert.deepEqual(core.applyCommand(t, ": work done nope\n: work wait nope human\n: work add b\n: work add c y"), { seen: 4, bad: 3 });
  assert.equal(t.size, 1);
  //   Review 2026-12-02: an ID in kana or over 40 characters was dropped without a count; a CR at the end was dropped too
  //   査読 2026-12-02: 仮名の ID・40 字を超える ID は数えずに消えていた。行末の CR も消えていた
  const u = new Map();
  assert.deepEqual(core.applyCommand(u, ": work add 修正1 x\n: work add " + "a".repeat(41) + " x\n: work add d y\r\n: work done d\r"), { seen: 4, bad: 2 });
  assert.equal(u.size, 0);
});

test("stall-watch 芯: 仕事の命令でない行は見ない（`:` の無い work・echo の中の文）", () => {
  assert.equal(tableOf("work add a x", 'echo ": work add a x"', "git commit -m ': work add a x'").length, 0);
  //   `;` stays in the text (one command per line) / `;` は文の一部（1 行に 1 つ）
  assert.deepEqual(tableOf(": work add a x; y").map((w) => w.what), ["x; y"]);
});

test("stall-watch 芯: `;`・`&&` の直後に `: work` が続けば、次の命令として読む（つないだ行が 1 つの長い文になっていた。2026-12-02）", () => {
  assert.deepEqual(tableOf(': work add a "x; y"; : work wait a human && : work add b z').map((w) => [w.id, w.what, w.wait]),
    [["a", "x; y", "human"], ["b", "z", "self"]]);
  assert.equal(tableOf(": work add a x;: work done a").length, 0);
  const t = new Map();
  assert.deepEqual(core.applyCommand(t, "echo hi; : work add c y; : work done nope"), { seen: 2, bad: 1 });
});

// ---- the Claude Code adapter / Claude Code の口 ----

const line = (o: Row) => JSON.stringify(o);
const use = (id: string, name: string, input: Row) => line({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } });
const result = (id: string, text: string) => line({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: text }] } });
const notice = (task: string) => line({ type: "user", message: { content: `<task-notification>\n<task-id>${task}</task-id>\n</task-notification>` } });

const err = (id: string, text: string) => line({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, is_error: true, content: text }] } });
const noticeUse = (use: string) => line({ type: "user", message: { content: `<task-notification>\n<task-id>zz</task-id>\n<tool-use-id>${use}</tool-use-id>\n</task-notification>` } });

test("stall-watch 口: 裏の作業は 始めた − 終わりの知らせ − TaskStop で数える（実物の結果の形）", () => {
  const lines = [
    use("u1", "Bash", { command: "sleep 9", run_in_background: true }), result("u1", "Command running in background with ID: b1. Output is being written to: x"),
    use("u2", "Bash", { command: "sleep 9", run_in_background: true }), result("u2", "Command running in background with ID: b2."),
    //   The Agent and Monitor of this environment have no run_in_background (review 2026-12-02) / この環境の Agent と Monitor は run_in_background を持たない
    use("u3", "Agent", { prompt: "x" }), result("u3", "Async agent launched successfully.\nagent_id: ap4-x (internal ID)"),
    use("u5", "Monitor", { command: "x" }), result("u5", "Monitor started (task btrf04vqg, timeout 1800000ms)."),
    notice("b1"), use("u4", "TaskStop", { task_id: "b2" }),
  ];
  assert.equal(gate.readTranscript(lines).running, 2);
  assert.equal(gate.readTranscript([...lines, notice("ap4-x"), noticeUse("u5")]).running, 0);
  //   A synchronous Agent is not a background job / 同期の Agent は裏の作業ではない
  assert.equal(gate.readTranscript([use("u6", "Agent", { prompt: "x" }), result("u6", "done: the answer")]).running, 0);
});

test("stall-watch 口: **再送の行（api-request-blob）は読まない**・同じ呼び出しは 1 回だけ当てる（査読 2026-12-02）", () => {
  const blob = (id: string, name: string, input: Row) => line({ type: "api-request-blob", message: { content: [{ type: "tool_use", id, name, input }] } });
  const lines = [use("u1", "Bash", { command: "s", run_in_background: true }), result("u1", "running in background with ID: b1"),
    blob("u1", "Bash", { command: "s", run_in_background: true }), notice("b1")];
  assert.equal(gate.readTranscript(lines).running, 0);
  const work = [use("w1", "Bash", { command: ": work add a x" }), use("w2", "Bash", { command: ": work done a" })];
  assert.equal(gate.readTranscript([...work, blob("w1", "Bash", { command: ": work add a x" })]).open.length, 0);
  assert.equal(gate.readTranscript([...work, use("w1", "Bash", { command: ": work add a x" })]).open.length, 0);
  //   A resend whose original fell before the last 4 MB is the first sight of that call: only the line type keeps it out
  //   元の行が末尾 4 MB より前に落ちた再送は、その呼び出しを初めて見る形。行の種類で外すしかない
  const only = gate.readTranscript([blob("w9", "Bash", { command: ": work add z x" }), blob("u7", "Bash", { command: "s", run_in_background: true }),
    line({ type: "api-request-blob", message: { content: [{ type: "tool_result", tool_use_id: "u7", content: "with ID: b7" }] } })]);
  assert.deepEqual([only.open.length, only.running], [0, 0]);
});

test("stall-watch 口: 拒まれた裏の Bash は始まっていない・AI の本文の task-id は終わりではない（査読 2026-12-02）", () => {
  assert.equal(gate.readTranscript([use("u1", "Bash", { command: "s", run_in_background: true }), err("u1", "PreToolUse:Bash hook error: no")]).running, 0);
  const said = line({ type: "assistant", message: { content: [{ type: "text", text: "<task-notification><task-id>b1</task-id>" }] } });
  assert.equal(gate.readTranscript([use("u1", "Bash", { command: "s", run_in_background: true }), result("u1", "with ID: b1"), said]).running, 1);
  //   The person quoting an id in their own words is not an end either / 人が自分の言葉で id を引いても終わりではない
  const quoted = line({ type: "user", message: { content: "さっき <task-id>b1</task-id> と出ました" } });
  assert.equal(gate.readTranscript([use("u1", "Bash", { command: "s", run_in_background: true }), result("u1", "with ID: b1"), quoted]).running, 1);
});

test("stall-watch 口: 子の行（isSidechain）の仕事の命令は数えない・id の分からない裏の Bash は tool-use id の知らせで終わる", () => {
  const side = line({ type: "assistant", isSidechain: true, message: { content: [{ type: "tool_use", id: "s", name: "Bash", input: { command: ": work add z x" } }] } });
  assert.equal(gate.readTranscript([side]).open.length, 0);
  const l = [use("u9", "Bash", { command: "x", run_in_background: true }), result("u9", "?")];
  assert.equal(gate.readTranscript(l).running, 1);
  assert.equal(gate.readTranscript([...l, noticeUse("u9")]).running, 0);
  //   A notice that arrived during a turn is an attachment; a person's queued words in the same shape are not a notice
  //   ターンの途中に届いた知らせは添え物。同じ形の人の発言は知らせではない
  const q = (kind: string) => line({ type: "attachment", attachment: { type: "queued_command", origin: { kind }, prompt: "<task-notification>\n<tool-use-id>u9</tool-use-id>\n</task-notification>" } });
  assert.equal(gate.readTranscript([...l, q("task-notification")]).running, 0);
  assert.equal(gate.readTranscript([...l, q("human")]).running, 1);
});

test("stall-watch 芯: 会話どうしの問いは行を足す（送った問い＝peer、受けた問い＝self）。返事・答えで閉じる（2026-12-02）", () => {
  assert.ok(core.isQuestion("確かめました。\nあなたに聞きます: 入れ直せますか"));
  assert.ok(core.isQuestion("どちらにしますか？\n"));
  assert.ok(!core.isQuestion("受けました。公開したら一言ください。"));
  const t = new Map<string, import("../dist/claude-code/hooks/lib/watch-core.mts").Work>();
  core.applyPeerMessage(t, "sent", "peer-a", "入れ直せますか？");
  assert.deepEqual([...t.values()].map((w) => [w.id, w.wait]), [["ask:peer-a", "peer"]]);
  core.applyPeerMessage(t, "got", "peer-a", "受けました。");
  assert.equal(t.size, 0);
  core.applyPeerMessage(t, "got", "peer-a", "どちらの版に縛りますか？");
  assert.equal(core.judge([...t.values()], 0).rule, "would_stop");
  core.applyPeerMessage(t, "sent", "peer-a", "03a78d3 です。");
  assert.equal(t.size, 0);
});

test("stall-watch 口: 相手の便は user の行と添え物（peer）の両方から読み、宛先と名前を同じ相手に寄せる・拒まれた送信は数えない", () => {
  const got = (body: string) => `Another Claude session sent a message:\n<cross-session-message from="bridge:s1" from-name="peer-a" from-mode="bypass">\n${body}\n</cross-session-message>\n\nThis came from another Claude session?`;
  const userGot = (body: string) => line({ type: "user", message: { content: got(body) } });
  const queuedGot = (body: string) => line({ type: "attachment", attachment: { type: "queued_command", origin: { kind: "peer" }, prompt: got(body) } });
  const send = (id: string, to: string, message: string) => use(id, "SendMessage", { to, message });
  //   The wrapper's own trailing "?" is outside the tags and is not read / 包みの文の「?」はタグの外なので読まない
  assert.equal(gate.readTranscript([userGot("受けました。")]).open.length, 0);
  const asked = [userGot("どちらにしますか？")];
  assert.deepEqual(gate.readTranscript(asked).open.map((w) => [w.id, w.wait]), [["reply:peer-a", "self"]]);
  assert.equal(gate.readTranscript([queuedGot("どちらにしますか？")]).open.length, 1);
  //   Answered through the address, not the name / 名前でなく宛先へ答えても閉じる
  assert.equal(gate.readTranscript([...asked, send("m1", "bridge:s1", "前のほうです。"), result("m1", "ok")]).open.length, 0);
  assert.equal(gate.readTranscript([...asked, send("m1", "bridge:s1", "前のほうです。"), err("m1", "refused")]).open.length, 1);
  //   A question sent waits on the peer, and its reply closes it / 送った問いは相手待ち、返事で閉じる
  const out = [send("m2", "peer-a", "あなたに聞きます: 入れ直せますか"), result("m2", "ok")];
  assert.deepEqual(gate.readTranscript(out).open.map((w) => w.wait), ["peer"]);
  assert.equal(gate.readTranscript([...out, queuedGot("入れ直しました。")]).open.length, 0);
});

/** Call the gate's main with a transcript; what it printed and the rows it wrote / 会話の記録を渡して main を呼ぶ。刷った文と書いた行 */
function stop(lines: string[] | null, event = "Stop"): { out: string; rows: Row[] } {
  const tp = join(wk, `t-${Math.random()}.jsonl`);
  if (lines) writeFileSync(tp, lines.join("\n") + "\n");
  rmSync(LOG, { force: true });
  let out = "";
  const write = process.stdout.write;
  process.stdout.write = ((s: string | Uint8Array) => { out += String(s); return true; }) as typeof process.stdout.write;
  try { gate.main({ hook_event_name: event, session_id: "T-stall", transcript_path: lines ? tp : join(wk, "none.jsonl") }); }
  finally { process.stdout.write = write; }
  let rows: Row[] = [];
  try { rows = readFileSync(LOG, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Row); } catch { /* none */ }
  return { out, rows };
}

test("stall-watch: **段 0 は止めない**。止める側でも何も刷らず、判定の記録に would_stop の行を 1 つ書く", () => {
  const { out, rows } = stop([use("u1", "Bash", { command: ': work add a "Aを直す"' })]);
  assert.equal(out, "");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].rule, "would_stop");
  assert.equal(rows[0].would_stop, true);
  assert.equal(rows[0].bg_running, 0);
  assert.equal(rows[0].decision, "note");
  assert.deepEqual(rows[0].left, ["a: Aを直す"]);
});

test("stall-watch: 走っていれば ok_running・記録が無ければ no_transcript・Stop でなければ skip", () => {
  const r1 = stop([use("u1", "Bash", { command: ": work add a x" }), use("u2", "Bash", { command: "s", run_in_background: true }), result("u2", "with ID: b9")]);
  assert.equal(r1.rows[0].rule, "ok_running");
  assert.equal(stop(null).rows[0].rule, "no_transcript");
  assert.equal(stop([], "PreToolUse").rows[0].rule, "not_applicable");
});

test("stall-watch: **落ちても止めない**（run() を通す。Stop の門の既定は落ちたら block）", () => {
  const tp = join(wk, "crash.jsonl");
  writeFileSync(tp, use("u1", "Bash", { command: ": work add a x" }) + "\n");
  rmSync(LOG, { force: true });
  const env = { ...process.env, MAYNAE_STATE_DIR: join(wk, "state"), MAYNAE_STALL_TEST_THROW: "1" };
  const r = spawnSync(process.execPath, [join(PLUGIN, "hooks", "stall-watch.mts")], {
    input: JSON.stringify({ hook_event_name: "Stop", session_id: "T-stall", transcript_path: tp }), encoding: "utf8", env });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "");
  const rows = readFileSync(LOG, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Row);
  assert.deepEqual(rows.map((x) => [x.hook, x.decision, x.rule]), [["stall-watch", "crash", "hook_crashed"]]);
});
