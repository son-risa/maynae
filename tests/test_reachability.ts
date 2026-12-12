// Whether each branch of the gates is passed at least once by the tests (taken over from vicara, 2026-12-13).
// A branch is a `record()` call site in packages/core/hooks/<gate>.mts: the place where the gate itself says "I passed here". The other
// test files are run once with a collector (`NODE_OPTIONS=--import=probe/tee.mjs`) that copies every ledger line with its writer; the
// branches never passed are compared with the exemptions in tests/unreached.json (unreached / state / env). The gates are not touched.
// Cost: one run of the other test files.
// 門の枝が、試験で一度でも通るか（vicara から引き取った、2026-12-13）。
// 枝は packages/core/hooks/<門>.mts の `record()` の呼び出し地点（門が自分で「ここを通った」と名乗る場所）。ほかの試験の file を収集器つきで
// 1 回走らせ（`NODE_OPTIONS=--import=probe/tee.mjs`）、台帳への追記を書き手つきで写して、一度も通らない枝を tests/unreached.json の免除
// （unreached・state・env）と照らす。門は触らない。費用はほかの試験の file を 1 回走らせるぶん。
//   - Why the writer is checked: a test may call record() itself and write a row without passing the call site; it does not count
//     書き手で絞る理由: 試験が record() を直に呼んで書いた行は、呼び出し地点を通っていないので数えない
//   - The gates are read as text. The form is `record(d, "<decision>", "<rule>"`; a call whose arguments are not literals counts as "speaks"
//     but its branch cannot be read ／ 門は字面で読む。形は `record(d, "<結果>", "<枝>"`。引数がリテラルでない呼び出しは「名乗っている」に
//     数えるが、枝は読めない
//   - The tests read dist/claude-code (built by adapters/claude-code/build.mjs); this test does not build it
//     試験は dist/claude-code を読む（組み立ては adapters/claude-code/build.mjs）。この試験は組み立てない
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const HOOKS = join(REPO, "packages", "core", "hooks");
const PROBE = join(HERE, "probe", "tee.mjs");
const LIST = join(HERE, "unreached.json");
const SELF = basename(fileURLToPath(import.meta.url));

type Branch = [file: string, decision: string, rule: string];
const key = (b: readonly string[]): string => b.slice(0, 3).join("\t");
const gateFiles = (): string[] => readdirSync(HOOKS).filter((f) => f.endsWith(".mts")).sort();
const read = (f: string): string => readFileSync(join(HOOKS, f), "utf-8");

// ---- (1) The branches: record() call sites ／ 枝を数える ----
/** `[gate, decision, rule, line]`, and the calls whose arguments are not literals ／ 枝の一覧と、引数がリテラルでない呼び出し */
export function callSites(files: string[] = gateFiles(), src: (f: string) => string = read): { named: [string, string, string, number][]; opaque: [string, number, string][] } {
  const named: [string, string, string, number][] = [], opaque: [string, number, string][] = [];
  for (const f of files) {
    const s = src(f);
    for (const m of s.matchAll(/record\(d, ([^,()]+), ([^,()]+)[,)]/g)) {
      const [d, r] = [m[1], m[2]].map((x) => /^"([a-z_0-9]+)"$/.exec(x.trim()));
      const line = s.slice(0, m.index).split("\n").length;
      if (d && r) named.push([f, d[1], r[1], line]);
      else opaque.push([f, line, m[0].slice(0, 60)]);
    }
  }
  return { named, opaque };
}

