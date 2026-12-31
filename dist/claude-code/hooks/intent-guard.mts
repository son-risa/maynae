// intent-guard — **to state the "intent" of someone else's code, first look at what could deny it.**
// intent-guard —— **他人のコードの「意図」を言うなら、否定する側を先に見たことを要求する。**
//
//   Why. Stepped on 3 times, twice by another session and once here, and all 3 were retracted:
//     2026-08-21  another session: "the org floor disappears because of an **upstream bug**" → upstream had designed it to be editable
//     2026-08-22  another session: "the approval key is a regex, so **there is a hole**" → `test/orchestrator.test.ts:1930` asserted that behavior
//                 ("opening the test file would have told me in a minute", that session's own words)
//     2026-08-23  here: "the mutator **writes outside the copy**" → a control run (no change) showed ✗0; our own edit was the cause
//   All 3 times the design was stated from the implementation alone, and the counter-evidence (a test, a control, another run) was there,
//   a minute away, and not searched for. That session drew the line (2026-08-23, tactic P22); we stepped on it a few hours later, so an instruction
//   alone does not stop it.
//   なぜ。3 回踏んだ（2 回は別のセッション、1 回はこちら）。3 回とも取り消した:
//     2026-08-21  別のセッション 「組織の下限が消えるのは**上流のバグ**」→ 上流は下限を編集可能として設計していた
//     2026-08-22  別のセッション 「承認の鍵が正規表現なので**穴がある**」→ `test/orchestrator.test.ts:1930` がその挙動を assert していた
//                 （「試験ファイルを開けば 1 分で分かった」そのセッション自身の言葉）
//     2026-08-23  こちら 「試験の器が**複製の外に書いている**」→ 対照（触らずに走らせる）で ✗0。自分の編集が原因だった
//   3 回とも実装だけを読んで設計を断定し、否定する側の材料（試験・対照・別の走行）は探せば 1 分の所に在った。そのセッションが線を引いた
//   （2026-08-23、手筋 P22）。その数時間後にこちらが 3 回目を踏んだので、指示だけでは止まらないと分かった。
//
//   What it asks. A final message that states a design ("意図" "設計どおり" "上流のバグ" …) needs, in the same turn, a tool call that
//   went looking at a test, a spec or a control (PostToolUse of a search tool whose input names one). Whether the claim is right is not
//   judged; only whether the denying side was searched. Ways out, both left in the decision log: say so in the same message ("確かめていない"
//   "試験は見ていない" …), or write `allow INTENT`.
//   何を要求するか。最終文に設計の断定（「意図」「設計どおり」「上流のバグ」など）を書いたなら、そのターンで試験・仕様・対照を道具で
//   見に行ったこと（探す道具の PostToolUse の入力にそれが出ること）。正しいかは判定しない。判定するのは探したかだけ。逃げ道（どちらも
//   判定の記録に残る）: 同じ文で断る（「確かめていない」「試験は見ていない」など）／ `allow INTENT` と書く。
//
//   Limits. The vocabulary does not cover "putting the cause outside" (2026-08-26, family T-8: "外部サービス側の変化により" passes); if anything
//   is added it is words, not the judging. It does not tell whose code it is: an explanation of our own code is hit too and gets out by
//   a hedge. "Searched" is read from the tool's input, not from what was read.
//   限界。「原因を外部に置く断定」は語彙に無い（2026-08-26、族 T-8。「外部サービス側の変化により」は通る）。足すなら語彙で、判定の作りは
//   変えなくてよい。書き手を区別しない（自分の実装の説明でも当たり、断り書きで抜ける）。「探した」は道具の入力で見る。読んだ中身は見ない。
//
//   Moved from intent-guard.py to TS on 2026-10-31 (the eleventh gate of the move). The judging did not change. Python's re on str was
//   matched: \s is Python's whitespace (PY_WS), \b uses Unicode letters and digits, and IGNORECASE also takes İ and the dotless ı for i
//   (Python counts the three as one; JS's simple case folding does not; every other letter of the pattern was compared over all code points). Cuts count code points. The turn key keeps the Python form (session|transcript,
//   and |agent only when there is one), so it is not lib/gate.mts's turnMark.
//   Differences left on purpose, none reachable from what Claude Code sends: a payload that is not an object (Python fell with a traceback
//   before its crash hook, rc 1; here it is an empty input), JSON with NaN or Infinity (shared by every gate on lib/gate.mts), the type
//   name in the crash text, characters that are letters or digits only in a newer Unicode than the Python's, and a tool input value that
//   is a list, an object or a float is written into the turn file as JSON, not as Python's str() (a list holding a control character can
//   read differently: Python writes "\x0c", so "\ftrl_" becomes "x0ctrl_" and names a control), and a tool input with a lone surrogate
//   (Python failed to write the turn file and left it empty, losing the traces already gathered; here it is written)
//   2026-10-31 に intent-guard.py から TS に移した（門の移し替えの 11 本目）。判定は変えていない。Python の str に対する re に合わせた:
//   \s は Python の空白（PY_WS）、\b は Unicode の字と数字、IGNORECASE は i に İ と点の無い ı も取る（Python はこの 3 字を同じとみなし、
//   JS の単純な大文字小文字の畳み込みはみなさない。型のほかの字は全符号位置で比べた）。切り出しは符号位置で数える。ターンの鍵は Python の形のまま（session|transcript、agent が
//   あるときだけ |agent）なので、lib/gate.mts の turnMark は使わない。
//   わざと残した違い（どれも Claude Code が送る入力からは届かない）: object でない入力（Python は落ちる仕掛けの前に traceback で落ちて
//   rc 1、こちらは空の入力）、NaN・Infinity を含む JSON（lib/gate.mts を使う門すべてに共通）、落ちたときの文の型の名、Python より新しい
//   Unicode でだけ字・数字になる字、道具の入力の値が list・object・小数のときは、ターンの file に Python の str() でなく
//   JSON で書く（制御文字を含む list は読みが変わりうる: Python は「\x0c」と書くので「\ftrl_」が「x0ctrl_」になり対照に当たる）、
//   対になっていない半分の文字（lone surrogate）を含む道具の入力（Python はターンの file を書く途中で落ち、溜めた痕跡ごと空にした。
//   こちらは書く）
//
// 発見者: 別セッション —— そのセッションが線を引いた（2026-08-23）。3 回目はこちらが踏んだ
import { emit, falsy, isEntry, PY_WS, pyDumps, recorder, run, safeKey, state, text, type Payload } from "./lib/gate.mts";
import { productWords, reLiteral, WordsUnreadable } from "./lib/repo-words.mts";

