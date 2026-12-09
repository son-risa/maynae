// evaluate — **call a gate as a function** (docs/design/harness-neutral.md, step 2). For a harness that runs the gates inside its own
// process (AMATE's tool wrapper) instead of starting one process per hook as Claude Code does.
// evaluate —— **門を関数として呼ぶ**（設計の文書の段 2）。Claude Code のように hook ごとに process を起こさず、自分の process の中で門を走らせる
// ハーネス（AMATE の道具の包み）のため。
//
//   evaluate("hearsay-guard", payload, { state, timeoutMs }) → { verdicts, crashed, timedOut }
//   - payload is in the core's shape (today Claude Code's hook payload: hook_event_name, tool_name, tool_input, …). The adapter translates.
//   - state: where the gate keeps its marks and writes its decision log (StateStore). Left out: the default files, as today.
//   - humanWords: the words the person wrote in this turn (lib/turn.mts). A harness without a transcript file keeps them when they arrive
//     and gives them here, so a gate that opens on a person's word (`allow …`) reads them. Left out: Claude Code's transcript, as today.
//   - verdicts: what the gate said (Verdict, in no harness's form). Empty: the gate passed without a word.
//   - crashed: the gate threw. The verdicts then hold the closing verdict the core chose for the event (stop before a tool, send back at
//     the end of a turn, nothing for other events), as run() does for Claude Code.
//   payload は芯の形（今は Claude Code の hook の入力）。訳すのは口。state は門の印と判定の記録の置き場。humanWords はそのターンに人が書いた
//   言葉（記録の file の無いハーネスは、発言を受けたときに控えてここで渡す。人の一言で通す門がそれを読む）。verdicts は門が言ったこと。
//   crashed は門が落ちたこと。そのときの verdicts は、芯がイベントごとに決めた閉じ方（run() と同じ）。
//
//   **Calls run one at a time.** The sink and the store are set for the whole process while a gate runs, so two gates at once would mix
//   their verdicts. Calls that arrive together wait in a queue /
//   **呼び出しは 1 つずつ走る。**門が走る間、受け口と置き場は process 全体に置かれるので、同時に 2 本走ると判定が混ざる。同時に来た呼び出しは列で待つ
import { runOn, stamp, state, useOutput, useState, type Payload, type StateStore, type Verdict } from "./gate.mts";
import { useHumanWords, type HumanWords } from "./turn.mts";

//   **No answer in time: pass** (decided 2026-12-09: when maynae does not answer, the harness acts on its own
//   rules only, e.g. AMATE's approval gate). A gate that throws still closes (crashed). The wait counts from the call, the queue included,
//   so a gate that never returns makes every later call time out too, and each of them passes. Only a gate that waits can be cut: a gate
//   that loops without waiting holds the whole process, as it would in any harness /
//   **時間内に答えなければ通す**（2026-12-09 の決め。maynae が答えないとき、ハーネスは自分の決まりだけで動く。AMATE なら承認の門）。
//   門が投げたときは今までどおり閉じる（crashed）。待ちは呼んだ時から数え、列で待つ間も含む。戻らない門があると後の呼び出しも時間切れになり、どれも通る。
//   切れるのは待っている門だけ。待たずに回り続ける門は process ごと止める（どのハーネスでも同じ）
export const TIMEOUT_MS = 10_000;
export type Ports = { state?: StateStore; timeoutMs?: number; humanWords?: HumanWords };
export type Result = { verdicts: Verdict[]; crashed: boolean; timedOut: boolean };
export type Main = (d: Payload) => void | Promise<void>;

//   Gate names are file names: letters, digits and "-" only, so a name cannot reach outside hooks/ /
//   門の名前は file の名前。英小文字・数字・「-」だけ（名前で hooks/ の外を指せないように）
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
//   The gates sit next to this folder with this file's extension: .mts in the source and dist/claude-code, .js in dist/amate /
//   門はこの folder の隣に、この file と同じ拡張子で在る（正本と dist/claude-code は .mts、dist/amate は .js）
const EXT = import.meta.url.endsWith(".js") ? ".js" : ".mts";
const mains = new Map<string, Main>();

