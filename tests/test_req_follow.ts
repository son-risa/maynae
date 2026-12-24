// CI names a gate's code that changed alone; the check is req-tools' drift.ts --pr / 門のコードだけが変わった PR を CI が名指す。検査は req-tools の drift.ts --pr
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, globSync, readFileSync } from "node:fs";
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

test("CI: **PR のたびに、履歴を全部取ってから、版を決めた req-tools の drift.ts --pr を走らせる**（浅い clone では比べる先が無い）", () => {
  const yml = readFileSync(join(ROOT, ".github/workflows/test.yml"), "utf-8");
  assert.match(yml, /fetch-depth: 0\n/u);
  const step = yml.split("- name: requirements follow the code\n")[1] ?? "";
  assert.match(step, /^\s+if: github\.event_name == 'pull_request'\n/u);
  assert.match(step, /\n\s+node "\$RUNNER_TEMP\/req-tools\/drift\.ts" --pr "origin\/\$\{GITHUB_BASE_REF\}" --root \.\n/u);
  assert.match(step, /\n\s+REQ_TOOLS: [0-9a-f]{40}\n/u);
});