const HOOK = "intent-guard";

export const DECISIONS = [
  "crash",   // the mechanism could not do its work / 機構が仕事をできなかった
  "deny",    // stopped / 止めた
  "idle",    // the premise does not hold / 前提が立たない（まだ主張が無い）
  "note",    // counted only (not judged) / 数えただけ（判定していない）
  "pass",    // judged and passed / 判定して通した
  "skip",    // out of scope (not judged) / 管轄外（判定しなかった）
] as const;

//   The branches of this gate (the `rule` field) / この門の枝（`rule` 欄）
export const RULES = [
  "allow_intent",
  "hedged",
  "no_message",
  "none",
  "probed",
  "unprobed",
  "words_unreadable",      // the repo's words file cannot be read (2026-12-06) / repo の語の file が読めない
  "undeclared",            // a spelling outside the declaration / 宣言に無い綴りが来たとき
  "decision_undeclared",   // every gate declares the cross-cutting branches / 横断する枝は、どの門も宣言する
  "hook_crashed",
] as const;
export const record = recorder(HOOK, DECISIONS, RULES);   // exported for the contract test / 契約試験が払い出すため

const W = "[\\p{L}\\p{N}_]";   // Python's \w on str / Python の str の \w

//   **A design stated as fact.** Wide words misfire, so only the forms of a statement / **設計の断定。** 語を広く取ると誤発火するので、断定の形に絞る
export const INTENT = new RegExp(
  "(上流の(意図|バグ|欠陥)"
  + "|設計の意図"
  + "|意図的(に|な|です|でした)"
  + "|設計どおり"
  + "|設計上(の|は)"
  + "|わざと(そう)?(して|している|なっている)"
  + "|(意図|想定)(して|されて)(いる|います|いた))", "u");

//   **A hedged message passes.** A sentence that says "not verified" is not a claim / **断ってあれば通す。** 「確かめていない」と書いた文は主張ではない
export const HEDGE = new RegExp(
  "(確かめていない|確認していない|試験は見ていない|読んだだけ"
  + "|推測|かもしれ(ない|ません)|断定できない|未確認|見ていません)", "u");
export const ALLOW = new RegExp(`(?<!${W})allow[${PY_WS}]+INTENT(?!${W})`, "u");

