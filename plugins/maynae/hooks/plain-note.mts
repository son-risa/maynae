// plain-note — **prompt for and check the plain-writing tactics at three points, and record what is found. It never stops.** (2026-10-20, the user's decision)
// plain-note —— **わかりやすい文書の手筋を、3 つの所で促し・確かめて記録する。止めない。**（2026-10-20、利用者の決め）
//
//   Why. Texts for people are mostly written in the chat and copied out to a handwritten letter, a phone message or Word (the user, 10-20).
//   Starting only from writing a file (Write, Edit) misses the commonest way. So there are three starting points, and the judging is
//   one part (the TS core packages/core/src/plain-check.ts, the tactics table packages/core/data/plain-rules.json).
//   **Record only, first.** Measure the false hits and the misses for a day or two before it becomes a gate that stops
//   (the scope-note gate was right about 3 times in the 173 times it stopped).
//   なぜ。人に渡す文はたいてい会話の中で書かれ、手書きの手紙・スマホのメッセージ・Word へ写される（利用者の指摘、10-20）。
//   file を書く所（Write・Edit）だけを起点にすると、いちばん多い道が抜ける。だから起点を 3 つにし、判定は 1 つの部品
//   （TS の芯 packages/core/src/plain-check.ts、手筋の表 packages/core/data/plain-rules.json）にまとめた。
//   **まず記録だけ。** 1〜2 日、誤った当たりと見逃しを測ってから止める門に上げる（範囲の断りの門は止めた 173 回のうち本物が約 3 回だった）。
//
//   UserPromptSubmit
//       When the user's own message asks about a text for people (wording, a letter, a mail, a reply, a notice…), additionalContext asks to
//       ① confirm the reader and the use (if unknown, ask once with choices) ② put the text to hand over in a ```文面:<use> fence.
//       Words inside notices put in by the harness or other chats (system-reminder and so on) do not count (the core takes them out).
//       利用者自身の発言が人に渡す文の相談なら（文面・手紙・メール・返信・案内・言い回し…）、additionalContext で
//       ① 読み手と使い道を確かめる（分からなければ選択肢で 1 回だけ聞く）② 渡す文面を ```文面:<使い道> の囲みに入れる、を促す。
//       ハーネスやほかの会話が入れた知らせ（system-reminder など）の中の語は数えない（芯が外す）。
//   Stop
//       Checks the last reply (last_assistant_message): a text fence by the tactics of its use, the rest of the chat by the common tactics only,
//       and writes the hits to <state>/plain-note/findings.jsonl. **It never stops.**
//       最後の返事（last_assistant_message）を、文面の囲みはその使い道の手筋で、残りの会話の文は共通の手筋だけで確かめ、
//       当たりを <状態の置き場>/plain-note/findings.jsonl に書く。**決して止めない。**
//   PostToolUse (Write, Edit)
//       For a file of a document for people (.md, .txt, under handoff or docs), checks what was written (Write: content, Edit: new_string) and records it.
//       人に渡す文書の file（.md・.txt、handoff・docs の下）なら、書いた中身（Write は content、Edit は new_string）を確かめて記録する。
//
//   Where there is no core (an installed plugin without packages/core), it does nothing and writes no_core. When the core fails, it prints nothing.
//   芯が無い置き場（入れた plugin で packages/core が無い）では何もせず、判定の記録に no_core と書く。芯が落ちても何も出さない。
//
//   Moved from plain-note.py to TS on 2026-10-26 (the first gate of the move, the user's choice). The judging did not change;
//   the core is now loaded in the same process instead of being started as a child node.
//   2026-10-26 に plain-note.py から TS に移した（門の移し替えの 1 本目、利用者の決め）。判定は変えていない。
//   芯は子の node として起こさず、同じ過程で読み込む。
//
// 発見者: 利用者 —— 2026-10-20「起点を Write と Edit だけにするとオペレーションがバグると思います…手書きの手紙やメッセージを…スマホから使って」
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { appendJsonl, brand, isEntry, recorder, run, stamp, stateDir, text, type Payload } from "./lib/gate.mts";

const HOOK = "plain-note";
const HERE = dirname(fileURLToPath(import.meta.url));
const CORE_REL = join("packages", "core", "src", "plain-check.ts");

export const DECISIONS = [
  "crash",   // the mechanism could not do its work / 機構が仕事をできなかった
  "deny",    // stopped (this mechanism does not use it; the six words are shared by every hook) / 止めた（この機構は使わない。6 語は全フック共通）
  "idle",    // the premise does not hold / 前提が立たない
  "note",    // counted only (not judged) / 数えただけ（判定していない）
  "pass",    // judged and passed / 判定して通した
  "skip",    // out of scope (not judged) / 管轄外（判定しなかった）
] as const;
export const RULES = [
  "prompt_noted",     // read as asking for a text; asked for the reader, the use and the fence / 文面の相談と読み、読み手・使い道と文面の囲みを促した
  "prompt_plain",     // not asking for a text / 文面の相談ではなかった
  "reply_found",      // the reply had hits, recorded / 返事に当たりがあり、記録した
  "reply_clean",      // the reply had no hits / 返事に当たりが無かった
  "reply_empty",      // no reply, or an empty one / 返事が無い・空
  "file_found",       // the document file had hits, recorded / 文書の file に当たりがあり、記録した
  "file_clean",       // the document file had no hits / 文書の file に当たりが無かった
  "not_doc",          // not a file of a document for people / 人に渡す文書の file ではない
  "no_core",          // no core (packages/core) here / 芯（packages/core）が無い置き場
  "check_failed",     // the core could not answer (prints nothing) / 芯が答えられなかった（何も出さない）
  "not_applicable",   // another event / 行事が違う
  "undeclared",
  "decision_undeclared",
  "hook_crashed",
] as const;
export const record = recorder(HOOK, DECISIONS, RULES);   // exported for the contract test (undeclared names) / 契約試験が宣言に無い名前を払い出すため

