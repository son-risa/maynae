// heavy-guard — **no heavy build or test when the disk is nearly full, and no second cargo build or test at once** (2026-11-25).
// heavy-guard —— **ディスクの空きが少ないときの重い build・試験と、cargo の build・試験の 2 本目を止める**（2026-11-25）。
//
//   Why: on one machine the disk fell under 10 GB and the OS stopped with a panic (2026-10-12: swap could not grow), and on 2026-11-25 three
//   cargo test runs at once pushed the load to 33 and the free space down to 2 GB. A gate in the user's own settings
//   stops this on that machine only; the plugin runs everywhere, so the gate lives here.
//   なぜ要るか: ある機械でディスクの空きが 10 GB を切り、OS が panic で止まった（2026-10-12。スワップが伸ばせない）。2026-11-25 には
//   cargo test が 3 本同時に走り、負荷 33・空き 2 GB まで落ちた。利用者の設定に置いた門はその機械でしか効かない。
//   plugin はどこでも走るので、門をここに置く。
//
//   Stops   a heavy command (HEAVY below) when the disk holding the working folder has less free space than MAYNAE_HEAVY_MIN_FREE_GB
//           (default 10; 0 turns the space check off); a heavy cargo command while a cargo build / test is already running (pgrep)
//           a shell's -c, eval and a wrapper's command (timeout, nice, env, sudo …) are read too
//   Passes  other commands, light commands of the same tools (cargo fmt, npm view, pip list …), and heavy ones with enough space
//   Skips   a call that is not Bash or has no heavy command (recorded as skip, for the denominator)
//   止める  作業中の folder のディスクの空きが MAYNAE_HEAVY_MIN_FREE_GB（既定 10。0 なら空きは見ない）より少ないときの重い命令（下の HEAVY）。
//           cargo の build・試験がもう走っているとき（pgrep）の、重い cargo の命令。殻の -c・eval・包む命令（timeout・nice・env・sudo など）の後ろも読む
//   通す    ほかの命令、同じ道具の軽い命令（cargo fmt・npm view・pip list など）、空きが足りるときの重い命令
//   見ない  Bash でない・重い命令の無い呼び出し（判定の記録に skip と書く。分母のため）
//
//   No word lets a stop pass: free space first (remove merged worktrees or build outputs), or wait for the running cargo to end.
//   When pgrep is missing (Windows) or the space cannot be read, the check it needs is left out and the row says so (note); the gate does
//   not stop on what it could not see. If the gate itself fails, it closes (denies), as every gate does (lib/gate.mts run).
//   通す語は無い: 空きを作る（合流済みの作業木や build の出力を消す）か、走っている cargo が終わるのを待つ。
//   pgrep が無い（Windows）・空きが読めないときは、その確かめを外して行に書く（note）。見えなかったことでは止めない。
//   門そのものが落ちたら閉じる（止める）。どの門も同じ（lib/gate.mts の run）。
import { spawnSync } from "node:child_process";
import { existsSync, statfsSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { deny, isEntry, recorder, run, segments, textOr } from "./lib/gate.mts";

const HOOK = "heavy-guard";

export const DECISIONS = ["crash", "deny", "note", "pass", "skip"] as const;
export const RULES = ["not_heavy", "heavy_ok", "low_disk", "cargo_running", "unseen", "hook_crashed", "undeclared", "decision_undeclared"] as const;
export const record = recorder(HOOK, DECISIONS, RULES);   // exported for the contract test (undeclared names) / 契約試験が宣言に無い名前を払い出すため

const WRAPPERS = new Set(["sudo", "doas", "env", "command", "builtin", "nohup", "time", "exec", "nice", "ionice", "timeout", "gtimeout", "caffeinate", "stdbuf", "chronic", "xargs", "parallel", "watch", "taskset"]);
//   Shell words that come before a command (a loop, an if, a group, a negation; review, 2026-11-25) / 命令の前に来る殻の語（ループ・if・まとまり・否定。査読、2026-11-25）
const RESERVED = new Set(["if", "then", "elif", "else", "do", "while", "until", "!", "{", "(", "time"]);
const WRAP_VALUE: Record<string, string[]> = {
  sudo: ["-u", "-g", "-C", "-p", "-U", "-h", "-r", "-t"], doas: ["-u", "-C"], env: ["-u", "-C", "-S", "-P"], nice: ["-n"],
  ionice: ["-c", "-n", "-p"], timeout: ["-s", "-k"], gtimeout: ["-s", "-k"], stdbuf: ["-i", "-o", "-e"],
  xargs: ["-I", "-L", "-n", "-P", "-d", "-E", "-s", "-a"], parallel: ["-j", "-S", "--jobs"], watch: ["-n", "-d"], taskset: ["-p", "-c"],
};
const SHELLS = new Set(["bash", "sh", "zsh", "dash", "ksh", "fish"]);
const CARGO_HEAVY = new Set(["build", "b", "test", "t", "package", "clippy", "kani", "run", "r", "install", "doc", "d", "publish", "mutants", "bench", "check", "c", "nextest", "llvm-cov", "miri", "tarpaulin"]);
//   cargo options that take a value, so the value is not read as the command (review, 2026-11-25) / 値をとる cargo の旗（値を命令と読まない。査読、2026-11-25）
const CARGO_VALUE = new Set(["--manifest-path", "--config", "--color", "-C", "-Z", "--target-dir", "-j", "--jobs", "--target", "-p", "--package"]);
const PKG_HEAVY = new Set(["install", "i", "ci", "add", "test", "t", "build"]);
const RUN_HEAVY = /^(build|test)\b/u;
//   Asking for help or the version only is light / 使い方や版を聞くだけは軽い
const ONLY_INFO = new Set(["--help", "-h", "--version", "-V", "-version", "help", "--dry-run"]);

/** The first word that is not an option, from index i / i から先の、旗でない最初の語 */
const firstPlain = (a: string[], i = 0): string | undefined => a.slice(i).find((w) => !w.startsWith("-"));

/** What heavy command one step is ("" when not heavy); cargo's is marked "cargo" / 1 段が重い命令なら何か（重くなければ ""）。cargo は "cargo" */
export function heavyOf(name: string, args: string[]): { what: string; cargo: boolean } | null {
  if (args.some((a) => ONLY_INFO.has(a))) return null;
  return heavyRaw(name, args);
}
function heavyRaw(name: string, args: string[]): { what: string; cargo: boolean } | null {
  const sub = firstPlain(args);
  const sub2 = sub === undefined ? undefined : firstPlain(args, args.indexOf(sub) + 1);
  if (name === "cargo") {
    //   cargo +toolchain <sub> / cargo +toolchain <sub>
    const rest = args[0]?.startsWith("+") ? args.slice(1) : args;
    let s: string | undefined;
    for (let i = 0; i < rest.length; i++) {
      if (CARGO_VALUE.has(rest[i])) { i += 1; continue; }
      if (rest[i].startsWith("-")) continue;
      s = rest[i]; break;
    }
    return s && CARGO_HEAVY.has(s) ? { what: `cargo ${s}`, cargo: true } : null;
  }
  if (name === "node") {
    //   Only a --test before the script name is node's own (after it, it is the script's argument) / script の名より前の --test だけが node の旗
    const script = args.findIndex((a) => !a.startsWith("-"));
    return args.slice(0, script < 0 ? args.length : script).includes("--test") ? { what: "node --test", cargo: false } : null;
  }
  if (name === "npm") {
    if (sub && ["ci", "install", "i", "test", "t", "install-test", "it"].includes(sub)) return { what: `npm ${sub}`, cargo: false };
    if (sub === "run" && sub2 && RUN_HEAVY.test(sub2)) return { what: `npm run ${sub2}`, cargo: false };
    return null;
  }
  if (name === "pnpm" || name === "bun") {
    if (sub && PKG_HEAVY.has(sub)) return { what: `${name} ${sub}`, cargo: false };
    if (sub === "run" && sub2 && RUN_HEAVY.test(sub2)) return { what: `${name} run ${sub2}`, cargo: false };
    return null;
  }
  if (name === "yarn") {
    //   A bare `yarn` installs / 何も付けない yarn は install
    if (sub === undefined) return { what: "yarn", cargo: false };
    if (PKG_HEAVY.has(sub)) return { what: `yarn ${sub}`, cargo: false };
    if (sub === "run" && sub2 && RUN_HEAVY.test(sub2)) return { what: `yarn run ${sub2}`, cargo: false };
    return null;
  }
  if (name === "npx" || name === "bunx") return sub === "tsc" ? { what: `${name} tsc`, cargo: false } : null;
  if (name === "flutter") return sub === "build" ? { what: "flutter build", cargo: false } : null;
  if (name === "xcodebuild") return { what: "xcodebuild", cargo: false };
  if (name === "tamarin-prover") return { what: "tamarin-prover", cargo: false };
  if (name === "docker") {
    if (sub === "build") return { what: "docker build", cargo: false };
    if ((sub === "buildx" || sub === "compose") && sub2 === "build") return { what: `docker ${sub} build`, cargo: false };
    return null;
  }
  if (name === "pytest" || name === "py.test") return { what: "pytest", cargo: false };
  if (/^pip[0-9.]*$/u.test(name)) return sub === "install" ? { what: `${name} install`, cargo: false } : null;
  if (/^python[0-9.]*$/u.test(name)) {
    const m = args.indexOf("-m");
    const mod = m >= 0 ? args[m + 1] : undefined;
    if (mod === "pytest") return { what: `${name} -m pytest`, cargo: false };
    if (mod && /^pip[0-9.]*$/u.test(mod) && firstPlain(args, m + 2) === "install") return { what: `${name} -m pip install`, cargo: false };
    return null;
  }
  if (name === "uv") {
    if (sub === "pip" && sub2 === "install") return { what: "uv pip install", cargo: false };
    return null;
  }
  return null;
}

/** The heavy commands in a Bash command / Bash の命令の中の重い命令 */
export function heavyIn(cmd: string, depth = 0): { what: string; cargo: boolean }[] {
  const out: { what: string; cargo: boolean }[] = [];
  if (depth > 4) return out;
  //   Command substitution $( ) and backquotes: read what is inside as a command of its own / コマンド置換 $( ) とバッククォートの中は、それだけで命令として読む
  for (const m of cmd.matchAll(/\$\(([^()]{0,4000})\)|`([^`]{0,4000})`/gu)) out.push(...heavyIn(m[1] ?? m[2] ?? "", depth + 1));
  const segs = segments(cmd, { newline: true, nested: true });
  if (segs === null) {
    //   Unreadable: look at the words around cargo only (the costly case) / 読めない: cargo の周りの語だけ見る（重い方の場合）
    const m = cmd.match(/(?:^|[\s;&|(])cargo\s+(?:\+\S+\s+)?([a-z]+)/u);
    if (m && CARGO_HEAVY.has(m[1])) out.push({ what: `cargo ${m[1]}`, cargo: true });
    return out;
  }
  for (const seg of segs) {
    const words = seg.filter((w, i) => !/^(?:[0-9]*|&)(?:>{1,2}|<>|<)[|&]?$/u.test(w) && !/^(?:[0-9]*|&)(?:>{1,2}|<>|<)[|&]?$/u.test(seg[i - 1] ?? ""));
    let k = 0;
    while (k < words.length) {
      if (/^[A-Za-z_][A-Za-z0-9_]*=/u.test(words[k]) || RESERVED.has(words[k])) { k += 1; continue; }
      const w = basename(words[k]);
      if (!WRAPPERS.has(w)) break;
      k += 1;
      while (k < words.length && (words[k].startsWith("-") || /^[A-Za-z_][A-Za-z0-9_]*=/u.test(words[k]) || /^[0-9.]+[smhd]?$/u.test(words[k]))) {
        k += (WRAP_VALUE[w] ?? []).includes(words[k]) ? 2 : 1;
      }
    }
    const name = basename(words[k] ?? "");
    const args = words.slice(k + 1);
    if (SHELLS.has(name) || name === "eval") {
      const i = args.findIndex((a) => /^-[A-Za-z]*c$/u.test(a));
      const inner = name === "eval" ? args.join(" ") : i >= 0 ? (args[i + 1] ?? "") : "";
      if (inner) out.push(...heavyIn(inner, depth + 1));
      continue;
    }
    //   find … -exec / -execdir <command> … ; / find の -exec・-execdir の後ろの命令
    if (name === "find") {
      const i = args.findIndex((a) => a === "-exec" || a === "-execdir" || a === "-ok");
      if (i >= 0) {
        const sub = args.slice(i + 1).filter((a) => !["; ", ";", "\\;", "+", "{}"].includes(a));
        const h = heavyOf(basename(sub[0] ?? ""), sub.slice(1));
        if (h) out.push(h);
      }
      continue;
    }
    const h = heavyOf(name, args);
    if (h) out.push(h);
  }
  return out;
}

/** The free space (GB) of the disk holding the folder, or null when it cannot be read / folder のあるディスクの空き（GB）。読めなければ null */
export function freeGb(folder: string): number | null {
  //   The smaller of the working folder and the system disk (swap lives there; review, 2026-11-25) / 作業中の folder とシステムのディスクの少ない方（スワップはそこ。査読、2026-11-25）
  const xs = [folder, "/", "/System/Volumes/Data"].filter((p, i) => i === 0 || existsSync(p)).map(freeOf).filter((x): x is number => x !== null);
  return xs.length ? Math.min(...xs) : null;
}
export function freeOf(folder: string): number | null {
  let p = resolve(folder);
  for (let n = 0; n < 64 && !existsSync(p) && p !== dirname(p); n++) p = dirname(p);
  try { const s = statfsSync(p); return (Number(s.bavail) * Number(s.bsize)) / 1e9; } catch { return null; }
}

//   A cargo build / test already running (the same pattern as the earlier machine-local gate, without \S, which pgrep's regex lacks) /
//   もう走っている cargo の build・試験（前の機械だけの門と同じ形。pgrep の正規表現に \S は無いので使わない）
export const RUNNING_RE = "(^|/)cargo( \\+[^ ]+)? (build|b|test|t|package|clippy|kani|run|r|doc|mutants|bench)( |$)";
/** The running cargo build / test (its first command line), "" when none, or null when pgrep is missing or fails (rc other than 0 and 1) /
 *  走っている cargo の build・試験（最初の 1 行）。無ければ ""、pgrep が無い・失敗した（0 と 1 以外で終わった）ら null */
export function cargoRunning(re: string = RUNNING_RE): string | null {
  //   The whole command line: -fl on macOS / BSD, -af on Linux (procps -l shows only the name) / 命令行の全体: macOS・BSD は -fl、Linux は -af（procps の -l は名前だけ）
  let flag = "-fl";
  if (process.platform === "linux") {
    flag = "-af";
  }
  const r = spawnSync("pgrep", [flag, re], { encoding: "utf-8", timeout: 3000 });
  if (r.error || (r.status !== 0 && r.status !== 1)) return null;
  return r.status === 0 ? (r.stdout.trim().split("\n")[0] || "(?)").slice(0, 200) : "";
}

/** The minimum free space in GB (MAYNAE_HEAVY_MIN_FREE_GB; default 10; a bad value is the default) / 空きの下限（GB）。読めない値は既定 */
export function minFree(env: Record<string, string | undefined> = process.env): number {
  const v = env.MAYNAE_HEAVY_MIN_FREE_GB;
  if (v === undefined || v.trim() === "") return 10;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 10;
}

export type Seen = { free: number | null; running: boolean | null; min: number };
/** The decision for the heavy commands found, given what was seen / 見つけた重い命令と、見えたものからの判定 */
export function decide(hs: { what: string; cargo: boolean }[], seen: Seen): { decision: "skip" | "pass" | "note" | "deny"; rule: string; unseen: string[] } {
  if (!hs.length) return { decision: "skip", rule: "not_heavy", unseen: [] };
  const unseen: string[] = [];
  if (hs.some((h) => h.cargo)) {
    if (seen.running === true) return { decision: "deny", rule: "cargo_running", unseen };
    if (seen.running === null) unseen.push("pgrep");
  }
  if (seen.min > 0) {
    if (seen.free === null) unseen.push("free_space");
    else if (seen.free < seen.min) return { decision: "deny", rule: "low_disk", unseen };
  }
  return unseen.length ? { decision: "note", rule: "unseen", unseen } : { decision: "pass", rule: "heavy_ok", unseen };
}

async function main(d: Record<string, unknown>): Promise<void> {
  const tool = String(d.tool_name ?? "");
  if (d.hook_event_name !== "PreToolUse" || tool !== "Bash") return;
  const inp = (d.tool_input && typeof d.tool_input === "object" ? d.tool_input : {}) as Record<string, unknown>;
  const cmd = typeof inp.command === "string" ? inp.command : "";
  const hs = heavyIn(cmd);
  if (!hs.length) { record(d, "skip", "not_heavy", { tool }); return; }
  const cwd = String(d.cwd || process.cwd());
  const min = minFree();
  const cargos = hs.filter((h) => h.cargo).length;
  //   Two heavy cargo commands put in the background in one command run at once / 1 つの命令で裏に回した重い cargo 2 本は同時に走る
  const both = cargos >= 2 && /(^|[^&])&([^&>]|$)/u.test(cmd) ? "(この命令の中の 2 本 / two in this command)" : "";
  const ps = cargos && !both ? cargoRunning() : "";
  const seen: Seen = { free: min > 0 ? freeGb(cwd) : null, running: cargos ? (both ? true : ps === null ? null : ps !== "") : false, min };
  const r = decide(hs, seen);
  const what = [...new Set(hs.map((h) => h.what))];
  const extra = { tool, what, free_gb: seen.free === null ? null : Math.round(seen.free * 10) / 10, min_gb: min };
  if (r.rule === "cargo_running") {
    record(d, "deny", "cargo_running", { ...extra, running: both || ps });
    deny(textOr("**cargo の build か試験が、もう走っています。**\n\n打とうとした命令: {{what}}\n走っているもの: {{running}}\n\n同時に走らせると、負荷とディスクが一気に増えます（2026-11-25 に 3 本同時で負荷 33・空き 2 GB まで落ちた）。走っている cargo が終わってから打ってください。通す語はありません。",
      "heavy-guard.cargo_running", { what: what.join(" ／ "), running: both || ps || "?" }));
    return;
  }
  if (r.rule === "low_disk") {
    record(d, "deny", "low_disk", extra);
    deny(textOr("**ディスクの空きが {{free}} GB で、下限の {{min}} GB より少ないので、重い命令を止めました。**\n\n打とうとした命令: {{what}}\n\n空きが少ないまま build や試験を回すと、スワップが伸ばせず OS が止まることがあります（2026-10-12 に起きた）。合流済みの作業木や build の出力を消して空きを作ってから打ってください。下限は環境変数 MAYNAE_HEAVY_MIN_FREE_GB で変えられます（0 で空きを見ない）。",
      "heavy-guard.low_disk", { what: what.join(" ／ "), free: (seen.free ?? 0).toFixed(2), min: String(min) }));
    return;
  }
  if (r.rule === "unseen") { record(d, "note", "unseen", { ...extra, unseen: r.unseen }); return; }
  record(d, "pass", "heavy_ok", extra);
}

export { main };   // for the checks / 試験のため

//   Run only as the entry (lib/gate.mts compares the real paths). A crash closes (lib/gate.mts run)
//   入口のときだけ走る（実の道で比べるのは lib/gate.mts）。落ちたら閉じる（lib/gate.mts の run）
if (isEntry(import.meta.url)) await run(HOOK, main);