//   A trace of searching the denying side: a test, a spec or a control. [iİı]: Python's IGNORECASE also takes İ and the dotless ı for i
//   否定する側を探した痕跡。試験・仕様・対照のどれか。[iİı]: Python の IGNORECASE は i に İ と点の無い ı も取る
export const PROBE = new RegExp(
  "(test|spec|__tests__|_test\\.|\\.test\\.|conftest"
  + "|対照|ctrl_|basel[iİı]ne)", "iu");
//   A product adds its own words to PROBE with `{"intent_control": [...]}` in the words file MAYNAE_WORDS_FILE names; a tree's
//   gate-words.json cannot (2026-12-06; lib/repo-words.mts) / 製品は MAYNAE_WORDS_FILE の語の file の `{"intent_control": [...]}` で
//   PROBE に自分の語を足す。木の gate-words.json では足せない（2026-12-06。lib/repo-words.mts）
export function probeFor(extra: string[]): RegExp {
  return extra.length ? new RegExp(`(${PROBE.source.slice(1, -1)}|${extra.map(reLiteral).join("|")})`, "iu") : PROBE;
}
const cwdOf = (d: Payload): string => (typeof d.cwd === "string" && d.cwd ? d.cwd : process.cwd());

const SEARCHERS = ["Bash", "Grep", "Glob", "Read", "WebSearch", "WebFetch"];
const KEYS = ["command", "pattern", "path", "file_path", "query", "glob", "url"];   // url: WebFetch (2026-12-08; it was searched but not read / 探す道具に入っていたが読んでいなかった)

/** Python's str() for the values a key can take (a list, an object or a float is written as JSON: a difference noted above) /
 *  鍵に来うる値の Python の str()（list・object・小数は JSON で書く。上の註の違い） */
const pyStr = (v: unknown): string => typeof v === "boolean" ? (v ? "True" : "False") : typeof v === "string" ? v : JSON.stringify(v) ?? "";

/** A string value for string work: a truthy value that is not a string throws, as Python's "+" and re did /
 *  文字列の操作に渡す値。真で文字列でない値は、Python の + と re と同じく落ちる */
function str(v: unknown, name: string): string {
  if (falsy(v)) return "";
  if (typeof v !== "string") throw new TypeError(`expected str, got '${Array.isArray(v) ? "list" : typeof v}' (${name})`);
  return v;
}

/** Python's len(): a number or a boolean throws / Python の len()。数・真偽は落ちる */
function pyLen(v: unknown): number {
  if (typeof v === "string") return Array.from(v).length;
  if (Array.isArray(v)) return v.length;
  if (v && typeof v === "object") return Object.keys(v).length;
  throw new TypeError(`object of type '${typeof v}' has no len()`);
}

/** **The body and its parent are kept apart**: the same session_id comes with a different agent_id (the form hearsay-guard measured on
 *  2026-08-21). A value that is not a string throws, as Python's "+" did /
 *  **体と親を分ける。** 同じ session_id でも agent_id が違う（hearsay-guard が 2026-08-21 に実測した形）。文字列でない値は落ちる（Python の + と同じ） */
export function turnKey(d: Payload): string {
  let key = str(d.session_id, "session_id") + "|" + str(d.transcript_path, "transcript_path");
  const agent = str(d.agent_id, "agent_id");
  if (agent) key += "|" + agent;
  return safeKey(key) + ".json";
}
/** The turn file under the state folder (lib/gate.mts state(): files by default) / 状態の置き場のターンの file（既定は file） */
const FOLDER = "intent";

/** Remove the turn file; a failure is passed over, as Python's `except Exception` / ターンの file を消す。失敗は見送る */
function clear(tk: string): void {
  try { state().remove(FOLDER, tk); } catch { /* as Python / Python と同じ */ }
}

