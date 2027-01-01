// usage-note — **tell the agent how much of the 7-day usage is spent: once when it is first known, at 80% and 90%, and when the pace will run out.**
// usage-note —— **7 日枠の使用率をエージェントに知らせる: 初めて分かったとき・80%・90%、そして今のペースだと尽きるとき。**
//
//   Why. (2026-12-26) The week ran to 100% twice in one month, and each time it was noticed only when little was left. The percentage is
//   shown in the status line, which only a person sees: an agent that does not know it starts work it cannot finish.
//   なぜ。（2026-12-26）1 か月に 2 回、週の枠が 100% まで行き、気づいたのは残りが少なくなってからだった。使用率は status line に出るが、
//   それは人にしか見えない。知らないエージェントは、終えられない仕事を始める。
//
//   UserPromptSubmit, PostToolUse
//       Reads <state>/usage/latest.json, which the status line usage/usage-line.ts keeps with the pace worked out. After a tool as well as
//       at a person's word, because a long run has one word at its start, when nothing is known yet. Each is told once per conversation
//       and window: known (the first value), 80, 90, pace (projected over 100). Ones that come due together make one note.
//       The told marks are empty files <state>/usage-note/<session>-<window>-<which>; a new window or a free reset starts over.
//       Each note leaves one row in the decision log, with its time (at), the percentage (seven) and which were told (told).
//       A conversation that finds no usable value leaves one row too (usage_unknown), so a status line that is not set shows in the log.
//       status line（usage/usage-line.ts）がペースを添えて置く <状態の置き場>/usage/latest.json を読む。人の発言のときだけでなく道具の後でも
//       読むのは、長い走行では発言が始めの 1 回しか無く、そのときはまだ値が無いから。会話と枠ごとに 1 回ずつ: known（初めての値）・80・90・
//       pace（見込みが 100% 超え）。同時に来た物は 1 つの知らせにまとめる。知らせた印は空の file
//       <状態の置き場>/usage-note/<session>-<枠>-<どれか>。次の枠か無料リセットの後は数え直す。
//       知らせるたびに判定の記録へ 1 行残す: 時刻（at）・使用率（seven）・どれを知らせたか（told）。
//       使える値が無い会話も 1 行だけ残す（usage_unknown）。status line を置いていないことが記録で分かる。
//
//   It never stops anything: whatever cannot be read or written means no note. Nothing for a subagent (its parent is told), nor for a
//   `claude -p` run.
//   何も止めない: 読めない・書けないときは知らせないだけ。子の体には出さない（親に知らせる）。`claude -p` の走行にも出さない。
//   Not bound: without the status line set there is no value and no note; the 5-hour window; what the agent does after the note. A value
//   older than 6 hours is not used.
//   縛れていないもの: status line を置いていなければ値が無く、知らせも無い。5 時間枠。知らせの後にエージェントが何をするか。
//   6 時間より古い値は使わない。
//
// 発見者: オーナー —— 2026-12-26、このままでは足りなくなることを早く知りたいと頼んだ
import { brand, emit, falsy, isEntry, recorder, run, safeKey, state, text, type Payload } from "./lib/gate.mts";

const HOOK = "usage-note";
const FOLDER = "usage-note";
const HOUR = 3600_000;

export const DECISIONS = [
  "crash",   // the mechanism could not do its work / 機構が仕事をできなかった
  "note",    // counted only (not judged) / 数えただけ（判定していない）
  "pass",    // judged and passed (declared like every gate) / 判定して通した（どの門とも同じく宣言する）
] as const;
export const RULES = [
  "usage_told",    // told this conversation the percentage / この会話に使用率を知らせた
  "usage_unknown", // no usable value in this conversation, once (prints nothing) / この会話に使える値が無い。1 回だけ（何も出さない）
  "note_failed",   // the check failed (prints nothing) / 確かめが落ちた（何も出さない）
  "undeclared",
  "decision_undeclared",
  "hook_crashed",
] as const;
export const record = recorder(HOOK, DECISIONS, RULES);   // exported for the contract test (undeclared names) / 契約試験が宣言に無い名前を払い出すため

const sid = (d: Payload): string => safeKey(typeof d.session_id === "string" ? d.session_id : "-");
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** What to tell this conversation now; null when there is nothing new, "unknown" when there is no usable value. Makes the told marks
 *  いまこの会話に知らせること。新しい事が無ければ null、使える値が無ければ "unknown"。知らせた印を作る */
export function usageNotice(d: Payload, now: number): { told: string[]; seven: number; projected: number | null; note: string } | "unknown" | null {
  let v: Record<string, unknown> | null;
  try { v = JSON.parse(state().read("usage", "latest.json") ?? "null") as typeof v; } catch { return "unknown"; }
  if (!v || typeof v !== "object") return "unknown";
  const seven = num(v.seven), resets = num(v.seven_resets), projected = num(v.projected);
  if (seven === null || resets === null) return "unknown";
  const left = resets * 1000 - now;
  if (left <= 0 || !(now - Date.parse(String(v.t)) < 6 * HOUR)) return "unknown";
  const from = v.from && typeof v.from === "object" ? Date.parse(String((v.from as Record<string, unknown>).t)) : NaN;
  const mark = `${sid(d)}-${resets}-${Number.isFinite(from) ? from : 0}-`;
  const due = [["known", true], ["80", seven >= 80], ["90", seven >= 90], ["pace", projected !== null && projected > 100]] as const;
  const told = due.filter(([which, on]) => on && state().createOnce(FOLDER, mark + which, "")).map(([which]) => which);
  if (!told.length) return null;
  const hours = Math.floor(left / HOUR);
  const lines = [text("usage-note.now", { brand: brand(), seven: Math.floor(seven), days: Math.floor(hours / 24), hours: hours % 24 })];
  if (told.includes("pace")) lines.push(text("usage-note.pace", { projected }));
  if (told.some((w) => w !== "known")) lines.push(text("usage-note.care"));
  return { told, seven, projected, note: lines.join("\n") };
}

function main(d: Payload): void {
  const event = d.hook_event_name;
  if (event !== "UserPromptSubmit" && event !== "PostToolUse") return;
  if (!falsy(d.agent_id) || (process.env.CLAUDE_CODE_ENTRYPOINT ?? "").startsWith("sdk")) return;
  const now = process.env.MAYNAE_USAGE_NOW ? Date.parse(process.env.MAYNAE_USAGE_NOW) : Date.now();
  let r: ReturnType<typeof usageNotice>;
  try {
    r = usageNotice(d, now);
    if (r === "unknown" && !state().createOnce(FOLDER, `${sid(d)}-unknown`, "")) r = null;
  } catch (e) {
    record(d, "crash", "note_failed", { why: String(e).slice(0, 200) });
    return;
  }
  if (!r) return;
  if (r === "unknown") return record(d, "note", "usage_unknown");
  record(d, "note", "usage_told", { told: r.told, seven: r.seven, projected: r.projected });
  emit({ note: { event, text: r.note } });
}

export { main };

if (isEntry(import.meta.url)) await run(HOOK, main);
