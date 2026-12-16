// span-watch — **the watcher woken by the clock: a span left open past its limit wakes its conversation once.** Not a hook: a clock
// (launchd, cron) runs it every few minutes; this file holds the script and its tests hold the guards. Nothing here is registered.
// span-watch —— **時計で起きる見張り: 期限を過ぎて開いたままの区間は、その会話を 1 回だけ起こす。** フックではない。時計（launchd・cron）が
// 数分ごとに走らせる。この file は台本で、守りは試験が持つ。登録は作らない。
//
//   Why. (2026-12-16, the owner's decision) No hook runs while nobody acts, so a conversation that stopped with work left stays stopped
//   until the person's next word (up to 564 minutes in the checked spans). The span book (lib/span-book.mts) holds the opened spans; this
//   watcher reads every book and, for a span past its limit, wakes the conversation with `claude --resume <session> -p <short text>`:
//   one turn, in the conversation's own folder.
//   なぜ。（2026-12-16、オーナーの決め）誰も動かない間はフックが走らないので、仕事を残して止まった会話は人の次の一言まで止まったまま
//   （確かめた区間では最長 564 分）。帳面（lib/span-book.mts）が開いた区間を持つ。この見張りは帳面を全部読み、期限を過ぎた区間の会話を
//   `claude --resume <会話> -p <短い文>` で起こす。1 ターンだけ、会話の自分の folder で。
//
//   The four guards (the owner's) / 守り 4 つ（オーナーの決め）
//     1. Not while the conversation moves: its transcript's last line is newer than 2 minutes, the file changed within 2 minutes, or a
//        claude process has the conversation's folder as its working folder. Nothing is marked, so the next round looks again.
//        会話が動いている間は起こさない: 記録の最後の行が 2 分より新しい・file が 2 分以内に変わった・その folder を作業の folder に持つ
//        claude の過程がある。印は置かないので、次の回にまた見る。
//     2. Once per limit: the "overdue" mark is written before waking, and a span with one is not looked at again.
//        1 つの期限に 1 回だけ: 起こす前に "overdue" の印を書き、印のある区間はもう見ない。
//     3. The waking is kept: the "overdue" mark in the book (woke true or false) and one row in the decision log.
//        起こしたことを残す: 帳面の "overdue" の印（woke は真か偽）と、判定の記録の 1 行。
//     4. Not while the weekly limit notice shows (in the transcript's last 20 lines): the span is marked woke=false and only counted.
//        週の上限の知らせが出ている間（記録の最後の 20 行）は起こさない。区間に woke=false の印を置き、数えるだけ。
//
//   The probes (busy, limited, wake) can be replaced, so a test plays every guard without a real claude. The clock is the book's clock
//   (useClock, or --now <time> on the command line).
//   見張りの道具（busy・limited・wake）は差し替えられるので、試験は本物の claude 無しで守りを全部流せる。時計は帳面の時計（useClock、
//   または命令の --now <時刻>）。
//
//   An example for launchd (not installed by maynae) / launchd の例（maynae は入れない）:
//     ProgramArguments: node <plugin>/hooks/span-watch.mts ; StartInterval: 300
import { spawn, spawnSync } from "node:child_process";
import { statSync } from "node:fs";
import { isEntry, recorder, state, tailLines, text, type Payload } from "./lib/gate.mts";
import { FOLDER, gistKey, now, openSpan, put, useClock } from "./lib/span-book.mts";
import { readSpanTranscript } from "./lib/span-transcript.mts";

const HOOK = "span-watch";

export const DECISIONS = [
  "crash",   // the mechanism could not do its work / 機構が仕事をできなかった
  "note",    // counted only (not judged) / 数えただけ
] as const;
export const RULES = [
  "span_woke",       // a span past its limit woke its conversation / 期限を過ぎた区間の会話を起こした
  "span_limited",    // past its limit while the weekly limit notice shows: counted, not woken / 週の上限の知らせの間で、数えただけ
  "span_held",       // past its limit, the transcript still, a claude process on the conversation: marked, not woken / 期限を過ぎ、記録は止まり、会話に claude の過程がある: 印だけで起こさない
  "check_failed",    // reading a book failed (the others go on) / 帳面を読むのに落ちた（ほかは続ける）
  "undeclared",
  "decision_undeclared",
] as const;
export const record = recorder(HOOK, DECISIONS, RULES);

