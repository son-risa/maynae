// The types of dist/amate: calling the maynae gates as functions from a harness that runs them in its own process
// (docs/design/harness-neutral.md, step 2). Written by hand: the build only strips types, so it cannot write these.
// adapters/amate/types-check.mts holds them to the source types (each way assignable).
// dist/amate の型: 自分の process で門を走らせるハーネスから、maynae の門を関数として呼ぶ（設計の文書の段 2）。手で書く（組み立ては型を剥がすだけで、
// これを書けない）。adapters/amate/types-check.mts が正本の型と両向きに代入できることを確かめる。

/** The gate's input, in the core's shape (today Claude Code's hook payload: hook_event_name, tool_name, tool_input, session_id, …) /
 *  門の入力。芯の形（今は Claude Code の hook の入力） */
export type Payload = Record<string, unknown>;

/** What a gate said, in no harness's form / 門が言ったこと（どのハーネスの形でもない） */
export type Verdict = {
  /** Stop the tool, with the reason / 道具を止める（理由） */
  deny?: string;
  /** Send the agent back at the end of a turn, with the reason / ターンの終わりで差し戻す（理由） */
  block?: string;
  /** Add a note for the agent at this event / このイベントで体に添える文 */
  note?: { event: string; text: string };
  /** Tell the person / 人に知らせる */
  tell?: string;
  /** Run the tool with this input instead / 道具をこの入力で走らせる */
  rewrite?: { event: string; input: Record<string, unknown> };
  /** Plain text the gate printed as it is (a few gates) / 門がそのまま刷った文（一部の門） */
  plain?: string;
};

/** Where a gate keeps its marks and writes its decision log / 門の印と判定の記録の置き場 */
export type StateStore = {
  read(folder: string, key: string): string | null;
  write(folder: string, key: string, text: string): void;
  remove(folder: string, key: string): void;
  update(folder: string, key: string, fn: (old: string | null) => string | null): void;
  append(folder: string, key: string, line: string): void;
  /** true when this call made it, false when it was there / この呼び出しで作れたら true、在れば false */
  createOnce(folder: string, key: string, text: string): boolean;
  list(folder: string): string[];
  log(row: Record<string, unknown>): void;
};

/** The words the person wrote in this turn, or "" / そのターンに人が書いた言葉。無ければ "" */
export type HumanWords = (d: Payload) => string;

export type Ports = {
  /** Left out: files under the state folder / 省けば状態の folder の file */
  state?: StateStore;
  /** Left out: TIMEOUT_MS / 省けば TIMEOUT_MS */
  timeoutMs?: number;
  /** Left out: Claude Code's transcript / 省けば Claude Code の会話の記録 */
  humanWords?: HumanWords;
};

export type Result = {
  verdicts: Verdict[];
  /** The gate threw; verdicts hold the closing verdict for the event / 門が落ちた。verdicts はイベントに合った閉じ方 */
  crashed: boolean;
  /** No answer in time: no verdicts, the harness acts on its own rules only / 時間内に答えなかった。判定なしで、ハーネスは自分の決まりだけで動く */
  timedOut: boolean;
};

export type Main = (d: Payload) => void | Promise<void>;

/** How long a gate may take before the call passes with timedOut / 時間切れで通すまでの待ち */
export declare const TIMEOUT_MS: 10000;

/** Run one gate, by its name (letters, digits and "-"), on one payload. Calls run one at a time. An unknown name throws /
 *  門 1 本を名前で走らせる。呼び出しは 1 つずつ。知らない名前は例外 */
export declare function evaluate(gate: string, payload: Payload, ports?: Ports): Promise<Result>;

/** The same with the gate's main given / 門の main を渡して同じことをする */
export declare function evaluateWith(gate: string, main: Main, payload: Payload, ports?: Ports): Promise<Result>;
