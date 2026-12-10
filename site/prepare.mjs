// Copies site/en and site/ja into site/.build/ for the site build, fixing two kinds of links
// that only work when the pages are read on GitHub:
//   1. the first-line language link ("[日本語](../ja/x.md)"): dropped; the theme's language menu does this job
//   2. links that leave site/ ("../../docs/x.md"): pointed at the file on GitHub
// The pages under site/en and site/ja stay as they are, so they keep working on GitHub.
// サイトの build のために site/en と site/ja を site/.build/ に写し、GitHub で読むときだけ効く 2 種の道を直す。
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join, dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const BLOB = "https://github.com/son-risa/maynae/blob/main/";
const OUT = join(HERE, ".build");
const LANG_LINE = /^\[(日本語|English)\]\(\.\.\/(ja|en)\/[^)]+\)\s*$/;

export function prepare(text, pageDir) {
  const lines = text.split("\n").filter((l) => !LANG_LINE.test(l));
  return lines.join("\n").replace(/\]\((\.\.\/[^)#\s]+)(#[^)\s]*)?\)/g, (all, url, hash = "") => {
    const target = resolve(pageDir, url);
    const rel = relative(REPO, target);
    if (rel.startsWith("..") || rel.startsWith("site/")) return all;
    return `](${BLOB}${rel.split("\\").join("/")}${hash})`;
  });
}

function main() {
  rmSync(OUT, { recursive: true, force: true });
  let n = 0;
  for (const lang of ["en", "ja"]) {
    const src = join(HERE, lang);
    mkdirSync(join(OUT, lang), { recursive: true });
    for (const f of readdirSync(src).filter((x) => x.endsWith(".md"))) {
      writeFileSync(join(OUT, lang, f), prepare(readFileSync(join(src, f), "utf-8"), src));
      n++;
    }
  }
  console.log(`prepared ${n} pages in site/.build/`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