/** The limit of each span template, in minutes / 雛形ごとの期限（分） */
export const LIMITS: Readonly<Record<string, number>> = { S3: 30 };
/** How new a transcript must be to count as moving / 動いているとみなす記録の新しさ */
export const MOVING_MS = 2 * 60_000;
const LIMIT_NOTICE = /\bhit your\b.{0,60}\blimit\b/iu;

export type Probe = {
  /** Whether the conversation moves (a file that changed, a claude process in its folder) / 会話が動いているか */
  busy(transcript: string | null, cwd: string | null, session: string | null): boolean;
  /** Whether a claude process sits on the conversation while its transcript is still (the terminal left open) / 記録は止まっているのに、会話に claude の過程がいるか（端末を開いたまま） */
  held(transcript: string | null, cwd: string | null, session: string | null): boolean;
  /** Whether the weekly limit notice shows / 週の上限の知らせが出ているか */
  limited(lines: string[]): boolean;
  /** Wake the conversation for one turn / 会話を 1 ターン起こす */
  wake(session: string, cwd: string | null, prompt: string): void;
};

const NPM_CLI = /[\\/]@anthropic-ai[\\/]claude-code[\\/]cli\.m?js(?:\s|$)/u;

/**
 * Read `ps -axo pid=,command=`: the claude processes, and whether one names the session on its command line.
 * lsof shows a claude process under its version (2.1.346), not "claude", so the name is read from the command line /
 * `ps -axo pid=,command=` を読む: claude の過程と、命令の行に会話の id があるか。
 * lsof は claude の過程を版の番号（2.1.346）で出すので、名前は命令の行の頭から読む
 */
export function claudeProcesses(ps: string, session: string | null): { pids: number[]; named: boolean } {
  const pids: number[] = [];
  let named = false;
  for (const line of ps.split("\n")) {
    const m = /^\s*(\d+)\s+(\S+)(.*)$/u.exec(line);
    if (!m) continue;
    const head = m[2]!.split("/").pop();
    const args = m[3] ?? "";
    //   The browser bridge runs no conversation / ブラウザーの橋は会話を走らせない
    //   npm's install runs as node with the package's cli.js / npm で入れた物は node が包みの cli.js を走らせる
    if (head === "node" && NPM_CLI.test(args)) { pids.push(Number(m[1])); named ||= session !== null && args.split(/\s+/u).includes(session); continue; }
    if (head !== "claude" || /--chrome-native-host\b/u.test(args)) continue;
    pids.push(Number(m[1]));
    if (session && args.split(/\s+/u).includes(session)) named = true;
  }
  return { pids, named };
}

export const realProbe: Probe = {
  busy(transcript, cwd, session) {
    if (fresh(transcript)) return true;
    return processOn(cwd, session) !== false;
  },
  held: (transcript, cwd, session) => !fresh(transcript) && processOn(cwd, session) === true,
  limited: (lines) => lines.slice(-20).some((l) => LIMIT_NOTICE.test(l)),
  wake(session, cwd, prompt) {
    const c = spawn("claude", ["--resume", session, "-p", prompt], { cwd: cwd ?? undefined, detached: true, stdio: "ignore" });
    c.on("error", () => { /* kept in the row already / 行には残してある */ });
    c.unref();
  },
};

/** Whether the transcript file changed within MOVING_MS / 記録の file が MOVING_MS の内に変わったか */
function fresh(transcript: string | null): boolean {
  if (!transcript) return false;
  try { return Date.now() - statSync(transcript).mtimeMs < MOVING_MS; } catch { return false; /* no file: not moving / file が無ければ動いていない */ }
}

/** Whether a claude process sits on the conversation (its id on the command line, or its folder); null when ps or lsof failed /
 *  会話に claude の過程がいるか（命令の行の id か folder）。ps・lsof が落ちたら null */
