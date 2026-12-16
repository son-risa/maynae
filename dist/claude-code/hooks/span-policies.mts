// span-policies — **the stall span (S3): a stop that a person's word restarted without adding anything.** Counts only; it never stops.
// span-policies —— **止まりの区間（S3）: 人の一言が何も足さずに再開させた停止。** 数えるだけで、止めない。
//
//   Why. (2026-12-10, the owner's decision) Stopping to ask a choice the policies already settle, with its own recommendation, was the most
//   common way long work stalled: the owner answered "go with the recommendation" or "go ahead" hundreds of times, after stops of up to
//   hours. A Stop gate sees only the moment of stopping; whether the stop cost anything shows only at the person's next word. So this gate
//   opens a span at Stop and judges it at the next UserPromptSubmit, with the span book (lib/span-book.mts) in between.
//   なぜ。（2026-12-10、オーナーの決め）方針で決まる選択をおすすめ付きで聞いて止まるのが、長い仕事が止まるいちばん多い形だった。
//   Stop の門は止まった瞬間しか見えない。止まりが何かを失わせたかは、人の次の一言で初めて分かる。だからこの門は Stop で区間を開き、
//   次の UserPromptSubmit で判じる。間は帳面（lib/span-book.mts）がつなぐ。
//
//   Stop (S3-1, the opening mark)
//       The reply stalls when it ends on a question (the question forms of policy-guard, moved here) or stops silently while its own work is
//       left: work rows of its own with nothing running (stall-watch's reading), or a promise of more work ("about N minutes left", "I will
//       go on") with nothing running. A stall with no open span writes "open" (time, type, the question's key, whether it holds a question
//       that must be asked, the number of rows left). A stall while one is open writes "again" (same: the same question written again).
//       Questions that must be asked are kept apart (excluded): a permission word only the person can give (12-08), a step that cannot be
//       undone, money, law or data.
//       返事が問いで終わる（policy-guard の問いの形を移した）か、自分の仕事が残るのに黙って止まる（自分の仕事の行が残り走っている物が 0、
//       または「あと N 分」「続けます」の約束を書いて走っている物が 0）とき、止まりとする。開いた区間が無ければ "open"（時刻・型・問いの鍵・
//       聞くべき問いを含むか・残りの行の数）を書く。開いている間の止まりは "again"（same: 同じ問いの書き直し）を書く。聞くべき問い
//       （許しの語は人にしか出せない・戻せない一手・お金・法務・データ）は外す問い（excluded）として分ける。
//   UserPromptSubmit (S3-2, judged at the end)
//       With a span open, the person's word closes it. A word that only approves ("as recommended", "go ahead", "continue": no new fact, no
//       new choice, no permission word) closes it as confirmed, with its length and the number of rewrites; anything else closes it
//       unconfirmed. A notice from a task or another session is not the person's word and leaves the span open.
//       区間が開いていれば、人の一言で閉じる。承認だけの一言（「おすすめどおり」「進めて」「続けて」。新しい事実・選び直し・許しの語が無い）
//       なら確定として、長さと書き直しの数とともに閉じる。ほかは確定にせず閉じる。作業やほかの会話からの知らせは人の一言でないので、閉じない。
//   S3-3 (stopping) is not built: the Stop row says would_stop (a policy could have chosen, nothing excluded) so the rate can be read,
//   30 rows a type, before the owner decides (12-10).
//   S3-3（止める）は作らない。Stop の行に would_stop（方針で選べた・外す問いが無い）を書き、オーナーが決める前に型ごとに 30 件を読めるようにする（12-10）。
import { falsy, isEntry, PY_WS, recorder, run, tailLines, type Payload } from "./lib/gate.mts";
import { gistKey, now, openSpan, put } from "./lib/span-book.mts";
import { judge } from "./lib/watch-core.mts";
import { readTranscript } from "./stall-watch.mts";

const HOOK = "span-policies";
const FAMILY = "S3";

