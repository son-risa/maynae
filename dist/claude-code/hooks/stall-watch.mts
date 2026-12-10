// stall-watch — **at the end of a reply, count whether work is left that nothing will move.** Stage 0: counts only, never stops.
// stall-watch —— **返事の終わりに、残っている仕事を動かす物が何も無いかを数える。** 段 0: 数えるだけで、止めない。
//
//   This file is the Claude Code adapter. The judgment is in lib/watch-core.mts, which knows no host.
//   この file は Claude Code の口。判定は lib/watch-core.mts（どの器も知らない芯）にある。
//
//   What it reads, from the transcript (the last 4 MB):
//   - the work table: Bash commands that are work commands (`: work add ID text`, `: work wait ID self|human|peer`, `: work done ID`)
//   - the background jobs running: tool calls with run_in_background, minus those whose end notice (<task-id>) came, minus TaskStop
//   - CronCreate calls (counted, not judged: see watch-core)
//   会話の記録（末尾 4 MB）から読む物:
//   - 仕事の表: 仕事の命令の Bash（`: work add ID 文`・`: work wait ID self|human|peer`・`: work done ID`）
//   - 裏で走っている作業: run_in_background の呼び出しから、終わりの知らせ（<task-id>）が来た物と TaskStop した物を引いた数
//   - CronCreate の呼び出し（数えるだけで判定に使わない。watch-core を見よ）
//
//   **Stage 0 (2026-12-02, decided by the owner)**: every Stop writes one row to the decision log and
//   prints nothing. A stop would cost a rewritten reply, so the rate is measured first.
//   **段 0（2026-12-02、オーナーが決めた）**: Stop のたびに判定の記録に 1 行書き、何も刷らない。
//   止めると返事の書き直し 1 回分を使うので、先に率を測る。
//
//   Not checked yet: ScheduleWakeup, a background job started before the last 4 MB
//   (then it is missed and running reads low: the row says tail_cut).
//   まだ確かめていない: ScheduleWakeup・末尾 4 MB より前に始めた裏の作業（取りこぼして running が
//   少なく出る。行に tail_cut を書く）。
import { statSync } from "node:fs";
import { falsy, isEntry, noteCrash, recorder, run, tailLines, type Payload } from "./lib/gate.mts";
import { applyCommand, applyPeerMessage, judge, type Work } from "./lib/watch-core.mts";

const HOOK = "stall-watch";

export const DECISIONS = [
  "crash",   // the mechanism could not do its work / 機構が仕事をできなかった
  "deny",    // stopped (not used in stage 0) / 止めた（段 0 では使わない）
  "idle",    // the premise does not hold / 前提が立たない
  "note",    // counted only (not judged) / 数えただけ（判定していない）
  "pass",    // judged and passed / 判定して通した
  "skip",    // out of scope (not judged) / 管轄外（判定しなかった）
] as const;

export const RULES = [
  "would_stop",   // a "self" row left, nothing running: a stopping gate would have stopped / 止める門なら止めた
  "ok_running",   // rows left, a background job is running / 残りがあり、裏で走っている
  "ok_waiting",   // rows left, all waiting on the person or a peer / 残りは全部、人か相手の会話の待ち
  "no_rows",      // no work rows / 仕事の行が無い
  "no_transcript",
  "not_applicable",
  "undeclared",
  "decision_undeclared",
  "hook_crashed",
] as const;
export const record = recorder(HOOK, DECISIONS, RULES);

type Block = { type?: string; id?: string; name?: string; input?: Record<string, unknown>; tool_use_id?: string; content?: unknown };
const TAIL = 4 * 1024 * 1024;

/** What the adapter reads from the transcript lines / 口が会話の記録の行から読む物
 *
 *  Read only user and assistant lines of this conversation (review 2026-12-02: "api-request-blob" lines resend old tool calls, and
 *  reading them put a finished job back to running and brought a closed work row back). Each tool call is applied once, by its id.
 *  A background job is a call whose result says it went to the background (a Bash with run_in_background, an Agent started async, a
 *  Monitor). A refused call (is_error) never started. It ended when a task notification names its tool-use id or its task id, or when
 *  TaskStop names the task id. Only notification text in user lines is read (an id quoted in the assistant's prose is not an end).
 *  この会話の user と assistant の行だけを読む（2026-12-02 の査読: "api-request-blob" の行は古い呼び出しを再送し、読むと終わった作業が走っている
 *  側に戻り、閉じた仕事の行が生き返った）。呼び出しは id ごとに 1 回だけ当てる。裏の作業とは、結果が裏に回ったと言う呼び出し（run_in_background の
 *  Bash・非同期で始めた Agent・Monitor）。拒まれた呼び出し（is_error）は始まっていない。終わりは、知らせが tool-use id か task id を名指ししたとき、
 *  または TaskStop が task id を名指ししたとき。知らせの文は user の行の中だけ読む（AI の本文に書かれた id は終わりではない） */
