// The default state store (hooks/lib/gate.mts, fileState): a mark is replaced whole, so a gate that reads it while another process writes
// never sees it empty (2026-12-26: progress-guard read an emptied progress-judge mark as "no mark" and judged by the words).
// 既定の状態の置き場（hooks/lib/gate.mts の fileState）: 印は丸ごと入れ替わり、別の process が書いている間に読んでも空に見えない
// （2026-12-26: progress-guard が、空になった progress-judge の印を「印なし」と読み、語だけで判じた）。
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { closeSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

for (const k of Object.keys(process.env)) if (/^(MAYNAE_|CLAUDE_)/.test(k) || k === "NODE_TEST_CONTEXT") delete process.env[k];
const wk = mkdtempSync(join(tmpdir(), "state-store-"));
process.env.MAYNAE_STATE_DIR = wk;
after(() => { rmSync(wk, { recursive: true, force: true }); });
const LIB = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code", "hooks", "lib", "gate.mts");
const { fileState } = await import(LIB) as typeof import("../dist/claude-code/hooks/lib/gate.mts");

test("**state store: a mark is replaced whole; a reader that opened it before the write still reads the old text to the end / 印は丸ごと入れ替わる。書く前に開いた読み手は、古い中身を最後まで読める**", () => {
  for (const [name, put] of [
    ["write", () => fileState.write("f", "k.json", '{"new":1}')],
    ["update", () => fileState.update("f", "k.json", (old) => { assert.equal(old, '{"old":1}'); return '{"new":1}'; })],
  ] as const) {
    fileState.write("f", "k.json", '{"old":1}');
    const fd = openSync(join(wk, "f", "k.json"), "r");
    try {
      put();
      //   Written in place, this file would now be the new text: it had been emptied first / その場で書くと、開いた file は一度空になり新しい中身になる
      assert.equal(readFileSync(fd, "utf8"), '{"old":1}', name);
    } finally { closeSync(fd); }
    assert.equal(fileState.read("f", "k.json"), '{"new":1}', name);
    assert.deepEqual(readdirSync(join(wk, "f")), ["k.json"], name);
  }
});

test("**state store: a write that fails throws and leaves no unfinished file; list() does not name one left by a killed process / 書けなければ例外で、書きかけを残さない。止められた process の書きかけは list() に出ない**", () => {
  mkdirSync(join(wk, "g", "taken", "x"), { recursive: true });
  assert.throws(() => fileState.write("g", "taken", "t"));
  assert.deepEqual(readdirSync(join(wk, "g")), ["taken"]);
  writeFileSync(join(wk, "g", ".tmp-left"), "half");
  fileState.write("g", "a.json", "{}");
  assert.deepEqual(fileState.list("g"), ["a.json", "taken"]);
});
