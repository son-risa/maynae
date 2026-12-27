// progress-guard — **when the user asked how things are going, stop once a reply that is not in the shape of report-manners, and have it rewritten.**
// progress-guard —— **進み具合を聞かれたターンの返事が、報告の作法の形でなければ 1 回止めて書き直させる。**
//
//   Why. (2026-10-20, the user's choice) The note progress-note only puts in a word before the reply; it does not look at whether the reply
//   took that shape. A reply to "how is it going" whose first line does not start with "進めています。いまは", or that has no table of
//   the minutes left, leaves the user not knowing what to wait for. As hearsay-guard does, it stops once at Stop and has it rewritten.
//   なぜ。（2026-10-20、オーナーの決め）先回り progress-note は返す前に一言差し込むだけで、返事がその形になったかは見ない。
//   進み具合を聞かれたのに、1 行目が「進めています。いまは」で始まらない返事や、残り分数の表の無い返事は、
//   利用者が何を待てばよいか分からない。hearsay-guard と同じく、Stop で 1 回だけ止めて書き直させる。
//
//   Stop
//       Reads the turn mark progress-note wrote at UserPromptSubmit (`<state>/progress-note/….json`). Only in a turn whose user's own
//       words had a word asking how things are going does it look at the last reply (last_assistant_message):
//         (a) the first non-empty line says one of three states (2026-12-16, the owner's choice): "進めています。いまは" (in progress,
//             waiting included; in English "In progress. Now waiting for"), "止まっていました。" (it had stopped; "It had stopped."), or
//             "いま実施している作業はありません" (no work, all done included; "No work is in progress")
//         (b) in progress or had stopped: the table (lines starting with `|`) has a row with the "残り" header and a row with "分"
//             (in English, Remaining and min). No work needs no table
//         (c) when a row's state column (State, Status, 状態) in a progress table (one with the remaining column) says a job had stopped (HALTED; see haltedRow for
//             the rows not counted), the first line says it had stopped: one stopped job of its own makes the whole reply "had stopped"
//       The first line is read with its bold marks (**) and surrounding spaces taken off. No work counts only when the first sentence (up to
//       。 or . or the line end) is that phrase alone ("No work is in progress, but CI is running" is not no work).
//       When one is missing, it blocks with the three sample first lines and the table header, and has the reply rewritten.
//       Until 2026-12-16 a finished reply (合流しました and so on, or every remaining cell 0 分) passed without a first line; the no-work
//       first line replaces that, so the reader always reads the state from the same place.
//       The mark is removed once read (so a later Stop with no new words is not stopped by an old mark).
//       **The second Stop of the same turn (stop_hook_active) is not stopped, only recorded.** When the inside fails, it does not stop.
//       progress-note が UserPromptSubmit で書いたターンの印（`<状態の置き場>/progress-note/…json`）を読む。
//       利用者自身の発言に進み具合の語が在ったターンだけ、最後の返事（last_assistant_message）を見る:
//         (a) 最初の空でない行が 3 つの状態のどれかを言う（2026-12-16、オーナーの決め）:「進めています。いまは」（進行中。待ちも含む）・
//             「止まっていました。」（止まっていた）・「いま実施している作業はありません」（作業なし。全部終わった場合も含む）
//         (b) 進行中か止まっていたなら、表（`|` で始まる行）に「残り」の見出しの行と「分」を含む行が在る（英語なら Remaining と min）。作業なしは表が要らない
//         (c) 進捗の表（残りの欄を持つ表）の状態の欄（状態・State・Status）が、止まっていたと言う行が在れば（言い方は HALTED、数えない行は haltedRow を見る）、
//             1 行目が「止まっていました。」。自分の仕事が 1 つでも止まっていたら返事全体が止まっていた
//       1 行目は、頭の太字（**）と前後の空白を外してから読む。作業なしは 1 行目の最初の一文（。か . か行末まで）がその語だけのとき
//       （「いま実施している作業はありませんが、CI を待っています」は作業なしと読まない）
//       どれかが欠けたら block で、3 つの 1 行目の見本と表の見出しを添えて書き直させる。
//       2026-12-16 までは、終わった返事（合流しました など、または残りがどれも 0 分）を 1 行目なしで通していた。作業なしの 1 行目に置き換え、
//       読み手がいつも同じ場所で状態を読めるようにした。
//       印は読んだらすぐ消す（判定の後に、新しい発言の無い次の Stop を古い印で止めないため）。
//       **同じターンの 2 回目（stop_hook_active）は止めず、記録だけ残す。** 中の処理が落ちても止めない。
//
//   On every Stop, asked or not (2026-12-20): a reply whose first line says no work, but which lists work it will do itself
//   ("残っている仕事", "次にやる", "順に進めます", "これから〜します") with no reason to wait, is stopped once (idle_with_work; see idleClash)
//   聞かれたかに依らずどの Stop でも（2026-12-20）: 1 行目が作業なしなのに、自分がやる残りの仕事（「残っている仕事」「次にやる」「順に進めます」
//   「これから〜します」）を書き、待つ理由を書いていない返事を 1 回止める（idle_with_work。idleClash を参照）
//
//   Moved from progress-guard.py to TS on 2026-10-28 (the fourth gate of the move). The judging did not change. The turn mark's path comes
//   from lib/gate.mts (turnMark), the same formula progress-note writes with, so the writer and the reader cannot drift apart
//   (the TS port of progress-note once put an emoji in the path as "__" while this gate wrote "_")
//   2026-10-28 に progress-guard.py から TS に移した（門の移し替えの 4 本目）。判定は変えていない。ターンの印の道は部品 lib/gate.mts の
//   turnMark から取る。progress-note が書くのと同じ式なので、書く側と読む側がずれない（progress-note を TS に移したとき、
//   絵文字を書く側は "__"、こちらは "_" にしてずれた）
//   Differences left on purpose, none reachable from what Claude Code sends or progress-note writes (review, light 2): broken UTF-8 or
//   NaN in the payload or the mark (Python skipped or read them; here they are read as U+FFFD or as a broken input), a word that is not
//   a string (Python wrote True and ['a'], here true and a), integers past 2^53 (rounded here)
//   わざと残した違い。どれも Claude Code が送る入力と progress-note が書く印からは届かない（査読の軽 2）: 入力や印の壊れた UTF-8・NaN
//   （Python は判定を飛ばすか読めた。こちらは U+FFFD か壊れた入力として読む）、文字列でない語（Python は True・['a']、こちらは true・a）、
//   2^53 を超える整数（こちらは丸める）
//
// 発見者: オーナー —— 2026-10-20 もう 1 台の機械の会話では、進み具合の表と残り分数が出なかった
import { emit, falsy, isEntry, PY_WS, recorder, run, state, text, turnKey, type Payload } from "./lib/gate.mts";

