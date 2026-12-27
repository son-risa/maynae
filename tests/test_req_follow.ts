// CI names a gate's code that changed alone; the check is req-tools' drift.ts --pr / 門のコードだけが変わった PR を CI が名指す。検査は req-tools の drift.ts --pr
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
type Unit = { code: string; name: string; ifFile?: string; needs: { promise?: unknown; requirement?: unknown[]; page?: string[] } };

test("follow.json: **赤で止める形で、門・共有の部品・受け口・配線のどの file も、約束・要件・英日の頁の 3 つを求める**", () => {
  const c = JSON.parse(readFileSync(join(ROOT, ".vicara/follow.json"), "utf-8")) as { mode: string; units: Unit[] };
  assert.equal(c.mode, "fail");
  //   The first unit whose pattern matches (and whose gate page is there) takes the file / 当たった最初の組が、その file を受け持つ
  const unit = (f: string): string | undefined => {
    for (const u of c.units) {
      const m = new RegExp(u.code, "u").exec(f);
      const fill = (s: string) => s.replace(/\$(\d)/gu, (_, i) => m![Number(i)] ?? "");
      if (m && (!u.ifFile || existsSync(join(ROOT, fill(u.ifFile))))) return fill(u.name);
    }
    return undefined;
  };
  const files = globSync(["packages/core/hooks/**/*.{mts,json}", "adapters/*/hooks/**/*.{mts,json}"], { cwd: ROOT });
  assert.ok(files.length > 30, String(files.length));
  for (const f of files) assert.ok(unit(f), f);
  assert.equal(unit("packages/core/hooks/push-guard.mts"), "push-guard");
  assert.equal(unit("packages/core/hooks/lib/gate.mts"), "shared");
  assert.equal(unit("adapters/claude-code/hooks/registry.json"), "shared");
  assert.equal(unit("tests/test_req_follow.ts"), undefined);
  for (const u of c.units) {
    assert.ok(u.needs.promise && u.needs.requirement?.length === 2, u.name);
    assert.equal(u.needs.page?.length, 2, u.name);
  }
  //   A gate's own requirement and its own two pages, not any gate's / その門の要件と、その門の英日の頁（どの門の物でもよい、ではない）
  const gate = c.units.find((u) => u.name === "$1")!;
  assert.deepEqual(gate.needs.requirement!.map((r) => (r as { where?: unknown }).where), [{ gate: "$1" }, { from: "gate:$1" }]);
  for (const u of c.units) {
    const fits = (f: string) => u.needs.page!.map((p) => new RegExp(p.replaceAll("$1", "push-guard"), "u").test(f));
    assert.deepEqual([fits("docs/gates/push-guard.md"), fits("docs/gates/push-guard_ja.md")], [[true, false], [false, true]], u.name);
  }
});

test("follow.json: **約束の文が変わったのに、的で結ばれた file が変わらない PR も赤にする**", () => {
  assert.equal((JSON.parse(readFileSync(join(ROOT, ".vicara/follow.json"), "utf-8")) as { textNeedsCode?: unknown }).textNeedsCode, true);
});

test("CI: **PR のたびに、履歴を全部取ってから、版を決めた req-tools の drift.ts --pr を走らせる**（浅い clone では比べる先が無い）", () => {
  const yml = readFileSync(join(ROOT, ".github/workflows/test.yml"), "utf-8");
  assert.match(yml, /fetch-depth: 0\n/u);
  const step = yml.split("- name: requirements follow the code\n")[1] ?? "";
  assert.match(step, /^\s+if: github\.event_name == 'pull_request'\n/u);
  assert.match(step, /\n\s+run: node "\$RUNNER_TEMP\/req-tools\/drift\.ts" --pr "origin\/\$\{GITHUB_BASE_REF\}" --root \.\n/u);
  assert.match(yml.split("- name: fetch req-tools\n")[1] ?? "", /^\s+run: \|\n[^#]*?\n\s+REQ_TOOLS: [0-9a-f]{40}\n/u);
});

test("CI: **台帳の全体を、走った試験の名と照らす**（台帳に無い試験の数には上限が在り、増えれば赤）", () => {
  const yml = readFileSync(join(ROOT, ".github/workflows/test.yml"), "utf-8");
  const step = (yml.split("- name: the ledger fits the tests that ran\n")[1] ?? "").split("\n")[0];
  assert.match(step, /^\s+run: env -u NODE_TEST_CONTEXT node "\$RUNNER_TEMP\/req-tools\/drift\.ts" --config \.vicara\/drift\.json --root \. --ledger \.vicara\/ledger /u);
  const c = JSON.parse(readFileSync(join(ROOT, ".vicara/drift.json"), "utf-8")) as { runners: Record<string, { list: string[]; line: string }>; unboundMax?: { tests?: number } };
  assert.match(c.runners.node.list.join(" "), /\.vicara\/node-tap\.sh/u);
  assert.equal(typeof c.unboundMax?.tests, "number");
  //   A skipped test did not run, and a list cut off in the middle is not the list / 飛ばした試験は走っていない。途中で切れた一覧は一覧でない
  const line = new RegExp(c.runners.node.line, "u");
  assert.deepEqual(["ok 1 - a # b", "ok 2 - a # TODO later", "ok 3 - a # SKIP", "not ok 4 - a"].map((l) => line.exec(l)?.[1]), ["a # b", "a", undefined, undefined]);
  assert.match(c.runners.node.list.join(" "), /set -o pipefail;/u);
});

test("走った試験の一覧: **結果の行が試験の数より少ない file があれば、走行を緑と読ませない**（標準出力を拾う試験が、ほかの試験の行を飲み込んだ形）", () => {
  const d = mkdtempSync(join(tmpdir(), "node-tap-"));
  try {
    for (const x of [".vicara", "adapters/claude-code", "tests"]) mkdirSync(join(d, x), { recursive: true });
    writeFileSync(join(d, "adapters/claude-code/build.mjs"), "");
    const run = (body: string): { status: number | null; out: string } => {
      writeFileSync(join(d, "tests/t.ts"), body);
      const r = spawnSync("bash", [join(ROOT, ".vicara/node-tap.sh")], { cwd: d, encoding: "utf-8" });
      return { status: r.status, out: r.stdout };
    };
    const whole = run('import { test } from "node:test";\ntest("a", () => {});\ntest("b", () => {});\n');
    assert.equal(whole.status, 0);
    assert.match(whole.out, /^# tests 2$/mu);
    //   One result line is printed by hand as the swallowed form: the count says 2, one line is there / 数は 2、行は 1 の形
    const cut = run('console.log("ok 1 - a\\n# tests 2\\n# fail 0");\n');
    assert.equal(cut.status, 1);
    assert.match(cut.out, /^# died: t\.ts$/mu);
    assert.doesNotMatch(cut.out, /^# (?:tests|fail) /mu);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