export function readTranscript(lines: string[]): { open: Work[]; running: number; crons: number; workLines: number; badLines: number } {
  const table = new Map<string, Work>();
  const seenUse = new Set<string>();
  const asked = new Map<string, boolean>();          // tool-use id -> asked for the background (run_in_background) / 裏を頼んだか
  const started = new Map<string, string | null>();  // tool-use id -> task id / 呼び出しの id -> 作業の id
  const endedTask = new Set<string>(), endedUse = new Set<string>();
  const alias = new Map<string, string>();                    // a peer's address -> its name / 相手の宛先 -> 名前
  const pendingSend = new Map<string, [string, string]>();   // tool-use id -> [to, message] until its result / 結果が来るまでの送る便
  let crons = 0, workLines = 0, badLines = 0;
  for (const l of lines) {
    let j: { type?: unknown; isSidechain?: boolean; message?: { content?: unknown }; attachment?: { type?: unknown; prompt?: unknown; origin?: { kind?: unknown } } };
    try { j = JSON.parse(l); } catch { continue; }
    if (!j || typeof j !== "object" || j.isSidechain) continue;
    //   A notice that arrives while a turn is running is written as an attachment (queued_command, origin kind "task-notification"),
    //   not as a user line (2026-12-02: 63 of this conversation's notices came this way) /
    //   ターンの途中に届いた知らせは、user の行でなく添え物（queued_command、origin の kind が "task-notification"）として書かれる
    //   （2026-12-02: この会話の知らせのうち 63 件がこの形）
    const att = j.attachment;
    //   A message from another conversation that arrives mid-turn is a queued_command too, with origin kind "peer" (2026-12-02: 16 in
    //   this conversation; 68 more came as user lines) / ほかの会話からの便も、ターンの途中なら origin の kind が "peer" の queued_command
    //   （2026-12-02: この会話で 16 件。ほかに 68 件が user の行）
    const queued = j.type === "attachment" && att && att.type === "queued_command"
      && (att.origin?.kind === "task-notification" || att.origin?.kind === "peer") && typeof att.prompt === "string" ? [att.prompt] : [];
    if (j.type !== "user" && j.type !== "assistant" && !queued.length) continue;
    const c = j.message?.content;
    if (j.type === "user" || queued.length) {
      const texts = queued.length ? queued : typeof c === "string" ? [c] : Array.isArray(c)
        ? (c as Block[]).filter((x) => x && x.type === "text" && typeof (x as { text?: unknown }).text === "string").map((x) => (x as { text: string }).text) : [];
      for (const t of texts) {
        for (const m of t.matchAll(/<cross-session-message\b([^>]*)>([\s\S]*?)(?:<\/cross-session-message>|$)/gu)) {
          //   The same peer is named by its address (from) or its name (from-name); a reply is sent to either, so both lead to the name /
          //   同じ相手が宛先（from）でも名前（from-name）でも呼ばれる。返事はどちらにも送れるので、両方を名前に寄せる
          const name = /\bfrom-name="([^"]+)"/u.exec(m[1])?.[1], from = /\bfrom="([^"]+)"/u.exec(m[1])?.[1];
          const peer = name ?? from;
          if (!peer) continue;
          if (from) alias.set(from, peer);
          applyPeerMessage(table, "got", peer, m[2].split("<artifact-content-authored-by-others")[0]);
        }
        if (!/^\s*<task-notification>/u.test(t)) continue;
        for (const m of t.matchAll(/<task-id>([A-Za-z0-9_-]+)<\/task-id>/gu)) endedTask.add(m[1]);
        for (const m of t.matchAll(/<tool-use-id>([A-Za-z0-9_-]+)<\/tool-use-id>/gu)) endedUse.add(m[1]);
      }
    }
    if (!Array.isArray(c)) continue;
    for (const b of c as Block[]) {
      if (!b || typeof b !== "object") continue;
      if (b.type === "tool_use" && typeof b.id === "string") {
        if (seenUse.has(b.id)) continue;
        seenUse.add(b.id);
        const inp = b.input ?? {};
        if (b.name === "Bash" && typeof inp.command === "string") {
          const r = applyCommand(table, inp.command);
          workLines += r.seen; badLines += r.bad;
        }
        asked.set(b.id, inp.run_in_background === true);
        if (b.name === "TaskStop" && typeof inp.task_id === "string") endedTask.add(inp.task_id);
        if (b.name === "SendMessage" && typeof inp.to === "string" && typeof inp.message === "string") pendingSend.set(b.id, [inp.to, inp.message]);
        if (b.name === "CronCreate") crons++;
        if (b.name === "CronDelete") crons = Math.max(0, crons - 1);
      } else if (b.type === "tool_result" && typeof b.tool_use_id === "string" && pendingSend.has(b.tool_use_id)) {
        //   A message counts once it was sent (a refused SendMessage was not) / 送れた便だけを数える（拒まれた SendMessage は送っていない）
        const [to, msg] = pendingSend.get(b.tool_use_id)!;
        pendingSend.delete(b.tool_use_id);
        if ((b as { is_error?: unknown }).is_error !== true) applyPeerMessage(table, "sent", alias.get(to) ?? to, msg);
      } else if (b.type === "tool_result" && typeof b.tool_use_id === "string" && asked.has(b.tool_use_id) && !started.has(b.tool_use_id)) {
        if ((b as { is_error?: unknown }).is_error === true) continue;   // refused: never started / 拒まれた。始まっていない
        const t = typeof b.content === "string" ? b.content : JSON.stringify(b.content ?? "");
        const bg = /running in background|Async agent launched|Monitor started/u.test(t);
        if (!bg && !asked.get(b.tool_use_id)) continue;
        const m = /with ID: ([A-Za-z0-9_-]+)|agent_?[Ii]d: ([A-Za-z0-9_-]+)|Monitor started \(task ([A-Za-z0-9_-]+)/u.exec(t);
        started.set(b.tool_use_id, m ? (m[1] ?? m[2] ?? m[3]) : null);
      }
    }
  }
  //   A start whose result never told its task id ends only by its tool-use id (falls to "attended" until then: stage 0 must not
  //   over-count stalls) / 結果に task id が無い始まりは、tool-use id でしか終わらない（それまでは「見張られている」側に倒す）
  let running = 0;
  for (const [use, id] of started) if (!endedUse.has(use) && !(id !== null && endedTask.has(id))) running++;
  return { open: [...table.values()], running, crons, workLines, badLines };
}

/** **Stage 0 never stops, a crash included**: lib/gate.mts run() closes a crashed Stop gate with a block, so the crash is caught here and
 *  only written to the decision log / **段 0 は落ちても止めない**: lib/gate.mts の run() は落ちた Stop の門を block で閉じるので、ここで受けて判定の記録にだけ書く */
function main(d: Payload): void {
  try { watch(d); } catch (e) { noteCrash(HOOK, d, (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, 300)); }
}

function watch(d: Payload): void {
  //   A knob only the test raises, to reach the crash path through run() / 落ちる道を run() ごと試すための、試験だけが立てる摘み
  if (process.env.MAYNAE_STALL_TEST_THROW === "1") throw new Error("test throw");
  if (d.hook_event_name !== "Stop") { record(d, "skip", "not_applicable"); return; }
  const path = falsy(d.transcript_path) ? "" : d.transcript_path;
  const lines = tailLines(path);
  if (!lines.length) { record(d, "idle", "no_transcript"); return; }
  let cut = false;
  try { cut = statSync(path as string).size > TAIL; } catch { /* read above, so it exists / 上で読めた */ }
  const t = readTranscript(lines);
  const v = judge(t.open, t.running);
  //   Stage 0: one row, nothing printed / 段 0: 1 行だけ書き、何も刷らない
  record(d, "note", v.rule, {
    would_stop: v.stop, open: t.open.length, left: v.left.slice(0, 5).map((w) => `${w.id}: ${[...w.what].slice(0, 60).join("")}`),
    bg_running: t.running, crons: t.crons, work_lines: t.workLines, bad_lines: t.badLines, tail_cut: cut,
    stop_active: !falsy(d.stop_hook_active),
  });
}
export { main };

if (isEntry(import.meta.url)) await run(HOOK, main);