//   The one readable form in which a gate splits on the platform ／ 門が platform で分ける、字面で読める唯一の形
const PLATFORM_IF = /if \(process\.platform === "[a-z0-9]+"\) \{/g;

/** The record() sites inside a platform block (they never pass on another platform). The block ends where the braces balance, so the else
 *  side is outside ／ platform の塊の中の record() の地点（ほかの platform では通らない）。塊の終わりは波括弧を数えて決める（else の側は外） */
export function platformGuarded(files: string[] = gateFiles(), src: (f: string) => string = read): Branch[] {
  const out = new Map<string, Branch>();
  for (const f of files) {
    const s = src(f);
    for (const m of s.matchAll(PLATFORM_IF)) {
      let depth = 1, i = m.index + m[0].length;
      while (depth && i < s.length) {
        depth += s[i] === "{" ? 1 : s[i] === "}" ? -1 : 0;
        i++;
      }
      for (const r of s.slice(m.index + m[0].length, i).matchAll(/record\(d, "([a-z_0-9]+)", "([a-z_0-9]+)"/g)) out.set(key([f, r[1], r[2]]), [f, r[1], r[2]]);
    }
  }
  return [...out.keys()].sort().map((k) => out.get(k)!);
}

/** Places that look at the platform outside that form (file, count); comment lines are skipped ／ 決まった形の外で platform を見ている所 */
export function platformLoose(files: string[] = gateFiles(), src: (f: string) => string = read): [string, number][] {
  const out: [string, number][] = [];
  for (const f of files) {
    const s = src(f).replace(/^\s*\/\/.*$/gm, "");
    const n = (s.match(/\bplatform\b/g) ?? []).length - (s.match(PLATFORM_IF) ?? []).length;
    if (n) out.push([f, n]);
  }
  return out;
}

// ---- (2) Run the other tests, copying the ledger lines with their writer ／ ほかの試験を走らせ、台帳を書き手つきで写す ----
/** Each other test file once, six at a time, with the collector. NODE_TEST_CONTEXT is taken out (inherited, a failing inner test returns 0)
 *  ほかの試験の file を 1 回ずつ、6 本ずつ同時に、収集器つきで走らせる。NODE_TEST_CONTEXT は外す（受け継ぐと中の試験が落ちても 0 を返す） */
function collect(tee: string): { failed: string[] } {
  const env: NodeJS.ProcessEnv = { ...process.env, RULE_TEE: tee, MAYNAE_LANG: "ja",
    NODE_OPTIONS: ((process.env.NODE_OPTIONS ?? "") + " --import=" + PROBE).trim() };
  delete env.NODE_TEST_CONTEXT;
  const files = readdirSync(HERE).filter((f) => f.endsWith(".ts") && f !== SELF).sort();
  const failed: string[] = [];
  for (let i = 0; i < files.length; i += 6) {
    const batch = files.slice(i, i + 6);
    const r = spawnSync("bash", ["-c", 'for f in "$@"; do node --test-reporter=dot "tests/$f" >/dev/null 2>&1 & done; s=0; for j in $(jobs -p); do wait $j || s=1; done; exit $s', "_", ...batch],
      { cwd: REPO, env, encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] });
    if (r.status !== 0) {
      //   Find which file failed by running the batch's files one by one ／ どの file が落ちたかを 1 本ずつ走らせて見る
      for (const f of batch) {
        const one = spawnSync("node", ["--test-reporter=dot", join("tests", f)], { cwd: REPO, env: { ...env, RULE_TEE: "" }, stdio: "ignore" });
        if (one.status !== 0) failed.push(f);
      }
      if (!failed.length) failed.push(`batch ${batch.join(",")}`);
    }
  }
  return { failed };
}

type Pair = [who: string, row: Record<string, unknown>];
/** The copied lines as [writer, ledger row]; broken lines are dropped but counted ／ 写した行。壊れた行は落とすが数える */
export function rows(tee: string): { good: Pair[]; broken: number } {
  const good: Pair[] = [];
  let broken = 0;
  if (!existsSync(tee)) return { good, broken };
  for (const raw of readFileSync(tee, "utf-8").split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    try {
      const w = JSON.parse(line);
      const row = JSON.parse(w.line);
      if (typeof row !== "object" || row === null) throw new Error("not a row");
      good.push([String(w.argv0 ?? "?"), row]);
    } catch { broken++; }
  }
  return { good, broken };
}

/** The passed (gate, decision, rule). The writer must be the gate (`<gate>.mts`), a broken copy of it (`broken_<gate>.mts`), or its own
 *  test calling it in the same process (`test_gate_<gate name without -guard>.ts`). byWriter=false is the negative control
 *  通った (門, decision, rule)。書き手は門・壊した門の写し・その門を同じ process で呼ぶ試験のどれか。byWriter=false は陰性対照 */
export function reached(pairs: Pair[], byWriter = true): Set<string> {
  const out = new Set<string>();
  for (const [who, row] of pairs) {
    const [h, d, r] = [row.hook, row.decision, row.rule];
    if (!(typeof h === "string" && h && typeof d === "string" && d && typeof r === "string" && r)) continue;
    const f = h + ".mts";
    if (byWriter && ![f, "broken_" + f, "test_gate_" + h.replace(/-guard$/, "") + ".ts"].includes(who)) continue;
    out.add(key([f, d, r]));
  }
  return out;
}

// ---- The checks that need no run ／ 走らせずに見る検査 ----
const { named, opaque } = callSites();
const branches = new Map(named.map(([f, d, r]) => [key([f, d, r]), [f, d, r] as Branch]));

test("reading branches: `record(d, \"decision\", \"rule\"`; a call with arguments that are not literals counts as unreadable", () => {
  const src: Record<string, string> = { "x-guard.mts": '// gate\nrecord(d, "deny", "a_b");\n  record(d, kind, "c");\nrecord(d, "pass", "no_target", { n: 1 });\n' };
  const got = callSites(["x-guard.mts"], (f) => src[f]);
  assert.deepEqual(got.named, [["x-guard.mts", "deny", "a_b", 2], ["x-guard.mts", "pass", "no_target", 4]]);
  assert.deepEqual(got.opaque.map(([f, l]) => [f, l]), [["x-guard.mts", 3]]);
});

test("branches in a platform block: only inside the fixed form, not the else side; a platform check in another form is counted", () => {
  const src: Record<string, string> = {
    "x-guard.mts": 'if (process.platform === "darwin") {\n  if (a) { record(d, "deny", "in_mac"); }\n} else {\n  record(d, "deny", "elsewhere");\n}\n// platform in a comment\n',
    "y-guard.mts": 'if (isDarwin(process.platform)) { record(d, "deny", "loose"); }\n',
  };
  const files = Object.keys(src).sort();
  assert.deepEqual(platformGuarded(files, (f) => src[f]), [["x-guard.mts", "deny", "in_mac"]]);
  assert.deepEqual(platformLoose(files, (f) => src[f]), [["y-guard.mts", 1]]);
});

test("counting passed branches: only when the writer is the gate, a broken copy of it, or its own test; a row a test wrote itself does not count", () => {
  const row = (rule: string) => ({ hook: "x-guard", decision: "deny", rule });
  const pairs: Pair[] = [["x-guard.mts", row("a")], ["broken_x-guard.mts", row("b")], ["test_gate_x.ts", row("c")], ["drv.mts", row("z")], ["x-guard.mts", { hook: "x-guard" }]];
  assert.deepEqual([...reached(pairs)].sort(), ["a", "b", "c"].map((r) => key(["x-guard.mts", "deny", r])));
  assert.equal(reached(pairs, false).size, 4);
});

//   The floor: if listing breaks and finds nothing, every check below goes green ／ 床: 列挙が壊れて 0 件になると、下の検査は全部緑になる
const gates = new Set(gateFiles());
test("every gate names its passing points in the ledger (a call with non-literal arguments counts)", () => {
  const speaks = new Set([...named.map(([f]) => f), ...opaque.map(([f]) => f)]);
  assert.ok(gates.size >= 20, `${gates.size} gates`);
  assert.deepEqual([...gates].filter((f) => !speaks.has(f)).sort(), [], "gates that never call record()");
});

test("at most one gate has no readable branch (more, and this check silently sees fewer branches)", () => {
  const lit = new Set(named.map(([f]) => f));
  const only = [...gates].filter((f) => !lit.has(f)).sort();
  assert.ok(only.length <= 1, `${only.length} unreadable: ${JSON.stringify(only)}`);
});

test("the branch listing is alive (below 100, suspect the listing)", (t) => {
  t.diagnostic(`call sites ${named.length + opaque.length} / branches ${branches.size} / non-literal ${opaque.length}`);
  assert.ok(branches.size >= 100, `${branches.size} branches; the way record() is written may have changed`);
});

// ---- The exemptions (tests/unreached.json) ／ 名簿 ----
//   Three lists, split by "can a test make it?": `unreached` (not passed anywhere; red both ways), `state` (a test can make it; the work is to
//   empty it), `env` (cannot; the gate splits on the platform) ／ 欄は 3 つ。分ける軸は「試験で作れるか」
interface Item { file?: string; decision?: string; rule?: string; kind?: string; why?: string }
const want = JSON.parse(readFileSync(LIST, "utf-8")) as Record<string, unknown>;
const items = (k: string): Item[] => (Array.isArray(want[k]) ? (want[k] as Item[]) : []);
const trip = (k: string): Set<string> => new Set(items(k).map((x) => key([String(x.file), String(x.decision), String(x.rule)])));
const listed = trip("unreached"), stated = trip("state"), envd = trip("env");
const exempt = new Set([...stated, ...envd]);
const KIND: Record<string, string> = { state: "depends on the state of the work", env: "the gate splits on the platform" };

test("each exemption's `kind` matches its list (`state` → depends on the state of the work / `env` → the gate splits on the platform)", () => {
  const bad = Object.entries(KIND).flatMap(([k, w]) => items(k).filter((x) => x.kind !== w).map((x) => [k, x.file, x.rule, x.kind]));
  assert.deepEqual(bad, []);
});

for (const [k, capk] of [["unreached", "unreached_max"], ["state", "state_max"], ["env", "env_max"]] as const) {
  test(`\`${k}\` is within its cap (the list holds the cap; to raise it, write why in \`_why\`)`, (t) => {
    const n = items(k).length, cap = want[capk];
    t.diagnostic(`${k}: ${n} / cap ${cap}`);
    assert.ok(typeof cap === "number" && n <= cap, `${k} has ${n}, over the cap ${cap}`);
  });
}

test("every item in the list has a `why`", () => {
  const all = ["unreached", "state", "env"].flatMap((k) => items(k));
  assert.ok(all.length >= 1, "the list was not read");
  assert.deepEqual(all.filter((x) => !(x.why ?? "").trim()).map((x) => [x.file, x.rule]), []);
});

test("a branch in a platform block is in `env`, and every `env` branch is in a platform block", (t) => {
  const pg = platformGuarded();
  t.diagnostic(`${pg.length} sites in a platform block`);
  assert.deepEqual(pg.filter((b) => !envd.has(key(b))), [], "add to `env`");
  const pk = new Set(pg.map(key));
  assert.deepEqual([...envd].filter((k) => !pk.has(k)).sort(), [], "not in a platform block: move to `state`");
});

test("the gates split on the platform only in the fixed form (`if (process.platform === \"…\") {`)", () => {
  assert.deepEqual(platformLoose(), []);
});

test("every branch in the list is in the gates (if gone, delete or rewrite it)", (t) => {
  t.diagnostic(`listed ${listed.size} + exempt ${exempt.size}`);
  assert.deepEqual([...listed, ...exempt].filter((k) => !branches.has(k)).sort(), []);
});

// ---- The checks that need the run (once, shared) ／ 走らせて見る検査（1 回だけ走らせて使い回す） ----
const td = mkdtempSync(join(tmpdir(), "reach-"));
after(() => rmSync(td, { recursive: true, force: true }));
interface Run { failed: string[]; pairs: Pair[]; broken: number; got: Set<string>; loose: Set<string> }
let memo: Run | null = null;
function theRun(): Run {
  if (!memo) {
    const tee = join(td, "tee.jsonl");
    const r = collect(tee);
    const { good, broken } = rows(tee);
    memo = { ...r, pairs: good, broken, got: reached(good), loose: reached(good, false) };
  }
  return memo;
}

test("the other tests stay green under the collector", () => {
  assert.deepEqual(theRun().failed, []);
});

test("the collector works (more than 500 lines copied)", () => {
  const r = theRun();
  assert.ok(r.pairs.length > 500, `only ${r.pairs.length} lines (broken ${r.broken}); suspect NODE_OPTIONS or RULE_TEE`);
});

test("the writer check works (negative control: fewer branches with it than without)", () => {
  const r = theRun();
  assert.ok([...r.loose].some((k) => !r.got.has(k)), `${r.loose.size} → ${r.got.size}`);
});

//   The main checks, each direction on its own ／ 本体。両方向を別々に言う
test("no branch outside the list has stopped being passed (add a test, or list it with a reason)", (t) => {
  const r = theRun();
  t.diagnostic(`passed ${[...branches.keys()].filter((k) => r.got.has(k)).length} of ${branches.size}`);
  const newly = [...branches.keys()].filter((k) => !r.got.has(k) && !listed.has(k) && !exempt.has(k)).sort();
  assert.deepEqual(newly.map((k) => k.split("\t")), [], `${newly.length}`);
});

test("a listed branch that is now passed is taken out of the list (the list only shrinks)", () => {
  const r = theRun();
  const gone = [...listed].filter((k) => r.got.has(k)).sort();
  assert.deepEqual(gone.map((k) => k.split("\t")), [], `${gone.length} passed; take them out`);
});