export const DECISIONS = [
  "crash",   // the mechanism could not do its work / 機構が仕事をできなかった
  "deny",    // stopped (not used: counts only) / 止めた（使わない。数えるだけ）
  "idle",    // the premise does not hold / 前提が立たない
  "note",    // counted only (not judged) / 数えただけ（判定していない）
  "pass",    // judged and passed / 判定して通した
  "skip",    // out of scope (not judged) / 管轄外（判定しなかった）
] as const;
export const RULES = [
  "span_open",          // Stop: a stall opened a span / 止まりが区間を開いた
  "span_again",         // Stop: a stall while a span is open / 区間が開いている間の止まり
  "no_stall",           // Stop: not a stall / 止まりではない
  "span_confirmed",     // UserPromptSubmit: an approving word closed the span: the family's case / 承認だけの一言で閉じた。族の確定
  "span_unconfirmed",   // UserPromptSubmit: another word closed it / ほかの一言で閉じた
  "no_span",            // UserPromptSubmit: no span open / 開いた区間が無い
  "not_person",         // UserPromptSubmit: a notice, not the person's word / 知らせで、人の一言でない
  "second_stop",        // the second Stop of a turn (recorded only) / 同じターンの 2 回目の Stop（記録だけ）
  "check_failed",       // the check failed (does not stop) / 確かめが落ちた（止めない）
  "not_applicable",     // another event / 行事が違う
  "undeclared",
  "decision_undeclared",
  "hook_crashed",
] as const;
export const record = recorder(HOOK, DECISIONS, RULES);

// ---- the question forms (moved from policy-guard, 2026-12-10) / 問いの形（policy-guard から移した） ----

const LINES = /\r\n|[\n\r\x0b\x0c\x1c\x1d\x1e\x85\u2028\u2029]/u;
const STRIP = new RegExp(`^[${PY_WS}]+|[${PY_WS}]+$`, "gu");
const lines = (msg: string): string[] => msg.split(LINES).map((l) => l.replace(STRIP, "")).filter((l) => l);
const LABEL = (ja: string, en: string): RegExp => new RegExp(`^(?:[-*>]\\s*)?\\**(?:${ja}|${en})\\**\\s*[:：]`, "iu");
const FORM = { decide: LABEL("決めてほしいこと", "To decide"), recommend: LABEL("おすすめ", "Recommended"), undo: LABEL("戻せるか", "Can it be undone") };
const NO_UNDO = /戻せない|元に戻らない|取り消せない|cannot be undone|not reversible|irreversible/iu;
const ASK = /て(?:も)?(?:よい|いい|よろしい)(?:です|でしょう)か|進めますか|しますか|どれ(?:に|を|から)|どちら(?:に|を|から|で)|お返事を(?:いただ|くださ)|ご判断|決めていただ|選んでください|いかがでしょうか|いかがですか|(?:と|を)?(?:だけ)?返してください|shall I|should I|which (?:one|do you)|let me know (?:which|if)/iu;
//   A question line anywhere in the reply (added 2026-12-16: a question in the middle, its recommendation under it, and a closing list
//   after it was missed by the last six lines) / 返事のどこかの問いの行（2026-12-16 に足した: 途中の問いとその下のおすすめ、後ろに一覧が続く形を、最後の 6 行では取りこぼした）
const QLINE = /て(?:も)?(?:よい|いい)か[。？?]?\**$|(?:ますか|でしょうか)[。？?]?\**$|[?？]\**$/u;
const RECOMMEND = /おすすめ|推奨|お勧め|\(Recommended\)|recommend/iu;
const OWNER_WAIT = /(?:さん|オーナー|あなた)(?:の|から)(?:返事|返信|答え|お返事)を待|お返事を待|waiting for your (?:reply|answer)/iu;

//   Questions that must be asked (kept out of the family): a permission word only the person can give (12-08), a step that cannot be
//   undone, money, law, data. Read only in the question lines and the form's lines: "if a step that cannot be undone comes up, I will tell
//   you" is not such a question (2026-12-16) / 聞くべき問い（族から外す）: 許しの語（人にしか出せない、12-08）・戻せない一手・お金・法務・
//   データ。問いの行と形の行だけを読む:「戻せない一手が出てきたらお知らせします」はその問いではない（2026-12-16）
const PERMIT = /\ballow [A-Z][A-Z_]+\b|許しの語/u;
const MONEY_LAW_DATA = /お金|費用|料金|課金|支払|請求|購入|契約|法務|法的|規約|個人情報|データを(?:消|削除)|\b(?:money|cost|billing|payment|legal|license|personal data)\b/iu;

