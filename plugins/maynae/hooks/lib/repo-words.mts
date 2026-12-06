// repo-words — words a repository adds to a gate's word lists, from its settings file (2026-12-06).
// repo-words —— repo が門の語の一覧に足す語を、repo の設定 file から読む（2026-12-06）。
//
//   A gate's word lists hold words any product uses. A product's own words (its field's terms) are data, so they live in the repo,
//   not in the gate: `{"words": {"<list>": ["word", ...]}}` in the settings file at the tree's root (maynae.json, or a name in
//   MAYNAE_CONFIG_NAMES; the nearest one going up from the working folder).
//   No file, no "words", or no such list: nothing is added. A file that cannot be read as JSON, or a "words" / list of the wrong
//   shape, throws WordsUnreadable: the gate stops instead of judging with fewer words than the repo asked for.
//   門の語の一覧は、どの製品でも使う語だけを持つ。製品ごとの語（その分野の言葉）はデータなので、門ではなく repo に置く: 木の根の設定 file
//   （maynae.json か MAYNAE_CONFIG_NAMES の名前。作業の folder から上へたどって最も近いもの）に `{"words": {"<一覧>": ["語", ...]}}`。
//   file・"words"・その一覧が無ければ、何も足さない。JSON として読めない file、形の違う "words" や一覧は WordsUnreadable を投げる:
//   門は、repo が頼んだより少ない語で判定せず、止める。
import { readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export class WordsUnreadable extends Error {}

/** The settings file names, read on each call; a name with "/" or ".." is dropped (a name at the root, not a path) /
 *  設定 file の名前。呼ぶたびに読む。「/」「..」を含む名前は捨てる（根の名前で、道ではない） */
const configNames = (): string[] => ["maynae.json", ...(process.env.MAYNAE_CONFIG_NAMES ?? "").split(",").map((s) => s.trim())
  .filter((s) => s && !s.includes("/") && !s.includes(".."))];

const isFile = (p: string): boolean => { try { return statSync(p).isFile(); } catch { return false; } };
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The words the nearest settings file adds to `list` ([] when none) / 最も近い設定 file が `list` に足す語（無ければ []） */
export function repoWords(cwd: string, list: string): string[] {
  let dir = resolve(cwd || process.cwd());
  for (;;) {
    for (const n of configNames()) {
      const p = join(dir, n);
      if (!isFile(p)) continue;
      let j: unknown;
      try { j = JSON.parse(readFileSync(p, "utf-8")); } catch (e) { throw new WordsUnreadable(`${p}: ${(e as Error).message}`); }
      if (!isObj(j)) throw new WordsUnreadable(`${p}: not a JSON object`);
      if (j.words === undefined) return [];
      if (!isObj(j.words)) throw new WordsUnreadable(`${p}: "words" is not an object`);
      const v = j.words[list];
      if (v === undefined) return [];
      if (!Array.isArray(v) || v.some((x) => typeof x !== "string" || !x.trim())) throw new WordsUnreadable(`${p}: "words.${list}" is not a list of words`);
      return v as string[];
    }
    const up = dirname(dir);
    if (up === dir) return [];
    dir = up;
  }
}

/** A word as a literal inside a RegExp / 語を正規表現の中の文字どおりの字にする */
export const reLiteral = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
