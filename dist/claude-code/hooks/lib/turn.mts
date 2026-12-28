// Reading the current turn from the transcript: the words the user wrote at its head (2026-12-02, moved here with npm-age-guard).
// 会話の記録から今のターンを読む: その頭に利用者が書いた言葉（2026-12-02、npm-age-guard と一緒に移した）。
//
//   A gate that passes on a person's word (`allow …`) must read only what the person wrote in this turn: not Claude's text, not a message
//   relayed from another session, not an automatic notice, and not a word from an earlier turn. This part is that reading, shared by the gates.
//   人の一言（`allow …`）で通す門は、そのターンに人が書いた言葉だけを読む。Claude の文・ほかのセッションの便・自動の知らせ・前のターンの語は数えない。
//   その読み方を門の間で共有する部品。
//
//   **Where the words come from is the harness's business** (docs/design/harness-neutral.md, step 1). A gate asks humanWords(payload); by
//   default that reads Claude Code's transcript with lastUserText. Another harness keeps the person's words when they arrive and puts its
//   own reader with useHumanWords, so the same gates open on the same words without a transcript file.
//   **言葉をどこから取るかはハーネスの側の仕事**（設計の文書の段 1）。門は humanWords(入力) に聞く。既定は Claude Code の会話の記録を
//   lastUserText で読む。ほかのハーネスは、発言を受けたときに人の言葉を控え、useHumanWords で自分の読み方を置く。会話の記録の file が
//   無くても、同じ門が同じ言葉で開く。
import { tailLines, type Payload } from "./gate.mts";

