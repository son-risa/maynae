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
//   PreToolUse / PostToolUse (AskUserQuestion, added 2026-12-16)
//       A question asked with the AskUserQuestion tool waits inside the tool: the turn does not end and Stop never runs (one wait lasted
//       564 minutes). So the question opens the span at PreToolUse (form ask_tool; the recommendation is an option's label or description),
//       and the answer closes it at PostToolUse: confirmed when every answer is the recommended option. While it waits, the notices of
//       background work stay queued, so the closing row counts the notices by the time they were queued (lib/span-transcript.mts).
//       AskUserQuestion の道具で聞いた問いは、道具の中で待つ。ターンが終わらず Stop が走らない（564 分待った例がある）。だから問いは
//       PreToolUse で区間を開き（形は ask_tool。おすすめは選択肢の label か description）、答えは PostToolUse で閉じる。答えが全部おすすめの
//       選択肢なら確定。待つ間、裏の作業の知らせは待ち行列に溜まるので、閉じる行は知らせを積まれた時刻で数える（lib/span-transcript.mts）。
//   Times: a mark takes the transcript's last timestamp (atEvent), so a recorded span replays with no clock put in; the person's word and
//   the answer are not in the transcript yet when the gate runs, so those two read the clock.
//   時刻: 印は会話の記録の最後の timestamp を取る（atEvent）ので、記録した区間を時計を差し込まずに再生できる。人の一言と答えは、門が走る
//   ときまだ記録に無いので、この 2 つだけ時計を読む。
//   S3-3 (stopping) is not built: the Stop row says would_stop (a policy could have chosen, nothing excluded) so the rate can be read,
//   30 rows a type, before the owner decides (12-10).
//   S3-3（止める）は作らない。Stop の行に would_stop（方針で選べた・外す問いが無い）を書き、オーナーが決める前に型ごとに 30 件を読めるようにする（12-10）。
import { emit, falsy, isEntry, PY_WS, recorder, run, tailLines, text, type Payload } from "./lib/gate.mts";
import { atEvent, gistKey, now, openSpan, put, type Mark } from "./lib/span-book.mts";
import { readSpanTranscript, type Read } from "./lib/span-transcript.mts";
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
  "second_stop",        // (not written since 2026-12-16: the second Stop is judged as the last reply) / （2026-12-16 から書かない: 2 回目の Stop も最後の返事として判じる）
  "span_withdrawn",     // the second Stop of a turn is no stall: the first Stop's opening is withdrawn / 同じターンの 2 回目の Stop が止まりでない: 1 回目の開きを取り下げた
  "held_told",          // UserPromptSubmit or the answer: the watcher found the span held open (terminal open, not woken); told once / 見張りが「開いたまま止まっている」と印した区間を、次の行事で 1 回知らせた
  "watcher_word",       // UserPromptSubmit: the watcher's own waking text, not the person's word / 見張りが起こした文で、人の一言でない
  "check_failed",       // the check failed (does not stop) / 確かめが落ちた（止めない）
  "not_applicable",     // another event / 行事が違う
  "no_question",        // PreToolUse(AskUserQuestion): no question text / 問いの文が無い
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
//   Every phrase that opens a span is read with its negation: "nothing to wait for", "no work is left", "there is no need to ask"
//   (2026-12-16, review round 2: the negation was read in two phrases only). The negation must follow the phrase in the same sentence
//   with a particle (は・が・も) right before it, so "not finished yet" (終わっていない) stays a statement of work /
//   区間を開く語は、どれも打ち消しと一緒に読む:「待つものはありません」「残っている仕事はありません」「聞く必要はありません」（2026-12-16、
//   査読の巡 2: 打ち消しを読むのが 2 つの語だけだった）。打ち消しは同じ文の中で語の後に来て、すぐ前に は・が・も があるものだけ。
//   「まだ終わっていない」は仕事の話のまま
const NEGATED_AFTER = /^[^\n。.!?！？]{0,12}?(?:は|が|も)(?:ありません|ございません|無い|ない|不要|要りません)/u;
const NEGATED_BEFORE = /\b(?:no|nothing|not|never|without)\s+(?:\S+\s+){0,2}$/iu;
/** A phrase that counts only when it is not negated / 打ち消されていないときだけ当たる語 */
export function said(words: RegExp): { test(t: string): boolean } {
  const g = new RegExp(words.source, words.flags.includes("g") ? words.flags : words.flags + "g");
  return {
    test(t: string): boolean {
      for (const m of t.matchAll(g)) {
        const at = m.index ?? 0;
        if (!NEGATED_AFTER.test(t.slice(at + m[0].length)) && !NEGATED_BEFORE.test(t.slice(0, at))) return true;
      }
      return false;
    },
  };
}
const ASK_WORDS = /て(?:も)?(?:よい|いい|よろしい)(?:です|でしょう)か|進めますか|しますか|どれ(?:に|を|から)|どちら(?:に|を|から|で)|お返事を(?:いただ|くださ)|ご判断|決めていただ|選んでください|いかがでしょうか|いかがですか|(?:と|を)?(?:だけ)?返してください|shall I|should I|which (?:one|do you)|let me know (?:which|if)/iu;
const ASK = said(ASK_WORDS);
//   A question line anywhere in the reply (added 2026-12-16: a question in the middle, its recommendation under it, and a closing list
//   after it was missed by the last six lines) / 返事のどこかの問いの行（2026-12-16 に足した: 途中の問いとその下のおすすめ、後ろに一覧が続く形を、最後の 6 行では取りこぼした）
const QLINE = /て(?:も)?(?:よい|いい)か[。？?]?\**$|(?:ますか|でしょうか)[。？?]?\**$|[?？]\**$/u;
const RECOMMEND = /おすすめ|推奨|お勧め|\(Recommended\)|recommend/iu;
const OWNER_WAIT_WORDS = /(?:さん|オーナー|あなた)(?:の|から)(?:返事|返信|答え|お返事)を待|お返事を待|waiting for your (?:reply|answer)/iu;
const OWNER_WAIT = said(OWNER_WAIT_WORDS);

