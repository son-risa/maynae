// plans — the decisions section of the plans in progress, for progress-note and compact-note.
// plans —— 進行中の計画の「決め」の節。progress-note と compact-note が読む。
//
//   Why. (2026-12-11, the owner) A decision to shorten a plan lived only in a consultation letter. It was in neither the plan's own
//   document, the memory, nor the summary after compaction, so the agent forgot it, estimated from past PR intervals, and made the same
//   proposals again. The decision now goes at the head of the plan's own document, under a heading; a repository lists those documents
//   in a plans file; and these two notes put the section in front of the agent when it is asked how long, or how to make it shorter,
//   and after compaction.
//   なぜ。（2026-12-11、オーナー）計画を短くする決めが、相談の便 1 枚にしか無かった。計画の正本にも、記憶にも、圧縮の後の要約にも無く、
//   AI は決めを忘れ、過去の PR の間隔から見積もり、同じ案を作り直した。決めは計画の正本の頭に見出しを付けて書き、repo は正本を計画の file に並べる。
//   「あと何時間」「短く」と聞かれたときと、圧縮の後に、この 2 つの先回りがその節を AI の前に置く。
//
//   The plans file: `{"plans": [{"name": "...", "source": "<path>", "decisions": "## <heading>"}]}`.
//   It is found by walking up from the working folder to the repository root (the folder with `.git`): the first of
//   `.maynae/plans.json` and the names in MAYNAE_PLANS_FILES (comma-separated paths relative to a folder; no `..`).
//   `source` may start with `~/`; a relative source is read from the folder the plans file was found in.
//   The section is the line equal to `decisions` and the lines after it, up to the next heading of the same or a higher level.
//   計画の file: `{"plans": [{"name": "...", "source": "<道>", "decisions": "## <見出し>"}]}`。
//   作業の folder から repo の根（`.git` の在る folder）まで上って探す。`.maynae/plans.json` と MAYNAE_PLANS_FILES（カンマ区切り、folder からの相対の道。
//   `..` は捨てる）の名前のうち、最初に在るもの。`source` は `~/` で始めてよい。相対の source は、計画の file が見つかった folder から読む。
//   節は、`decisions` と同じ行から、同じかより上の段の次の見出しの前まで。
import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";

export class PlansUnreadable extends Error {}

export type PlanSection = { name: string; source: string; text: string | null; why?: string };

const isFile = (p: string): boolean => { try { return statSync(p).isFile(); } catch { return false; } };
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The plans file names, read on each call / 計画の file の名前。呼ぶたびに読む */
export const planNames = (): string[] => [".maynae/plans.json", ...(process.env.MAYNAE_PLANS_FILES ?? "").split(",").map((s) => s.trim())
  .filter((s) => s && !isAbsolute(s) && !s.split("/").includes(".."))];

/** The plans file for the working folder (null when none up to the repository root) /
 *  作業の folder の計画の file（repo の根まで無ければ null） */
export function plansFile(cwd: string): { file: string; root: string } | null {
  let dir = resolve(cwd || process.cwd());
  for (;;) {
    for (const n of planNames()) if (isFile(join(dir, n))) return { file: join(dir, n), root: dir };
    if (existsSync(join(dir, ".git"))) return null;
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

const HEADING = /^(#{1,6})[ \t]/u;

/** The section under `heading` in `body` (null when the heading is not there) / body の中の heading の節（見出しが無ければ null） */
export function section(body: string, heading: string): string | null {
  const lines = body.replace(/\r\n?/gu, "\n").split("\n");
  const h = heading.trim();
  const at = lines.findIndex((l) => l.trim() === h);
  if (at < 0) return null;
  const m = HEADING.exec(h);
  const level = m ? m[1].length : 7;
  let end = lines.length;
  for (let i = at + 1; i < lines.length; i++) {
    const n = HEADING.exec(lines[i]);
    if (n && n[1].length <= level) { end = i; break; }
  }
  return lines.slice(at, end).join("\n").trim();
}

/** The decisions of every plan listed for the working folder ([] when there is no plans file). A plans file that cannot be read,
 *  or is not of the shape, throws PlansUnreadable; a source that cannot be read gives text null and why /
 *  作業の folder に並べた計画ごとの決め（計画の file が無ければ []）。計画の file が読めない・形が違うときは PlansUnreadable を投げる。
 *  source が読めないときは text が null で why が付く */
export function planDecisions(cwd: string): PlanSection[] {
  const at = plansFile(cwd);
  if (at === null) return [];
  const f = at.file;
  let j: unknown;
  try { j = JSON.parse(readFileSync(f, "utf-8")); } catch (e) { throw new PlansUnreadable(`${f}: ${(e as Error).message}`); }
  if (!isObj(j) || !Array.isArray(j.plans)) throw new PlansUnreadable(`${f}: "plans" is not a list`);
  return j.plans.map((p: unknown, i: number): PlanSection => {
    if (!isObj(p) || typeof p.source !== "string" || !p.source.trim()) throw new PlansUnreadable(`${f}: plans[${i}] has no "source"`);
    const name = typeof p.name === "string" && p.name.trim() ? p.name.trim() : `plans[${i}]`;
    const heading = typeof p.decisions === "string" && p.decisions.trim() ? p.decisions : "## Decisions";
    const src = p.source.startsWith("~/") ? join(process.env.HOME || homedir(), p.source.slice(2)) : resolve(at.root, p.source);
    let body: string;
    try { body = readFileSync(src, "utf-8"); } catch (e) { return { name, source: src, text: null, why: (e as Error).message.slice(0, 200) }; }
    const t = section(body, heading);
    return t === null ? { name, source: src, text: null, why: `no line "${heading.trim()}"` } : { name, source: src, text: t };
  });
}
