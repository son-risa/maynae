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

//   Rows of the settings (ST-), external systems (X-) and data tables may be named too / 設定（ST-）・外部システム（X-）・データの行も名指してよい
test("要件詳細: **from の gate: と R- と P- はすべて在る**", () => {
  const gates = new Set<string>(json("rules.json").rules.map((r: any) => r.gate));
  const rids = new Set<string>(json("rules.json").rules.map((r: any) => r.id));
  const pids = new Set<string>(json("premises.json").premises.map((p: any) => p.id));
  const sids = new Set<string>(json("settings.json").ST.map((x: any) => x.id));
  const xids = new Set<string>(json("external.json").XS.map((x: any) => x.id));
  const dids = new Set<string>(json("dmodel.json").DMR.map((x: any) => x.id));
  const bad: string[] = [];
  for (const d of json("details.json").RD)
    for (const f of d.from as string[]) {
      const ok = f.startsWith("gate:") ? gates.has(f.slice(5)) : f.startsWith("R-") ? rids.has(f) : f.startsWith("P-") ? pids.has(f)
        : f.startsWith("ST-") ? sids.has(f) : f.startsWith("X-") ? xids.has(f) : dids.has(f);
      if (!ok) bad.push(`${d.id}: ${f}`);
    }
  assert.deepEqual(bad, []);
});