const HOOK = "progress-guard";

export const DECISIONS = [
  "crash",   // the mechanism could not do its work / 機構が仕事をできなかった
  "deny",    // stopped / 止めた
  "idle",    // the premise does not hold / 前提が立たない
  "note",    // counted only (not judged) / 数えただけ（判定していない）
  "pass",    // judged and passed / 判定して通した
  "skip",    // out of scope (not judged) / 管轄外（判定しなかった）
] as const;
export const RULES = [
  "off_form",         // asked how things are going, but the first line, the stopped first line or the table of minutes left was missing, so it stopped / 進み具合を聞かれたのに、1 行目・止まっていたと言う 1 行目・残り分数の表のどれかが欠けていたので止めた
  "form_ok",          // asked, and the first line (in progress or had stopped) and the table were there / 進み具合を聞かれ、1 行目（進行中か止まっていた）と残り分数の表が在った
  "no_work",          // the first line says no work is in progress (no table needed; replaced done_reply on 2026-12-16) / 1 行目が作業なしと言う（表は要らない。2026-12-16 に done_reply を置き換えた）
  "not_asked",        // the user did not ask this turn / このターンに利用者は進み具合を聞いていない
  "no_turn",          // no turn mark, or it cannot be read / ターンの印が無い・読めない
  "second_stop",      // the rewrite after a stop (not judged, only recorded) / 止めた後の書き直し（判定せず、記録だけ）
  "idle_with_work",   // the first line says no work, but the reply lists work it will do itself with no reason to wait (2026-12-20) / 1 行目は作業なしなのに、自分がやる残りの仕事を書き、待つ理由を書いていない（2026-12-20）
  "check_failed",     // the check failed (does not stop) / 確かめが落ちた（止めない）
  "not_applicable",   // another event / 行事が違う
  "undeclared",
  "decision_undeclared",
  "hook_crashed",
] as const;
export const record = recorder(HOOK, DECISIONS, RULES);   // exported for the contract test (undeclared names) / 契約試験が宣言に無い名前を払い出すため

