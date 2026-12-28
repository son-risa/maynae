// CI names a gate's code that changed alone; the check is req-tools' drift.ts --pr / 門のコードだけが変わった PR を CI が名指す。検査は req-tools の drift.ts --pr
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { MAC_ONLY, markOf, rowsOn } from "../.vicara/node-slice.mts";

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

//   The gate job's own shell line is taken out of the yml and run, so the rule and not its wording is checked / まとめの job の行を取り出して走らせる
test("CI: **関わる的の変異試験が落ちたか飛ばされた PR は、保護が求める検査 `test` が赤になる**（main への push では全件の試験だけで決まる）", () => {
  const yml = readFileSync(join(ROOT, ".github/workflows/test.yml"), "utf-8");
  const job = yml.split("\n  test:\n")[1] ?? "";
  assert.match(job, /^\s+needs: \[suite, mutation\]\n\s+if: always\(\)\n/u);
  assert.match(job, /SUITE: \$\{\{ needs\.suite\.result \}\}\n\s+MUTATION: \$\{\{ needs\.mutation\.result \}\}/u);
  const body = (/- run: \|\n((?: {10}.*\n)+)/u.exec(job)?.[1] ?? "").replace(/^ {10}/gmu, "");
  const rc = (SUITE: string, MUTATION: string, GITHUB_EVENT_NAME: string) =>
    spawnSync("bash", ["-e", "-c", body], { env: { ...process.env, SUITE, MUTATION, GITHUB_EVENT_NAME } }).status;
  assert.deepEqual(["failure", "cancelled", "skipped"].map((r) => rc("success", r, "pull_request")), [1, 1, 1]);
  assert.deepEqual([rc("failure", "success", "pull_request"), rc("skipped", "success", "pull_request"), rc("failure", "skipped", "push")], [1, 1, 1]);
  assert.deepEqual([rc("success", "success", "pull_request"), rc("success", "skipped", "push")], [0, 0]);
  const mut = yml.split("\n  mutation:\n")[1]?.split("\n  test:\n")[0] ?? "";
  assert.match(mut, /^\s+if: \$\{\{ github\.event_name == 'pull_request' \}\}\n/u);
  assert.match(mut, /\n\s+node \.vicara\/node-slice\.mts --pick "origin\/\$\{GITHUB_BASE_REF\}" --shard "\$SHARD\/4" --out "\$RUNNER_TEMP\/keys\.txt"\n/u);
  assert.match(mut, /\n\s+run: node vicara\/packages\/core\/bin\/run-mutation\.ts --repo repo --only-keys "\$RUNNER_TEMP\/keys\.txt" --production -j \d+\n/u);
  assert.match(mut, /\n\s+shard: \[1, 2, 3, 4\]\n/u);
  assert.doesNotMatch(mut, /continue-on-error|\|\| true/u);
});

const pickRepo = (body: (d: string, sh: (...a: string[]) => void, pick: (shard?: string) => { status: number | null; keys: string[]; err: string }) => void): void => {
  const d = mkdtempSync(join(tmpdir(), "node-pick-test-"));
  try {
    const sh = (...a: string[]): void => { const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a], { cwd: d, encoding: "utf-8" }); assert.equal(r.status, 0, r.stderr); };
    for (const x of [".vicara/ledger", "adapters/claude-code", "tests/scenes", "src"]) mkdirSync(join(d, x), { recursive: true });
    for (const f of ["node-tap.sh", "node-slice.mts"]) writeFileSync(join(d, ".vicara", f), readFileSync(join(ROOT, ".vicara", f)));
    writeFileSync(join(d, "adapters/claude-code/build.mjs"), "");
    for (const f of ["a", "b", "c"]) writeFileSync(join(d, `src/${f}.txt`), f);
    writeFileSync(join(d, "tests/scenes/s.json"), "{}");
    //   The name is put together at run time: reading the file's text would not find it / 名は走るときに組み立てる。file の字を探しても見つからない
    writeFileSync(join(d, "tests/a.ts"), 'import { test } from "node:test";\nimport assert from "node:assert/strict";\nfor (const n of ["x"]) test(`a: ${n} holds`, () => { assert.ok(1); });\n');
    writeFileSync(join(d, "tests/b.ts"), 'import { test } from "node:test";\n// reads s.json\ntest("b: holds", () => {});\n');
    writeFileSync(join(d, ".vicara/ledger/tests.json"), JSON.stringify({ "TST-1": { name: "a: x holds" }, "TST-2": { name: "b: holds" } }));
    writeFileSync(join(d, ".vicara/ledger/mutations.json"), JSON.stringify([{ key: "ka", file: "src/a.txt", expect_red: ["TST-1"] }, { key: "kb", file: "src/b.txt", expect_red: ["TST-2"] }]));
    sh("init", "-q", "-b", "main"); sh("add", "-A"); sh("commit", "-qm", "0"); sh("checkout", "-qb", "work");
    body(d, sh, (shard = "1/1") => {
      const out = join(d, "..", `${d.split("/").pop()}.keys`);
      rmSync(out, { force: true });
      const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
      const r = spawnSync("node", [".vicara/node-slice.mts", "--pick", "main", "--shard", shard, "--out", out], { cwd: d, encoding: "utf-8", env });
      const keys = existsSync(out) ? readFileSync(out, "utf-8").split("\n").filter(Boolean) : ["(no file)"];
      rmSync(out, { force: true });
      return { status: r.status, keys, err: r.stderr };
    });
  } finally { rmSync(d, { recursive: true, force: true }); }
};