function processOn(cwd: string | null, session: string | null): boolean | null {
  {
    //   Any failure of ps or lsof counts as moving (do not wake on doubt) / ps・lsof の失敗は動いているとみなす（疑わしいときは起こさない）
    const ps = spawnSync("ps", ["-axo", "pid=,command="], { encoding: "utf8", timeout: 10_000 });
    if (ps.status !== 0) return null;
    const { pids, named } = claudeProcesses(ps.stdout, session);
    if (named) return true;
    if (!cwd || pids.length === 0) return false;
    //   lsof exits 1 when nothing matches / lsof は当たりが無いと 1 で終わる
    const r = spawnSync("lsof", ["-a", "-p", pids.join(","), "-d", "cwd", "-Fn"], { encoding: "utf8", timeout: 10_000 });
    if (r.status === 1 && !r.stdout) return false;
    if (r.status !== 0 && !r.stdout) return null;
    return r.stdout.split("\n").some((l) => l === "n" + cwd);
  }
}

export type Round = { woke: string[]; limited: string[]; busy: string[]; held: string[] };

/** One round over every book / 帳面を全部見る 1 回 */
export function watch(probe: Probe = realProbe): Round {
  const out: Round = { woke: [], limited: [], busy: [], held: [] };
  const books = state().list(FOLDER).filter((k) => k.endsWith(".jsonl")).map((k) => k.slice(0, -".jsonl".length));
  for (const book of books) {
    for (const [family, minutes] of Object.entries(LIMITS)) {
      const d: Payload = { hook_event_name: "Watch", session_id: book };
      try {
        const s = openSpan(book, family);
        if (!s || s.after.some((m) => m.kind === "overdue")) continue;
        const late = now() - s.open.ms;
        if (late <= minutes * 60_000) continue;
        const session = typeof s.open.session === "string" && s.open.session ? s.open.session : book;
        const transcript = typeof s.open.transcript === "string" ? s.open.transcript : null;
        const cwd = typeof s.open.cwd === "string" ? s.open.cwd : null;
        const lines = tailLines(transcript ?? "");
        const last = readSpanTranscript(lines).lastMs;
        const info = { family, overdue_min: Math.round(late / 6000) / 10, limit_min: minutes, opened: s.open.at };
        //   Guard 1, held: the transcript is still but the terminal is open. Not woken (a second process on one conversation may break
        //   its transcript; the owner's policy 2026-12-16): the mark only, and the gate tells it at the conversation's next event /
        //   守り 1 の止まり: 記録は止まっているが端末は開いている。起こさない（1 つの会話に過程を 2 つ立てると記録が壊れるおそれ。2026-12-16 の方針）。
        //   印だけ置き、門が会話の次の行事で知らせる
        if (!(last !== null && now() - last < MOVING_MS) && probe.held(transcript, cwd, session)) {
          put(book, family, "overdue", { woke: false, held: true, ...info });
          record(d, "note", "span_held", info);
          out.held.push(book);
          continue;
        }
        //   Guard 1: moving / 守り 1: 動いている
        if ((last !== null && now() - last < MOVING_MS) || probe.busy(transcript, cwd, session)) { out.busy.push(book); continue; }
        //   Guard 4: the weekly limit; guards 2 and 3: the mark first, then the row / 守り 4: 週の上限。守り 2・3: 先に印、次に行
        if (probe.limited(lines)) {
          put(book, family, "overdue", { woke: false, ...info });
          record(d, "note", "span_limited", info);
          out.limited.push(book);
          continue;
        }
        //   The text's key goes with the mark, so the gate does not read the waking text as the person's word /
        //   文の鍵を印に置く。門が起こした文を人の一言と読まないように
        const prompt = text("span-watch.wake", { minutes });
        put(book, family, "overdue", { woke: true, ...info, wake_key: gistKey(prompt) });
        record(d, "note", "span_woke", info);
        probe.wake(session, cwd, prompt);
        out.woke.push(book);
      } catch (e) {
        record(d, "crash", "check_failed", { why: (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, 200) });
      }
    }
  }
  return out;
}

if (isEntry(import.meta.url)) {
  const i = process.argv.indexOf("--now");
  const at = i > 0 ? Date.parse(process.argv[i + 1] ?? "") : NaN;
  if (!Number.isNaN(at)) useClock(() => at);
  watch(realProbe);
}