//   A place column (`at`, `reg`, `reader` and the like, "file:line") is made from the mark beside it (`<column>_mark`: the file and a
//   text that is in it once). A line number alone goes stale without a sign; a mark that is gone or that matches twice is red here.
//   Whether the number is today's is places.ts of req-tools (`--check`), not this test: every edit above a line would turn it red /
//   在処の欄（at・reg・reader など、「file:行」）は、隣の目印（<欄>_mark: file と、そこに 1 回だけ在る字）から作る。行番号だけだと、
//   ずれても誰も気づかない。目印の字が消えるか 2 回在れば、ここで赤になる。番号が今の物かは req-tools の places.ts --check が見る
test("在処の目印: **表の在処の欄にはどれも目印が付き、目印の字は名指す file にちょうど 1 回在る**", () => {
  const PLACE = /^[\w./-]+\.\w+:\d+$/, STARTS = /^[\w./-]+\.\w+:\d/;
  //   Sentences may name a line; they are the record of what was read when written / 文の欄は行を名指してよい。書いたときに読んだ所の記録
  const SENTENCE = new Set(["why", "doubt", "note", "ja", "en"]);
  const list = (v: any): any[] => Array.isArray(v) ? v : [v];
  const bad: string[] = [];
  let marks = 0;
  const walk = (x: any, where: string): void => {
    if (Array.isArray(x)) return x.forEach((v, i) => walk(v, `${where}/${v?.id ?? i}`));
    if (x === null || typeof x !== "object") return;
    for (const [k, v] of Object.entries<any>(x)) {
      if (k.endsWith("_mark")) {
        const places = list(x[k.slice(0, -5)]);
        if (places.length !== list(v).length) bad.push(`${where}.${k}: 在処と目印の数が違う`);
        list(v).forEach((m, i) => {
          marks++;
          const path = join(ROOT, String(m.file));
          const n = existsSync(path) && m.find ? readFileSync(path, "utf-8").split(m.find).length - 1 : 0;
          if (n !== 1) bad.push(`${where}.${k}: ${m.file} に ${n} 回: ${String(m.find).slice(0, 60)}`);
          if (!String(places[i]).startsWith(`${m.file}:`)) bad.push(`${where}.${k}: 在処 ${places[i]} が目印の file と違う`);
        });
      } else if (!SENTENCE.has(k) && list(v).some((p) => typeof p === "string" && STARTS.test(p))) {
        if (!(`${k}_mark` in x)) bad.push(`${where}.${k}: 目印が無い`);
        for (const p of list(v)) if (!PLACE.test(String(p))) bad.push(`${where}.${k}: 「file:行」だけでない: ${p}`);
      } else walk(v, `${where}.${k}`);
    }
  };
  for (const f of ["rules.json", "settings.json", "external.json", "dmodel.json"]) walk(json(f), f);
  assert.ok(marks > 0, "目印が 1 つも読めない");
  assert.deepEqual(bad, [], "字が変わったら <欄>_mark の find を今の字に直し、req-tools の places.ts で在処を作り直す");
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

//   The text of the requirements the cards point to sits beside the ledger (2026-12-15: requirement and promise texts live in each repo).
//   It holds exactly the numbers some card names, each with English, Japanese and where it was taken from /
//   カードが指す要件の本文を台帳の隣に置く（2026-12-15、要件・約束の文は各 repo）。どれかのカードが指す番号をちょうど持ち、どれも英語・日本語・出どころを持つ
test("約束の台帳: **requirements.json は約束カードが指す番号（spec）をちょうど持ち、どれも text・ja・source を持つ**（番号だけで本文の無い要件を残さない）", () => {
  const ledger = join(ROOT, ".vicara", "ledger");
  const promises = JSON.parse(readFileSync(join(ledger, "promises.json"), "utf-8"));
  const req = JSON.parse(readFileSync(join(ledger, "requirements.json"), "utf-8"));
  const used = [...new Set<string>(Object.entries(promises).filter(([k]) => !k.startsWith("_")).flatMap(([, v]: [string, any]) => v.spec ?? []))].sort();
  const empty = Object.keys(req).filter((d) => ["text", "ja", "source"].some((f) => !String(req[d]?.[f] ?? "").trim()));
  assert.ok(used.length > 0, "カードの spec が 1 つも読めない");
  assert.deepEqual(Object.keys(req).sort(), used, "requirements.json の番号とカードが指す番号が食い違う");
  assert.deepEqual(empty, [], "欄の欠けた番号");
});

//   A test nobody tied says nothing about what breaks when it goes red. Every test the ledger names is tied to a promise in force
//   (bindings.json, or the promise's own `check`); a test that states no promise is in unbound.json with its reason, never in both.
//   Whether every test that ran is named at all is drift.ts's part (the cap in .vicara/drift.json, 0) /
//   結んでいない試験は、赤になっても何が破れたかを言わない。台帳に載る試験はどれも、有効な約束に結ぶ（bindings.json か、約束の check）。
//   約束を言わない試験は、理由を付けて unbound.json に置き、両方には置かない。走った試験が台帳に載っているかは drift.ts が見る
//   （.vicara/drift.json の上限、0）
test("約束の台帳: **台帳に載る試験はどれも、有効な約束に結ばれている**（約束を言わない試験は、理由を付けて unbound.json に置く。上限は 0）", () => {
  const ledger = join(ROOT, ".vicara", "ledger");
  const load = (f: string): any => JSON.parse(readFileSync(join(ledger, f), "utf-8"));
  const promises = load("promises.json"), tests = load("tests.json"), bindings = load("bindings.json"), apart = load("unbound.json").tests;
  const live = Object.keys(promises).filter((k) => promises[k].state === "active");
  const tied = new Set<string>(live.flatMap((k) => bindings[k] ?? []));
  const checks = new Set<string>(live.map((k) => promises[k].check));
  assert.ok(tied.size > 0 && Object.keys(tests).length > 0, "結びか試験が 1 つも読めない");
  assert.deepEqual(Object.keys(tests).filter((t) => !tied.has(t) && !checks.has(tests[t].name)).map((t) => `${t} ${tests[t].name}`), [], "どの有効な約束にも結ばれていない試験");
  assert.deepEqual([...tied].filter((t) => !tests[t]), [], "tests.json に無い試験への結び");
  assert.deepEqual(Object.keys(bindings).filter((k) => !live.includes(k)), [], "有効でない約束の結び");
  assert.deepEqual(Object.entries(apart).filter(([, why]) => String(why).trim().length < 10).map(([n]) => n), [], "理由の無い試験");
  assert.equal(JSON.parse(readFileSync(join(ROOT, ".vicara/drift.json"), "utf-8")).unboundMax.tests, 0);
});
