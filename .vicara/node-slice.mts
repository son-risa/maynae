// The short script for the mutation runner (2026-12-12): for one target, run only the test files that hold its test, not all of them.
// The runner declares it in .vicara/ledger/runners.json (`slice`); .vicara/node-tap.sh calls this file.
//
//   --plan NAME --base BASE --out PLAN   Find the test files whose tap lines name NAME in BASE (the raw output of a whole run, where
//                                        node-tap.sh puts "# file: tests/X.ts" before each file) and write their list to PLAN.
//                                        A name matches the way the runner reads it: the line's name, escapes undone, contains NAME.
//                                        Exit 1 when no file holds it, so the runner hits the target whole instead.
//   --files PLAN                         Print the files of PLAN, one per line, for node-tap.sh.
//   --pick REF --shard I/N --out KEYS    For a pull request: write the ledger keys of the targets the diff REF...HEAD concerns, one per line,
//                                        for the runner's --only-keys. They are the targets in a file it changed, the targets it added or
//                                        rewrote (told by their content: a rewritten target can keep its key), the targets whose test now has
//                                        another name, and the targets whose test sits in a test file it changed. The last kind finds a test
//                                        that was emptied: its code did not change, and the test still passes. The tests of a changed file are
//                                        read by running it, because many names are put together at run time; one marked skip or todo counts.
//                                        A target the pull request deleted is not chosen: it has nothing left to apply.
//                                        Any step that cannot tell ends with exit 2: a short list never passes for the whole one.
//   --all --shard I/N --out KEYS         For the full run (mutation.yml): write the keys of every target this machine can judge. On macOS they are
//                                        the targets of MAC_ONLY, elsewhere all the others, so the two together hold every target once.
//
// 変異の走らせ役の短い台本（2026-12-12）: 的 1 本ごとに、その試験を持つ試験の file だけを走らせる（全部ではなく）。
// 走らせ役は .vicara/ledger/runners.json の `slice` で宣言し、.vicara/node-tap.sh がこの file を呼ぶ。
//   --plan 名前 --base 土台 --out 台本   土台（丸ごとの走行の生の出力。node-tap.sh が file ごとに「# file: tests/X.ts」を前に置く）から、
//                                        名前を含む tap の行を持つ試験の file を探して台本に書く。照らし方は走らせ役の読み方と同じ
//                                        （行の名前の逃がしを戻し、名前を含む）。どの file にも無ければ 1 で終わり、走らせ役は丸ごとで当てる。
//   --files 台本                         台本の file を 1 行に 1 つずつ出す（node-tap.sh 用）。
//   --pick 比べる先 --shard I/N --out 鍵 PR 用。差分 REF...HEAD に関わる的の鍵を、走らせ役の --only-keys のために 1 行 1 つで書く。
//                                        直した file の的・足したか書き換えた的（鍵を残した書き換えも在るので中身で見る）・
//                                        名を付け替えた試験を狙う的・直した試験の file に在る試験を狙う的の 4 つ。
//                                        最後の 1 つが、中身を抜いた試験を見つける（コードは変わらず、試験は緑のまま）。
//                                        試験の名は走るときに組み立てる物が多いので、直した試験の file を走らせて読む（skip・todo の印の試験も数える）。
//                                        PR が消した的は選ばない（当てる物が残っていない）。
//                                        分からない所が在れば 2 で終わる（足りない一覧を、全部と読ませない）。
//   --all --shard I/N --out 鍵           通しの走行（mutation.yml）用。この機械で合否が分かる的の鍵を全部書く。macOS では MAC_ONLY の的だけ、
//                                        ほかでは残りの全部。2 つを合わせると、どの的もちょうど 1 度ずつ入る。
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, realpathSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const CHECK = /^ *(ok|not ok) \d+ - /;
const FILE = /^# file: (\S+)$/;

/** The files whose tap lines in `base` contain `name`. `marked`: count the tests marked skip or todo as well
 *  土台の tap の行に名前を含む file。`marked` なら、skip・todo の印の試験も数える */