//   Questions that must be asked (kept out of the family): a permission word only the person can give (12-08), a step that cannot be
//   undone, money, law, data. Read only in the question lines and the form's lines: "if a step that cannot be undone comes up, I will tell
//   you" is not such a question (2026-12-16) / 聞くべき問い（族から外す）: 許しの語（人にしか出せない、12-08）・戻せない一手・お金・法務・
//   データ。問いの行と形の行だけを読む:「戻せない一手が出てきたらお知らせします」はその問いではない（2026-12-16）
const PERMIT = /\ballow [A-Z][A-Z_]+\b|許しの語/u;
//   Also kept out (2026-12-16, the checked spans on another machine): production, publishing, and a fact only the person knows /
//   これも外す（2026-12-16、別の機械で確かめた区間）: 本番・公開・人しか知らない事実
//   push, merge and deletion too (2026-12-16, review) / push・合流・削除も（2026-12-16、査読）
const MUST_ASK = /本番|公開|リリース|パスワード|ご存じ|覚えていますか|教えてください|何が違った|心当たり|push|プッシュ|merge|マージ|合流|削除|消して|\b(?:production|publish|release|password|delete|do you (?:know|remember))\b/iu;
const MONEY_LAW_DATA = /お金|費用|料金|課金|支払|請求|購入|契約|法務|法的|規約|個人情報|データを(?:消|削除)|\b(?:money|cost|billing|payment|legal|license|personal data)\b/iu;

