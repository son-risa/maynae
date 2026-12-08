// The review bodies' contracts that the gates read (moved from the contract test's wiring checks, 2026-12-04).
// 門が読む、査読の体の契約（契約試験の配線の検査から移した、2026-12-04）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

//   Start from a clean environment: no knob of the session that runs the tests leaks in; the language is fixed /
//   試験を走らせる側の摘みを持ち込まない。言語は固定する
for (const k of Object.keys(process.env)) if (/^(MAYNAE_|CLAUDE_)/.test(k) || k === "NODE_TEST_CONTEXT") delete process.env[k];
process.env.MAYNAE_LANG = "ja";

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
const AGENTS = join(PLUGIN, "agents");
const read = (p: string): string => readFileSync(p, "utf-8");
//   drafter left maynae on 2026-12-06 (it drafts candidates for a product's own checks; kept private). body-guard still keeps a
//   body named drafter from tools, for a product that brings its own / drafter は 2026-12-06 に maynae から外した。body-guard は
//   drafter という名前の体を道具ゼロのまま見る（自前で持つ製品のため）
const BODIES = ["blind-reader", "clusterer", "gatekeeper", "peer", "replicator"];

//   body-guard and payload-guard find a body by its name (namespace + name), so the file's name: line must be the file's name
//   body-guard と payload-guard は体を名前（名前空間＋名前）で見分けるので、file の name: の行は file の名前と同じであること
test("体: **5 体が在り、name: の行が file の名前と同じ**", () => {
  const bad = BODIES.filter((b) => {
    const p = join(AGENTS, `${b}.md`);
    return !existsSync(p) || !new RegExp(`^---\\nname: ${b}\\n`, "u").test(read(p));
  });
  assert.deepEqual(bad, []);
});
const GK = join(AGENTS, "gatekeeper.md");
test("門番が **VERDICT: の行**を出す契約になっている", () => {
  assert.ok(existsSync(GK) && read(GK).includes("VERDICT:"), "無いと判定を照合できず、査読者も追試者も起動できない");
});
test("門番の段 1: **設計のレンズを主張に混ぜない**（レンズごとに別の体へ。混ざっていたら名指しして起こさない）", () => {
  assert.ok(read(GK).includes("**a design lens is a point of contention of its own**"),
    "2026-11-03 の頼み。レンズ 9 本を主張に入れて門番が 2 回 NO_LAUNCH");
});
