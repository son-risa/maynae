// The short script for the mutation runner (2026-12-12): for one target, run only the test files that hold its test, not all of them.
// The runner declares it in .vicara/ledger/runners.json (`slice`); .vicara/node-tap.sh calls this file.
//
//   --plan NAME --base BASE --out PLAN   Find the test files whose tap lines name NAME in BASE (the raw output of a whole run, where
//                                        node-tap.sh puts "# file: tests/X.ts" before each file) and write their list to PLAN.
//                                        A name matches the way the runner reads it: the line's name, escapes undone, contains NAME.
//                                        Exit 1 when no file holds it, so the runner hits the target whole instead.
//   --files PLAN                         Print the files of PLAN, one per line, for node-tap.sh.
//
// 変異の走らせ役の短い台本（2026-12-12）: 的 1 本ごとに、その試験を持つ試験の file だけを走らせる（全部ではなく）。
// 走らせ役は .vicara/ledger/runners.json の `slice` で宣言し、.vicara/node-tap.sh がこの file を呼ぶ。
//   --plan 名前 --base 土台 --out 台本   土台（丸ごとの走行の生の出力。node-tap.sh が file ごとに「# file: tests/X.ts」を前に置く）から、
//                                        名前を含む tap の行を持つ試験の file を探して台本に書く。照らし方は走らせ役の読み方と同じ
//                                        （行の名前の逃がしを戻し、名前を含む）。どの file にも無ければ 1 で終わり、走らせ役は丸ごとで当てる。
//   --files 台本                         台本の file を 1 行に 1 つずつ出す（node-tap.sh 用）。
import { readFileSync, writeFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const CHECK = /^ *(ok|not ok) \d+ - /;
const FILE = /^# file: (\S+)$/;

/** The files whose tap lines in `base` contain `name` ／ 土台の tap の行に名前を含む file */
export function filesFor(base: string, name: string): string[] {
  const hit = new Set<string>();
  let file = "";
  for (const line of base.split("\n")) {
    const f = FILE.exec(line);
    if (f) { file = f[1]; continue; }
    const m = CHECK.exec(line);
    if (!m || !file) continue;
    const rest = line.slice(m.index + m[0].length);
    if (/\s+#\s*(SKIP|TODO)\b/i.test(rest)) continue;
    const got = rest.trim().replace(/\\(.)/g, (_, c: string) => (c === "n" ? "\n" : c === "t" ? "\t" : c));
    if (got.includes(name)) hit.add(file);
  }
  return [...hit].sort();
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
  } else {
    console.error("usage: node-slice.mts --plan NAME --base BASE --out PLAN | --files PLAN");
    process.exit(2);
  }
}