export function filesFor(base: string, name: string, marked = false): string[] {
  const hit = new Set<string>();
  let file = "";
  for (const line of base.split("\n")) {
    const f = FILE.exec(line);
    if (f) { file = f[1]; continue; }
    const m = CHECK.exec(line);
    if (!m || !file) continue;
    const rest = line.slice(m.index + m[0].length);
    if (!marked && /\s+#\s*(SKIP|TODO)\b/i.test(rest)) continue;
    const got = rest.trim().replace(/\\(.)/g, (_, c: string) => (c === "n" ? "\n" : c === "t" ? "\t" : c));
    if (got.includes(name)) hit.add(file);
  }
  return [...hit].sort();
}

type Row = { key?: string; file: string; expect_red: string[]; [field: string]: unknown };

/** What a target does, as a short hash of every field but the key and the notes: `exact` and `equivalent` change the verdict as well.
 *  The key does not tell: nothing in CI checks that it follows the content
 *  的の中身の指紋。鍵と覚え書きのほかの欄を全部入れる（`exact`・`equivalent` も合否を変える）。鍵では分からない（鍵が中身に付いて変わるかは、CI のどこも確かめていない） */
const NOTES = new Set(["key", "why", "by", "promise"]);
export const markOf = (r: Row): string => createHash("sha256").update(JSON.stringify(Object.entries(r).filter(([k]) => !NOTES.has(k)).sort(([a], [b]) => (a < b ? -1 : 1)))).digest("hex").slice(0, 16);

/** Targets that stay green on Linux by design, by `markOf`: a rewritten target has a new mark and is applied again
 *  Linux では赤にならない作りの的。中身の指紋で名指すので、書き換えた的は指紋が変わり、また当たる */
export const MAC_ONLY: Record<string, string> = {
  "c07ec6287a0c4949": "rc-guard's rule for a flag the machine's pgrep lacks works on macOS only / 在らない旗の規則は macOS だけで働く",
};

/** The test files to run for the changed files: the changed test files, and for a scene the test files that name it or its folder
 *  走らせる試験の file: 直した試験の file と、直した場面の file（か、その folder）の名を書いた試験の file */
export function testFilesFor(touched: string[], all: { file: string; text: string }[]): string[] {
  const own = new Set(touched.filter((f) => all.some((t) => t.file === f)));
  for (const f of touched) {
    if (!f.startsWith("tests/") || /^tests\/[^/]+\.ts$/.test(f)) continue;
    const names = [basename(f), ...f.split("/").slice(1, -1)];
    for (const t of all) if (names.some((n) => t.text.includes(n))) own.add(t.file);
  }
  return [...own].sort();
}

type Before = { marks: Set<string>; names: Record<string, string> };

/** The targets the diff concerns. `before` null (the ledger before cannot be read): every target counts as new
 *  差分に関わる的。`before` が null（前の台帳が読めない）なら、全部を新しい的と数える */
export function pickRows(rows: Row[], names: Record<string, string>, touched: string[], before: Before | null, tap: string): Row[] {
  const files = new Set(touched);
  const ran = new Map<string, boolean>();
  const inTouched = (id: string): boolean => {
    if (!ran.has(id)) ran.set(id, filesFor(tap, names[id] ?? id, true).length > 0);
    return ran.get(id)!;
  };
  return rows.filter((r) => {
    needKey(r);
    return files.has(r.file) || !before || !before.marks.has(markOf(r)) || r.expect_red.some((id) => before.names[id] !== names[id]) || r.expect_red.some(inTouched);
  });
}

const macOnly = (r: Row): boolean => Object.hasOwn(MAC_ONLY, markOf(r));

/** The targets of a full run that a machine of this kind can judge / 通しの走行で、この種の機械が合否を決められる的 */
export function rowsOn(rows: Row[], platform: string): Row[] {
  for (const r of rows) needKey(r);
  return rows.filter((r) => macOnly(r) === (platform === "darwin"));
}

function needKey(r: Row): void {
  if (!r.key || /\s/.test(r.key)) throw new Error(`a target without a key the runner can read: ${r.file}`);
}

/** Write the part of `keys` that shard I/N holds, and give their number / 分割 I/N の分の鍵を書き、その数を返す */
function writeShard(args: string[], keys: string[]): number {
  const m = /^(\d+)\/(\d+)$/.exec(opt(args, "--shard"));
  if (!m || Number(m[1]) < 1 || Number(m[1]) > Number(m[2])) throw new Error("--shard is I/N");
  const mine = keys.filter((_, i) => i % Number(m[2]) === Number(m[1]) - 1);
  writeFileSync(opt(args, "--out"), mine.map((k) => k + "\n").join(""));
  return mine.length;
}

function all(args: string[]): void {
  const rows = JSON.parse(readFileSync(".vicara/ledger/mutations.json", "utf-8")) as Row[];
  const here = rowsOn(rows, process.platform);
  const n = writeShard(args, here.map((r) => r.key!));
  console.log(`targets ${rows.length}, judged on this machine ${here.length}, this shard ${n}`);
}

function pick(args: string[]): void {
  const ref = args[1];
  const git = (...a: string[]) => spawnSync("git", a, { encoding: "utf-8", maxBuffer: 1 << 28 });
  const diff = git("diff", "--name-only", "--no-renames", `${ref}...HEAD`);
  if (diff.status !== 0) throw new Error(`git diff: ${diff.stderr.trim()}`);
  const touched = diff.stdout.split("\n").filter(Boolean);
  const json = (f: string) => JSON.parse(readFileSync(join(".vicara/ledger", f), "utf-8"));
  const tests = json("tests.json") as Record<string, { name: string }>;
  const base = git("merge-base", ref, "HEAD").stdout.trim();
  const nameOf = (t: Record<string, { name: string }>) => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v.name]));
  const [m0, t0] = ["mutations", "tests"].map((f) => git("show", `${base}:.vicara/ledger/${f}.json`));
  const before = m0.status === 0 && t0.status === 0
    ? { marks: new Set((JSON.parse(m0.stdout) as Row[]).map(markOf)), names: nameOf(JSON.parse(t0.stdout)) } : null;
  const all = readdirSync("tests").filter((f) => f.endsWith(".ts")).map((f) => ({ file: `tests/${f}`, text: readFileSync(join("tests", f), "utf-8") }));
  const files = testFilesFor(touched, all);
  let tap = "";
  if (files.length) {
    const d = mkdtempSync(join(tmpdir(), "node-pick-"));
    try {
      writeFileSync(join(d, "plan.json"), JSON.stringify({ files }));
      tap = spawnSync("bash", [".vicara/node-tap.sh", "--from", join(d, "plan.json")], { encoding: "utf-8", maxBuffer: 1 << 28 }).stdout ?? "";
    } finally { rmSync(d, { recursive: true, force: true }); }
    //   The totals are printed only when every file ran to its end / 合計の行は、全部の file が終わりまで走ったときだけ出る
    if (!/^# tests \d+$/m.test(tap)) throw new Error("a changed test file did not run to its end");
  }
  const picked = pickRows(json("mutations.json") as Row[], nameOf(tests), touched, before, tap);
  const left = process.platform === "darwin" ? [] : picked.filter(macOnly);
  const keys = picked.filter((r) => !left.includes(r)).map((r) => r.key!);
  for (const r of left) console.log(`not applied here: ${r.key} ${MAC_ONLY[markOf(r)]}`);
  const n = writeShard(args, keys);
  console.log(`changed files ${touched.length}, test files run ${files.length}, targets ${keys.length}, this shard ${n}`);
}