//   The first line says one of three states (2026-12-16, the owner's choice). **Here only** / 1 行目が言う 3 つの状態（2026-12-16、オーナーの決め）。**ここ 1 か所**
//     going:   in progress, waiting included (your own run, CI, a person's answer) / 進行中（自分の走行・CI・人の返事を待つのも含む）
//     stopped: something had stopped; the reason and where it restarted from follow / 止まっていた。理由と、何から再開したかが続く
//     none:    no work in progress, all done included; no table is needed / 作業なし（全部終わった場合も含む）。表は要らない
//   Mixed: one stopped job of its own makes it "stopped"; otherwise one running job makes it "going" / 混ざったら、自分の仕事が 1 つでも止まっていれば止まっていた、そうでなく 1 つでも進行中なら進行中
export const HEAD = ["進めています。いまは", "In progress. Now waiting for"];
export const STOPPED = ["止まっていました。", "It had stopped."];
export const NONE = ["いま実施している作業はありません", "No work is in progress"];
const LEFT = ["残り", "remaining"];     // the header of the remaining column (English in any case) / 表の残りの見出し（英語は大小を問わない）
const MINUTES = ["分", "min"];          // the unit of the remaining column / 残りの欄の単位
const STATE = ["状態", "state", "status"];   // the header of the state column / 表の状態の見出し
//   A state cell that says the job had stopped or is stopped: 止まっていた, 止まっている, 止まったまま, or an English cell that starts with stopped or
//   stalled. Until 2026-12-27 any 止ま counted, and 3 of the 8 stops were such words as 止まりません or 止まるようにする. The present tense counts
//   because a replay of two weeks of replies found jobs of its own written that way /
//   状態の欄が、止まっていた・止まっている・止まったままと言う形。英語は stopped か stalled で始まる欄。2026-12-27 までは「止ま」をどれも数え、止めた
//   8 回のうち 3 回は「止まりません」「止まるようにする」などの字だった。「止まっている」も数えるのは、2 週間分の返事の再生で、自分の仕事をそう書いた行が在ったから
const HALTED = /止まって(?:い)?(?:た(?!ら)|る(?!か)|ま(?:す|した)|て(?=[、,]|いま|再開))|止まったまま|^\**(?:(?:it|had|has|is|was|still)[ \t]+)*(?:stopped|stalled)\b/iu;
//   ...unless it says the job did not stop (止まらずに, 止まっていない, not stopped, never stalled). A cell with both a negative and a stop
//   reads as not stopped / ただし止まっていないと言う形は除く。1 つの欄に打ち消しと止まったの両方があれば、止まっていないと読む
const NOT_HALTED = /止まら|止まって(?:い)?な|\b(?:not|never)[ \t]+(?:stopped|stalled)|n't[ \t]+(?:stop|stall)|unstopped/iu;
//   The state or the remaining cell says it waits for a person, which counts as in progress (5 of the 8). The word for waiting is needed: a person
//   or an answer named alone (オーナーの Mac が眠っていた) is not a wait (review) /
//   状態か残りの欄が、人を待つと言う形。待ちは進行中に数える（8 回のうち 5 回）。待つと言う語まで求める: 人や返事を挙げただけ
//   （オーナーの Mac が眠っていた）は待ちと読まない（査読）
const WAITS = /(?:返事|回答|答え|許し|許可|了承|承認|判断|決め(?:直し)?|指示|確認|オーナー|あなた|(?<!たく)さん)(?:(?:を|の)?待[ちっつ]|しだい|次第)|伺い中|\b(?:waiting[ \t]+(?:for|on)|awaiting|pending)[ \t]+(?:you|your|the owner|the owner's|the person|the person's|approval|permission)\b/iu;
//   Only in the remaining cell, where it says when the job goes on: after an answer, or when a person does the step /
//   残りの欄だけ。いつ進むかを言う所なので: 返事の後、または人がその手を打つ
const AFTER = /(?:返事|回答|答え|許し|許可|了承|承認|判断|決め|指示|ご確認)(?:の|を)?(?:後|から|てから|いただ|が(?:来|出|あ)(?:たら|れば|てから|った後))|(?:オーナー|あなた|(?<!たく)さん)(?:が[^。、]*(?:打つ|押す|決める|選ぶ|答える|返す|許す|確かめる|実行する|てから|たら|ば)|の[^。、]{0,8}(?:後|手が))|\b(?:after|until|once|from|on|pending)[ \t]+(?:(?:your|the owner's|the person's)[ \t]+(?:answer|reply|approval|permission|decision)|approval|permission|you[ \t]+(?:answer|reply|approve|decide))\b/iu;
//   But the job is its own to go on with when the row says the answer was missed or misread, that it fell while waiting, that it has restarted, or
//   that the wait comes after its own work (review) /
//   ただし、返事を見落とした・思い違いした・待つ間に落ちた・もう再開した・待ちは自分の仕事の後に来ると書いた行は、自分の仕事の止まり（査読）
const OWN = /気[づ付が](?:か|つか)|忘れ|見落と|勘違い|思い込|誤解|待たず|間に[^、。]*(?:落ち|止ま|切れ|眠)|再開(?:した|しまし|済)|(?:いま|今)再開|いただいたので|いただきまし|承認済|\b(?:missed|forgot|forgotten|unnoticed|restarted|resumed)\b/iu;
//   In the remaining cell, minutes, then a joining word, then a wait: the minutes are its own work. The order matters: 返事の後、約 30 分。その後 CI waits first /
//   残りの欄で、分・つなぎの語・待ちの順に並ぶ形。分は自分の仕事。並び順で読む: 「返事の後、約 30 分。その後 CI」は待ちが先
const FIRST = /[0-9][ \t]*(?:分|min)[^待]*?(?:その後|そのあと|後で|→|終わったら|済んだら|終わり次第|\bthen\b|\bafter that\b)[^|]*(?:待ち|決め|\bwaiting\b)/iu;
//   In any cell: heard from another conversation, so it is that conversation's job / どの欄でも: ほかの会話から聞いた話。その会話の仕事
const HEARSAY = /伝聞|\bhearsay\b/iu;
//   The end of the first sentence / 最初の一文の終わり
const SENTENCE_END = /[。.．!！?？]/u;
//   Python's str.splitlines() boundaries / Python の str.splitlines() の区切り
const LINES = /\r\n|[\n\r\x0b\x0c\x1c\x1d\x1e\x85\u2028\u2029]/u;
const STRIP = new RegExp(`^[${PY_WS}]+|[${PY_WS}]+$`, "gu");