test("的の選び方: **中身を抜いた試験を狙う的を選ぶ**（コードは変わらず、試験は緑のまま。名を走るときに組み立てる試験も、場面の file だけの直しも）", () => {
  pickRepo((d, sh, pick) => {
    writeFileSync(join(d, "tests/a.ts"), readFileSync(join(d, "tests/a.ts"), "utf-8").replace("assert.ok(1);", ""));
    sh("commit", "-qam", "1");
    assert.deepEqual(pick(), { status: 0, keys: ["ka"], err: "" });
    writeFileSync(join(d, "tests/scenes/s.json"), "[]");
    sh("commit", "-qam", "2");
    assert.deepEqual(pick().keys, ["ka", "kb"]);
    assert.deepEqual([pick("1/2").keys, pick("2/2").keys], [["ka"], ["kb"]]);
    //   Marked todo, an emptied test passes the suite and the follow check as well / todo の印を付けた空の試験は、全件の試験も追従の確かめも通る
    for (const mark of ["todo", "skip"]) {
      sh("checkout", "-q", "main"); sh("checkout", "-qb", mark);
      writeFileSync(join(d, "tests/a.ts"), readFileSync(join(d, "tests/a.ts"), "utf-8").replace("() => { assert.ok(1); }", `{ ${mark}: true }, () => {}`));
      sh("commit", "-qam", mark);
      assert.deepEqual(pick(), { status: 0, keys: ["ka"], err: "" });
    }
  });
});

test("的の選び方: **直した file の的と、足したか書き換えた的を選び、関わらない的は選ばない**", () => {
  pickRepo((d, sh, pick) => {
    writeFileSync(join(d, "src/c.txt"), "cc");
    sh("commit", "-qam", "1");
    assert.deepEqual(pick(), { status: 0, keys: [], err: "" });
    writeFileSync(join(d, "src/b.txt"), "bb");
    sh("commit", "-qam", "2");
    assert.deepEqual(pick().keys, ["kb"]);
    const f = join(d, ".vicara/ledger/mutations.json");
    writeFileSync(f, JSON.stringify([...JSON.parse(readFileSync(f, "utf-8")), { key: "kc", file: "src/a.txt", find: "a", expect_red: ["TST-1"] }]));
    sh("commit", "-qam", "3");
    assert.deepEqual(pick().keys, ["kb", "kc"]);
    //   The key stays the same: only the content tells / 鍵はそのまま。中身を見ないと分からない
    const rows = [{ key: "ka", file: "src/a.txt", expect_red: ["TST-1"] }, { key: "kb", file: "src/b.txt", expect_red: ["TST-2"] }];
    for (const [i, more] of [{ find: "x" }, { replace: "y" }, { expect_red: ["TST-2"] }, { exact: true }, { equivalent: "the same behaviour" }].entries()) {
      sh("checkout", "-q", "main"); sh("checkout", "-qb", `same-key-${i}`);
      writeFileSync(f, JSON.stringify([{ ...rows[0], ...more }, rows[1]]));
      sh("commit", "-qam", "same key");
      assert.deepEqual(pick().keys, ["ka"]);
    }
    sh("checkout", "-q", "main"); sh("checkout", "-qb", "renamed");
    const t = join(d, ".vicara/ledger/tests.json");
    writeFileSync(t, readFileSync(t, "utf-8").replace("b: holds", "a: x holds"));
    sh("commit", "-qam", "the id now names another test");
    assert.deepEqual(pick().keys, ["kb"]);
  });
});

test("的の選び方: **分からない所が在れば 2 で終わり、一覧を書かない**（終わりまで走らない試験の file・在りかの無い比べる先・鍵の無い的）", () => {
  pickRepo((d, sh, pick) => {
    sh("branch", "-m", "main", "gone");
    assert.deepEqual([pick().status, pick().keys], [2, ["(no file)"]]);
    sh("branch", "-m", "gone", "main");
    writeFileSync(join(d, "tests/a.ts"), "process.exit(0);\n");
    sh("commit", "-qam", "1");
    const died = pick();
    assert.deepEqual([died.status, died.keys], [2, ["(no file)"]]);
    assert.match(died.err, /did not run to its end/u);
    sh("checkout", "-q", "main"); sh("checkout", "-qb", "nokey");
    //   The runner trims the lines of the list, so a key with a space would match nothing / 走らせ役は行の前後の空白を削るので、空白の在る鍵はどの的にも当たらない
    for (const key of [undefined, "ka "]) {
      writeFileSync(join(d, ".vicara/ledger/mutations.json"), JSON.stringify([{ key, file: "src/a.txt", expect_red: ["TST-1"] }]));
      sh("commit", "-qam", "2");
      assert.deepEqual([pick().status, pick().keys], [2, ["(no file)"]]);
    }
  });
});