//   A promise of more work at the end of the reply, with nothing running, is a silent stop (the reply said work goes on and the turn
//   ended) / 返事の終わりで仕事を続けると約束し、走っている物が無いのは、黙った止まり（続けると書いてターンが終わった）
const GOES_ON = /あと(?:約|およそ)?\s*\d+\s*分|これから.{0,30}(?:します|始めます|進めます)|(?:進め|始め|取りかかり|続け|入り)ます[。.]?$|\bI(?:'ll| will) (?:now )?(?:start|continue|go on|proceed)/u;
//   Work the reply itself lists as left and not started / 返事が自分で「残っている・まだ始めていない」と書いた仕事
const LEFT_LISTED = /残っている仕事|残りの\s*\d+\s*(?:本|件|つ)|まだ始めていません|まだ手を付けていません|\bremaining work\b|\bnot started yet\b/iu;

export type Stall = { type: "ask" | "silent"; form: string; gist: string; excluded: boolean; would_stop: boolean; self_left: number } | null;

/** Whether the reply is a stall, and of which type / 返事が止まりか、どの型か */
export function stallOf(msg: string, open: { self: number; running: number; crons: number } | null): Stall {
  const ls = lines(msg);
  const tail = ls.slice(-6).join("\n");
  const near = ls.join("\n").slice(-1500);
  const asks = ls.filter((l) => QLINE.test(l) || ASK.test(l) || FORM.decide.test(l) || FORM.undo.test(l));
  const excluded = PERMIT.test(near) || asks.some((l) => MONEY_LAW_DATA.test(l) || NO_UNDO.test(l));
  let form = "";
  if (ls.some((l) => FORM.decide.test(l)) && ls.some((l) => FORM.recommend.test(l))) form = "ask_form";
  else if (ASK.test(tail)) form = RECOMMEND.test(near) ? "ask_off_form" : "ask_permission";
  else if (OWNER_WAIT.test(tail)) form = "owner_wait";
  else if (ls.some((l) => QLINE.test(l)) && ls.some((l) => FORM.recommend.test(l))) form = "ask_off_form";
  const left = open?.self ?? 0;
  if (form) return { type: "ask", form, gist: gistKey(tail), excluded, would_stop: form !== "ask_permission" && form !== "owner_wait" && !excluded, self_left: left };
  //   Silent: only when nothing runs and no clock job was made (a cron may wake it) / 黙る型: 走っている物も cron も無いときだけ
  if (!open || open.running > 0 || open.crons > 0) return null;
  if (left > 0) return { type: "silent", form: "work_left", gist: "work_left", excluded: false, would_stop: false, self_left: left };
  if (LEFT_LISTED.test(near)) return { type: "silent", form: "left_listed", gist: "left_listed", excluded: false, would_stop: false, self_left: left };
  if ([...ls.slice(0, 2), ...ls.slice(-3)].some((l) => GOES_ON.test(l))) return { type: "silent", form: "goes_on", gist: "goes_on", excluded: false, would_stop: false, self_left: left };
  return null;
}

// ---- the person's word / 人の一言 ----

const NOTICE = /^\s*<(?:task-notification|teammate-message|cross-session-message|system-reminder)\b/u;
const APPROVE = /おすすめ|すすめて|進めて|続けて|つづけて|それで(?:お願い|いい|よい|OK)?|そのとおり|その通り|お願いします|了解|^はい|^OK\b|go ahead|proceed|continue|sounds good|^yes\b/iu;
//   A new choice, a new fact or a permission word makes it more than an approval / 選び直し・新しい事実・許しの語があれば承認だけではない
const MORE = /[?？]|\ballow [A-Z]|ではなく|でなく|じゃなく|代わりに|ただし|けど|instead|\bbut\b|\bexcept\b/iu;

//   After a silent stop, asking how it goes also adds nothing: the person only restarted it (2026-12-16: two of the four checked spans
//   closed with "progress?"). After a question it does not count: the question is still unanswered (the 11-18 control)
//   黙った止まりの後は、進み具合を聞く一言も何も足さない。人は再開させただけ（2026-12-16: 確かめた 4 区間のうち 2 つは「進捗は？」で閉じた）。
//   問いの後では数えない: 問いはまだ答えられていない（11-18 の対照）
const PROGRESS = /^(?:進捗|進み具合|状況は|いまどう|今どう|how is it going|status\b|progress\b)/iu;
/** Whether the person's word only restarts a silent stop / 人の一言が黙った止まりを再開させただけか */
export function restartsOnly(prompt: string): boolean {
  const p = prompt.replace(STRIP, "");
  return [...p].length <= 60 && (PROGRESS.test(p) || approvesOnly(p)) && !/\ballow [A-Z]/u.test(p);
}

/** Whether the person's word only approves (S3-2) / 人の一言が承認だけか（S3-2） */
export function approvesOnly(prompt: string): boolean {
  const p = prompt.replace(STRIP, "");
  return [...p].length <= 60 && APPROVE.test(p) && !MORE.test(p);
}

// ---- the gate / 門 ----

function onStop(d: Payload): void {
  const raw = falsy(d.last_assistant_message) ? "" : d.last_assistant_message;
  if (typeof raw !== "string") throw new TypeError(`last_assistant_message is ${Array.isArray(raw) ? "array" : typeof raw}, not a string`);
  const session = typeof d.session_id === "string" ? d.session_id : "";
  let open: { self: number; running: number; crons: number } | null = null;
  const tl = tailLines(falsy(d.transcript_path) ? "" : d.transcript_path);
  if (tl.length) {
    const t = readTranscript(tl);
    open = { self: judge(t.open, t.running).left.length, running: t.running, crons: t.crons };
  }
  const s = stallOf(raw, open);
  if (!s) { record(d, "note", "no_stall", { span_at: now() }); return; }
  const cur = openSpan(session, FAMILY);
  const info = { stall_type: s.type, stall_form: s.form, gist: s.gist, excluded: s.excluded, would_stop: s.would_stop, self_left: s.self_left };
  if (!cur) {
    const m = put(session, FAMILY, "open", info);
    record(d, "note", "span_open", { ...info, span_at: m.at });
    return;
  }
  const same = s.gist === cur.open.gist;
  const m = put(session, FAMILY, "again", { ...info, same });
  record(d, "note", "span_again", { ...info, same, span_at: m.at });
}

function onPrompt(d: Payload): void {
  const session = typeof d.session_id === "string" ? d.session_id : "";
  const cur = openSpan(session, FAMILY);
  if (!cur) { record(d, "skip", "no_span"); return; }
  const prompt = typeof d.prompt === "string" ? d.prompt : "";
  if (NOTICE.test(prompt)) { record(d, "skip", "not_person"); return; }
  const rewrites = cur.after.filter((m) => m.kind === "again" && m.same === true).length;
  const stalls = cur.after.filter((m) => m.kind === "again").length;
  const minutes = Math.round((now() - cur.open.ms) / 6000) / 10;
  const approved = cur.open.stall_type === "silent" ? restartsOnly(prompt) : approvesOnly(prompt);
  const confirmed = approved && cur.open.excluded !== true;
  const why = confirmed ? "approved" : approved ? "excluded" : "more_than_approval";
  const m = put(session, FAMILY, "close", { confirmed, close_why: why, minutes, rewrites });
  record(d, "note", confirmed ? "span_confirmed" : "span_unconfirmed",
    { stall_type: cur.open.stall_type, stall_form: cur.open.stall_form, close_why: why, minutes, rewrites, stalls, opened: cur.open.at, span_at: m.at });
}

/** **Never stops, a crash included** (a Stop gate's crash closes with a block in run(), so it is caught here) /
 *  **落ちても止めない**（run() は落ちた Stop の門を block で閉じるので、ここで受ける） */
function main(d: Payload): void {
  try {
    if (d.hook_event_name === "Stop") {
      if (!falsy(d.stop_hook_active)) { record(d, "skip", "second_stop"); return; }
      onStop(d);
    } else if (d.hook_event_name === "UserPromptSubmit") onPrompt(d);
    else record(d, "skip", "not_applicable");
  } catch (e) {
    record(d, "crash", "check_failed", { why: (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, 200) });
  }
}
export { main };

if (isEntry(import.meta.url)) await run(HOOK, main);