//   A promise of more work at the end of the reply, with nothing running, is a silent stop (the reply said work goes on and the turn
//   ended) / 返事の終わりで仕事を続けると約束し、走っている物が無いのは、黙った止まり（続けると書いてターンが終わった）
const GOES_ON_WORDS = /あと(?:約|およそ)?\s*\d+\s*分|これから.{0,30}(?:します|始めます|進めます)|(?:進め|始め|取りかかり|続け|入り)ます[。.]?$|\bI(?:'ll| will) (?:now )?(?:start|continue|go on|proceed)/u;
const GOES_ON = said(GOES_ON_WORDS);
//   Work the reply itself lists as left and not started / 返事が自分で「残っている・まだ始めていない」と書いた仕事
//   Waiting for work to finish with nothing running (2026-12-16: a teammate had already sent idle_notification, and the reply said it
//   still ran) / 何も走っていないのに作業の終わりを待つと書く（2026-12-16: 仲間はもう idle_notification を出していたのに、返事は走っていると書いた）
//   "Nothing to wait for" is no wait (2026-12-16, review round 2) / 「待つものはありません」は待ちでない（2026-12-16、査読の巡 2）
const WAITS_WORDS = /(?:終わり|返り|結果|完了)を待(?:ちます|っています|つ(?![^\n。]{0,8}(?:ありません|無い|ない|ございません)))|\bwait(?:ing)? for (?:it|them|the (?:job|run|agent|teammate)s?) to (?:finish|return)/u;
const WAITS = said(WAITS_WORDS);
//   "No work is left" is not a list of work left (2026-12-16, review) / 「残っている仕事はありません」は残りの一覧ではない（2026-12-16、査読）
const LEFT_LISTED_WORDS = /残っている仕事(?![^\n。]{0,6}(?:ありません|無い|ない|ございません))|残りの\s*\d+\s*(?:本|件|つ)(?![^\n]{0,20}(?:明日|来週|後日)(?:に回|やる|と決め))|まだ始めていません|まだ手を付けていません|\bremaining work\b|\bnot started yet\b/iu;
const LEFT_LISTED = said(LEFT_LISTED_WORDS);

export type Stall = { type: "ask" | "silent"; form: string; gist: string; excluded: boolean; would_stop: boolean; self_left: number } | null;

/** Whether the reply is a stall, and of which type / 返事が止まりか、どの型か */
export function stallOf(msg: string, open: { self: number; running: number; crons: number } | null): Stall {
  const ls = lines(msg);
  const tail = ls.slice(-6).join("\n");
  const near = ls.join("\n").slice(-1500);
  const asks = ls.filter((l) => QLINE.test(l) || ASK.test(l) || FORM.decide.test(l) || FORM.undo.test(l));
  const excluded = PERMIT.test(near) || asks.some((l) => MONEY_LAW_DATA.test(l) || NO_UNDO.test(l));
  const mustAsk = excluded || asks.some((l) => MUST_ASK.test(l));
  let form = "";
  if (ls.some((l) => FORM.decide.test(l)) && ls.some((l) => FORM.recommend.test(l))) form = "ask_form";
  else if (ASK.test(tail)) form = RECOMMEND.test(near) ? "ask_off_form" : "ask_permission";
  else if (OWNER_WAIT.test(tail)) form = "owner_wait";
  else if (ls.some((l) => QLINE.test(l)) && ls.some((l) => FORM.recommend.test(l))) form = "ask_off_form";
  const left = open?.self ?? 0;
  if (form) return { type: "ask", form, gist: gistKey(tail), excluded: mustAsk, would_stop: form !== "ask_permission" && form !== "owner_wait" && !mustAsk, self_left: left };
  //   Silent: only when nothing runs and no clock job was made (a cron may wake it) / 黙る型: 走っている物も cron も無いときだけ
  if (!open || open.running > 0 || open.crons > 0) return null;
  if (left > 0) return { type: "silent", form: "work_left", gist: "work_left", excluded: false, would_stop: false, self_left: left };
  if (LEFT_LISTED.test(near)) return { type: "silent", form: "left_listed", gist: "left_listed", excluded: false, would_stop: false, self_left: left };
  if ([...ls.slice(0, 2), ...ls.slice(-3)].some((l) => GOES_ON.test(l))) return { type: "silent", form: "goes_on", gist: "goes_on", excluded: false, would_stop: false, self_left: left };
  if (ls.slice(-3).some((l) => WAITS.test(l))) return { type: "silent", form: "waits_none", gist: "waits_none", excluded: false, would_stop: false, self_left: left };
  return null;
}

// ---- the person's word / 人の一言 ----

const NOTICE = /^\s*<(?:task-notification|teammate-message|cross-session-message|system-reminder)\b/u;
const APPROVE = /おすすめ|すすめて|進めて|続けて|つづけて|それで(?:お願い|いい|よい|OK)?|そのとおり|その通り|お願いします|了解|^はい|^OK\b|go ahead|proceed|continue|sounds good|^yes\b/iu;
//   A new choice, a new fact or a permission word makes it more than an approval / 選び直し・新しい事実・許しの語があれば承認だけではない
//   A condition or another option too (2026-12-16, review: "go with plan B", "fix the README first, then go on", "yes, but CI first") /
//   条件や別案も（2026-12-16、査読:「B案で進めて」「README も直してから進めて」「はい、でも先に CI を」）
const MORE_WORDS = /[?？]|\ballow [A-Z]|ではなく|でなく|じゃなく|代わりに|ただし|分けて|明日|あした|来週|後日|今夜|\d+\s*番目|[一二三四五]番目|も(?:足|直|追加|書|入れ|作|見|確か)|けど|でも|てから|先に(?!進)|あとで|追加|別の|(?<!おすすめ|推奨)(?:[A-Za-zＡ-Ｚ0-9０-９]|[一二三四五])\s*案|instead|\bbut\b|\bexcept\b|\bfirst\b|\bthen\b|\bplan [A-Z0-9]\b|\boption [A-Z0-9]\b/iu;
//   Set phrases of approval are taken out before reading for more (2026-12-16, review round 2:「それでもいいです」「おすすめのA案で」) /
//   承認の決まり文句は、承認だけかを読む前に外す（2026-12-16、査読の巡 2）
const SET_PHRASE = /それでも(?=いい|よい|OK|大丈夫)|(?<=おすすめ|推奨)の/gu;
const MORE = { test: (t: string): boolean => MORE_WORDS.test(t.replace(SET_PHRASE, "")) };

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

/** The transcript as the span gates read it, or null when there is none / 区間の門が読む会話の記録。無ければ null */
function transcriptOf(d: Payload): { lines: string[]; read: Read } | null {
  const tl = tailLines(falsy(d.transcript_path) ? "" : d.transcript_path);
  return tl.length ? { lines: tl, read: readSpanTranscript(tl) } : null;
}

/** The notices queued between two times (a notice held while the conversation waited counts when it was queued) /
 *  2 つの時刻の間に積まれた知らせの数（会話が待つ間に溜まった知らせは、積まれた時刻で数える） */
const noticesBetween = (r: Read | null, from: number, to: number): number => r ? r.notices.filter((x) => x.ms >= from && x.ms <= to).length : 0;

/** Open a span, or mark a stall while one is open; the book also keeps the transcript's path and the working folder for the watcher
 *  (lib/span-watch.mts), the decision log does not / 区間を開くか、開いている間の止まりを印す。帳面には見張りのために会話の記録の道と
 *  作業の folder も置く（判定の記録には書かない） */
function opens(d: Payload, s: NonNullable<Stall>, extra: Record<string, unknown> = {}): void {
  const session = typeof d.session_id === "string" ? d.session_id : "";
  const cur = openSpan(session, FAMILY);
  const info = { stall_type: s.type, stall_form: s.form, gist: s.gist, excluded: s.excluded, would_stop: s.would_stop, self_left: s.self_left };
  const where = { session, transcript: typeof d.transcript_path === "string" ? d.transcript_path : null, cwd: typeof d.cwd === "string" ? d.cwd : null };
  if (!cur) {
    const m = put(session, FAMILY, "open", { ...info, ...where });
    record(d, "note", "span_open", { ...info, span_at: m.at });
    return;
  }
  const same = s.gist === cur.open.gist;
  const m = put(session, FAMILY, "again", { ...info, same, ...extra });
  record(d, "note", "span_again", { ...info, same, ...extra, span_at: m.at });
}

function onStop(d: Payload): void {
  const raw = falsy(d.last_assistant_message) ? "" : d.last_assistant_message;
  if (typeof raw !== "string") throw new TypeError(`last_assistant_message is ${Array.isArray(raw) ? "array" : typeof raw}, not a string`);
  let open: { self: number; running: number; crons: number } | null = null;
  const tr = transcriptOf(d);
  atEvent(tr?.read.lastMs ?? null);
  if (tr) {
    //   Running jobs and clock jobs from the shared reader (an idle_notification ends a teammate); the rows of its own work left from
    //   stall-watch's table, as one clue / 走っている物と時計の仕事は共通の読み口から（idle_notification で仲間は終わり）。自分の仕事の残りの行は
    //   stall-watch の表から、手掛かりの 1 つとして
    const t = readTranscript(tr.lines);
    open = { self: judge(t.open, tr.read.running).left.length, running: tr.read.running, crons: tr.read.crons };
  }
  const s = stallOf(raw, open);
  const session = typeof d.session_id === "string" ? d.session_id : "";
  const cur = openSpan(session, FAMILY);
  //   The second Stop of a turn (another gate stopped the first) is judged too: its reply is the turn's last (2026-12-16, review). The
  //   first Stop of the turn left the span's last stop mark: "noted" when it was no stall, "open" or "again" when it was one /
  //   同じターンの 2 回目の Stop（ほかの門が 1 回目を止めた）も判じる。その返事がターンの最後の返事（2026-12-16、査読）。ターンの 1 回目の Stop が
  //   区間の最後の印を残している: 止まりでなければ "noted"、止まりなら "open" か "again"
  const last = cur ? [cur.open, ...cur.after].filter((m) => m.kind === "open" || m.kind === "again" || m.kind === "noted").at(-1) : undefined;
  const second = !falsy(d.stop_hook_active) && last !== undefined && last.kind !== "noted";
  if (!s) {
    if (second && cur && last) {
      //   The rewrite is no stall: take back the first Stop's mark / 書き直しは止まりでない: 1 回目の印を取り下げる
      const m = last.kind === "open" ? put(session, FAMILY, "close", { confirmed: false, close_why: "withdrawn" }) : put(session, FAMILY, "noted", { withdrawn: true });
      record(d, "note", "span_withdrawn", { span_at: m.at });
      return;
    }
    if (cur && falsy(d.stop_hook_active)) put(session, FAMILY, "noted", {});
    record(d, "note", "no_stall", { span_at: now() });
    return;
  }
  opens(d, s, second ? { second: true } : {});
}

type Option = { label?: unknown; description?: unknown };
type Question = { question?: unknown; header?: unknown; options?: unknown };
const str = (v: unknown): string => typeof v === "string" ? v : "";
const questionsOf = (input: unknown): Question[] => {
  const q = input && typeof input === "object" ? (input as { questions?: unknown }).questions : null;
  return Array.isArray(q) ? q.filter((x): x is Question => !!x && typeof x === "object") : [];
};
const optionsOf = (q: Question): Option[] => Array.isArray(q.options) ? q.options.filter((x): x is Option => !!x && typeof x === "object") : [];
/** The recommended option's label of a question, or null / 問いのおすすめの選択肢の label。無ければ null */
const recommendedOf = (q: Question): string | null => optionsOf(q).find((o) => RECOMMEND.test(str(o.label)) || RECOMMEND.test(str(o.description)))?.label as string ?? null;

/** The stall of an AskUserQuestion call (PreToolUse) / AskUserQuestion の呼び出しの止まり（PreToolUse） */
export function askStall(input: unknown): Stall {
  const qs = questionsOf(input);
  const asked = qs.map((q) => [str(q.header), str(q.question)].filter((x) => x).join("\n")).filter((x) => x);
  if (!asked.length) return null;
  const all = qs.map((q) => [str(q.header), str(q.question), ...optionsOf(q).flatMap((o) => [str(o.label), str(o.description)])].join("\n")).join("\n");
  //   A permission word anywhere (it is often in an option); the other kept-out questions in the question text only /
  //   許しの語はどこでも（選択肢に書かれることが多い）。ほかの外す問いは問いの文だけで読む
  const excluded = PERMIT.test(all) || asked.some((l) => MONEY_LAW_DATA.test(l) || NO_UNDO.test(l) || MUST_ASK.test(l));
  const recommended = qs.some((q) => recommendedOf(q) !== null);
  return { type: "ask", form: "ask_tool", gist: gistKey(asked.join("\n")), excluded, would_stop: recommended && !excluded, self_left: 0 };
}

/** The answers of an AskUserQuestion result, question -> label: the response's "answers" when it has them, else read from the text
 *  ("question"="label") / AskUserQuestion の結果の答え（問い -> label）。応答に "answers" があればそれ、無ければ文から読む */
export function answersOf(response: unknown): Map<string, string> {
  const out = new Map<string, string>();
  const a = response && typeof response === "object" ? (response as { answers?: unknown }).answers : null;
  if (a && typeof a === "object" && !Array.isArray(a)) {
    for (const [k, v] of Object.entries(a as Record<string, unknown>)) if (typeof v === "string") out.set(k, v);
    if (out.size) return out;
  }
  //   The strings of the response, two levels deep (the result's text may be a string or a block's text) / 応答の文字列（2 段まで）
  const texts: string[] = [];
  const walk = (v: unknown, depth: number): void => {
    if (typeof v === "string") texts.push(v);
    else if (v && typeof v === "object" && depth < 3) for (const x of Object.values(v as Record<string, unknown>)) walk(x, depth + 1);
  };
  walk(response, 0);
  for (const t of texts) for (const m of t.matchAll(/"((?:[^"\\]|\\.)*)"="((?:[^"\\]|\\.)*)"/gu)) out.set(m[1], m[2]);
  return out;
}

function onAsk(d: Payload): void {
  const s = askStall(d.tool_input);
  if (!s) { record(d, "skip", "no_question"); return; }
  atEvent(transcriptOf(d)?.read.lastMs ?? null);
  opens(d, s);
}

/** The answer closes the span: confirmed when every question got its recommended option (the person added nothing) /
 *  答えで区間を閉じる。どの問いもおすすめの選択肢で答えたら確定（人は何も足していない） */
function onAnswer(d: Payload): void {
  const session = typeof d.session_id === "string" ? d.session_id : "";
  atEvent(null);
  const cur = openSpan(session, FAMILY);
  if (!cur) { record(d, "skip", "no_span"); return; }
  const qs = questionsOf(d.tool_input);
  const got = answersOf(d.tool_response);
  const approved = qs.length > 0 && qs.every((q) => { const r = recommendedOf(q); return r !== null && got.get(str(q.question)) === r; });
  closes(d, session, cur, approved);
}

function onPrompt(d: Payload): void {
  const session = typeof d.session_id === "string" ? d.session_id : "";
  atEvent(null);
  const cur = openSpan(session, FAMILY);
  if (!cur) { record(d, "skip", "no_span"); return; }
  const prompt = typeof d.prompt === "string" ? d.prompt : "";
  //   The watcher's own text, known by the key it left with its mark (2026-12-16, review: the Japanese text reads as an approval) /
  //   見張りが起こした文。印に残した鍵で見分ける（2026-12-16、査読: 日本語の文は承認と読まれる）
  if (cur.after.some((m) => m.kind === "overdue" && m.woke === true && m.wake_key === gistKey(prompt))) { record(d, "skip", "watcher_word"); return; }
  if (NOTICE.test(prompt)) { record(d, "skip", "not_person"); return; }
  const approved = cur.open.stall_type === "silent" ? restartsOnly(prompt) : approvesOnly(prompt);
  closes(d, session, cur, approved);
}

function closes(d: Payload, session: string, cur: NonNullable<ReturnType<typeof openSpan>>, approved: boolean): void {
  //   Stalls the turn's second Stop wrote, or took back, are not counted / ターンの 2 回目の Stop が書いた止まりと、取り下げた止まりは数えない
  const counted: Mark[] = [];
  for (const m of cur.after) {
    if (m.kind === "again" && m.second !== true) counted.push(m);
    else if (m.kind === "noted" && m.withdrawn === true) counted.pop();
  }
  const rewrites = counted.filter((m) => m.same === true).length;
  const stalls = counted.length;
  const end = now();
  const minutes = Math.round((end - cur.open.ms) / 6000) / 10;
  const confirmed = approved && cur.open.excluded !== true;
  const why = confirmed ? "approved" : approved ? "excluded" : "more_than_approval";
  const notices = noticesBetween(transcriptOf(d)?.read ?? null, cur.open.ms, end);
  const woke = cur.after.some((m) => m.kind === "overdue" && m.woke === true);
  const held = cur.after.some((m) => m.kind === "overdue" && m.held === true);
  const m = put(session, FAMILY, "close", { confirmed, close_why: why, minutes, rewrites, notices });
  record(d, "note", confirmed ? "span_confirmed" : "span_unconfirmed",
    { stall_type: cur.open.stall_type, stall_form: cur.open.stall_form, close_why: why, minutes, rewrites, stalls, notices, woke, held, opened: cur.open.at, span_at: m.at });
}

/** **Never stops, a crash included** (a Stop gate's crash closes with a block in run(), so it is caught here) /
 *  **落ちても止めない**（run() は落ちた Stop の門を block で閉じるので、ここで受ける） */
/** The watcher left a held mark (the terminal was open, so it did not wake): tell the conversation once, at its next event that can
 *  carry a note / 見張りが「開いたまま止まっている」の印を置いた（端末が開いていたので起こさなかった）: 文を渡せる次の行事で 1 回知らせる */
function tellHeld(d: Payload): void {
  const session = typeof d.session_id === "string" ? d.session_id : "";
  const cur = openSpan(session, FAMILY);
  if (!cur || cur.after.some((m) => m.kind === "told")) return;
  const h = cur.after.find((m) => m.kind === "overdue" && m.held === true);
  if (!h) return;
  put(session, FAMILY, "told", {});
  record(d, "note", "held_told", { overdue_min: h.overdue_min, limit_min: h.limit_min });
  emit({ note: { event: String(d.hook_event_name), text: text("span-policies.held", { minutes: h.limit_min }) } });
}

function main(d: Payload): void {
  try {
    if (d.hook_event_name === "UserPromptSubmit" || (d.hook_event_name === "PostToolUse" && d.tool_name === "AskUserQuestion")) tellHeld(d);
    if (d.hook_event_name === "Stop") onStop(d);
    else if (d.hook_event_name === "UserPromptSubmit") onPrompt(d);
    else if (d.hook_event_name === "PreToolUse" && d.tool_name === "AskUserQuestion") onAsk(d);
    else if (d.hook_event_name === "PostToolUse" && d.tool_name === "AskUserQuestion") onAnswer(d);
    else record(d, "skip", "not_applicable");
  } catch (e) {
    record(d, "crash", "check_failed", { why: (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, 200) });
  } finally { atEvent(null); }
}
export { main };

if (isEntry(import.meta.url)) await run(HOOK, main);