/** The lines of msg, each stripped the way Python's str.strip() does / msg の行。どれも Python の str.strip() と同じに空白を外す */
function lines(msg: string): string[] {
  return msg.split(LINES).map((l) => l.replace(STRIP, ""));
}

const has = (s: string, words: string[]): boolean => words.some((w) => s.toLowerCase().includes(w));

/** The state the first non-empty line says: "going", "stopped", "none", or "" when it starts with none of the three /
 *  最初の空でない行が言う状態。"going"・"stopped"・"none"。3 つのどれでも始まらなければ "" */
export function stateOf(msg: string): "going" | "stopped" | "none" | "" {
  //   Bold marks and the spaces around them are taken off first (**進めています。…** reads as 進めています。…) /
  //   太字の印と前後の空白を先に外す（**進めています。…** は 進めています。… と読む）
  const first = (lines(msg).find((l) => l) ?? "").replace(/\*\*/gu, "").replace(STRIP, "");
  if (STOPPED.some((h) => first.startsWith(h))) return "stopped";
  if (HEAD.some((h) => first.startsWith(h))) return "going";
  //   No work: the first sentence is the phrase alone. "…ありませんが、CI を待っています" goes on, so it is not no work /
  //   作業なし: 最初の一文がその語だけ。「…ありませんが、CI を待っています」は続きがあるので作業なしと読まない
  const sentence = first.split(SENTENCE_END)[0].replace(STRIP, "");
  if (NONE.includes(sentence)) return "none";
  return "";
}

/** The table's rows, split into cells / 表の行を欄に分けたもの */
function cells(ls: string[]): string[][] {
  return ls.filter((l) => l.startsWith("|")).map((l) => l.replace(/^\|+|\|+$/gu, "").split("|").map((c) => c.replace(STRIP, "")));
}

/** The tables of the reply: runs of lines starting with `|`, split by an empty line or any other line /
 *  返事の表。`|` で始まる行の続きを 1 つの表とし、空行かほかの行で区切る */
function tables(ls: string[]): string[][] {
  const out: string[][] = [];
  let cur: string[] = [];
  for (const l of [...ls, ""]) {
    if (l.startsWith("|")) { cur.push(l); continue; }
    if (cur.length) out.push(cur);
    cur = [];
  }
  return out;
}

/** Whether a row of a progress table says, in that table's own state column, that a job had stopped. Each table finds its own header
 *  (2026-12-16, review): a later table with other headers, such as past incidents, is not read with the first table's column.
 *  Only a progress table counts: one whose header row also has the remaining column (残り, Remaining), so a past-incidents table
 *  with a 状態 column is not read (2026-12-16, the lead's choice).
 *  Only a job of its own that had stopped counts (2026-12-27): not a row that waits for a person's answer, nor one marked as hearsay /
 *  進捗の表の状態の欄に、止まっていた仕事があるか。見出しは表ごとに探し直す（2026-12-16、査読）: 過去の事件の表のように見出しの違う後ろの表を、
 *  最初の表の列で読まない。読むのは進捗の表だけ: 見出しの行に残りの欄（残り・Remaining）もある表。「状態」の欄を持つ過去の事件の表は読まない
 *  （2026-12-16、決め）。数えるのは、自分の仕事が止まっていた行だけ（2026-12-27）: 人の返事を待つ行と、伝聞と書いた行は数えない */
function haltedRow(ls: string[]): boolean {
  return tables(ls).some((t) => {
    const rows = cells(t);
    const head = rows.findIndex((r) => r.some((c) => has(c, STATE)) && r.some((c) => has(c, LEFT)));
    if (head < 0) return false;
    const col = rows[head].findIndex((c) => has(c, STATE)), left = rows[head].findIndex((c) => has(c, LEFT));
    return rows.slice(head + 1).some((r) => HALTED.test(r[col] ?? "") && !NOT_HALTED.test(r[col])
      && !r.some((c) => HEARSAY.test(c))
      && (OWN.test(`${r[col]} ${r[left]}`) || FIRST.test(r[left] ?? "") || !(WAITS.test(`${r[col]} ${r[left]}`) || AFTER.test(r[left] ?? ""))));
  });
}

