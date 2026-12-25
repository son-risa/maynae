// Share one machine's room for heavy runs (local CI, mutation runs) among every session and repo on it (plain node, no dependencies).
// 1 台の機械の重い走行（手元 CI・変異の走行）の枠を、その機械のどのセッション・どの repo とも分け合う（素の node だけ。依存なし）。
//
//     node packages/slot/slot.ts run [--name N] [--weight W] -- CMD ARGS...
//     node packages/slot/slot.ts status
//
// ## How it works / 仕組み
//
// Every run puts one ticket file in the slot folder and keeps it until its command ends. Tickets are served in the order they
// were made (oldest first). A ticket may start when the weights of the tickets ahead of it plus its own fit in `max`, and the
// machine still has `min_free_gb` of memory to give. Every waiting run computes the same order from the same folder, so no lock
// is needed. A ticket whose process is gone is not counted and is removed by whoever sees it first, so a run that was killed
// does not hold its room for ever. A process that started after the ticket was made is not its owner: the owner died (killed, or the
// machine restarted) and the system gave its number to something else, so that ticket is removed too.
// 走行ごとに札を 1 枚、枠の置き場に置き、命令が終わるまで持つ。札は作った順（古い順）に通す。前の札の重さの合計に自分の重さを足して
// `max` に収まり、機械の空きの記憶が `min_free_gb` 以上あれば始めてよい。待っている走行はみな同じ置き場から同じ順を数えるので、錠は要らない。
// 過程が消えた札は数えず、最初に見た者が片づける（殺された走行が枠を握り続けない）。
// 札を作った後に始まった過程は、持ち主ではない。持ち主は（強制終了や機械の再起動で）もう無く、番号が別の過程に渡っている。その札も片づける。
//
// ## Settings / 決まり
//
// The folder is $MAYNAE_SLOT_DIR, else $XDG_STATE_HOME/maynae/slots, else ~/.local/state/maynae/slots: one per machine user, so
// every session and every repo on the machine reads the same one. The limits are in slots.json next to the folder
// ({"max": 2, "min_free_gb": 4}). **With no slots.json the limit is one run at a time**: nothing changes until someone has
// measured the machine and written the numbers down.
// 置き場は $MAYNAE_SLOT_DIR、無ければ $XDG_STATE_HOME/maynae/slots、無ければ ~/.local/state/maynae/slots。機械の利用者ごとに 1 つなので、
// その機械のどのセッション・どの repo も同じ所を読む。上限は置き場の隣の slots.json（{"max": 2, "min_free_gb": 4}）。
// **slots.json が無ければ、同時に 1 本だけ**: 機械を測って数を書くまで、何も変わらない。
//
// The exit code is the command's own (a signal becomes 128 + its number). 終わりの rc は命令のもの（signal なら 128 ＋番号）。

import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, hostname, platform } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { constants as osConstants } from "node:os";

export type Ticket = { file: string; pid: number; host: string; name: string; weight: number; made: number; cwd: string };
export type Limits = { max: number; min_free_gb: number };

/** The slot folder / 枠の置き場 */
export function slotDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.MAYNAE_SLOT_DIR) return env.MAYNAE_SLOT_DIR;
  const st = env.XDG_STATE_HOME || join(env.HOME || homedir(), ".local", "state");
  return join(st, "maynae", "slots");
}

/** The limits from slots.json next to the folder; one run at a time when it is missing or unreadable /
 *  置き場の隣の slots.json の上限。無い・読めないときは同時に 1 本 */
export function limits(dir: string): Limits {
  const d: Limits = { max: 1, min_free_gb: 0 };
  try {
    const j = JSON.parse(readFileSync(join(dirname(dir), "slots.json"), "utf-8")) as Partial<Limits>;
    if (typeof j.max === "number" && Number.isFinite(j.max) && j.max >= 1) d.max = j.max;
    if (typeof j.min_free_gb === "number" && Number.isFinite(j.min_free_gb) && j.min_free_gb >= 0) d.min_free_gb = j.min_free_gb;
  } catch { /* the default / 既定 */ }
  return d;
}

/** Is the process alive (EPERM: alive, owned by someone else) / 過程が生きているか（EPERM は他人の生きた過程） */
export function alive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; }
}

/** Seconds since the process started (`ps -o etime=`, [[dd-]hh:]mm:ss on macOS and Linux), or null when it cannot be read /
 *  過程が始まってからの秒。読めなければ null */
export function ageSec(pid: number): number | null {
  const out = spawnSync("ps", ["-o", "etime=", "-p", String(pid)], { encoding: "utf-8", timeout: 5000 }).stdout || "";
  const m = /^\s*(?:(?:(\d+)-)?(\d+):)?(\d+):(\d+)\s*$/u.exec(out);
  return m ? Number(m[1] || 0) * 86400 + Number(m[2] || 0) * 3600 + Number(m[3]) * 60 + Number(m[4]) : null;
}