function opt(args: string[], k: string): string {
  const i = args.indexOf(k);
  if (i < 0 || i + 1 >= args.length) throw new Error(`missing ${k}`);
  return args[i + 1];
}

const isEntry = (() => { try { return realpathSync(process.argv[1] ?? "") === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isEntry) {
  const args = process.argv.slice(2);
  if (args[0] === "--plan") {
    const name = args[1];
    let base = "";
    try { base = readFileSync(opt(args, "--base"), "utf-8"); } catch { /* no baseline: nothing found */ }
    const files = filesFor(base, name);
    if (!files.length) { console.error(`no test file holds: ${name.slice(0, 80)}`); process.exit(1); }
    writeFileSync(opt(args, "--out"), JSON.stringify({ files }) + "\n");
  } else if (args[0] === "--files") {
    const p = JSON.parse(readFileSync(args[1], "utf-8")) as { files?: unknown };
    const files = Array.isArray(p.files) ? p.files.filter((f): f is string => typeof f === "string" && /^tests\/[^/]+\.ts$/.test(f)) : [];
    if (!files.length) { console.error("the plan holds no test file"); process.exit(1); }
    console.log(files.join("\n"));
  } else if (args[0] === "--pick" && args[1]) {
    try { pick(args); } catch (e) { console.error(`the targets of this diff cannot be told: ${(e as Error).message}`); process.exit(2); }
  } else if (args[0] === "--all") {
    try { all(args); } catch (e) { console.error(`the targets of the full run cannot be told: ${(e as Error).message}`); process.exit(2); }
  } else {
    console.error("usage: node-slice.mts --plan NAME --base BASE --out PLAN | --files PLAN | --pick REF --shard I/N --out KEYS | --all --shard I/N --out KEYS");
    process.exit(2);
  }
}