/** What is missing ("head", "stopped", "table"). Empty means the reply is in shape /
 *  欠けているもの（"head"・"stopped"・"table"）の並び。空なら形どおり
 *    head:    the first line starts with none of the three states / 1 行目が 3 つの状態のどれでも始まらない
 *    stopped: the table has a stopped job of its own, but the first line does not say it had stopped / 表に、止まっていた自分の仕事があるのに、1 行目が止まっていたと言わない
 *    table:   going or stopped, but no table with the remaining column in minutes / 進行中か止まっていたのに、残り分数の欄の表が無い */
export function lacks(msg: string): string[] {
  const ls = lines(msg);
  const rows = ls.filter((l) => l.startsWith("|"));
  const said = stateOf(msg);
  const out: string[] = [];
  if (!said)
    out.push("head");
  else if (said !== "stopped" && haltedRow(ls))
    out.push("stopped");
  if (said !== "none" && !(rows.some((r) => has(r, LEFT)) && rows.some((r) => has(r, MINUTES))))
    out.push("table");
  return out;
}

//   **No work, yet work left for itself** (2026-12-20). A reply whose first line said "いま実施している作業はありません" also said
//   "残っている仕事 3 つ。順に進めます" and ended the turn; the session then sat idle for an hour after a merge. The two halves contradict
//   each other: if the rest is its own work, start it now; if not, say what it waits for. This is read on **every** Stop, asked or not
//   (the reply that stalled was a merge report, not an answer to "how is it going").
//   Not stopped: a reply ending in a question (a question to the owner), one that says a run goes on in the background, one that says the
//   rest waits on the owner's decision or answer, or that names a time to resume. Lists that hide the rest (a reply that says nothing left)
//   are out of reach here.
//   **作業なしなのに、自分の残りの仕事を書く**（2026-12-20）。1 行目が「いま実施している作業はありません」の返事が、同じ返事に「残っている仕事 3 つ。
//   順に進めます」と書いてターンを終え、合流の後に 1 時間止まった。2 つは食い違う: 残りが自分の仕事なら、いま始める。始めないなら、待つ理由を書く。
//   聞かれたターンかどうかに依らず、**どの** Stop でも読む（止まった返事は合流の報告で、進み具合への答えではなかった）。
//   止めない: 問いで終わる返事（オーナーへの問い）・背景で走行が続くと書いた返事・残りがオーナーの決めや返事を待つと書いた返事・再開の時刻を書いた返事。
//   残りを書かずに黙って終える返事には届かない
//   Review of 2026-12-20 (F1–F4): a negation right after the words ("残っている仕事はありません", "No remaining work") is not work left; the
//   reason to wait is looked for only in the paragraph where the words are (a "決め" in the story of the merge does not count); the words the
//   block message itself suggests (走っている, CI, a time) count as a reason; a question in either of the last two paragraphs counts.
//   2026-12-20 の査読（F1〜F4）: 語の直後の打ち消し（「残っている仕事はありません」「No remaining work」）は残りと読まない。待つ理由は、語が
//   当たった段落の中だけで探す（合流の経緯に出た「決め」では通さない）。止める文が勧める語（走っている・CI・時刻）は待つ理由と読む。
//   最後の 2 段落のどちらかが問いで終われば問いと読む。
//   One branch per line, so a target can take out each branch / 枝は 1 行に 1 つ。的が枝ごとに外せるように
export const OWN_WORK = new RegExp([
  "残っている(?:仕事|作業)",
  "残りの(?:仕事|作業)",
  "次にやる",
  "順に進めます",
  "これから[^。\\n]{0,40}?(?:します|進めます)",
  "\\bremaining (?:work|tasks)",
  "\\bwork (?:left|remaining)",
  "\\bnext,? I(?: will|'ll)",
  "\\bI(?: will|'ll) (?:now|next) (?:start|do|continue|proceed|work)",
  "\\bone by one",
].join("|"), "giu");
//   A negation after the words, anywhere up to the end of the sentence ("はありません。", "は、いまのところありません", "はありませんが、",
//   "は 0 件です", ": none.", "left: 0.") (review G2: the distance does not matter within the sentence) /
//   語の後、文の終わりまでのどこかの打ち消し（「はありません。」「は、いまのところありません」「はありませんが、」「は 0 件です」「: none.」「left: 0.」）
//   （査読 G2: 同じ文の中なら距離を問わない）
export const NEG_AFTER = new RegExp("^[^。.\\n]*?(?:" + [
  "ありません",
  "無い|なし|無し",
  "0\\s*件",
  "none|nothing",
  "[:：]\\s*0\\b",
].join("|") + ")", "iu");
//   "no" or "nothing" before the words in the same sentence ("No remaining work", "There is no work left", "Nothing remaining; work left") /
//   同じ文の中で語より前の no・nothing
export const NEG_BEFORE = /\b(?:no|nothing)\b[^。.\n]*$/iu;
export const WAIT_REASON = new RegExp([
  "(?:オーナー|さん)(?:が|の)(?:確認|決め|判断|返事|答え)",
  "(?:セッション|係)(?:が|の)(?:確認|決め|判断|返事|答え)",
  "返事を待|返事待ち|答えを待",
  "待って(?:い)?ます|待ちます",
  "背景の?走行|背景で|バックグラウンド",
  "走行中|走って(?:い)?(?:る|ます)",
  "\\bCI\\b",
  "\\d{1,2}\\s*時(?:\\s*\\d{1,2}\\s*分)?(?:に|から|まで|ごろ)",
  "\\d{1,2}[:：]\\d{2}",
  "明日|明朝",
  "owner'?s (?:decision|choice|answer|reply)",
  "waiting (?:for|on) (?:the owner|a reply|an answer|your)",
  "(?:once|when|after) you reply",
  "in the background|background (?:run|job|task)",
  "\\bat \\d{1,2}\\s*[ap]\\.?m\\b",
  "\\btomorrow\\b",
].join("|"), "iu");

