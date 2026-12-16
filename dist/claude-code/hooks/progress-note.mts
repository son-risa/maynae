// progress-note — **when asked how things are going, put in a note to answer in the shape of report-manners. It never stops.**
// progress-note —— **進み具合を聞かれたら、報告の作法（report-manners）の形で返すよう、返事の前に一言差し込む。止めない。**
//
//   Why. (2026-10-20, the user: "this mechanism is very useful") On this Mac, a memory rule made the chat answer "進めています。いまは○○を
//   待っています（あと約 N 分）" with a table of the minutes left per job. The chat on the other machine, with the same maynae, did not: memory is not
//   copied, and whether to read the skill (report-manners) is left to the chat. So this is a note ahead of the reply, not a gate
//   (the same kind as compact-note and token-advice), and works the same on both machines.
//   なぜ。（2026-10-20、利用者「このしくみは非常に有益です」）この Mac の会話は、メモリの決まりで「進めています。いまは○○を待っています
//   （あと約 N 分）」と仕事ごとの残り分数の表で返していた。同じ maynae を入れたもう 1 台の機械の会話では、メモリが写らず、skill（report-manners）も
//   読むかどうかが会話の判断に任されるので、その形にならなかった。門ではなく先回り（compact-note・token-advice と同じ種類）にして、両機に同じに効かせる。
//
//   UserPromptSubmit
//       When the text the user typed (prompt) has a word asking how things are going, or the same request as the work in progress (WORDS),
//       put in how to answer as additionalContext (for the model): the first line is one of three states (2026-12-16, the owner's choice),
//       "In progress. Now waiting for …" (waiting included), "It had stopped. The reason was …", or "No work is in progress" (all done
//       included); one stopped job makes it "had stopped", else one running job makes it "in progress". **Only the text the user typed is read**: pasted text (<pasted_content>),
//       system-reminder and task-notification blocks are taken out first. For a slash command (`/loop 合流まで進めてください` and so on),
//       only the arguments after the command name are read. **It never stops** (no decision block). When the inside fails, it prints nothing.
//       Every turn it writes whether a word was there to `<state>/progress-note/<session and transcript>.json`. The Stop gate
//       progress-guard.mts reads it and stops once when the reply is not in that shape (the stopping is that gate's).
//       利用者が打った文（prompt）に、進み具合を聞く語か、進めている作業と同じ頼みの語（WORDS）が在れば、
//       返し方を additionalContext（モデル向け）で差し込む。1 行目は 3 つの状態のどれか（2026-12-16、オーナーの決め）:
//       「進めています。いまは…」（待ちも含む）・「止まっていました。理由は…」・「いま実施している作業はありません」（全部終わった場合も含む）。
//       1 つでも止まっていれば止まっていた、そうでなく 1 つでも進行中なら進行中。**利用者が打った文だけを見る**:
//       貼り付けた文（<pasted_content>）・system-reminder・task-notification の塊は外してから探す。
//       slash command（`/loop 合流まで進めてください` など）は、命令の名前を外した引数だけを見る。
//       **決して止めない**（decision block を出さない）。中の処理が落ちても何も出さない。
//       毎ターン、語が在ったかを `<状態の置き場>/progress-note/<session と transcript>.json` に書く。
//       Stop の門 progress-guard.mts がそれを読み、返事がその形でなければ 1 回止める（止めるのは向こうの門）。
//
//   Moved from progress-note.py to TS on 2026-10-27 (the third gate of the move). The judging did not change. One difference is left on
//   purpose: a lone UTF-16 half in the payload made Python's decision log write fail (no row); here the row is written
//   2026-10-27 に progress-note.py から TS に移した（門の移し替えの 3 本目）。判定は変えていない。わざと残した違いが 1 つ:
//   入力に対になっていない UTF-16 の半分があると、Python は判定の記録を書けず行が残らなかった。こちらは行を書く
//
// 発見者: オーナー —— 2026-10-20 もう 1 台の機械の会話では、進み具合の表と残り分数が出なかった
import { planDecisions } from "./lib/plans.mts";
import { emit, brand, falsy, isEntry, PY_WS, promptKey, pyDumps, recorder, run, state, text, turnKey, type Payload, type Verdict } from "./lib/gate.mts";

