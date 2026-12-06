// repo-words — words a repository adds to a gate's word lists, from its words file (2026-12-06).
// repo-words —— repo が門の語の一覧に足す語を、repo の語の file から読む（2026-12-06）。
//
//   A gate's word lists hold words any product uses. A product's own words (its field's terms) are data, so they live in the repo,
//   not in the gate: a file `gate-words.json` holding `{"<list>": ["word", ...]}`. It is a file of its own, apart from the settings
//   file, so a repo can guard it whole (a file that changes rarely) without guarding every change to its settings.
//   The search goes up from the working folder and stops at the first folder that has gate-words.json, or at the tree's root (a
//   folder with a settings file: maynae.json or a name in MAYNAE_CONFIG_NAMES); a words file above the root is not read.
//   No file, or no such list: nothing is added. A file that cannot be read as JSON, or a list of the wrong shape, throws
//   WordsUnreadable: the gate stops instead of judging with fewer words than the repo asked for.
//   門の語の一覧は、どの製品でも使う語だけを持つ。製品ごとの語（その分野の言葉）はデータなので、門ではなく repo に置く:
//   `gate-words.json` という file に `{"<一覧>": ["語", ...]}`。設定 file とは別の file なので、repo は設定の変更をすべて守らなくても、
//   この file だけを丸ごと守れる（めったに変わらない file）。
//   作業の folder から上へたどり、gate-words.json のある最初の folder か、木の根（設定 file のある folder: maynae.json か
//   MAYNAE_CONFIG_NAMES の名前）で止まる。根より上の語の file は読まない。
//   file・その一覧が無ければ、何も足さない。JSON として読めない file、形の違う一覧は WordsUnreadable を投げる:
//   門は、repo が頼んだより少ない語で判定せず、止める。
import { readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export class WordsUnreadable extends Error {}

export const WORDS_FILE = "gate-words.json";

/** The settings file names, read on each call; a name with "/" or ".." is dropped (a name at the root, not a path) /
 *  設定 file の名前。呼ぶたびに読む。「/」「..」を含む名前は捨てる（根の名前で、道ではない） */
const configNames = (): string[] => ["maynae.json", ...(process.env.MAYNAE_CONFIG_NAMES ?? "").split(",").map((s) => s.trim())
  .filter((s) => s && !s.includes("/") && !s.includes(".."))];

const isFile = (p: string): boolean => { try { return statSync(p).isFile(); } catch { return false; } };
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The words the nearest words file adds to `list` ([] when none) / 最も近い語の file が `list` に足す語（無ければ []） */
export function repoWords(cwd: string, list: string): string[] {
  let dir = resolve(cwd || process.cwd());
  for (;;) {
    const p = join(dir, WORDS_FILE);
    if (isFile(p)) {
      let j: unknown;
      try { j = JSON.parse(readFileSync(p, "utf-8")); } catch (e) { throw new WordsUnreadable(`${p}: ${(e as Error).message}`); }
      if (!isObj(j)) throw new WordsUnreadable(`${p}: not a JSON object`);
      const v = j[list];
      if (v === undefined) return [];
      if (!Array.isArray(v) || v.some((x) => typeof x !== "string" || !x.trim())) throw new WordsUnreadable(`${p}: "${list}" is not a list of words`);
      return v as string[];
    }
    if (configNames().some((n) => isFile(join(dir, n)))) return [];
    const up = dirname(dir);
    if (up === dir) return [];
    dir = up;
  }
}

/** A word as a literal inside a RegExp / 語を正規表現の中の文字どおりの字にする */
export const reLiteral = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