/** How much younger than its ticket a process may look and still be its owner, in seconds. On Linux `ps` counts from boot, so a clock set
 *  forward makes a live run look younger. A number reused within this time is missed /
 *  過程が札より何秒若く見えても、まだ持ち主と読むか。Linux の ps は起動からの秒で数えるので、時計が進むと生きた走行が若く見える。
 *  この秒の内に使い回された番号は見逃す */
const SLACK_S = 120;

/** Is the ticket still held by the run that made it? Not when its process is gone, nor when the process with that number is younger
 *  than the ticket: the number was reused. An age that cannot be read counts as held /
 *  札を作った走行が、まだ持っているか。過程が消えた札と、その番号の過程が札より若い札（番号の使い回し）は持っていない。
 *  始まりが読めなければ、持っていると数える */
export function heldBy(t: Ticket, ageOf: (pid: number) => number | null = ageSec): boolean {
  if (!alive(t.pid)) return false;
  const now = Date.now();   // before ps: a slow answer must not make a live run look young / ps の前に読む。遅い答えで生きた走行を若く見ない
  const age = ageOf(t.pid);
  return age === null || !(age + SLACK_S < (now - t.made) / 1000);
}

/** Read every ticket, oldest first; tickets of this host that nobody holds any more are removed and not returned /
 *  札を古い順に読む。この機械の札で、もう持ち主の居ない物は消して、返さない */
export function tickets(dir: string): Ticket[] {
  let names: string[] = [];
  try { names = readdirSync(dir).filter((n) => n.endsWith(".json")); } catch { return []; }
  const out: Ticket[] = [];
  for (const n of names) {
    const file = join(dir, n);
    let t: Ticket;
    try { t = { ...JSON.parse(readFileSync(file, "utf-8")), file } as Ticket; } catch { continue; }   // half-written: skip this round / 書きかけ: この回は飛ばす
    if (t.host === hostname() && !heldBy(t)) { try { rmSync(file, { force: true }); } catch { /* gone already / もう無い */ } continue; }
    out.push(t);
  }
  return out.sort((a, b) => a.made - b.made || basename(a.file).localeCompare(basename(b.file)));
}

/** Memory the machine can still give, in GB, or null when it cannot be read / 機械がまだ出せる記憶（GB）。読めなければ null */
export function freeGb(): number | null {
  try {
    if (platform() === "darwin") {
      const out = spawnSync("vm_stat", [], { encoding: "utf-8", timeout: 10_000 }).stdout || "";
      const size = Number((/page size of (\d+) bytes/u.exec(out) || [])[1] || 0);
      const pages = ["Pages free", "Pages inactive", "Pages speculative", "Pages purgeable"]
        .map((k) => Number((new RegExp(`${k}:\\s+(\\d+)`, "u").exec(out) || [])[1] || 0)).reduce((a, b) => a + b, 0);
      return size ? (pages * size) / 2 ** 30 : null;
    }
    const m = /MemAvailable:\s+(\d+) kB/u.exec(readFileSync("/proc/meminfo", "utf-8"));
    return m ? Number(m[1]) / 2 ** 20 : null;
  } catch { return null; }
}

/** May `mine` start now: the weights ahead plus its own fit in max, and there is memory to give (an unreadable memory does not stop) /
 *  いま始めてよいか: 前の重さと自分の重さが max に収まり、記憶に空きがある（読めない記憶では止めない） */
export function mayStart(all: Ticket[], mine: Ticket, lim: Limits, free: number | null): boolean {
  let used = 0;
  for (const t of all) { if (t.file === mine.file) break; used += t.weight; }
  //   A ticket heavier than max alone still runs, alone: else it would wait for ever / max より重い札も、ひとりなら走る（でないと永久に待つ）
  if (used > 0 && used + mine.weight > lim.max) return false;
  if (used === 0) return true;
  return free === null || free >= lim.min_free_gb;
}

function arg(a: string[], k: string, d: string): string { const i = a.indexOf(k); return i >= 0 && i + 1 < a.length ? a[i + 1] : d; }

/** The env name a run under a ticket passes to its children, so a tool started inside does not take a second ticket /
 *  札を持つ走行が子に渡す env の名前。中で起きた道具が 2 枚目の札を取らない */
export const HELD = "MAYNAE_SLOT_HELD";

