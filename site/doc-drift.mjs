#!/usr/bin/env node
// List the commits to the code a page describes, made after the page was last changed (plain node, no dependencies).
// 頁が説明する code に、頁を最後に直した後で入った commit を並べる（素の node だけ。依存なし）。
//
//   node site/doc-drift.mjs [--root DIR] [--json] [--check] [page ...]
//
// The pages and their code are in site/doc-sources.json (one entry per page pair site/en/<page>.md and site/ja/<page>.md).
// A page pair counts as changed by the latest commit to either file. When "reviewed" names a later commit (someone checked
// the page against the code and found nothing to fix), the count starts there instead.
// 頁と code の対応は site/doc-sources.json にある（組 site/en/<頁>.md と site/ja/<頁>.md ごとに 1 項目）。組のどちらかに入った最後の
// commit を「頁を直した時」とする。reviewed がそれより後の commit なら（照らして直す所が無かった）、そこから数える。
//
// It finds pages to look at again; it is not a test. The exit code is 0 unless --check finds the table broken:
// a listed page without its en or ja file, a page file not listed, or a source path that does not exist.
// 見直す頁の候補を探す道具で、試験ではない。終了値は 0。--check のときだけ、表が壊れていれば 1
// （載っている頁の en か ja が無い・載っていない頁がある・在らない道を引いている）。

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const LANGS = ["en", "ja"];

export function loadSources(root) {
  return JSON.parse(readFileSync(join(root, "site", "doc-sources.json"), "utf8"));
}

/** Problems in the table itself / 表そのものの食い違い */
export function checkStructure(root, table = loadSources(root)) {
  const probs = [];
  const pages = Object.keys(table.pages ?? {});
  for (const p of pages) {
    for (const l of LANGS) if (!existsSync(join(root, "site", l, `${p}.md`))) probs.push(`missing page: site/${l}/${p}.md`);
    const src = table.pages[p].sources;
    if (!Array.isArray(src) || src.length === 0) probs.push(`no sources: ${p}`);
    else for (const s of src) if (!existsSync(join(root, s))) probs.push(`missing source: ${p}: ${s}`);
  }
  for (const l of LANGS) {
    const dir = join(root, "site", l);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir, { recursive: true })) {
      const name = String(f).replaceAll("\\", "/");
      if (!name.endsWith(".md")) continue;
      const p = name.slice(0, -3);
      if (!pages.includes(p)) probs.push(`page not listed: site/${l}/${name}`);
    }
  }
  return probs;
}

const git = (root, args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
const isAncestor = (root, a, b) => {
  try { execFileSync("git", ["-C", root, "merge-base", "--is-ancestor", a, b], { stdio: "ignore" }); return true; }
  catch { return false; }
};

/** Per page: the commit the count starts from, and the commits to its sources after it / 頁ごとに、数え始めと、その後の commit */
export function drift(root, table = loadSources(root), only = []) {
  const out = [];
  for (const [p, e] of Object.entries(table.pages ?? {})) {
    if (only.length && !only.includes(p)) continue;
    const files = LANGS.map((l) => `site/${l}/${p}.md`);
    let base = git(root, ["log", "-1", "--format=%H", "--", ...files]);
    if (!base) { out.push({ page: p, base: null, commits: [], note: "page not committed yet" }); continue; }
    if (e.reviewed && isAncestor(root, base, e.reviewed)) base = git(root, ["rev-parse", e.reviewed]);
    const log = git(root, ["log", "--format=%h %s", `${base}..HEAD`, "--", ...e.sources]);
    out.push({ page: p, base: base.slice(0, 12), commits: log ? log.split("\n") : [] });
  }
  return out;
}

function main(argv) {
  let root = process.cwd(), json = false, check = false;
  const only = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--root") root = argv[++i];
    else if (a === "--json") json = true;
    else if (a === "--check") check = true;
    else only.push(a);
  }
  root = resolve(root);
  const table = loadSources(root);
  const probs = checkStructure(root, table);
  if (check) {
    for (const p of probs) console.log(p);
    console.log(probs.length ? `${probs.length} problems` : "ok");
    return probs.length ? 1 : 0;
  }
  const rows = drift(root, table, only);
  if (json) { console.log(JSON.stringify({ problems: probs, pages: rows }, null, 2)); return 0; }
  for (const p of probs) console.log(`! ${p}`);
  for (const r of rows) {
    if (r.note) { console.log(`${r.page}: ${r.note}`); continue; }
    console.log(`${r.page}: ${r.commits.length} commits since ${r.base}`);
    for (const c of r.commits) console.log(`  ${c}`);
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = main(process.argv.slice(2));