async function load(gate: string): Promise<Main> {
  const hit = mains.get(gate);
  if (hit) return hit;
  if (!NAME.test(gate)) throw new TypeError(`not a gate name: ${JSON.stringify(gate)}`);
  const m = (await import(new URL(`../${gate}${EXT}`, import.meta.url).href)) as { main?: unknown };
  if (typeof m.main !== "function") throw new TypeError(`${gate} has no main`);
  mains.set(gate, m.main as Main);
  return m.main as Main;
}

let queue: Promise<unknown> = Promise.resolve();

/** Run one gate, found by its name under hooks/, on one payload and return its verdicts /
 *  hooks/ の下の門 1 本を名前で見つけ、入力 1 つで走らせ、判定を返す */
export function evaluate(gate: string, payload: Payload, ports: Ports = {}): Promise<Result> {
  return queued(gate, () => load(gate), payload, ports);
}

/** The same with the gate's main given: for a build that bundles the gates (dist/amate), where a gate cannot be found by its file name /
 *  門の main を渡して同じことをする。門を束ねた組み立て（dist/amate）では、file の名前で門を見つけられないため */
export function evaluateWith(gate: string, main: Main, payload: Payload, ports: Ports = {}): Promise<Result> {
  return queued(gate, async () => main, payload, ports);
}

function queued(gate: string, find: () => Promise<Main>, payload: Payload, ports: Ports): Promise<Result> {
  const logTo = ports.state ?? state();   // chosen now: when the time runs out, another call's store may be in place / 今選ぶ。時間切れのときは別の呼び出しの置き場が置かれていうる
  const job = queue.then(async () => once(gate, await find(), payload, ports));
  queue = job.catch(() => undefined);
  const ms = ports.timeoutMs ?? TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late: Promise<Result> = new Promise((resolve) => {
    timer = setTimeout(() => {
      try {
        logTo.log({ at: stamp(), event: payload.hook_event_name ?? null, session: payload.session_id ?? null, hook: gate,
          decision: "timeout", rule: "evaluate_timeout", ms, observe: false });
      } catch { /* never stop for the decision log / 判定の記録のために止めない */ }
      resolve({ verdicts: [], crashed: false, timedOut: true });
    }, ms);
  });
  return Promise.race([job, late]).finally(() => clearTimeout(timer));
}

//   An unknown gate throws to the caller before it runs: it is the adapter's mistake, not a verdict / 知らない門は走る前に呼び手への例外（口の誤りで、判定ではない）
async function once(gate: string, main: Main, payload: Payload, ports: Ports): Promise<Result> {
  const verdicts: Verdict[] = [];
  let crashed = false;
  const oldSink = useOutput((v) => { verdicts.push(v); });
  const oldStore = ports.state ? useState(ports.state) : null;
  const store = state();
  //   A crash is seen through the store's log: runOn() writes the crash row there before it closes /
  //   落ちたことは置き場の記録で見る。runOn() は閉じる前に落ちた行をそこへ書く
  //   Each method is passed on by name: a store made from a class keeps its methods on the prototype, which `{...store}` would drop /
  //   関数は名前ごとに渡す。class で作った置き場は関数を prototype に持ち、`{...store}` では落ちる
  const watching: StateStore = {
    read: (f, k) => store.read(f, k),
    write: (f, k, t) => store.write(f, k, t),
    remove: (f, k) => store.remove(f, k),
    update: (f, k, fn) => store.update(f, k, fn),
    append: (f, k, l) => store.append(f, k, l),
    createOnce: (f, k, t) => store.createOnce(f, k, t),
    list: (f) => store.list(f),
    log(row) { if (row.decision === "crash" && row.hook === gate) crashed = true; store.log(row); },
  };
  useState(watching);
  const oldWords = ports.humanWords ? useHumanWords(ports.humanWords) : null;
  try {
    await runOn(gate, main, payload);
  } finally {
    if (oldWords) useHumanWords(oldWords);
    useState(oldStore ?? store);
    useOutput(oldSink);
  }
  return { verdicts, crashed, timedOut: false };
}