type Finding = { rule?: unknown; medium?: unknown };
/** The parts of the core this gate calls (the core may live outside this plugin, so it is not imported for its types) /
 *  この門が呼ぶ芯の部品（芯はこの plugin の外に在りうるので、型のために import しない） */
type PlainCheck = {
  loadTable(): unknown;
  asksForText(prompt: string, table: unknown): boolean;
  checkReply(reply: string, table: unknown): { findings?: Finding[]; drafts?: number };
  isDocFile(path: string): boolean;
  checkText(body: string, kind: string, medium: string, table: unknown): Finding[];
};

/** The core's path: MAYNAE_PLAIN_CORE, a path relative to the plugin folder (the folder that holds hooks/) or an absolute one; by
 *  default ../../packages/core/src/plain-check.ts, three folders up from here (the plugin run as a repo tree). A product that takes this
 *  gate in from another folder names its own core here. None: null /
 *  芯の道: MAYNAE_PLAIN_CORE（plugin の置き場、つまり hooks/ の上からの道か、絶対の道）。既定は ../../packages/core/src/plain-check.ts で、
 *  ここから 3 つ上（plugin を repo の木のまま走らせるとき）。この門を別の置き場に取り込む製品は、自分の芯をここで指す。無ければ null */
export function corePath(env: NodeJS.ProcessEnv = process.env): string | null {
  const p = resolve(dirname(HERE), env.MAYNAE_PLAIN_CORE || join("..", "..", CORE_REL));
  return existsSync(p) ? p : null;
}

/** What the decision log keeps of the hits: **the rule ids and the uses only** (no text) / 判定の記録に残す当たりの要約。**規則 id と使い道だけ**（文は残さない） */
function summary(fs: Finding[]): { rules: string[]; media: string[] } {
  return { rules: [...new Set(fs.map((f) => String(f.rule)))].sort(), media: [...new Set(fs.map((f) => String(f.medium)))].sort() };
}

/** Keep the hits as one line in findings.jsonl (to count later; never stops) / 当たりを置き場の findings.jsonl に 1 行で残す（後で数えるため。止めない） */
function keep(d: Payload, kind: string, findings: unknown[], extra: Record<string, unknown> = {}): void {
  appendJsonl(join(stateDir(), "plain-note", "findings.jsonl"),
    { at: stamp(), session: d.session_id ?? null, kind, n: findings.length, findings: findings.slice(0, 50), ...extra });
}

async function main(d: Payload): Promise<void> {
  const event = String(d.hook_event_name ?? "");
  const tool = String(d.tool_name ?? "");
  if (event !== "UserPromptSubmit" && event !== "Stop" && !(event === "PostToolUse" && (tool === "Write" || tool === "Edit"))) {
    record(d, "skip", "not_applicable", { tool });
    return;
  }
  const core = corePath();
  if (core === null) { record(d, "idle", "no_core"); return; }

  //   **From here on it never stops.** The only output is the note on UserPromptSubmit. When the core fails, it prints nothing
  //   **ここから先は決して止めない。** 出すのは UserPromptSubmit の注記だけ。芯が落ちても何も出さない
  try {
    const pc = await import(pathToFileURL(core).href) as PlainCheck;
    const t = pc.loadTable();
    if (event === "UserPromptSubmit") {
      if (!pc.asksForText(String(d.prompt ?? ""), t)) { record(d, "skip", "prompt_plain"); return; }
      const out = { hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: text("plain-note.ask", { brand: brand() }) } };
      //   **The decision log keeps none of the message's text** (rule ids, uses, starting point and time only. Review, 2026-10-20)
      //   **発言の文は判定の記録に残さない**（規則 id・使い道・起点・時刻だけ。査読、2026-10-20）
      record(d, "note", "prompt_noted");
      process.stdout.write(JSON.stringify(out) + "\n");
      return;
    }
    if (event === "Stop") {
      const reply = String(d.last_assistant_message ?? "");
      if (!reply.trim()) { record(d, "idle", "reply_empty"); return; }
      const v = pc.checkReply(reply, t);
      const fs = v.findings ?? [];
      if (!fs.length) { record(d, "pass", "reply_clean"); return; }
      keep(d, "reply", fs, { drafts: v.drafts ?? 0 });
      record(d, "note", "reply_found", summary(fs));
      return;
    }
    const inp = (d.tool_input ?? {}) as Record<string, unknown>;
    const path = String(inp.file_path ?? "");
    const body = String((tool === "Write" ? inp.content : inp.new_string) ?? "");
    const doc = pc.isDocFile(path);
    if (!doc) { record(d, "skip", "not_doc", { tool }); return; }
    const fs = pc.checkText(body, "file", "unknown", t);
    if (!fs.length) { record(d, "pass", "file_clean", { tool }); return; }
    keep(d, "file", fs, { path });
    record(d, "note", "file_found", { ...summary(fs), tool });
  } catch (e) {
    const why = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    record(d, "crash", "check_failed", { why: why.slice(0, 200) });
  }
}

export { main };
if (isEntry(import.meta.url)) await run(HOOK, main);
