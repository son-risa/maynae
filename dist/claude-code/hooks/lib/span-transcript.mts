// What the span gates read from the transcript, for every span template: the time of the last line, the notices with the time they
// were queued, and the background jobs still running. It does not use the work table (2026-12-16: on another machine stall-watch saw
// an empty work table 3,922 times and a stall 22 times).
// 区間の門が会話の記録から読む物（どの雛形にも共通）: 最後の行の時刻・知らせとその積まれた時刻・まだ走っている裏の作業。
// 仕事の表は使わない（2026-12-16: 別の機械では stall-watch が仕事の表を空と見た回が 3,922、止まりと見た回が 22 だった）。
//
//   Times. A notice that arrives while the main conversation waits (in AskUserQuestion, or mid-turn) is held in a queue and reaches the
//   conversation late (once 4.5 hours late). Its time is the "enqueue" of the queue-operation line, not the line that delivered it.
//   時刻。主の会話が待っている間（AskUserQuestion の中やターンの途中）に届いた知らせは待ち行列に溜まり、遅れて届く（4.5 時間遅れた例が
//   ある）。知らせの時刻は、届けた行でなく、queue-operation の行の "enqueue" の時刻。
//   A teammate's idle_notification with idleReason "available" means the teammate is done: it ends the background Agent of that name
//   (a main conversation read it as still running, 2026-12-16).
//   仲間の idle_notification（idleReason が "available"）は、仲間の仕事が終わった印。その名前の裏の Agent を終わったとする
//   （主の会話が「まだ走っている」と読んだ例がある。2026-12-16）。

type Block = { type?: string; id?: string; name?: string; input?: Record<string, unknown>; tool_use_id?: string; content?: unknown; is_error?: unknown };
type Line = { type?: unknown; timestamp?: unknown; isSidechain?: unknown; operation?: unknown; content?: unknown;
  message?: { content?: unknown }; attachment?: { type?: unknown; prompt?: unknown; origin?: { kind?: unknown } } };

export type Notice = { ms: number; kind: "task" | "peer" | "idle"; text: string };
export type Read = { lastMs: number | null; running: number; crons: number; notices: Notice[] };

const ms = (v: unknown): number | null => { if (typeof v !== "string") return null; const t = Date.parse(v); return Number.isNaN(t) ? null : t; };
const textsOf = (c: unknown): string[] => typeof c === "string" ? [c] : Array.isArray(c)
  ? (c as Block[]).filter((x) => x && x.type === "text" && typeof (x as { text?: unknown }).text === "string").map((x) => (x as unknown as { text: string }).text) : [];

/** The kind of a notice text, or null when it is not one / 知らせの文の種類。知らせでなければ null */
export function noticeKind(t: string): Notice["kind"] | null {
  if (/"type"\s*:\s*"idle_notification"/u.test(t) && /"idleReason"\s*:\s*"available"/u.test(t)) return "idle";
  if (/^\s*<task-notification>/u.test(t)) return "task";
  if (/<(?:cross-session-message|teammate-message)\b/u.test(t)) return "peer";
  return null;
}

/** Read the transcript lines (oldest first) / 会話の記録の行を読む（古い順） */
export function readSpanTranscript(lines: string[]): Read {
  let lastMs: number | null = null, crons = 0;
  const notices: Notice[] = [];
  //   A notice counts when it is queued, even before it is delivered (a wait in AskUserQuestion holds it until the answer); its delivery
  //   is then not counted again / 知らせは積まれた時点で数える。届く前でも（AskUserQuestion の待ちは答えまで渡さない）。届いたときは数え直さない
  const queued = new Set<string>();                         // notice texts counted at their enqueue / 積まれた時点で数えた知らせの文
  const seen = new Set<string>();
  const started = new Map<string, { task: string | null; name: string | null }>(), asked = new Map<string, { bg: boolean; name: string | null }>();
  const endedTask = new Set<string>(), endedUse = new Set<string>(), endedName = new Set<string>();
  const note = (t: string, at: number | null): void => {
    const k = noticeKind(t);
    if (!k) return;
    if (at !== null) notices.push({ ms: at, kind: k, text: t });
    if (k === "task") {
      for (const m of t.matchAll(/<task-id>([A-Za-z0-9_-]+)<\/task-id>/gu)) endedTask.add(m[1]);
      for (const m of t.matchAll(/<tool-use-id>([A-Za-z0-9_-]+)<\/tool-use-id>/gu)) endedUse.add(m[1]);
    }
    if (k === "idle") { const f = /"from"\s*:\s*"([^"]+)"/u.exec(t)?.[1]; if (f) endedName.add(f); }
  };
  for (const l of lines) {
    let j: Line;
    try { j = JSON.parse(l); } catch { continue; }
    if (!j || typeof j !== "object" || j.isSidechain === true) continue;
    const at = ms(j.timestamp);
    if (at !== null) lastMs = at;
    if (j.type === "queue-operation") {
      if (j.operation === "enqueue" && typeof j.content === "string" && at !== null && !queued.has(j.content)) { queued.add(j.content); note(j.content, at); }
      continue;
    }
    const att = j.attachment;
    if (j.type === "attachment" && att && att.type === "queued_command" && typeof att.prompt === "string") { if (!queued.delete(att.prompt)) note(att.prompt, at); continue; }
    const c = j.message?.content;
    if (j.type === "user") for (const t of textsOf(c)) if (!queued.delete(t)) note(t, at);
    if (!Array.isArray(c)) continue;
    for (const b of c as Block[]) {
      if (!b || typeof b !== "object") continue;
      if (b.type === "tool_use" && typeof b.id === "string") {
        if (seen.has(b.id)) continue;
        seen.add(b.id);
        const inp = b.input ?? {};
        asked.set(b.id, { bg: inp.run_in_background === true, name: typeof inp.name === "string" ? inp.name : null });
        if (b.name === "TaskStop" && typeof inp.task_id === "string") endedTask.add(inp.task_id);
        if (b.name === "CronCreate") crons++;
        if (b.name === "CronDelete") crons = Math.max(0, crons - 1);
      } else if (b.type === "tool_result" && typeof b.tool_use_id === "string" && asked.has(b.tool_use_id) && !started.has(b.tool_use_id)) {
        if (b.is_error === true) continue;
        const t = typeof b.content === "string" ? b.content : JSON.stringify(b.content ?? "");
        const a = asked.get(b.tool_use_id)!;
        if (!/running in background|Async agent launched|Monitor started|Spawned successfully/u.test(t) && !a.bg) continue;
        const m = /with ID: ([A-Za-z0-9_-]+)|agent_?[Ii]d: ([A-Za-z0-9_-]+)|Monitor started \(task ([A-Za-z0-9_-]+)/u.exec(t);
        started.set(b.tool_use_id, { task: m ? (m[1] ?? m[2] ?? m[3]) : null, name: a.name });
      }
    }
  }
  let running = 0;
  for (const [use, s] of started)
    if (!endedUse.has(use) && !(s.task !== null && endedTask.has(s.task)) && !(s.name !== null && endedName.has(s.name))) running++;
  return { lastMs, running, crons, notices };
}