const HOOK = "progress-note";

export const DECISIONS = [
  "crash",   // the mechanism could not do its work / 機構が仕事をできなかった
  "deny",    // stopped (this mechanism does not use it; the six words are shared by every hook) / 止めた（この機構は使わない。6 語は全フック共通）
  "idle",    // the premise does not hold / 前提が立たない
  "note",    // counted only (not judged) / 数えただけ（判定していない）
  "pass",    // judged and passed / 判定して通した
  "skip",    // out of scope (not judged) / 管轄外（判定しなかった）
] as const;
export const RULES = [
  "noted",            // a word asking how things are going was there; the note was put in / 進み具合を聞く語が在り、返し方を差し込んだ
  "plans_noted",      // only a word about time or shortening was there; the plans' decisions were put in / 時間や短くする語だけが在り、計画の決めを差し込んだ
  "no_words",         // the text the user typed has no such word / 利用者が打った文に、その語が無い
  "note_failed",      // the check failed (prints nothing) / 確かめが落ちた（何も出さない）
  "not_applicable",   // another event / 行事が違う
  "undeclared",
  "decision_undeclared",
  "hook_crashed",
] as const;
export const record = recorder(HOOK, DECISIONS, RULES);   // exported for the contract test (undeclared names) / 契約試験が宣言に無い名前を払い出すため

//   Words asking how things are going, and the same request as the work in progress. **Here only** (後何分・あと何分 fall under 何分)
//   進み具合を聞く語・進めている作業と同じ頼みの語。**ここ 1 か所**（後何分・あと何分は「何分」に入る）
export const WORDS = /進捗|進み具合|何分|進めてください|合流まで/;
//   Words that ask how long, or how to make it shorter or faster: the plans' decisions go in (2026-12-11; not the report form, so
//   "can it be shorter?" is not made to answer as a progress table). Plans come from lib/plans.mts
//   どれだけかかるか・短く速くする方法を聞く語。計画の決めを差し込む（2026-12-11。報告の形は強いない。「短くできないか」に進み具合の表で返させないため）。
//   計画は lib/plans.mts から
export const PLAN_WORDS = /進捗|進み具合|何分|何時間|何日|短く|半分|速く|早く|見積|how long|shorter|faster|estimate/i;
const PLAN_CHARS = 1500;   // characters of decisions put in, all plans together / 差し込む決めの字数（全部の計画で）

/** The note with the plans' decisions, or "" when there are none. Errors are written into the note, not thrown /
 *  計画の決めの一言。無ければ ""。誤りは投げずに一言の中に書く */
export function plansNote(cwd: string): [string, number] {
  let plans;
  try { plans = planDecisions(cwd); } catch (e) { return [text("progress-note.plans_unreadable", { brand: brand(), why: String((e as Error).message).slice(0, 200) }), 0]; }
  if (!plans.length) return ["", 0];
  let body = plans.map((p) => p.text === null ? `### ${p.name}\n(${p.source}: ${p.why})` : `### ${p.name}\n${p.source}\n${p.text}`).join("\n\n");
  if (Array.from(body).length > PLAN_CHARS) body = Array.from(body).slice(0, PLAN_CHARS).join("") + "…";
  return [text("progress-note.plans", { brand: brand() }) + "\n" + body, plans.length];
}
//   Blocks the user did not type, taken out before searching. The end of the tag name is a word boundary in Python's sense (Unicode letters,
//   digits and _ are word characters; combining marks are not), so `<pasted_contentあ>` is not a tag, the same as the Python gate's \b
//   利用者が打っていない塊。外してから探す。タグの名前の終わりは Python と同じ語の境目（Unicode の字・数字・_ が語の字。結合記号は入らない）。
//   `<pasted_contentあ>` はタグと読まない（Python の門の \b と同じ）
const NOT_TYPED = /<(pasted_content|system-reminder|task-notification)(?![\p{L}\p{N}_])[^>]*>[\s\S]*?<\/\1>/gu;
//   Python's whitespace (str.strip, str.split()), from lib/gate.mts (review, light 3) / Python の空白（査読の軽 3）。部品から
const WS = PY_WS;
const STRIP = new RegExp(`^[${WS}]+|[${WS}]+$`, "g");
const ARGS = new RegExp(`^[^${WS}]+[${WS}]+([\\s\\S]*)$`);