//   A numbered or bulleted line ("1. ", "2) ", "- ", "* ", "・"). "-", "*" and "•" need a space after them, so a bold line (**…**) is not an item /
//   番号・箇条の行。「-」「*」「•」は後ろに空白が要る（太字の行 **…** を箇条と読まない）
export const LIST_ITEM = /^(?:\d+[.)．）、]|[-*•]\s|・)/u;

/** The sentences of s: split after 。！？!? and after a "." followed by a space or the end ("0.5" stays one sentence) /
 *  s の文。「。！？!?」の後と、空白か終わりが続く「.」の後で切る（「0.5」は切らない） */
function sentences(s: string): string[] {
  return s.split(/(?<=[。！？!?]|\.(?=\s|$))\s*/u).filter((x) => x.replace(STRIP, ""));
}

/** The blocks of msg that idleClash reads, then the whole paragraphs. A paragraph is a run of non-empty lines. Inside it, the lines that
 *  are not numbered or bulleted together make one block; each sentence of a numbered or bulleted line makes a block of its own, with those
 *  other lines after it. So a word in an item is read with its own sentence and the paragraph without the items, as PRM-465/466 say, and
 *  "CI", "12:30" or "明日" in another item is not a reason to wait for it (review G1, 2026-12-20). The whole paragraphs come last, in order,
 *  so that endsAsking reads the last two paragraphs; for idleClash they add nothing, because each of them holds a block above with the same
 *  word and fewer reasons to wait /
 *  idleClash が読む塊を並べ、最後に段落そのものを並べる。段落は空でない行の続き。その中で、番号・箇条でない行はまとめて 1 つの塊。番号・箇条の行は
 *  文ごとに、その文の後に番号・箇条でない行を足して 1 つの塊にする。これで、項目の中の語は「その語のある文」と「番号・箇条の行を除いた段落」で
 *  読む（PRM-465・466 の文のとおり）。別の項目の「CI」「12:30」「明日」は待つ理由と読まない（査読 G1、2026-12-20）。段落そのものを最後に順に
 *  並べるのは、endsAsking が最後の 2 段落を読むため。idleClash には何も足さない（どの段落にも、同じ語で待つ理由の少ない塊が上にある） */
function paragraphs(msg: string): string[] {
  const out: string[] = [];
  const whole: string[] = [];
  let cur: string[] = [];
  const flush = (): void => {
    if (!cur.length) return;
    const rest = cur.filter((l) => !LIST_ITEM.test(l)).join("\n");
    for (const l of cur) {
      const mark = l.match(LIST_ITEM)?.[0];
      if (mark === undefined) continue;
      for (const s of sentences(l.slice(mark.length))) out.push(mark + s + "\n" + rest);
    }
    if (rest) out.push(rest);
    whole.push(cur.join("\n"));
    cur = [];
  };
  for (const l of [...lines(msg), ""]) {
    if (l) { cur.push(l); continue; }
    flush();
  }
  return [...out, ...whole];
}

/** Whether either of the last two paragraphs ends with a question mark (bold, closing brackets and spaces taken off) /
 *  最後の 2 段落のどちらかが問いの印で終わるか（太字・閉じ括弧・空白を外して読む） */
function endsAsking(msg: string): boolean {
  return paragraphs(msg).slice(-2).some((p) => /[?？]$/u.test(p.replace(/[*」』）)\]]+$/gu, "").replace(STRIP, "")));
}

/** Whether the paragraph names work left for itself that is not negated / 段落が、打ち消されていない自分の残りの仕事を言うか */
function ownWork(p: string): boolean {
  return [...p.matchAll(OWN_WORK)].some((m) => {
    const at = m.index ?? 0;
    return !NEG_AFTER.test(p.slice(at + m[0].length)) && !NEG_BEFORE.test(p.slice(0, at));
  });
}

/** The first line says no work, a paragraph lists work it will do itself with no reason to wait in that paragraph, and the reply does not
 *  end in a question / 1 行目は作業なし・ある段落が自分の残りの仕事を書き、その段落に待つ理由が無い・返事は問いで終わらない */
