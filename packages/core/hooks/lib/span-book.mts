// The span book — **per conversation, the marks that open, grow and close a span**, with the time each was written.
// スパンの帳面 —— **会話ごとに、区間を開く・育てる・閉じる印を、書いた時刻つきで溜める。**
//
//   A span is a stretch of a conversation that one gate opens at one event and judges at a later one (a stop that a person's word had to
//   restart, a promise of minutes that went past). No hook runs while nobody acts, so a gate cannot judge the quiet time itself: it writes
//   the opening mark here, and the gate at the next event (or a watcher woken by the clock) reads the book and judges the whole span.
//   区間とは、門が 1 つの行事で開き、後の行事で判じる会話のひと続き（人の一言が再開させた停止、言った分数を過ぎた約束など）。
//   誰も動かない間はフックが 1 つも走らないので、門は静かな間そのものを判じられない。開いた印をここに書き、次の行事の門（または時計で
//   起きる見張り）が帳面を読んで区間ごと判じる。
//
//   One book per conversation, one JSON row per line, kept through state() (folder "spans"). The book holds no words of the conversation:
//   only times, kinds, counts and short keys (a hash of the question), so it can be sent and kept like the decision log.
//   会話ごとに帳面 1 つ、1 行に JSON 1 つ。state() を通して置く（folder は "spans"）。帳面には会話の言葉を入れない。時刻・種類・数・短い鍵
//   （問いの hash）だけなので、判定の記録と同じように送って残せる。
//
//   **The time of a mark is the event's time, not the run's** (2026-12-16, review): a gate that has the transcript takes the timestamp of its
//   last line (atEvent), so the span replay plays a recorded span with no clock put in. Only where the person has just acted and the
//   transcript does not hold it yet (UserPromptSubmit, the answer to AskUserQuestion) and in the watcher woken by the clock is the
//   clock read; a test may replace it (useClock). The gates' decision log keeps the real time in "at"; the gate writes the mark's
//   time as span_at.
//   **印の時刻は行事の時刻で、走らせた時刻ではない**（2026-12-16、査読）: 会話の記録を持つ門は、最後の行の timestamp を取る（atEvent）。
//   だから区間の再生は、時計を差し込まずに記録の区間を流せる。時計を読むのは、人が今動いて記録にまだ無いとき（UserPromptSubmit・
//   AskUserQuestion の答え）と、時計で起きる見張りだけ。試験は時計を差し替えられる（useClock）。門の判定の記録の "at" は実の時刻のまま。
//   門は印の時刻を span_at として書く。
//   The book is a file, so it survives compaction (some days compact about 30 times) / 帳面は file なので圧縮をまたいで残る（1 日に約 30 回圧縮する日がある）
import { createHash } from "node:crypto";
import { safeKey, state, stamp } from "./gate.mts";

export const FOLDER = "spans";

let clock: () => number = () => Date.now();
/** The time the books and the span gates read, in ms / 帳面と区間の門が読む時刻（ms） */
export const now = (): number => eventMs ?? clock();
let eventMs: number | null = null;
/** Set the event's time (the transcript's last timestamp), or null to read the clock; returns the old one /
 *  行事の時刻（会話の記録の最後の timestamp）を置く。null なら時計を読む。前の値を返す */
export function atEvent(ms: number | null): number | null { const old = eventMs; eventMs = ms; return old; }
/** Put a clock in place; returns the one it replaced / 時計を差し替える。前の時計を返す */
export function useClock(f: () => number): () => number { const old = clock; clock = f; return old; }

export type Mark = {
  at: string;          // the clock's time, local with offset / 時計の時刻（地方時、時差つき）
  ms: number;          // the same, in ms / 同じ時刻の ms
  family: string;      // which span template: "S3", ... / どの雛形の区間か
  kind: "open" | "again" | "close" | "overdue" | "noted" | "told";
  [k: string]: unknown;
};

const keyOf = (session: string): string => safeKey(session || "_") + ".jsonl";

/** Every mark of the conversation, oldest first. Broken lines are skipped / 会話の印を古い順に全部。壊れた行は飛ばす */
export function marks(session: string): Mark[] {
  const raw = state().read(FOLDER, keyOf(session));
  if (!raw) return [];
  const out: Mark[] = [];
  for (const l of raw.split("\n")) {
    if (!l) continue;
    try { const j = JSON.parse(l); if (j && typeof j === "object" && typeof j.ms === "number") out.push(j as Mark); } catch { /* skip / 飛ばす */ }
  }
  return out;
}

/** Write one mark at the clock's time; returns it / 時計の時刻で印を 1 つ書く。書いた印を返す */
export function put(session: string, family: string, kind: Mark["kind"], extra: Record<string, unknown> = {}): Mark {
  const ms = now();
  const m: Mark = { ...extra, at: stamp(new Date(ms)), ms, family, kind };
  state().append(FOLDER, keyOf(session), JSON.stringify(m));
  return m;
}

/** The open span of a family: the last "open" with no "close" after it, and the marks after it. Null when none is open /
 *  雛形の開いている区間: 後に "close" の無い最後の "open" と、その後の印。開いていなければ null */
export function openSpan(session: string, family: string): { open: Mark; after: Mark[] } | null {
  const ms = marks(session).filter((m) => m.family === family);
  let at = -1;
  for (let i = 0; i < ms.length; i++) {
    if (ms[i].kind === "open") at = i;
    else if (ms[i].kind === "close") at = -1;
  }
  return at < 0 ? null : { open: ms[at], after: ms.slice(at + 1) };
}

/** A short key for a text (a question's gist): the first 12 hex characters of its sha256 after the spaces are taken out /
 *  文の短い鍵（問いの要旨）: 空白を外した sha256 の 16 進の頭 12 字 */
export function gistKey(text: string): string {
  return createHash("sha256").update(text.replace(/\s+/gu, ""), "utf8").digest("hex").slice(0, 12);
}

/** Spans open longer than `minutes` at the clock's time, with no "overdue" mark yet (what a watcher woken by the clock marks) /
 *  時計の時刻で `minutes` 分より長く開いていて、まだ "overdue" の印の無い区間（時計で起きる見張りが印を置く物） */
export function overdue(session: string, family: string, minutes: number): Mark | null {
  const s = openSpan(session, family);
  if (!s || s.after.some((m) => m.kind === "overdue")) return null;
  return now() - s.open.ms > minutes * 60_000 ? s.open : null;
}
