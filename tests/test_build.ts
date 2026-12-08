// dist/claude-code, the Claude Code plugin kept in the repo, is exactly what adapters/claude-code/build.mjs writes from packages/ and
// adapters/claude-code/ (docs/design/harness-neutral.md, sections 5 and 7). A hand edit to the output, or a source change that was not
// built, turns this red.
// repo に置く Claude Code の plugin（dist/claude-code）は、adapters/claude-code/build.mjs が packages/ と adapters/claude-code/ から書く物と
// 1 字も違わない（設計の文書の 5 節と 7 節）。出力の手直しや、組み立て忘れの正本の変更はここで赤になる。
//
//     node --test tests/test_build.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BUILD = join("adapters", "claude-code", "build.mjs");

function run(root: string, ...args: string[]) {
  return spawnSync(process.execPath, [join(root, BUILD), ...args], { encoding: "utf8", cwd: root });
}

test("build: **dist/claude-code は組み立ての出力と 1 字も違わない**（--check が rc 0）", () => {
  const r = run(ROOT, "--check");
  assert.equal(r.status, 0, r.stderr || r.stdout);
  //   The check ran, not a script that did nothing and exited 0 / 何もせず rc 0 で終わったのでなく、確かめが走った
  assert.match(r.stdout, /^ok: dist\/claude-code is the build output \(\d+ files\)/u);
});

//   The check itself: in a copy, a hand edit to the output, a source change not built and an extra file in the output are each caught,
//   and building again makes the copy pass / 確かめ自体: 写しの中で、出力の手直し・組み立て忘れ・出力に余分な file を、それぞれ捕まえ、組み立て直せば通る
test("build: **出力の手直し・組み立て忘れ・余分な file を --check が捕まえ、組み立て直すと通る**", () => {
  const wk = mkdtempSync(join(tmpdir(), "maynae-build-"));
  try {
    for (const d of ["packages", "adapters", "dist"]) cpSync(join(ROOT, d), join(wk, d), { recursive: true });
    const cases: Array<[string, () => void, string]> = [
      ["hand edit / 手直し", () => writeFileSync(join(wk, "dist", "claude-code", "hooks", "lib", "gate.mts"), "// edited\n", { flag: "a" }), "changed hooks/lib/gate.mts"],
      ["not built / 組み立て忘れ", () => writeFileSync(join(wk, "packages", "core", "data", "gate_messages.json"), "\n", { flag: "a" }), "changed data/gate_messages.json"],
      ["extra file / 余分な file", () => writeFileSync(join(wk, "dist", "claude-code", "hooks", "stray.mts"), ""), "extra hooks/stray.mts"],
    ];
    for (const [why, spoil, said] of cases) {
      const before = run(wk, "--check");
      assert.ok(before.status === 0 && before.stdout.startsWith("ok: "), `before ${why}: the copy passes / 壊す前は通る: ${before.stderr}`);
      spoil();
      const r = run(wk, "--check");
      assert.equal(r.status, 1, `${why}: --check fails / 赤になる`);
      assert.ok(r.stderr.includes(said), `${why}: names the file / file を名指しする: ${r.stderr}`);
      assert.equal(run(wk).status, 0, `${why}: building again works / 組み立て直せる`);
    }
  } finally { rmSync(wk, { recursive: true, force: true }); }
});
