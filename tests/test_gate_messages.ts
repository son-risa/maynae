// The message table: every text("key", { name: value, … }) call of the gates names a key that is in data/gate_messages.json with a
// Japanese and an English text, and the {{names}} of both texts are exactly the names the call passes.
//   A name that does not match is printed as it is ("{{origin}}" on the screen) and nothing else notices.
//   Added 2026-12-03: a product that takes these gates in found that nothing here checked it.
// 文の表: 門の text("項目", { 名前: 値, … }) の呼び出しはすべて、data/gate_messages.json に日本語と英語の対で在る項目を指し、
// 両方の文の {{名前}} が呼び出しの渡す名前とちょうど同じ。
//   名前が合わないと「{{origin}}」のまま画面に出て、ほかの何も気づかない。
//   2026-12-03 に足した。門を取り込む側が、ここで誰も見ていないことに気づいた。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
const HOOKS = join(PLUGIN, "hooks");
type Row = { ja?: unknown; en?: unknown };
const TABLE = JSON.parse(readFileSync(join(PLUGIN, "data", "gate_messages.json"), "utf8")) as Record<string, unknown>;

const phs = (s: string): Set<string> => new Set([...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]));
const sameSet = (a: Set<string>, b: Set<string>): boolean => a.size === b.size && [...a].every((x) => b.has(x));

/** The names at the head of the value object starting at s[i] ("{"); null when one cannot be read (...x etc.) /
 *  s[i]（"{"）から始まる値の object の頭の名前。読めない（...x など）ときは null */
function mtKeys(s: string, i: number): Set<string> | null {
  let d = 0, j = i, st = i + 1;
  const ps: string[] = [];
  let q: string | null = null;
  while (j < s.length) {
    const c = s[j];
    if (q) {
      if (c === "\\") j += 1;
      else if (c === q) q = null;
    } else if (c === '"' || c === "'" || c === "`") q = c;
    else if ("([{".includes(c)) d += 1;
    else if (")]}".includes(c)) {
      d -= 1;
      if (d === 0) { ps.push(s.slice(st, j)); break; }
    } else if (c === "," && d === 1) { ps.push(s.slice(st, j)); st = j + 1; }
    j += 1;
  }
  const ks = new Set<string>();
  for (const p of ps) {
    if (p.trim()) {
      const m = p.match(/^\s*([A-Za-z_]\w*)\s*(?::|$)/);
      if (!m) return null;
      ks.add(m[1]);
    }
  }
  return ks;
}

/** Every disagreement between the text() calls in src and the table / src の text() の呼び出しと表の食い違いをすべて */
function disagreements(name: string, src: string, table: Record<string, unknown>): unknown[] {
  const bad: unknown[] = [];
  for (const m of src.matchAll(/(?<![\w.$])text\(\s*"([^"]+)"\s*(,\s*\{|\))/g)) {
    const k = m[1];
    const kw = m[2] === ")" ? new Set<string>() : mtKeys(src, (m.index ?? 0) + m[0].length - 1);
    const e = table[k] as Row | undefined;
    if (!e || typeof e !== "object" || typeof e.ja !== "string" || typeof e.en !== "string") bad.push([name, k, "not in the table, or not a ja/en pair"]);
    else if (kw === null || !(sameSet(phs(e.ja), phs(e.en)) && sameSet(phs(e.ja), kw))) bad.push([name, k, [...(kw ?? [])].sort(), [...phs(e.ja)].sort(), [...phs(e.en)].sort()]);
  }
  return bad;
}

const sources = (): [string, string][] => [
  ...readdirSync(HOOKS).filter((f) => f.endsWith(".mts")).map((f): [string, string] => [f, join(HOOKS, f)]),
  ...readdirSync(join(HOOKS, "lib")).filter((f) => f.endsWith(".mts")).map((f): [string, string] => ["lib/" + f, join(HOOKS, "lib", f)]),
].sort();

test("the message table: every key the gates call is in the table as a ja/en pair, and the {{names}} match the names passed", () => {
  let calls = 0;
  const bad: unknown[] = [];
  for (const [name, path] of sources()) {
    const src = readFileSync(path, "utf8");
    calls += [...src.matchAll(/(?<![\w.$])text\(\s*"/g)].length;
    bad.push(...disagreements(name, src, TABLE));
  }
  //   A floor on the calls read: a change that stops this reader from finding them would otherwise pass with nothing checked /
  //   読んだ呼び出しの下限。読み手が呼び出しを見つけられなくなっても、何も見ずに通ってしまうのを防ぐ
  assert.ok(calls >= 20 && bad.length === 0, `calls read: ${calls} (20 or more expected) / disagreements: ${JSON.stringify(bad)}`);
});

test("the message table check itself goes red on a wrong name, a missing key, a missing language and an unreadable value", () => {
  const table = { "g.a": { ja: "枝 {{origin}}", en: "branch {{origin}}" }, "g.b": { ja: "{{x}}" } };
  assert.deepEqual(disagreements("t", 'text("g.a", { origin: o })', table), []);
  assert.equal(disagreements("t", 'text("g.a", { remote: o })', table).length, 1);
  assert.equal(disagreements("t", 'text("g.none")', table).length, 1);
  assert.equal(disagreements("t", 'text("g.b", { x: 1 })', table).length, 1);
  assert.equal(disagreements("t", 'text("g.a", { ...rest })', table).length, 1);
});

//   No Japanese letters in the English texts of the table (moved from vicara's checks, 2026-12-12). Scope: the table's texts only; the
//   values a gate builds and passes are not read / 表の英語の文に日本語の文字が混ざっていない（vicara の検査から移した、2026-12-12）。
//   範囲は表の文だけ。門のコードが組み立てて渡す値は見ていない
test("the message table: no Japanese letters in the English texts", () => {
  const jp = /[　-〿぀-ヿ㐀-鿿！-～]/g;
  const ens: [string, string][] = [];
  for (const [k, e] of Object.entries(TABLE)) {
    if (k.startsWith("_") || !e || typeof e !== "object" || Array.isArray(e)) continue;
    const v = (e as Record<string, unknown>).en;
    if (typeof v === "string") ens.push([k, v]);
    else for (const x of Object.values((v as Record<string, unknown>) ?? {})) if (typeof x === "string") ens.push([k, x]);
  }
  const bad = ens.filter(([, v]) => (v.match(jp) ?? []).length).map(([k, v]) => [k, (v.match(jp) ?? []).slice(0, 4)]);
  assert.ok(ens.length >= 20 && bad.length === 0, `English texts: ${ens.length} (20 or more expected) / with Japanese letters: ${JSON.stringify(bad)}`);
});