export function idleClash(msg: string): boolean {
  return stateOf(msg) === "none" && paragraphs(msg).some((p) => ownWork(p) && !WAIT_REASON.test(p)) && !endsAsking(msg);
}

/** Stop a reply that says no work but lists its own work. true when it stopped. A reply that is not a string reads as empty here, so the
 *  rows this gate wrote before (no_turn, not_asked) do not change / 作業なしなのに自分の残りの仕事を書いた返事を止める。止めたら true。
 *  文字列でない返事はここでは空と読む（これまでの記録 no_turn・not_asked を変えないため） */
function idleWithWork(d: Payload, extra: Record<string, unknown> = {}): boolean {
  const m = d.last_assistant_message;
  if (!idleClash(typeof m === "string" ? m : "")) return false;
  record(d, "deny", "idle_with_work", extra);
  emit({ block: text("progress-guard.idle_with_work") });
  return true;
}

/** Remove the turn mark, so an old mark does not stop the next Stop (a Stop with no new words has no mark and passes) /
 *  ターンの印を消す。判定の後に古い印で次の Stop を止めないため（新しい発言の無い Stop は印が無いので通す） */
const FOLDER = "progress-note";   // the folder progress-note writes in / progress-note が書く置き場

function forget(d: Payload): void {
  try { state().remove(FOLDER, turnKey(d)); } catch { /* no mark to remove / 消す印が無い */ }
  try { state().remove(JUDGE_FOLDER, turnKey(d)); } catch { /* no mark to remove / 消す印が無い */ }
}

//   **The slot for a product's own judge** (2026-12-16). The word list of progress-note misses questions with no word in it ("今どうなって
//   いますか") and catches words that are not a question ("進捗の門の仕組みを教えて"). A product that judges better (a classifier, a small
//   model) writes its answer for the turn in `<state>/progress-judge/<the same key>.json`, and this gate uses it instead of the word mark:
//     {"asked": true|false, "by": "<who decided>", "prompt": "<fingerprint>"}                                      decided
//     {"pending": true, "until": <epoch ms>, "fallback": true|false, "by": "...", "prompt": "<fingerprint>"}       still deciding
//   `prompt` is promptKey() of the payload's prompt (lib/gate.mts). **A judge mark counts only with the word mark of the same prompt**:
//   a late answer written after this gate decided and removed the marks is left for the next turn, and there it carries another
//   prompt's fingerprint, so it is not used (2026-12-16, review). With no word mark the turn is idle, as before, whatever the judge says.
//   A pending mark is read again every 100 ms until it is decided or until `until` (at most JUDGE_WAIT_MS from now: the entry stops a gate
//   at 10 seconds), and then `fallback` decides. With no judge mark, or one that cannot be read, the word mark decides as before.
//   maynae itself writes no judge mark; the field `judge_by` in the decision log says which one decided.
//   **製品の判定を差し込む口**（2026-12-16）。progress-note の語の一覧は、語の無い問い（「今どうなっていますか」）を逃し、問いでない語
//   （「進捗の門の仕組みを教えて」）に当たる。よく見分ける製品（分類器・小さいモデル）は、そのターンの答えを `<状態の置き場>/progress-judge/<同じ鍵>.json`
//   に書く。この門は語の印の代わりにそれを使う（決まった形と、まだ決めている形は上のとおり）。まだ決めている印は、決まるか `until`
//   （今から JUDGE_WAIT_MS まで。入口は門を 10 秒で止める）まで 100 ms ごとに読み直し、決まらなければ `fallback` で決める。
//   判定の印が無い・読めないときは、これまでどおり語の印で決める。maynae 自身は判定の印を書かない。判定の記録の `judge_by` が、どちらで決めたかを言う。
//   **判定の印は、同じ発言の語の印と組のときだけ使う**（`prompt` に lib/gate.mts の promptKey() の指紋）。門が決めて印を消した後に遅れて書かれた
//   答えは次のターンに残るが、別の発言の指紋なので使わない（2026-12-16、査読）。語の印が無いターンは、判定が何を言っても、これまでどおり何もしない
export const JUDGE_FOLDER = "progress-judge";
export const JUDGE_WAIT_MS = 8_000;