function main(d: Payload): void {
  const event = d.hook_event_name;

  // ---- the gathering side: **what the turn searched** / 溜める側。**そのターンで何を探したか** ----
  if (event === "PostToolUse") {
    if (typeof d.tool_name !== "string" || !SEARCHERS.includes(d.tool_name)) return;
    const ti = falsy(d.tool_input) ? {} : d.tool_input;
    if (!ti || typeof ti !== "object" || Array.isArray(ti)) throw new TypeError("'tool_input' object has no attribute 'get'");
    const blob = KEYS.map((k) => { const v = (ti as Payload)[k]; return falsy(v) ? "" : pyStr(v); }).join(" ");
    //   An unreadable settings file is not a reason to stop a tool here; the end of the turn stops on it /
    //   設定 file が読めなくても、ここでは道具を止めない。ターンの終わりで止める
    let probe = PROBE;
    //   Control words only from the product's file: a word here lets a claim through, and a tree's file can be written by anyone there
    //   (2026-12-06 review) / 対照の語は製品の file からだけ。ここの語は主張を通す側で、木の file はそこに書ける誰でも書ける（2026-12-06 の査読）
    try { probe = probeFor(productWords("intent_control")); } catch { /* the Stop side stops / Stop の側で止める */ }
    if (!probe.test(blob)) return;
    try {
      state().update(FOLDER, turnKey(d), (old) => {
        const cur: unknown = old === null ? [] : JSON.parse(old);
        if (!Array.isArray(cur)) return old;   // Python's .append fell inside its try / Python の .append は try の中で落ちていた
        cur.push(Array.from(blob).slice(0, 200).join(""));
        return pyDumps(cur);
      });
    } catch { /* never stop for the gathering / 溜めるために止めない */ }
    return;
  }

  if ((event !== "Stop" && event !== "SubagentStop") || !falsy(d.stop_hook_active)) return;

  const msgv = falsy(d.last_assistant_message) ? "" : d.last_assistant_message;
  const tk = turnKey(d);
  //   **A words file that cannot be read stops** rather than judging with fewer words than the repo asked for /
  //   **読めない語の file は止める。** repo が頼んだより少ない語で判定しない
  //   Only the product's file: a tree's control words are not used, so a broken one is not a reason to stop (2026-12-06 review) /
  //   製品の file だけ: 木の対照の語は使わないので、壊れていても止める理由にしない（2026-12-06 の査読）
  try { productWords("intent_control"); } catch (e) {
    if (!(e instanceof WordsUnreadable)) throw e;
    record(d, "deny", "words_unreadable", { why: e.message.slice(0, 200) });
    emit({ block: text("intent-guard.words_unreadable", { why: e.message }) });
    return;
  }
  let probes: unknown = [];
  try {
    const raw = state().read(FOLDER, tk);
    if (raw !== null) {
      probes = JSON.parse(raw);
      if (falsy(probes)) probes = [];
    }
  } catch { probes = []; }

  //   **The passed steps are left too**: without them the decision log has no denominator for "0". Each branch writes record(d, …) on its own
  //   line: evals/outcome_of.py reads the TS gates by that spelling (a helper that wraps record is not seen)
  //   **通した段も残す。** そうしないと「0件」の分母が判定の記録に無くなる。枝ごとに record(d, …) を直に書く: evals/outcome_of.py は
  //   TS の門をこの綴りで読む（record を包む補助は見えない）
  if (falsy(msgv)) { record(d, "skip", "no_message", { probes: pyLen(probes) }); clear(tk); return; }
  const msg = str(msgv, "last_assistant_message");
  const hit = INTENT.exec(msg);
  if (!hit) { record(d, "skip", "none", { probes: pyLen(probes) }); clear(tk); return; }
  const word = hit[0];
  if (ALLOW.test(msg)) { record(d, "pass", "allow_intent", { probes: pyLen(probes), word }); clear(tk); return; }
  const hedge = HEDGE.exec(msg);
  if (hedge) { record(d, "pass", "hedged", { probes: pyLen(probes), word, hedge: hedge[0] }); clear(tk); return; }
  if (!falsy(probes)) { record(d, "pass", "probed", { probes: pyLen(probes), word }); clear(tk); return; }

  //   **Counted, not stopped** (2026-12-31, the owner): of 2,546 stops by this gate and hearsay-guard, words of a correction followed 352
  //   (14%). The judging does not change; MAYNAE_INTENT_STOP=1 stops as before (the tests use it) /
  //   **止めずに数える**（2026-12-31、オーナー）。この門と hearsay-guard が止めた 2,546 回のうち、後に訂正の語が出たのは 352 回（14%）。判定は変えない。
  //   MAYNAE_INTENT_STOP=1 なら前のとおり止める（試験が使う）
  clear(tk);
  if (process.env.MAYNAE_INTENT_STOP !== "1") { record(d, "note", "unprobed", { word, probes: 0, tell_only: true }); return; }
  record(d, "deny", "unprobed", { word, probes: 0 });
  emit({ block: text("intent-guard.unprobed", { word }) });
}

//   Exported on its own line for a test that calls it in its own process. The contract test finds `function main(` at the start of a line
//   to break the gate on purpose, so the declaration stays as it is
//   同じ process の中で呼ぶ試験のために、別の行で export する。契約試験は門をわざと落とすために行頭の `function main(` を探すので、宣言はそのまま
export { main };

if (isEntry(import.meta.url)) await run(HOOK, main);
