// A gate's code changed on this branch: did its promise, its requirement and its page change with it? (2026-12-24, the owner's
// decision: tell a forgotten update by machine, not by a reviewer's eye.) CI runs this on every pull request.
// 門のコードが変わった枝で、約束・要件・門の頁も一緒に変わったかを見る（2026-12-24、オーナーの決め: 直し忘れを査読の目でなく機械で
// 見つける）。CI が PR のたびに走らせる。
//
//   node docs/requirements/check-follow.mts [--base origin/main]
//     rc 0: everything followed / そろっている    rc 1: something did not follow / そろっていない    rc 2: could not look / 見られない
//
// What must change / 変わるべき物:
//   packages/core/hooks/<gate>.mts with a page docs/gates/<gate>.md
//     promise      a row of .vicara/ledger/promises.json (any row: a new behaviour is a new card)
//     requirement  a row of that gate in data/rules.json, or a detail in data/details.json whose `from` names gate:<gate>
//     page         docs/gates/<gate>.md and docs/gates/<gate>_ja.md
//   the other files under packages/core/hooks/ and the adapters' hooks (lib/, dispatch, the wiring in *.json): called `shared`
//     the same three, for any gate / 同じ 3 つ。どの門の物でもよい
//
// A change that leaves the behaviour as it was says so in a commit message of the branch, one line per gate, with the reason:
// 動きが変わらない直しは、枝の commit 文に、門ごとに 1 行、理由を付けて書く:
//   No-Change: <gate|shared> <promise|requirement|page|all>: <reason>
//
// It does not read what was written: whether the new row says the right thing is the reviewer's to judge.
// 書いた中身は読まない。新しい行が正しいかを判じるのは査読。
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const KINDS = ["promise", "requirement", "page"] as const;
export type Kind = (typeof KINDS)[number];
export type Missing = { gate: string; files: string[]; kinds: Kind[] };
type Read = (rev: "base" | "head", path: string) => string | null;

const HOOK = /^packages\/core\/hooks\/([a-z-]+)\.mts$/u;
const SHARED = /^(?:packages\/core\/hooks\/|adapters\/[a-z-]+\/hooks\/).+\.(?:mts|json)$/u;
//   Within one line: a line break let the next line (a trailer) pass as the reason / 1 行の中だけ。改行を越えると、次の行（末尾の署名）が理由として通る
const NOTE = /^No-Change:[ \t]*(\S+)[ \t]+(promise|requirement|page|all)[ \t]*:[ \t]*(\S.{9,})$/gmu;

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const parse = (s: string | null): any => (s === null ? {} : JSON.parse(s));

export function check(changed: string[], read: Read, messages: string): Missing[] {
  const groups = new Map<string, string[]>();
  for (const f of changed) {
    const m = HOOK.exec(f);
    const gate = m && read("head", `docs/gates/${m[1]}.md`) !== null ? m[1] : SHARED.test(f) ? "shared" : null;
    if (gate) groups.set(gate, [...(groups.get(gate) ?? []), f]);
  }
  if (!groups.size) return [];
  const both = (path: string): [any, any] => [parse(read("base", path)), parse(read("head", path))];
  const [p0, p1] = both(".vicara/ledger/promises.json");
  const [r0, r1] = both("docs/requirements/data/rules.json");
  const [d0, d1] = both("docs/requirements/data/details.json");
  const rules = (d: any, g: string): any[] => (d.rules ?? []).filter((r: any) => g === "shared" || r.gate === g);
  const details = (d: any, g: string): any[] => (d.RD ?? []).filter((r: any) => g === "shared" || r.from?.includes(`gate:${g}`));
  const excused = new Set([...messages.matchAll(NOTE)].flatMap((m) => (m[2] === "all" ? KINDS : [m[2]]).map((k) => `${m[1]} ${k}`)));
  const out: Missing[] = [];
  for (const [gate, files] of groups) {
    const page = gate === "shared"
      ? changed.some((f) => /^docs\/gates\/[^/]+(?<!_ja)\.md$/u.test(f)) && changed.some((f) => /^docs\/gates\/[^/]+_ja\.md$/u.test(f))
      : changed.includes(`docs/gates/${gate}.md`) && changed.includes(`docs/gates/${gate}_ja.md`);
    const followed: Record<Kind, boolean> = {
      promise: !same(p0, p1),
      requirement: !same(rules(r0, gate), rules(r1, gate)) || !same(details(d0, gate), details(d1, gate)),
      page,
    };
    const kinds = KINDS.filter((k) => !followed[k] && !excused.has(`${gate} ${k}`));
    if (kinds.length) out.push({ gate, files, kinds });
  }
  return out;
}

export function main(argv: string[], cwd = process.cwd()): number {
  const i = argv.indexOf("--base");
  const baseRef = i >= 0 ? argv[i + 1] : "origin/main";
  const git = (...a: string[]): string => execFileSync("git", ["-C", cwd, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 << 20 });
  let base: string, changed: string[], messages: string;
  try {
    base = git("merge-base", baseRef, "HEAD").trim();
    changed = git("diff", "--name-only", "--no-renames", "-z", base, "HEAD").split("\0").filter(Boolean);
    messages = git("log", "--format=%B", `${base}..HEAD`);
  } catch {
    //   Not looking is not a pass (a shallow clone has no merge base) / 見られないことを、そろっていると読まない（浅い clone には分かれ目が無い）
    console.error(`check-follow: cannot compare with ${baseRef} (is the clone shallow?) / ${baseRef} と比べられない（浅い clone か）`);
    return 2;
  }
  const read: Read = (rev, path) => { try { return git("show", `${rev === "base" ? base : "HEAD"}:${path}`); } catch { return null; } };
  const missing = check(changed, read, messages);
  for (const m of missing) {
    console.log(`✗ ${m.gate}: ${m.kinds.join(", ")} did not change with ${m.files.join(", ")} / コードが変わったのに ${m.kinds.join("・")} が変わっていない`);
  }
  if (missing.length) {
    console.log("Update them, or say why the behaviour is the same in a commit message / 直すか、動きが同じ理由を commit 文に書く:");
    console.log("  No-Change: <gate|shared> <promise|requirement|page|all>: <reason, 10 characters or more / 理由を 10 字以上>");
    return 1;
  }
  console.log(`✓ check-follow: ${changed.length} changed files / 変わった file ${changed.length} 本`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(main(process.argv.slice(2)));
