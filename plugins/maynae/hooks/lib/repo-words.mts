// repo-words — words a repository adds to a gate's word lists, from its words file (2026-12-06).
// repo-words —— repo が門の語の一覧に足す語を、repo の語の file から読む（2026-12-06）。
//
//   A gate's word lists hold words any product uses. A product's own words (its field's terms) are data, so they live in the repo,
//   not in the gate: a file `gate-words.json` holding `{"<list>": ["word", ...]}`. It is a file of its own, apart from the settings
//   file, so a repo can guard it whole (a file that changes rarely) without guarding every change to its settings.
//   The search goes up from the working folder and stops at the first folder that has gate-words.json, or at the tree's root (a
//   folder with a settings file: maynae.json or a name in MAYNAE_CONFIG_NAMES); a words file above the root is not read.
//   A product can also hand words to every conversation, in whatever folder the work is: MAYNAE_WORDS_FILE names one words file
//   of the same shape (a relative path is read from CLAUDE_PLUGIN_ROOT). The two files' words are added together.
//   **Only the product's file may loosen a gate** (2026-12-06 review: a words file put at a tree's root, by anyone who can write there,
//   added control words and denominator nouns, and the two gates stopped less). productWords() reads the product's file alone; a gate
//   uses it for every list that lets more through (intent_control; count_nouns where it reads a stated whole). repoWords() adds the tree's
//   file, and a gate uses it only where a word makes it stop more (count_nouns in the "there is none" form).
//   The product's file must hold every list a gate asks for (an empty list is fine): the product named the file itself, so a list missing
//   from it, or MAYNAE_WORDS_FILE set to an empty string, is an error, not "no words".
//   **門をゆるめられるのは製品の file だけ**（2026-12-06 の査読: 木の根に置いた語の file で、そこに書ける誰でも対照の語と分母の名詞を足せ、
//   2 つの門の止めが減った）。productWords() は製品の file だけを読む。門は、通すものを増やす一覧（intent_control、count_nouns の分母を読む側）に
//   これを使う。repoWords() は木の file も足し、門は語が止めを増やす所（count_nouns の「無い」と言い切る形）でだけ使う。
//   製品の file は、門が頼む一覧を全部持つ（空の一覧でよい）。製品が自分で指した file なので、一覧が無いことや、MAYNAE_WORDS_FILE が空の文字列で
//   あることは「語なし」ではなく誤り。
//   No file, or no such list: nothing is added. MAYNAE_WORDS_FILE set but the file not there also throws. A file that cannot be read as JSON, or a list of the wrong shape, throws
//   WordsUnreadable: the gate stops instead of judging with fewer words than the repo asked for.
//   門の語の一覧は、どの製品でも使う語だけを持つ。製品ごとの語（その分野の言葉）はデータなので、門ではなく repo に置く:
//   `gate-words.json` という file に `{"<一覧>": ["語", ...]}`。設定 file とは別の file なので、repo は設定の変更をすべて守らなくても、
//   この file だけを丸ごと守れる（めったに変わらない file）。
//   作業の folder から上へたどり、gate-words.json のある最初の folder か、木の根（設定 file のある folder: maynae.json か
//   MAYNAE_CONFIG_NAMES の名前）で止まる。根より上の語の file は読まない。
//   製品は、作業がどの folder でも全部の会話に語を渡せる: MAYNAE_WORDS_FILE が同じ形の語の file を 1 つ指す（相対の道は
//   CLAUDE_PLUGIN_ROOT から読む）。2 つの file の語は合わせて足す。
//   file・その一覧が無ければ、何も足さない。MAYNAE_WORDS_FILE を置いたのに file が無いときも投げる。JSON として読めない file、形の違う一覧は WordsUnreadable を投げる:
//   門は、repo が頼んだより少ない語で判定せず、止める。
import { readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";

export class WordsUnreadable extends Error {}

export const WORDS_FILE = "gate-words.json";

/** The settings file names, read on each call; a name with "/" or ".." is dropped (a name at the root, not a path) /
 *  設定 file の名前。呼ぶたびに読む。「/」「..」を含む名前は捨てる（根の名前で、道ではない） */
const configNames = (): string[] => ["maynae.json", ...(process.env.MAYNAE_CONFIG_NAMES ?? "").split(",").map((s) => s.trim())
  .filter((s) => s && !s.includes("/") && !s.includes(".."))];

const isFile = (p: string): boolean => { try { return statSync(p).isFile(); } catch { return false; } };
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** One words file's `list` ([] when the list is not there); a file that cannot be read, or a list of the wrong shape, throws /
 *  1 つの語の file の `list`（一覧が無ければ []）。読めない file、形の違う一覧は投げる */
function readList(p: string, list: string, required = false): string[] {
  let j: unknown;
  try { j = JSON.parse(readFileSync(p, "utf-8")); } catch (e) { throw new WordsUnreadable(`${p}: ${(e as Error).message}`); }
  if (!isObj(j)) throw new WordsUnreadable(`${p}: not a JSON object`);
  const v = j[list];
  if (v === undefined) {
    if (required) throw new WordsUnreadable(`${p}: "${list}" is not in the product's words file`);
    return [];
  }
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string" || !x.trim())) throw new WordsUnreadable(`${p}: "${list}" is not a list of words`);
  return v as string[];
}

/** The words file of the tree the work is in: the nearest gate-words.json, up to the tree's root (null when none) /
 *  作業している木の語の file: 根までで最も近い gate-words.json（無ければ null） */
function treeFile(cwd: string): string | null {
  let dir = resolve(cwd || process.cwd());
  for (;;) {
    const p = join(dir, WORDS_FILE);
    if (isFile(p)) return p;
    if (configNames().some((n) => isFile(join(dir, n)))) return null;
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

/** The words file a product hands to every conversation: MAYNAE_WORDS_FILE (a relative path is read from CLAUDE_PLUGIN_ROOT).
 *  Unset: null. Set but not there, or relative with no plugin root: throws (the product asked for words the gate cannot read) /
 *  製品が全部の会話に渡す語の file: MAYNAE_WORDS_FILE（相対の道は CLAUDE_PLUGIN_ROOT から読む）。無ければ null。
 *  指したのに無い、または相対なのに plugin の根が無い: 投げる（製品が頼んだ語を門が読めない） */
function productFile(): string | null {
  const raw = process.env.MAYNAE_WORDS_FILE;
  if (raw === undefined) return null;
  const v = raw.trim();
  if (!v) throw new WordsUnreadable("MAYNAE_WORDS_FILE is set but empty");
  let p = v;
  if (!isAbsolute(v)) {
    const root = process.env.CLAUDE_PLUGIN_ROOT;
    if (!root) throw new WordsUnreadable(`MAYNAE_WORDS_FILE=${v}: a relative path, but CLAUDE_PLUGIN_ROOT is not set`);
    p = join(root, v);
  }
  if (!isFile(p)) throw new WordsUnreadable(`MAYNAE_WORDS_FILE: ${p} is not there`);
  return p;
}

/** The words added to `list`: the product's words file and the tree's, together ([] when neither) /
 *  `list` に足す語: 製品の語の file と木の語の file を合わせたもの（どちらも無ければ []） */
export function repoWords(cwd: string, list: string): string[] {
  const out = productWords(list);
  const t = treeFile(cwd);
  if (t) for (const w of readList(t, list)) if (!out.includes(w)) out.push(w);
  return out;
}

/** The words the product's file alone adds to `list` (the only words a gate may loosen with); [] when MAYNAE_WORDS_FILE is unset /
 *  製品の file だけが `list` に足す語（門がゆるめるのに使ってよい語はこれだけ）。MAYNAE_WORDS_FILE が無ければ [] */
export function productWords(list: string): string[] {
  const p = productFile();
  return p ? [...new Set(readList(p, list, true))] : [];
}

/** A word as a literal inside a RegExp / 語を正規表現の中の文字どおりの字にする */
export const reLiteral = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