/** Take a ticket and wait until it may start; returns the function that gives it back (also given back at exit).
 *  When an ancestor already holds a live ticket of this host (env MAYNAE_SLOT_HELD), nothing is taken and the returned function does nothing /
 *  札を取り、始めてよくなるまで待つ。返りは札を返す関数（終わりにも返る）。先祖がこの機械の生きた札を持つとき（env MAYNAE_SLOT_HELD）は取らない */
export async function acquire(name: string, weight = 1,
  say: (s: string) => void = (s) => process.stderr.write(s + "\n")): Promise<{ release: () => void; file: string | null }> {
  const held = process.env[HELD];
  if (held) {
    try {
      const t = JSON.parse(readFileSync(held, "utf-8")) as Ticket;
      if (t.host === hostname() && heldBy(t)) return { release: () => { /* the ancestor's / 先祖の札 */ }, file: null };
    } catch { /* gone: take our own / 無い: 自分で取る */ }
  }
  const dir = slotDir();
  mkdirSync(dir, { recursive: true });
  const made = Date.now();
  const file = join(dir, `${made}-${process.pid}.json`);
  const mine: Ticket = { file, pid: process.pid, host: hostname(), name, weight: Math.max(0.1, weight || 1), made, cwd: process.cwd() };
  const put = (flag: string): void => writeFileSync(file, JSON.stringify({ ...mine, file: undefined }), { flag });
  put("wx");
  const release = (): void => { try { rmSync(file, { force: true }); } catch { /* gone / 無い */ } };
  process.on("exit", release);
  const pollMs = Number(process.env.MAYNAE_SLOT_POLL_MS || 2000);
  let said = 0;
  for (;;) {
    const all = tickets(dir);
    if (!all.some((t) => t.file === file)) put("w");   // removed by someone: put it back / 誰かに消された: 置き直す
    const lim = limits(dir);
    if (mayStart(all, mine, lim, freeGb())) break;
    if (Date.now() - said > 30_000) {
      const ahead = all.filter((t) => t.made < made || (t.made === made && t.file < file));
      say(`slot: 待っています（前に ${ahead.length} 本: ${ahead.map((t) => t.name).join(", ")}／上限 ${lim.max}） / waiting`);
      said = Date.now();
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
  process.env[HELD] = file;   // children inherit it / 子が受け継ぐ
  return { release, file };
}

async function runCmd(argv: string[]): Promise<number> {
  const cut = argv.indexOf("--");
  const opts = cut >= 0 ? argv.slice(0, cut) : argv;
  const cmd = cut >= 0 ? argv.slice(cut + 1) : [];
  if (!cmd.length) { process.stderr.write("slot: 命令がありません（-- の後に書く） / no command after --\n"); return 2; }
  const weight = Math.max(0.1, Number(arg(opts, "--weight", "1")) || 1);
  const name = arg(opts, "--name", basename(cmd[0]));
  let child: ReturnType<typeof spawn> | null = null;
  let release = (): void => { /* not taken yet / まだ取っていない */ };
  const onSig = (sig: NodeJS.Signals): void => {
    if (child) child.kill(sig);
    else { release(); process.exit(128 + (osConstants.signals[sig] ?? 1)); }
  };
  for (const s of ["SIGINT", "SIGTERM", "SIGHUP"] as NodeJS.Signals[]) process.on(s, onSig);
  release = (await acquire(name, weight)).release;
  return await new Promise<number>((resolve) => {
    child = spawn(cmd[0], cmd.slice(1), { stdio: "inherit" });
    child.on("error", (e) => { process.stderr.write(`slot: 起動できない / cannot start: ${e.message}\n`); resolve(127); });
    child.on("close", (code, sig) => resolve(sig ? 128 + (osConstants.signals[sig] ?? 1) : (code ?? 1)));
  });
}

function status(): number {
  const dir = slotDir();
  const lim = limits(dir);
  const all = tickets(dir);
  process.stdout.write(`置き場 ${dir} ／ 上限 ${lim.max}（空きの記憶 ${lim.min_free_gb} GB 以上）／ 空き ${freeGb()?.toFixed(1) ?? "?"} GB\n`);
  for (const t of all) process.stdout.write(`  ${new Date(t.made).toISOString()}  重さ ${t.weight}  ${t.name}  pid ${t.pid}  ${t.cwd}\n`);
  return 0;
}

const isEntry = (() => { try { return process.argv[1] === fileURLToPath(import.meta.url); } catch { return false; } })();
if (isEntry) {
  const [sub, ...rest] = process.argv.slice(2);
  if (sub === "run") runCmd(rest).then((rc) => process.exit(rc));
  else if (sub === "status") process.exit(status());
  else { process.stderr.write("使い方 / usage: slot.ts run [--name N] [--weight W] -- CMD ... | slot.ts status\n"); process.exit(2); }
}