test("的の選び方: **Linux で当てない的は、中身の指紋と理由を名指した物だけで、どれも今の台帳に在る**", () => {
  const rows = JSON.parse(readFileSync(join(ROOT, ".vicara/ledger/mutations.json"), "utf-8")) as Parameters<typeof markOf>[0][];
  const marks = new Set(rows.map(markOf));
  //   `equivalent` lets a target pass while its test stays green / `equivalent` を書いた的は、試験が緑のままで合格になる
  assert.deepEqual(rows.filter((r) => r.equivalent !== undefined).map((r) => r.key), []);
  for (const [k, why] of Object.entries(MAC_ONLY)) assert.ok(marks.has(k) && why.length > 20, k);
  //   A count on purpose: one more target left out is a decision, and changes this line too / 数はわざと固定。当てない的を足すのは決めなので、この行も変える
  assert.equal(Object.keys(MAC_ONLY).length, 1);
});

test("CI: **的の全件の走行は、週 1 回と手で押したときに走る**（macOS だけで働く規則の的は、macOS の走行機が当てる）", () => {
  const yml = readFileSync(join(ROOT, ".github/workflows/mutation.yml"), "utf-8");
  assert.match(yml, /\non:\n  schedule:\n    - cron: '\d+ \d+ \* \* [0-6]'[^\n]*\n  workflow_dispatch:\n/u);
  const job = yml.split("\n  shard:\n")[1]?.split("\n  merge:\n")[0] ?? "";
  assert.match(job, /^    runs-on: \$\{\{ matrix\.os \|\| 'ubuntu-latest' \}\}\n/u);
  assert.match(job, /\n        shard: \[1, 2, 3, 4, 5, 6, 7, 8\]\n        include:\n          - shard: mac\n            os: macos-\d+\n/u);
  //   The step's own lines are taken out of the yml and run, so what it asks for and not its wording is checked / 段の行を取り出して走らせる
  const lines = /\n( {10}part=.*\n)( {10}out=.*\n)( {10}\(cd repo .*\n)/u.exec(job)?.slice(1).join("") ?? "";
  const asked = (SHARD: string): string => {
    const d = mkdtempSync(join(tmpdir(), "full-run-test-"));
    try {
      mkdirSync(join(d, "repo")); mkdirSync(join(d, "bin"));
      writeFileSync(join(d, "bin/node"), '#!/bin/sh\necho "$@"\n', { mode: 0o755 });
      const r = spawnSync("bash", ["-e", "-c", lines], { cwd: d, encoding: "utf-8", env: { ...process.env, SHARD, PATH: `${join(d, "bin")}:${process.env.PATH}` } });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim().replace(/ \S+\/out\/keys\.txt$/u, " OUT");
    } finally { rmSync(d, { recursive: true, force: true }); }
  };
  assert.deepEqual([asked("3"), asked("mac")], [".vicara/node-slice.mts --all --shard 3/8 --out OUT", ".vicara/node-slice.mts --all --shard 1/1 --out OUT"]);
  assert.match(job, /\n          node vicara\/packages\/core\/bin\/run-mutation\.ts --repo repo --only-keys "\$PWD\/out\/keys\.txt" --production -j \d+ \\\n/u);
});

test("的の選び方: **全件の走行では、どの的も、Linux か macOS のどちらか片方の走行機がちょうど 1 度だけ当てる**", () => {
  const rows = JSON.parse(readFileSync(join(ROOT, ".vicara/ledger/mutations.json"), "utf-8")) as Parameters<typeof rowsOn>[0];
  const [mac, linux] = ["darwin", "linux"].map((p) => rowsOn(rows, p).map((r) => r.key!));
  assert.equal(mac.length, Object.keys(MAC_ONLY).length);
  assert.deepEqual([...mac, ...linux].sort(), rows.map((r) => r.key!).sort());
  assert.throws(() => rowsOn([{ file: "src/a.txt", expect_red: ["TST-1"] }], "linux"), /without a key/u);
  //   The command itself: the shards together hold every target of this machine, once / 命令そのもの。分けた分を合わせると、この機械の的がちょうど 1 度ずつ入る
  const d = mkdtempSync(join(tmpdir(), "node-all-test-"));
  try {
    const got = ["1/3", "2/3", "3/3"].flatMap((s, i) => {
      const out = join(d, `${i}.txt`);
      const r = spawnSync("node", [".vicara/node-slice.mts", "--all", "--shard", s, "--out", out], { cwd: ROOT, encoding: "utf-8" });
      assert.equal(r.status, 0, r.stderr);
      return readFileSync(out, "utf-8").split("\n").filter(Boolean);
    });
    assert.deepEqual(got.sort(), (process.platform === "darwin" ? mac : linux).sort());
  } finally { rmSync(d, { recursive: true, force: true }); }
});