//   Shapes of a user-role line that a person did not write (lines of an older transcript that carry no origin)
//   利用者の役の行のうち、人が書いていない形（origin の無い古い形の記録の行）
export const NOT_USER = [/^\s*<cross-session-message/, /^\s*<task-notification/, /^\s*<system-reminder/, /^\s*<command-/, /^\s*<local-command/,
  /^\s*Caveat:/, /^\s*This session is being continued/, /^\s*\[Request interrupted/];

/** The text blocks of a list of blocks, one per line; other blocks (images) are left out / 塊の並びのうち、文の塊だけを 1 行ずつ。画像などは除く */
const blockText = (blocks: unknown[]): string => blocks
  .filter((x) => x && typeof x === "object" && (x as { type?: unknown }).type === "text" && typeof (x as { text?: unknown }).text === "string")
  .map((x) => (x as { text: string }).text).join("\n");

/** The text of the message that heads the current turn, if the user wrote it; otherwise "". Skipping non-user lines and going further back
 *  would let the previous turn's allow pass a turn started by another session, a task notification, an image or a compaction summary.
 *  Walking back, the first user-role line that heads a turn ends the search: a line with `origin` (or `turnOrigin`) is a head, and only kind "human"
 *  counts. Lines without origin: tool results and isMeta lines (hook feedback inside a turn) are passed over; any other line is taken as the head of an
 *  older transcript and judged by the NOT_USER shapes.
 *  今のターンの頭の発言の文。利用者が書いたものなら返し、そうでなければ ""。利用者でない行を飛ばしてさらに遡ると、ほかのセッション・自動の知らせ・
 *  画像・圧縮の要約で始まったターンにも、前のターンの許しが効いてしまう。後ろから見て、最初に出会ったターンの頭で止める:
 *  `origin`（か `turnOrigin`）を持つ行が頭で、kind が "human" のときだけ数える。origin の無い行は、道具の結果と isMeta（ターンの中のフックの指摘）は
 *  飛ばし、それ以外は古い形の記録の頭として NOT_USER の形で判じる。 */
export function lastUserText(lines: string[]): string {
  //   A message the user sends while a turn is running is written as an attachment (queued_command), not as a user line. Count it as the user's
  //   words of that turn only when its origin kind is "human"; a task notification comes in the same shape with another kind
  //   ターンの途中に利用者が送った発言は、利用者の行でなく添え物（queued_command）として書かれる。origin の kind が "human" のときだけ、
  //   そのターンの利用者の言葉として数える。自動の知らせも同じ形で来るが kind が違う
  const queued: string[] = [];
  const withQueued = (head: string) => [head, ...queued].filter((t) => t).join("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    let d: Record<string, unknown>;
    try { d = JSON.parse(lines[i]); } catch { continue; }
    const att = d.attachment as { type?: unknown; prompt?: unknown; origin?: { kind?: unknown } } | undefined;
    //   The prompt is either a string or a list of blocks; read the text blocks of a list (2026-12-28: an allow that came as a list was not read)
    //   prompt は文字列のことも、塊の並びのこともある。並びなら文の塊を読む（2026-12-28: 並びで届いた許しが読まれなかった）
    if (att && Array.isArray(att.prompt)) att.prompt = blockText(att.prompt);
    if (d.type === "attachment" && !d.isSidechain && att && att.type === "queued_command" && att.origin?.kind === "human"
      && typeof att.prompt === "string") { queued.push(att.prompt); continue; }
    if (d.type !== "user" || d.isSidechain || d.toolUseResult !== undefined) continue;
    const c = (d.message as { content?: unknown } | undefined)?.content;
    if (Array.isArray(c) && c.length && c.every((x) => x && typeof x === "object" && (x as { type?: string }).type === "tool_result")) continue;
    const text = typeof c === "string" ? c
      : Array.isArray(c) ? c.filter((x) => x && typeof x === "object" && (x as { type?: string }).type === "text").map((x) => String((x as { text?: unknown }).text ?? "")).join("\n") : "";
    //   A compaction summary may copy an earlier allow; never read it as the user's words, whatever its origin says.
    //   An automatic compaction in the middle of a turn writes the summary with that turn's turnOrigin. When it is "human", the turn was started
    //   by the user, so pass over the summary (unread) and go back to that turn's head; any other turnOrigin ends the search
    //   (an allow at the head of the turn was lost once when a summary was written after it)
    //   圧縮の要約は前の許しを書き写しうる。origin が何であれ利用者の言葉と読まない。
    //   ターンの途中の自動の圧縮は、要約をそのターンの turnOrigin で書く。"human" なら利用者が始めたターンなので、要約は読まずに飛ばし、
    //   そのターンの頭まで遡る。ほかの turnOrigin なら探すのをやめる（ターンの頭の許しが、後ろに要約が書かれて消えたことがある）
    if (d.isCompactSummary) {
      const userTurn = d.turnOrigin === "human" && !d.origin;
      if (userTurn) continue;
      return withQueued("");
    }
    const origin = d.origin as { kind?: unknown } | undefined;
    if ((origin && typeof origin === "object") || d.turnOrigin !== undefined) {
      const kind = origin && typeof origin === "object" ? origin.kind : d.turnOrigin;
      return withQueued(kind === "human" && !d.isMeta ? text : "");
    }
    if (d.isMeta) continue;
    return withQueued(NOT_USER.some((re) => re.test(text)) ? "" : text);
  }
  return withQueued("");
}

/** How the person's words of the current turn are read: from the hook's input, the text the person wrote in this turn, or "" /
 *  そのターンの人の言葉の読み方。門の入力から、人がそのターンに書いた文を返す。無ければ "" */
export type HumanWords = (d: Payload) => string;

/** The default: Claude Code's transcript, read with lastUserText / 既定: Claude Code の会話の記録を lastUserText で読む */
export const fromTranscript: HumanWords = (d) => lastUserText(tailLines(d.transcript_path));

let reader: HumanWords = fromTranscript;

/** The person's words of the current turn, as the harness gives them. **The only way a gate reads them** /
 *  そのターンの人の言葉を、ハーネスが渡す形で。**門が人の言葉を読むのはここだけ** */
export function humanWords(d: Payload): string { return reader(d); }

/** Put the harness's reader; returns the one it replaced (a caller that puts one for a while puts the old one back) /
 *  ハーネスの読み方を置く。置き換えた前の読み方を返す（しばらく置くだけの呼び手は、前のものを戻す） */
export function useHumanWords(r: HumanWords): HumanWords { const old = reader; reader = r; return old; }
