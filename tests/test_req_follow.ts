// docs/requirements/check-follow.mts: a gate's code cannot change alone / 門のコードだけが変わる PR を通さない
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { check, main } from "../docs/requirements/check-follow.mts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const HOOK = "packages/core/hooks/a-guard.mts";
const PAGES = ["docs/gates/a-guard.md", "docs/gates/a-guard_ja.md"];
const P = ".vicara/ledger/promises.json", R = "docs/requirements/data/rules.json", D = "docs/requirements/data/details.json";
const BASE: Record<string, string> = {
  "docs/gates/a-guard.md": "a", "docs/gates/a-guard_ja.md": "a", "docs/gates/b-guard.md": "b",
  [P]: JSON.stringify({ "PRM-1": { text: "x" } }),
  [R]: JSON.stringify({ rules: [{ id: "R-1", gate: "a-guard", when: "x" }, { id: "R-2", gate: "b-guard", when: "x" }] }),
  [D]: JSON.stringify({ RD: [{ id: "RD-1", from: ["gate:a-guard"], en: "x" }, { id: "RD-2", from: ["gate:b-guard"], en: "x" }] }),
};
const run = (changed: string[], head: Record<string, string>, msg = "") =>
  check(changed, (rev, path) => (rev === "head" ? { ...BASE, ...head } : BASE)[path] ?? null, msg).map((m) => `${m.gate}: ${m.kinds.join(" ")}`);
const newPromise = { [P]: JSON.stringify({ "PRM-1": { text: "x" }, "PRM-2": { text: "y" } }) };
const rule = (id: string) => ({ [R]: BASE[R].replace(`"id":"${id}"`, `"new":1,"id":"${id}"`) });

test("check-follow: **門のコードだけが変わった枝は、約束・要件・頁の 3 つとも名指す**", () => {
  assert.deepEqual(run([HOOK], {}), ["a-guard: promise requirement page"]);
});

test("check-follow: **約束・その門の要件・英日の頁がそろって変われば通す**（要件は判定の行でも要件詳細でもよい）", () => {
  assert.deepEqual(run([HOOK, P, R, ...PAGES], { ...newPromise, ...rule("R-1") }), []);
  assert.deepEqual(run([HOOK, P, D, ...PAGES], { ...newPromise, [D]: BASE[D].replace('"en":"x"', '"en":"y"') }), []);
});

test("check-follow: **ほかの門の要件が変わっても、その門の要件が変わったとは数えない**", () => {
  assert.deepEqual(run([HOOK, P, R, ...PAGES], { ...newPromise, ...rule("R-2") }), ["a-guard: requirement"]);
});

test("check-follow: **頁は英日の両方が変わって初めて数える**", () => {
  assert.deepEqual(run([HOOK, P, R, PAGES[0]], { ...newPromise, ...rule("R-1") }), ["a-guard: page"]);
});

test("check-follow: **共有の部品と受け口は、どの門の物でもよいが 3 つとも要る**。門でない file だけの枝は見ない", () => {
  assert.deepEqual(run(["packages/core/hooks/lib/gate.mts"], {}), ["shared: promise requirement page"]);
  assert.deepEqual(run(["adapters/claude-code/hooks/dispatch.mts", P, R, ...PAGES], { ...newPromise, ...rule("R-2") }), []);
  assert.deepEqual(run(["adapters/claude-code/hooks/registry.json"], {}), ["shared: promise requirement page"]);
  assert.deepEqual(run(["README.md", "tests/test_a.ts"], {}), []);
});

test("check-follow: **動きが変わらない理由を commit 文に書いた種類だけを外す**（理由の無い行・短い理由・別の門の行は数えない）", () => {
  assert.deepEqual(run([HOOK], {}, "x\n\nNo-Change: a-guard all: renamed a local variable only"), []);
  assert.deepEqual(run([HOOK], {}, "No-Change: a-guard page: the message text is the same"), ["a-guard: promise requirement"]);
  for (const bad of ["No-Change: a-guard all:", "No-Change: a-guard all: same", "No-Change: b-guard all: renamed a local variable only",
    "No-Change: a-guard all:\n\nCo-Authored-By: Someone <someone@example.invalid>"])
    assert.deepEqual(run([HOOK], {}, bad), ["a-guard: promise requirement page"], bad);
});

test("check-follow: **入口は、そろえば rc 0・抜ければ rc 1・比べる先が無ければ rc 2**（見られないことを通ったと読まない）", () => {
  const d = mkdtempSync(join(tmpdir(), "follow-"));
  const git = (...a: string[]) => execFileSync("git", ["-C", d, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "core.hooksPath=/dev/null", ...a], { stdio: "pipe" });
  const put = (f: string, t: string) => { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), t); };
  const log = console.log, err = console.error;
  console.log = console.error = () => {};
  try {
    git("init", "-q", "-b", "main");
    for (const [f, t] of Object.entries(BASE)) put(f, t);
    put(HOOK, "1");
    git("add", "."); git("commit", "-qm", "base"); git("checkout", "-qb", "work");
    put(HOOK, "2"); git("commit", "-qam", "change");
    assert.equal(main(["--base", "main"], d), 1);
    assert.equal(main(["--base", "no-such-ref"], d), 2);
    git("commit", "-q", "--allow-empty", "-m", "note", "-m", "No-Change: a-guard all: renamed a local variable only");
    assert.equal(main(["--base", "main"], d), 0);
  } finally { console.log = log; console.error = err; rmSync(d, { recursive: true, force: true }); }
});

test("check-follow: **CI が PR のたびに、履歴を全部取ってから走らせる**（浅い clone では比べる先が無い）", () => {
  const yml = readFileSync(join(ROOT, ".github/workflows/test.yml"), "utf-8");
  assert.match(yml, /fetch-depth: 0\n/u);
  assert.match(yml, /if: github\.event_name == 'pull_request'\n\s+run: node docs\/requirements\/check-follow\.mts --base "origin\/\$\{GITHUB_BASE_REF\}"\n/u);
});
