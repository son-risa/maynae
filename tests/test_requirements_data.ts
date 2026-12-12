// The requirements tables (docs/requirements/) against the code and against each other: the mechanisms table is what the wiring
// says, every gate has decision rows, and every id or file a table names exists.
// 要件の表（docs/requirements/）を、コードと、表どうしで照らす。仕組みの表は配線のとおり・どの門にも判定の行がある・
// 表が名指す id と file はすべて在る。
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

for (const k of Object.keys(process.env)) if (/^(MAYNAE_|CLAUDE_)/.test(k) || k === "NODE_TEST_CONTEXT") delete process.env[k];

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const REQ = join(ROOT, "docs", "requirements");
const DATA = join(REQ, "data");
const GATES_DOC = join(ROOT, "docs", "gates");
const json = (f: string): any => JSON.parse(readFileSync(join(DATA, f), "utf-8"));
const dataTexts = (): [string, string][] => readdirSync(DATA).filter((f) => f.endsWith(".json")).map((f) => [f, readFileSync(join(DATA, f), "utf-8")]);
const docTexts = (): [string, string][] => readdirSync(GATES_DOC).filter((f) => f.endsWith(".md")).map((f) => [f, readFileSync(join(GATES_DOC, f), "utf-8")]);

test("仕組みの表: **mechanisms.json は配線から作った物と同じ**（手で直していない）", async () => {
  const { build } = await import(join(REQ, "gen-mechanisms.mjs"));
  assert.deepEqual(json("mechanisms.json"), build(), "node docs/requirements/gen-mechanisms.mjs で作り直す");
});

test("判定の表: **registry の門はどれも判定の行を持ち**、行の門はどれも registry に在る（受け口 dispatch を除く）", () => {
  const mech = json("mechanisms.json");
  const wired = new Set<string>(mech.events.flatMap((e: any) => e.gates.map((g: any) => g.gate)));
  const rows: any[] = json("rules.json").rules;
  const ruled = new Set(rows.map((r) => r.gate));
  assert.deepEqual([...wired].filter((g) => !ruled.has(g)), [], "判定の行の無い門");
  assert.deepEqual([...ruled].filter((g) => g !== "dispatch" && !wired.has(g)), [], "registry に無い門の行");
  const ids = rows.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length, "R- の id の重なり");
});

test("前提: **表と門の頁が名指す P- はすべて premises.json に在る**", () => {
  const known = new Set<string>(json("premises.json").premises.map((p: any) => p.id));
  const missing: string[] = [];
  for (const [f, t] of [...dataTexts().filter(([f]) => f !== "premises.json"), ...docTexts()])
    for (const m of t.matchAll(/\bP-[A-Z0-9][A-Z0-9-]*[A-Z0-9]\b/g)) if (!known.has(m[0])) missing.push(`${f}: ${m[0]}`);
  assert.deepEqual([...new Set(missing)], []);
});

test("要件詳細: **from の gate: と R- と P- はすべて在る**", () => {
  const gates = new Set<string>(json("rules.json").rules.map((r: any) => r.gate));
  const rids = new Set<string>(json("rules.json").rules.map((r: any) => r.id));
  const pids = new Set<string>(json("premises.json").premises.map((p: any) => p.id));
  const bad: string[] = [];
  for (const d of json("details.json").RD)
    for (const f of d.from as string[]) {
      const ok = f.startsWith("gate:") ? gates.has(f.slice(5)) : f.startsWith("R-") ? rids.has(f) : f.startsWith("P-") ? pids.has(f) : false;
      if (!ok) bad.push(`${d.id}: ${f}`);
    }
  assert.deepEqual(bad, []);
});

test("引いた file: **表と門の頁が引く packages/・adapters/・tests/ の file はすべて在る**", () => {
  const missing: string[] = [];
  for (const [f, t] of [...dataTexts(), ...docTexts()])
    for (const m of t.matchAll(/(?:packages|adapters|tests)\/[A-Za-z0-9_./-]+\.(?:mts|ts|mjs|json|md)/g)) {
      //   packages/core/src/ and packages/core/bin/ are the core of the repo the gates run in (plain-note's checker, pr-guard's round
      //   counter), named by the tables; they are not maynae's files / packages/core/src/ と packages/core/bin/ は、門が動く repo の芯
      //   （plain-note の検査・pr-guard の巡の数え）で、表が名指すだけ。maynae の file ではない
      if (/^packages\/core\/(?:src|bin)\//.test(m[0])) continue;
      if (!existsSync(join(ROOT, m[0]))) missing.push(`${f}: ${m[0]}`);
    }
  assert.deepEqual([...new Set(missing)], []);
});

test("約束の台帳: **registry の門はどれも、生きた約束に結んだ的を 1 本以上持つ**（門を足して台帳に載せ忘れると、点検がその門を一度も確かめない）", () => {
  const reg = JSON.parse(readFileSync(join(ROOT, "adapters", "claude-code", "hooks", "registry.json"), "utf-8"));
  const scripts = new Set<string>(Object.entries(reg).filter(([k]) => k !== "_why").flatMap(([, v]) => (v as any[]).map((g) => g.script)));
  const ledger = join(ROOT, ".vicara", "ledger");
  const promises = JSON.parse(readFileSync(join(ledger, "promises.json"), "utf-8"));
  const targets: any[] = JSON.parse(readFileSync(join(ledger, "mutations.json"), "utf-8"));
  const bare = [...scripts].sort().filter((s) => !targets.some((t) => t.file === `packages/core/hooks/${s}` && promises[t.promise]?.state === "active"));
  assert.ok(scripts.size >= 20, `registry の門が ${scripts.size} 本しか読めない`);
  assert.deepEqual(bare, [], "この門は台帳に約束と的が無い。.vicara/ledger/ の promises.json と mutations.json に足す");
});