/** Sleep in this thread (Stop gates are not async) / この thread で眠る（Stop の門は async でない） */
function sleep(ms: number): void { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

/** The judge mark of the turn for the prompt with fingerprint `prompt`, waited for while pending: [asked, by], or null when there is none
 *  (a mark for another prompt is none) / 指紋 `prompt` の発言の判定の印。まだなら待つ。無ければ null（別の発言の印も無いと読む） */
export function judged(d: Payload, prompt: string, now: () => number = Date.now): [boolean, string] | null {
  const read = (): Record<string, unknown> | null => {
    try {
      const v: unknown = JSON.parse(state().read(JUDGE_FOLDER, turnKey(d)) ?? "");
      if (!v || typeof v !== "object" || Array.isArray(v)) return null;
      const j = v as Record<string, unknown>;
      return prompt && j.prompt === prompt ? j : null;
    } catch { return null; }
  };
  let j = read();
  if (!j) return null;
  const by = typeof j.by === "string" && j.by ? j.by : "judge";
  if (j.pending === true) {
    const until = Math.min(typeof j.until === "number" ? j.until : 0, now() + JUDGE_WAIT_MS);
    while (j && j.pending === true && now() < until) { sleep(100); j = read(); }
    if (!j) return null;
    if (j.pending === true) return [j.fallback === true, `${by}_fallback`];
  }
  if (typeof j.asked !== "boolean") return null;
  return [j.asked, typeof j.by === "string" && j.by ? j.by : by];
}

/** Python's len(): a string counts code points; a number or a boolean throws, as len(5) did / Python の len()。数・真偽は落ちる */
function pyLen(v: unknown): number {
  if (typeof v === "string") return [...v].length;
  if (Array.isArray(v)) return v.length;
  if (v && typeof v === "object") return Object.keys(v).length;
  throw new TypeError(`object of type ${typeof v} has no len()`);
}

/** The reply as Python read it (`last_assistant_message or ""`): a value that is not a string throws (the caller writes check_failed) /
 *  Python と同じ読み方の返事。文字列でない値は落ちる（呼ぶ側が check_failed を残す） */
function reply(d: Payload): string {
  const m = falsy(d.last_assistant_message) ? "" : d.last_assistant_message;
  if (typeof m !== "string") throw new TypeError(`last_assistant_message is ${Array.isArray(m) ? "array" : typeof m}, not a string`);
  return m;
}

function main(d: Payload): void {
  if (d.hook_event_name !== "Stop") {
    record(d, "skip", "not_applicable");
    return;
  }
  //   **The rewrite after a stop is not judged (so it does not stop forever). Passing without judging is recorded** (as hearsay-guard)
  //   **止めた後の書き直しは判定しない（止め続けないため）。判定せずに通したことは記録に残す**（hearsay-guard と同じ）
  const stopActive = !falsy(d.stop_hook_active);
  if (stopActive) {
    record(d, "skip", "second_stop", { msg_len: pyLen(falsy(d.last_assistant_message) ? "" : d.last_assistant_message) });
    return;
  }
  let word: unknown;
  let by: Record<string, unknown> = {};
  let miss: string[];
  let reason: string;
  try {
    let turn: unknown = null;
    try {
      turn = JSON.parse(state().read(FOLDER, turnKey(d)) ?? "");
    } catch { /* no mark, or it cannot be read / 印が無い・読めない */ }
    const mark = turn && typeof turn === "object" && !Array.isArray(turn) ? turn as Record<string, unknown> : null;
    if (!mark) {
      if (idleWithWork(d)) return;
      record(d, "idle", "no_turn");
      return;
    }
    const judge = judged(d, typeof mark.prompt === "string" ? mark.prompt : "");
    forget(d);
    const t = mark;
    word = t.word ?? null;
    //   Who decided, and what the word mark said, side by side in every row (to keep measuring the judge against the words). `judge_by`, not
    //   `by`: `by` is another field in the send list (a gate's file name) / どちらで決めたかと、語の印の答えを毎回並べて残す（判定を語と比べ続けるため）。
    //   欄の名は `by` でなく `judge_by`（送る名簿の `by` は門の file 名の別の欄）
    const asked = judge ? judge[0] : !falsy(t.asked);
    by = { judge_by: judge ? judge[1] : "word", word_asked: !falsy(t.asked) };
    if (!asked) {
      if (idleWithWork(d, by)) return;
      record(d, "skip", "not_asked", by);
      return;
    }
    const msg = reply(d);
    miss = lacks(msg);
    if (!miss.length) {
      if (idleWithWork(d, { word, ...by })) return;
      record(d, "pass", stateOf(msg) === "none" ? "no_work" : "form_ok", { word, ...by });
      return;
    }
    reason = text("progress-guard.rewrite", {
      word: falsy(word) ? "" : word,
      missing: miss.map((m) => text(`progress-guard.miss_${m}`)).join("・"),
    });
  } catch (e) {
    const why = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    record(d, "crash", "check_failed", { why: why.slice(0, 200) });
    return;
  }
  record(d, "deny", "off_form", { word, missing: miss, ...by });
  emit({ block: reason });
}

//   Exported on its own line for test_gate_progress.ts, which calls it in its own process. The contract test finds `function main(` at the
//   start of a line to break the gate on purpose, so the declaration stays as it is
//   test_gate_progress.ts が同じ process の中で呼ぶので、別の行で export する。契約試験は門をわざと落とすために行頭の `function main(` を探すので、宣言はそのまま
export { main };

if (isEntry(import.meta.url)) await run(HOOK, main);