/** The text the user typed: blocks they did not type taken out, and for a slash command only the arguments after the command name.
 *  A prompt that is not a string throws (the caller writes note_failed and prints nothing) /
 *  利用者が打った文。打っていない塊を外し、slash command なら命令の名前を外した引数だけ。
 *  文字列でない prompt は落ちる（呼ぶ側が判定の記録に note_failed を残し、何も出さない） */
export function typed(prompt: unknown): string {
  const p = falsy(prompt) ? "" : prompt;
  if (typeof p !== "string") throw new TypeError(`prompt is ${Array.isArray(p) ? "array" : typeof p}, not a string`);
  let t = p.replace(NOT_TYPED, "").replace(STRIP, "");
  if (t.startsWith("/")) {
    const m = ARGS.exec(t);
    t = m ? m[1] : "";
  }
  return t;
}

/** The turn mark's folder and key in the state store: the shared formula in lib/gate.mts, which progress-guard.mts reads with too /
 *  状態の置き場のターンの印の置き場と鍵。式は部品 lib/gate.mts の 1 つで、progress-guard.mts も同じ式で読む */
export const FOLDER = "progress-note";

function main(d: Payload): void {
  if (d.hook_event_name !== "UserPromptSubmit") {
    record(d, "skip", "not_applicable");
    return;
  }
  //   **It never stops.** The only output is additionalContext. When the inside fails, it prints nothing
  //   **決して止めない。** 出すのは additionalContext だけ。中の処理が落ちても何も出さない
  let word: string;
  let out: Verdict;
  let plansCount = 0;
  try {
    const said = typed(d.prompt);
    const m = WORDS.exec(said);
    //   The turn mark. The Stop gate progress-guard reads "did the user ask how things are going this turn" (rewritten every turn)
    //   ターンの印。Stop の門 progress-guard が「このターンに利用者が進み具合を聞いたか」を読む（毎ターン書き直す）
    //   `prompt` is the prompt's fingerprint: progress-guard uses a judge mark only when it carries the same one /
    //   `prompt` は発言の指紋。progress-guard は同じ指紋を持つ判定の印だけを使う
    try {
      state().write(FOLDER, turnKey(d), pyDumps({ asked: !!m, word: m ? m[0] : "", prompt: promptKey(d.prompt) }));
    } catch { /* no mark is not a reason to stop / 印が書けなくても止めない */ }
    const pw = PLAN_WORDS.exec(said);
    const [pnote, nplans] = pw ? plansNote(typeof d.cwd === "string" ? d.cwd : "") : ["", 0];
    if (!m && !pnote) {
      record(d, "pass", "no_words");
      return;
    }
    if (!m) {
      record(d, "note", "plans_noted", { word: pw ? pw[0] : "", plans: nplans });
      emit({ note: { event: "UserPromptSubmit", text: pnote } });
      return;
    }
    word = m[0];
    const reply = text("progress-note.reply", { brand: brand() });
    out = { note: { event: "UserPromptSubmit", text: pnote ? reply + "\n\n" + pnote : reply } };
    if (pnote) plansCount = nplans;
  } catch (e) {
    const why = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    record(d, "crash", "note_failed", { why: why.slice(0, 200) });
    return;
  }
  record(d, "note", "noted", plansCount ? { word, plans: plansCount } : { word });
  emit(out);
}

//   Exported on its own line for test_gate_progress.ts, which calls it in its own process. The contract test finds `function main(` at the
//   start of a line to break the gate on purpose, so the declaration stays as it is
//   test_gate_progress.ts が同じ process の中で呼ぶので、別の行で export する。契約試験は門をわざと落とすために行頭の `function main(` を探すので、宣言はそのまま
export { main };

if (isEntry(import.meta.url)) await run(HOOK, main);
