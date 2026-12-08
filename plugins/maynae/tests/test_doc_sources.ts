// The site's page table (site/doc-sources.json) and the drift tool (site/doc-drift.mjs).
// 文書の頁の対応表と、頁と code のずれを並べる道具の試験。
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
// @ts-ignore: a plain .mjs without types / 型の無い素の .mjs
import { checkStructure, drift } from "../../../site/doc-drift.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
type Pages = Record<string, { sources: string[]; reviewed: string | null }>;

function tree(t: { after: (f: () => void) => void }, pages: Pages) {
  const d = mkdtempSync(join(tmpdir(), "doc-drift-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  const add = (p: string, s: string) => { mkdirSync(dirname(join(d, p)), { recursive: true }); writeFileSync(join(d, p), s); };
  const table = (p: Pages) => add("site/doc-sources.json", JSON.stringify({ about: "", pages: p }));
  table(pages);
  const git = (...a: string[]) => execFileSync("git", ["-C", d, ...a], { encoding: "utf8" }).trim();
  git("init", "-q");
  git("config", "user.email", "t@example.invalid");
  git("config", "user.name", "t");
  git("config", "commit.gpgsign", "false");
  const commit = (m: string) => { git("add", "-A"); git("commit", "-q", "-m", m); return git("rev-parse", "HEAD"); };
  return { d, add, table, commit };
}

test("the real table: every listed page has its en and ja file, every page file is listed, every source exists / 本物の表に食い違いが無い", () => {
  assert.deepEqual(checkStructure(ROOT), []);
});

test("the table check goes red on a missing ja page, an unlisted page and a missing source; a whole table passes / 欠けた頁・載っていない頁・在らない道は赤、揃えば緑", (t) => {
  const { d, add } = tree(t, { home: { sources: ["src/a.ts", "src/gone.ts"], reviewed: null } });
  add("site/en/home.md", "x");
  add("site/en/extra.md", "x");
  add("src/a.ts", "x");
  assert.deepEqual(checkStructure(d).sort(), [
    "missing page: site/ja/home.md",
    "missing source: home: src/gone.ts",
    "page not listed: site/en/extra.md",
  ]);
  //   Negative control: the same tree made whole has no problems / 陰性対照: 揃えた木は食い違いなし
  add("site/ja/home.md", "x");
  add("src/gone.ts", "x");
  add("site/doc-sources.json", JSON.stringify({ about: "", pages: {
    home: { sources: ["src/a.ts", "src/gone.ts"], reviewed: null }, extra: { sources: ["src/a.ts"], reviewed: null } } }));
  add("site/ja/extra.md", "x");
  assert.deepEqual(checkStructure(d), []);
});

test("drift lists a commit to a source after the page changed, not one before it, and starts from 'reviewed' when set / 頁の後の commit だけを並べ、reviewed があればそこから", (t) => {
  const pages: Pages = { home: { sources: ["src/a.ts"], reviewed: null } };
  const { d, add, table, commit } = tree(t, pages);
  add("src/a.ts", "1");
  commit("source before the page");
  add("site/en/home.md", "x");
  add("site/ja/home.md", "x");
  commit("page");
  add("src/b.ts", "other");
  commit("a file the page does not describe");
  assert.deepEqual(drift(d)[0].commits, []);
  add("src/a.ts", "2");
  const changed = commit("source after the page");
  const rows = drift(d);
  assert.equal(rows[0].commits.length, 1);
  assert.match(rows[0].commits[0], / source after the page$/);
  //   Someone checked the page at that commit: nothing left to list / その commit で照らした: 並べる物は無い
  table({ home: { sources: ["src/a.ts"], reviewed: changed } });
  commit("reviewed");
  assert.deepEqual(drift(d)[0].commits, []);
  //   Changing the page in either language resets the count / どちらの言語の頁を直しても数え直す
  add("src/a.ts", "3");
  commit("source again");
  assert.equal(drift(d)[0].commits.length, 1);
  add("site/ja/home.md", "y");
  commit("ja page");
  assert.deepEqual(drift(d)[0].commits, []);
});

test("a page not committed yet is named, not counted / まだ commit していない頁は名を出し、数えない", (t) => {
  const { d, add, commit } = tree(t, { home: { sources: ["src/a.ts"], reviewed: null } });
  add("src/a.ts", "1");
  commit("source");
  add("site/en/home.md", "x");
  add("site/ja/home.md", "x");
  const [row] = drift(d);
  assert.equal(row.base, null);
  assert.equal(row.note, "page not committed yet");
});
