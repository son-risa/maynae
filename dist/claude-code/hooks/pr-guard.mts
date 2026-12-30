// pr-guard — **do not land a PR before it is reviewed.**
// pr-guard —— **読み終わる前に PR を着地させない。**
//
//   Moved from pr-guard.py on 2026-11-05 (moved to TS). The rules and the order of the checks are the same; the history
//   of each rule stays in the comments below and in git (pr-guard.py up to 0.65.x).
//   2026-11-05 に pr-guard.py から移した。規則と検査の順は同じ。規則ごとの経緯は下の註と git
//   （0.65.x までの pr-guard.py）に残る。
//
//   Why / なぜ要るか (2026-08-30): in another repository three PRs were merged before review, **while the rule already existed** — a
//   reminder does not fix it. The harm is the cost of redoing (one PR's 12 findings were redone afterwards; another subject took 10
//   rounds). The diagnosis "green CI shows the merge button and people press it" was withdrawn later (it fitted 1 of 4).
//   別のリポジトリで 3 回、レビュー前に PR がマージされた。**3 回ともルールは在った**（注意喚起では直らない）。害はやり直しの費用。
//   「緑になるとボタンが出て押される」という診断は後で取り下げられた（4 本中 1 本しか当てはまらない）。
//
//   What it checks / 何を見るか: **a landing** (`gh pr ready`, `gh pr merge`, or `gh pr create` that is not a draft) is stopped when
//   there is no record that someone read **the current contents**. A draft (`--draft`, `ready --undo`) passes without a record
//   (2026-09-04: the gate moved from "create" to "landing"; the working rule is "push as a draft, ready after the review converges").
//   着地（`gh pr ready`／`gh pr merge`／下書きでない `gh pr create`）を、いまの中身について読んだ記録が無ければ止める。下書きは通す。
//
//     record   <STATE>/review/<content key>.json (also found by <sha>.json: older records are named by sha)
//     記録     <STATE>/review/<中身の指紋>.json（<sha>.json でも引ける。古い形の記録は sha で名づく）
//     escape   `allow NOREVIEW` outside quotes (it passes, and the decision log keeps it) / 逃げ道は引用の外の `allow NOREVIEW`（判定の記録に残る）
//
//   Anyone may write the record (the owner, another session, a reviewer); the gate looks only at whether one exists, not at who or at its content
//   (looking at the content would make the gate a reviewer). It does not look at CI (push-guard does).
//   記録は誰が書いてもよい。見るのは在るか無いかだけ（中身を見ると門が査読者になる）。CI は見ない（push-guard が見る）。
//
//   **Every git repository is looked at** (2026-08-30): this gate reads a per-user record folder, not a repo's artifact. Where it acts
//   is counted (`x_dir`, not `x_repo`: `x_repo` is the `-R` value of other_repo). Since 2026-12-02 a landing without a record
//   stops only where review is required (reviewRequired); elsewhere it is told, not stopped.
//   **どの git リポジトリも見る。** どこで効いたかを `x_dir` に数える（`x_repo` は other_repo の `-R` の値）。2026-12-02 から、
//   記録の無い着地を止めるのは査読を求めた所だけ（reviewRequired）。ほかでは止めずに知らせる。
//
//   The key is **the contents' fingerprint** (2026-08-30), the same count as push-guard and the tool that writes the record: with HEAD's sha only, a
//   dirty tree kept the stamp and `--amend` with the same contents lost it — both the wrong way round.
//   印は中身の指紋（push-guard・記録を書く道具と同じ数え方）。HEAD の sha だけでは両方向とも家の流儀と逆だった。
//
//   Fail closed: **when the gate crashes it denies**, under the event name the Python gate used (an empty event name reads as
//   PreToolUse, so a crash with no event name still denies).
//   失敗方針は閉じる: **落ちたら拒否する。** 行事名が空なら PreToolUse と読む（Python の門と同じ。行事名の無い入力で落ちても止める）。
//
//   **Python's regular expressions, kept in JS** (the same as the other TS gates): `\w`, `\b` → `[\p{L}\p{N}_]` and look-arounds; `\s`,
//   `\S` → PY_WS; Python's `$` → `(?=\n?$)`; lengths in code points ([:12], [:40], [:120]).
//   **Python の正規表現を JS で保つ**（ほかの TS の門と同じ）。
// 見つけた所: 別のリポジトリでの実測（2026-08-30）／ 周知の依頼は利用者
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, closeSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { emit, close, deny, falsy, isEntry, maskHeredoc, noteCrash, pyShlexSplit, PY_WS, recorder, run, segments, stateDir, text, UTF8, type Payload } from "./lib/gate.mts";
import {
  commandHit, contentKey, findWords, isDict, originRepo, payloads, pyExists, pyExpanduser, pyGet, pyIsdir, pyIsfile, pyIter, pyJoin,
  pyError, pyJsonParse, pyRun, pyStr, pyStrip, pyType, repoConfig, splitRepo, substitutions,
} from "./push-guard.mts";

//   Re-exported for the contract test (the key of this tree, counted as this gate counts it) / 契約試験が呼ぶ（この門と同じ数え方の鍵）
export { contentKey };

const HOOK = "pr-guard";
const W = "\\p{L}\\p{N}_";
const NB = `(?<![${W}])`;               // Python's \b before a word character / 語の字の前の \b
const NA = `(?![${W}])`;                // Python's \b after a word character / 語の字の後の \b
const S = `[${PY_WS}]`;                  // Python's \s / Python の \s
const NS = `[^${PY_WS}]`;                // Python's \S / Python の \S

//   The state folder is decided in one place (2026-09-16, ②2d): when the record writer's writes and this gate's reads split, every landing
//   stops / 置き場は土台が 1 箇所で決める（記録を書く道具の書く先と、この門の読む先が割れると着地が全部止まる）
export const reviewDir = (): string => process.env.MAYNAE_REVIEW_DIR ?? join(stateDir(), "review");

//   **Unreadable: any place counts** (2026-09-04): `bash -c 'gh pr create --title "x'` has an open quote, shlex cannot read it, and a
//   pattern that needs a separator before `gh` misses it after `'` (it passed, measured with a record) — so the word alone stops /
//   **読めないときは区切りを問わない。** 引用が閉じていないと shlex が読めず、区切り付きの綴りでは `'` の直後の `gh` に当たらない
export const PR_LOOSE = new RegExp(`${NB}gh${S}+pr${S}+create${NA}`, "u");
//   Where the first landing step starts (create, ready or merge), so a `cd` after it is not read / 最初の着地の段の位置（その後の cd は読まない）
const LAND_ANY = new RegExp(`${NB}gh${S}+pr${S}+(?:create|ready|merge)${NA}`, "u");
export const ALLOW = new RegExp(`${NB}allow${S}+NOREVIEW${NA}`, "u");
//   Branch 3 of the review loop: landing while the tree's record still has a repair, knowingly. **Looked at after the record is
//   read** (NOREVIEW is looked at before, so the decision log could not tell "no record, escaped" from "landed knowing the repair") /
//   査読の輪の枝 3: repair が残るのを承知で着地する逃げ道。**記録を読んだ後で見る**
export const ALLOW_REPAIR = new RegExp(`${NB}allow${S}+REPAIR${NA}`, "u");
//   **The escape is looked for outside quotes** (2026-08-30, independent review): `--body` and `--title` are part of the command, and a
//   body explaining this gate passed it (measured at char 744 of a 1,924-char letter) and was counted as "escaped on purpose" /
//   **引用の中を外してから逃げ道を探す。** この器を説明する文を本文に貼るだけで素通りし、判定の記録には「意図して逃げた」と残った
export const QUOTED = /'[^']*'|"[^"]*"/gu;
//   **A separator inside quotes is not a separator** (2026-09-03, borrowed from rc-guard's unquoted()): only the separators are masked,
//   not the whole quote (masking `--title`'s words would disagree with ALLOW's "only inside quotes" count) /
//   **区切りの記号は、引用の中では区切りではない。** 区切りだけを伏せる（中身を丸ごと伏せると ALLOW の数え方と食い違う）
const SEP_IN_Q = /[\n;&|]/gu;

//   **`cd X && gh pr create`: X first** (2026-08-30, independent review; the same form as push-guard): otherwise the judged contents and
//   the PR's contents differ / **`cd X &&` の X を優先する**（判定した中身と PR の中身が別物になる）
export const CD = new RegExp(`(?:^|[\\n;&|]${S}*)cd${S}+([^${PY_WS};&|]+)`, "u");
const CD_ALL = new RegExp(CD.source, "gu");
//   **`-R owner/repo` cannot be judged with this tree's contents**: the fallback when the shell cannot be read, stopping side /
//   **`-R owner/repo` はこちらの中身では判定できない**（殻が読めないときの落とし先。止める側）
export const REPO_FLAG = new RegExp(`(?:^|${S})(?:-R|--repo)(?:[=${PY_WS}]+)(${NS}+)`, "gu");

//   The decisions this gate can give: six words shared by every gate (2026-08-31; five outcome words plus deny) /
//   この機構が出しうる決定名（全フック共通の 6 語）
export const DECISIONS = [
  "crash",   // the gate could not do its work / 機構が仕事をできなかった
  "deny",    // stopped / 止めた
  "idle",    // the premise does not hold yet / 前提が立たない
  "note",    // counted only / 数えただけ
  "pass",    // judged and passed / 判定して通した
  "skip",    // out of scope / 管轄外
] as const;

//   The branches of this gate (the `rule` field; unique within the gate) / この機構が持つ枝（`rule` 欄に入る）
export const RULES = [
  "allow_in_quotes",
  "allow_noreview",
  "draft",        // a draft is not a landing; passes without a record (2026-09-04) / 下書きは着地ではない
  "no_repo",
  "cd_unreadable",   // a cd before the landing goes to a folder not there yet: the tree cannot be read (2026-12-10) / まだ無い folder への cd
  "not_applicable",
  "not_bash",
  "not_create",
  "other_repo",
  "reviewed",
  "same_repo",
  "unreviewed",
  "unreviewed_not_required",   // no record where review is not required: told, not stopped (2026-12-02) / 査読を求めない所の記録なし（止めずに知らせる）
  "repair_left",            // the tree's record still has a kind: repair finding (2026-10-11) / repair が残る
  "results_checked",        // a PR of mutation results only, checked here against the results before it (2026-12-30, until 2027-01-11) / 結果だけの PR。門が前の結果と照らして通した
  "results_comment",        // the check found no difference, but its line is not in a comment on the PR yet / 照らしは合ったが、その 1 行が PR のコメントにまだ無い
  "author_record",          // the record was written by the author, not a subagent or another session (2026-12-15) / 本人が書いた記録
  "allow_repair",           // landed knowing the repair (allow REPAIR) / repair を承知で着地した
  "admin_merge",            // `gh pr merge --admin`: past the branch protection; no word lets it through (2026-12-20) / 枝の保護を飛ばす合流。どの語でも通さない
  "head",                   // the PR's HEAD differs from the tree's; the record was looked up by the PR's contents (2026-10-20) / PR の HEAD の中身で引いた
  "head_missing",           // the PR's HEAD is not in this clone (asks for a fetch) / PR の HEAD がこの clone に無い
  //   A merge and the owner's words that allowed it (2026-12-24). Counted only, never stopped / 合流と、それを許したオーナーの言葉。数えるだけで止めない
  "approval_found",         // the named words are in a line the person typed; kept in the approval folder / 指した言葉が人の打った行に在った。置き場に残した
  "approval_not_found",     // named, but no line the person typed holds them / 指したが、人の打った行に無い
  "approval_missing",       // no words named / 指していない
  "approval_unread",        // the transcript could not be read, or the record not written / 会話の記録が読めない、または残せない
  "undeclared",   // a spelling outside the declaration / 宣言に無い綴りが来たとき
  //   **Every gate gives the cross-cutting branches** (2026-08-31) / 横断する枝は全部の門が出す
  "decision_undeclared",
  "hook_crashed",
] as const;

export const record = recorder(HOOK, DECISIONS, RULES);   // exported for the contract test / 契約試験が払い出すため

// ---- small Python pieces / Python の小さな部品 ----

/** s[:n] in code points / 符号位置で s[:n] */
const cut = (s: string, n: number): string => [...s].slice(0, n).join("");

/** `git -C cwd …` (5 s): the stripped output, or null on **any** failure (pr-guard's own git catches every exception) /
 *  `git -C cwd …`（5 秒）。どんな失敗も null（pr-guard の git はすべての例外を受ける） */
export function git(cwd: unknown, ...a: string[]): string | null {
  try {
    const r = pyRun(["git", "-C", cwd, ...a], undefined, 5);
    return r.status === 0 ? pyStrip(r.stdout) : null;
  } catch { return null; }
}

/** A copy with **only the separators** inside quotes masked; **the length does not change** (2026-09-03, measured: the stopping
 *  side looked inside quotes while the passing side did not — four false stops, one on the very command reporting it). `bash -c "…"`
 *  still passes through (the quote follows `"`, not a separator; it was open before this) /
 *  引用符の中の**区切りの記号だけ**を伏せた写し。**長さは変えない。**（止める側だけが引用の中を見ていた。誤発火 4 通り） */
export function unquoted(cmd: unknown): string {
  if (typeof cmd !== "string") throw new TypeError(`expected string or bytes-like object, got '${pyType(cmd)}'`);
  return cmd.replace(QUOTED, (m) => m.replace(SEP_IN_Q, " "));
}

/** Python's `QUOTED.sub(" ", cmd)`: the command with every quote replaced by one space / 引用を空白 1 つに置き換えた命令 */
const bare = (cmd: string): string => cmd.replace(QUOTED, " ");

// ---- the PR a landing selects / 着地が選ぶ PR ----

//   Flags of `gh pr merge|ready` that take the next word as a value (not taken for the PR) / 次の語を値に取る旗（選ぶ PR の語と取り違えない）
const VAL_FLAGS_LAND = new Set(["-R", "--repo", "-b", "--body", "-F", "--body-file", "-t", "--subject", "--match-head-commit", "-A", "--author-email"]);
const LAND_SEG = new RegExp(`${NB}gh${S}+pr${S}+(?:merge|ready)${NA}([^;&|\\n]*)`, "du");

/** The words after `gh pr merge|ready` in its step, or null / `gh pr merge|ready` の段の語 */
function landWords(cmd: string): string[] | null {
  const m = LAND_SEG.exec(unquoted(cmd));
  if (!m) return null;
  const [s, e] = m.indices![1]!;
  return pyShlexSplit(cmd.slice(s, e));
}

/** The PR word (number, branch or URL) of `gh pr merge|ready`; "" when not written (gh then picks the branch's PR) /
 *  `gh pr merge|ready` で選んだ PR の語。書いていなければ ""（gh はいまの枝の PR を選ぶ） */
export function prSelector(cmd: string): string {
  const toks = landWords(cmd);
  if (!toks) return "";
  let skip = false;
  for (const t of toks) {
    if (skip) skip = false;
    else if (VAL_FLAGS_LAND.has(t)) skip = true;
    else if (!t.startsWith("-")) return t;
  }
  return "";
}

/** The `--repo`/`-R` value of `gh pr merge|ready`; "" when not written (gh reads this clone's default repo) /
 *  `gh pr merge|ready` の `--repo`/`-R` の値。書いていなければ "" */
export function prRepo(cmd: string): string {
  const toks = landWords(cmd);
  if (!toks) return "";
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if ((t === "-R" || t === "--repo") && i + 1 < toks.length) return toks[i + 1];
    if (t.startsWith("--repo=")) return t.slice("--repo=".length);
  }
  return "";
}

/** The sha of the landing PR's HEAD (`gh pr view`), or null (the caller then judges by the tree, as before). **What lands is the PR's
 *  HEAD, not the session's tree** (2026-10-20, pillar 3: the clone on another branch landed another PR with the tree's record). **`--repo`
 *  is passed too** (a user's report: without it gh looks up the same number upstream) /
 *  着地させる PR の HEAD の sha。読めなければ null。**着地するのは PR の HEAD**。**`--repo` も渡す** */
export function prHead(cwd: unknown, cmd: string, sel = prSelector(cmd), repo = prRepo(cmd), sec = 15): string | null {
  let out: string;
  let status: number | null;
  try {
    const r = pyRun(["gh", "pr", "view", ...(sel ? [sel] : []), ...(repo ? ["-R", repo] : []), "--json", "headRefOid", "-q", ".headRefOid"],
      cwd as string, sec);
    out = pyStrip(r.stdout || "");
    status = r.status;
  } catch { return null; }
  return status === 0 && /^[0-9a-f]{40}$/u.test(out) ? out : null;
}

// ---- the fingerprint of a commit / commit の中身の指紋 ----

/** posixpath.normpath on a byte string held as latin1 / latin1 で持つ byte 列の posixpath.normpath */
function normpath(p: string): string {
  if (!p) return ".";
  const lead = p.startsWith("/") ? (p.startsWith("//") && !p.startsWith("///") ? 2 : 1) : 0;
  const out: string[] = [];
  for (const c of p.split("/")) {
    if (!c || c === ".") continue;
    if (c !== ".." || (!lead && !out.length) || (out.length && out[out.length - 1] === "..")) out.push(c);
    else if (out.length) out.pop();
  }
  const s = "/".repeat(lead) + out.join("/");
  return s || ".";
}
const bdir = (p: string): string => {
  const i = p.lastIndexOf("/") + 1;
  let head = p.slice(0, i);
  if (head && head !== "/".repeat(head.length)) head = head.replace(/\/+$/u, "");
  return head;
};
const bjoin = (a: string, b: string): string => b.startsWith("/") ? b : !a || a.endsWith("/") ? a + b : a + "/" + b;
const L1 = (s: string): Buffer => Buffer.from(s, "latin1");

/** **A commit's contents** as one key, counted as contentKey counts the tree (name and sha256 of the contents), from git's objects.
 *  null when the commit is not in this clone or cannot be read; a submodule is null (its count does not match the tree's; the stopping
 *  side). **A symlink is counted by what it points to**, as the tree's side does (a user's report: four symlinks read as "not in the
 *  clone"): inside the commit its blob, outside the file on disk, a folder or nothing `?` /
 *  **commit の中身**の指紋。contentKey と同じ数え方を git の物から取る。無い・読めない・submodule は null。
 *  **symlink は指す先の中身で数える**（commit の中なら blob、外なら disk の file、dir・無いなら `?`） */
export function commitKey(root: unknown, commit: string): string | null {
  let ls;
  try {
    ls = spawnSync("git", ["ls-tree", "-r", "-z", "--full-tree", commit], { cwd: root as string, timeout: 30000, maxBuffer: 1 << 30, stdio: ["ignore", "pipe", "pipe"] });
  } catch { return null; }
  if (ls.error || ls.status !== 0 || !ls.stdout?.length) return null;
  const ents: [string, string, boolean][] = [];
  for (const row of ls.stdout.toString("latin1").split("\0")) {
    if (!row) continue;
    const tab = row.indexOf("\t");
    const [mode, typ, oid] = row.slice(0, tab).split(" ");
    if (typ !== "blob") return null;
    ents.push([row.slice(tab + 1), oid, mode === "120000"]);
  }
  let cat;
  try {
    cat = spawnSync("git", ["cat-file", "--batch"], { cwd: root as string, input: ents.map((e) => e[1]).join("\n") + "\n", timeout: 60000, maxBuffer: 1 << 30 });
  } catch { return null; }
  if (cat.error) return null;
  const buf = cat.stdout;
  const body = new Map<string, Buffer>();
  let pos = 0;
  for (const [name] of ents) {
    const nl = buf.indexOf(0x0a, pos);
    if (nl < 0) throw pyError("ValueError", "subsection not found");
    const head = buf.subarray(pos, nl).toString("latin1").split(" ");
    if (head.length !== 3 || head[1] !== "blob") return null;
    const size = Number(head[2]);
    body.set(name, buf.subarray(nl + 1, nl + 1 + size));
    pos = nl + 1 + size + 1;
  }
  const links = new Set(ents.filter((e) => e[2]).map((e) => e[0]));
  const rootB = Buffer.from(root as string, "utf8").toString("latin1");   // os.fsencode(root), held as latin1 / latin1 で持つ
  const readDisk = (p: string): Buffer | null => {
    try { return readFileSync(L1(bjoin(rootB, p))); } catch { return null; }
  };
  const follow = (name0: string): Buffer | null => {
    let name = name0;
    for (let k = 0; k < 16; k++) {
      if (!links.has(name)) {
        if (body.has(name)) return body.get(name)!;
        return readDisk(name);   // a link to an untracked file reads the disk, as the tree's side does / 追跡外を指すなら disk を読む
      }
      const tgt = body.get(name)!.toString("latin1");
      const p = tgt.startsWith("/") ? tgt : normpath(bjoin(bdir(name), tgt));
      if (p.startsWith("/") || p === ".." || p.startsWith("../")) return readDisk(p);
      name = p;
    }
    return null;
  };
  const h = createHash("sha256");
  for (const [name] of ents) {
    h.update(L1(name));
    const data = follow(name);
    h.update(data === null ? Buffer.from("?") : createHash("sha256").update(data).digest());
  }
  return h.digest("hex");
}

// ---- the review loop's rounds (advice only) / 査読の輪の巡（助言だけ） ----

/** The entry of the tool that counts rounds (the TS core). The settings come first, read the way peer-guard reads them:
 *  MAYNAE_ROUNDS_CORE_PROJECT (a path from CLAUDE_PROJECT_DIR), then MAYNAE_ROUNDS_CORE (a path from the folder that holds hooks/, or an
 *  absolute one). Then the old places: the target repo's packages/core/bin, then three folders up from hooks. A copy of this gate placed
 *  one folder deeper (a product that takes it in) found nothing from a repo without the tool and recorded core_missing on every landing /
 *  巡を数える道具の入口。設定を先に読む（peer-guard と同じ読み方）。次に古い置き場（対象の repo、hooks から 3 つ上）。
 *  1 段深く取り込んだ写しは、道具の無い repo から使うと見つからず、着地のたびに core_missing を残していた */
export function roundsCore(env: NodeJS.ProcessEnv = process.env): string | null {
  const proj = env.CLAUDE_PROJECT_DIR || "", relp = env.MAYNAE_ROUNDS_CORE_PROJECT || "";
  if (proj && relp && pyIsfile(pyJoin(proj, relp))) return pyJoin(proj, relp);
  const here = dirname(fileURLToPath(import.meta.url));
  const own = env.MAYNAE_ROUNDS_CORE || "";
  if (own) {
    const p = resolve(dirname(here), own);
    if (pyIsfile(p)) return p;
  }
  const rel = join("packages", "core", "bin", "review-rounds.ts");
  for (const base of [proj, dirname(dirname(dirname(here)))]) {
    if (base && pyIsfile(pyJoin(base, rel))) return pyJoin(base, rel);
  }
  return null;
}

/** Python's `"advice" in out` for a JSON value (a number, a bool or null raises TypeError) / JSON の値への `"advice" in out` */
function adviceIn(out: unknown): boolean {
  if (isDict(out)) return Object.hasOwn(out, "advice");
  if (Array.isArray(out) || typeof out === "string") return out.includes("advice");
  throw pyError("TypeError", `argument of type '${pyType(out)}' is not iterable`);
}

/** Branch 3 of the review loop: the round, advice and field errors copied to the decision log. **Never used to decide** (only the record's kind
 *  decides: a tool failing at the landing gate would stop the landing itself). On failure x_round_error tells empty from 0. Waits 5 s
 *  (dispatch cuts each gate at 10 s and a cut gate passes). A JSON error's text is node's, not Python's /
 *  査読の輪の枝 3: 判定の記録に写す巡・助言・欄の誤り。**止めるかどうかには使わない**。落ちたら x_round_error。待ちは 5 秒。
 *  JSON の誤りの文は node のもの（Python の文とは違う） */
export function roundInfo(key: string, cwd: unknown): Record<string, unknown> {
  const core = roundsCore();
  if (!core) return { x_round: "", x_advice: "", x_round_error: "core_missing" };
  let out: unknown;
  try {
    const argv = ["node", core, "--key", key, "--repo", cwd, "--json"];
    for (const a of argv) if (typeof a !== "string") throw new TypeError(`expected str, bytes or os.PathLike object, not ${pyType(a)}`);
    const r = spawnSync("node", argv.slice(1) as string[], { encoding: "utf8", timeout: 5000, killSignal: "SIGKILL", stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, MAYNAE_REVIEW_DIR: reviewDir() } });
    if (r.error) {
      const code = (r.error as { code?: string }).code;
      if (code === "ETIMEDOUT") throw new Error(`Command '[${argv.map((a) => `'${a}'`).join(", ")}]' timed out after 5 seconds`);
      if (code === "ENOENT") throw new Error("[Errno 2] No such file or directory: 'node'");
      throw r.error;
    }
    out = pyJsonParse(r.stdout || "{}");
    //   Python's `rc != 0 or "advice" not in out`: the membership is not evaluated when rc is not 0 / rc が 0 でなければ中身を見ない
    if (r.status !== 0 || !adviceIn(out)) throw new Error(cut(pyStrip(r.stderr || `rc=${r.status}`), 120));
  } catch (e) {
    return { x_round: "", x_advice: "", x_round_error: cut(e instanceof Error ? e.message : String(e), 120) || "crash" };
  }
  const probs = pyGet(out, "problems");
  const parts = falsy(probs) ? [] : pyIter(probs);
  parts.forEach((p, i) => { if (typeof p !== "string") throw pyError("TypeError", `sequence item ${i}: expected str instance, ${pyType(p)} found`); });
  return { x_round: pyGet(out, "round"), x_advice: pyGet(out, "advice"), x_round_problems: cut((parts as string[]).join(","), 120) };
}

// ---- `-R`, landing and drafts / `-R`・着地・下書き ----

//   **The flags that take a value**; every other flag is a switch (2026-09-03, independent review): the list used to be the switches, so
//   an unknown flag skipped `-R` and passed. The reverse makes an unknown flag run the check (a false stop is in the decision log; a false pass
//   is not) / **値を取る旗の名簿。** これ以外は真偽と見なす（未知の旗の既定が「通す側」だった）
export const VALUE_FLAGS = new Set(["--title", "-t", "--body", "-b", "--body-file", "-F", "--base", "-B", "--head", "-H", "--repo", "-R",
  "--assignee", "-a", "--label", "-l", "--milestone", "-m", "--project", "-p", "--reviewer", "-r", "--template", "-T"]);
//   **The shape of a repository**: `[HOST/]OWNER/REPO` or a URL / リポジトリの形
export const REPO_SHAPE = new RegExp(`^(?:[a-zA-Z][a-zA-Z0-9+.-]*://|[${W}.@-]+[:/])?[${W}.-]+/[${W}.-]+(?:\\.git)?(?=\\n?$)`, "u");

/** Every `-R`/`--repo` value of the `gh pr create` steps (with `land`: of the `gh pr ready`/`gh pr merge` steps, 2026-12-10), or null when the shell cannot be read (the caller falls back to REPO_FLAG on
 *  the raw command, the stopping side). **Read after unwrapping** (2026-09-03): gh's flags are last-wins and prose `-R` is not a flag.
 *  A step that carries a command (`bash -c '…'`) is read inside too (2026-09-04, pass-through ⑦), and `gh` need not be first
 *  (`timeout 60 gh pr create …`) /
 *  `gh pr create` の段の `-R`／`--repo` の値を全部返す。読めなければ null。**ほどいてから読む。** 中に命令を持つ段は中身も読む */
export function repoFlags(cmd: string, land = false): string[] | null {
  const segs = segments(cmd);
  if (segs === null) return null;
  const out: string[] = [];
  for (const seg of segs) {
    for (const inner of payloads(seg)) {
      const got = repoFlags(inner, land);
      if (got === null) return null;
      out.push(...got);
    }
    const at = land ? Math.max(findWords(seg, ["gh", "pr", "ready"]), findWords(seg, ["gh", "pr", "merge"]))
      : findWords(seg, ["gh", "pr", "create"]);
    const flags = land ? VAL_FLAGS_LAND : VALUE_FLAGS;
    if (at < 0) continue;
    let i = at + 3;
    while (i < seg.length) {
      const t = seg[i];
      //   **The word after a value flag is its value** (2026-09-03): `--body "-R"` read `-R` as a flag / 値を取る旗の次の語は値
      if (flags.has(seg[i - 1])) { i++; continue; }
      if ((t === "-R" || t === "--repo") && i + 1 < seg.length) {
        out.push(seg[i + 1]);
        i += 2;
        continue;
      }
      for (const pre of ["-R=", "--repo=", "-R"]) {
        if (t.startsWith(pre) && t.length > pre.length) {
          //   **A joined flag is read only when it has a repository's shape** (2026-09-03): "no space" was a proxy that fails in Japanese
          //   (`--body "-Rを渡すと上流に立つ"` was stopped) / くっついた形は、リポジトリの形をしているときだけ読む
          const v = t.slice(pre.length);
          if (REPO_SHAPE.test(v)) out.push(v);
          break;
        }
      }
      i++;
    }
  }
  return out;
}

const LANDING: [string, string[]][] = [["ready", ["gh", "pr", "ready"]], ["merge", ["gh", "pr", "merge"]]];
const LANDING_LOOSE = new RegExp(`${NB}gh${S}+pr${S}+(ready|merge)${NA}`, "u");

//   **Whether a landing without a record stops** (2026-12-02): `MAYNAE_REVIEW_REQUIRED` "1" / "0" first, then the settings file's
//   `"review": {"required": true|false}`, then `MAYNAE_REVIEW_DEFAULT` "1" / "0", then REVIEW_DEFAULT. Not required: told, not
//   stopped. `MAYNAE_REVIEW_DEFAULT` (2026-12-05) is for a product that takes the gates in and stops by default: unlike the first knob,
//   a repo's own file still wins over it /
//   **記録の無い着地を止めるか**（2026-12-02）。`MAYNAE_REVIEW_REQUIRED` の "1"・"0" が先、次に設定 file の
//   `"review": {"required": true|false}`、次に `MAYNAE_REVIEW_DEFAULT` の "1"・"0"、最後に REVIEW_DEFAULT。求めないなら止めずに知らせる。
//   `MAYNAE_REVIEW_DEFAULT`（2026-12-05）は、門を取り込んで既定で止めたい製品のため。最初の摘みと違い、repo の設定 file がこれより先に効く
const REVIEW_DEFAULT = false;
/** The latest time (ms) the record tool, run in this transcript, said it wrote `<key>.json`, or 0. Only the output of a Bash call
 *  that runs review-record counts: a key in a prompt, or shown by another tool (`ls`, `cat`), does not (review 2026-12-15, F2a and G1) /
 *  この会話の記録の中で、記録の道具（review-record）が `<key>.json` を書いたと言った最後の時刻（ms）。無ければ 0。数えるのは review-record を
 *  走らせた Bash の出力だけ。頼みの文の鍵や、別の道具（ls・cat）が見せた鍵は数えない */
//   the record tool, or the one-liner the unreviewed message shows (it prints the same "wrote" line) / 記録の道具か、記録が無いときの文が見せる 1 行
export const RECORD_TOOL = /\breview-record\.(?:ts|mts|js)\b|json\.dump\(r,open\(p,'w'\),ensure_ascii=False\)\s*\n?\s*print\((?:p\+' を書いた（sha '|'Wrote '\+p\+' \(sha ')/;
export function keyInToolResults(file: string, key: string): number {
  let text = "";
  try { text = readFileSync(file, "utf-8"); } catch { return 0; }
  if (!text.includes(key)) return 0;
  const said = new RegExp(`${key}\\.json (?:を書いた（|\\(sha )`);
  const wrote = (s: string): boolean => said.test(s) || new RegExp(`^Wrote \\S*${key}\\.json \\(`, "m").test(s);
  const uses = new Set<string>();
  let last = 0;
  for (const ln of text.split("\n")) {
    let o: unknown;
    try { o = JSON.parse(ln); } catch { continue; }
    const m = isDict(o) ? (o as Payload).message : null;
    const c = isDict(m) ? (m as Payload).content : null;
    if (!Array.isArray(c)) continue;
    for (const x of c) {
      if (!isDict(x)) continue;
      if (x.type === "tool_use" && x.name === "Bash" && isDict(x.input) && RECORD_TOOL.test(pyStr((x.input as Payload).command))) uses.add(pyStr(x.id));
      if (x.type !== "tool_result" || !uses.has(pyStr(x.tool_use_id))) continue;
      const out = typeof x.content === "string" ? x.content : JSON.stringify(x.content ?? "");
      if (!out.includes(key) || !wrote(typeof x.content === "string" ? x.content : out.replace(/\\n/g, "\n"))) continue;
      const t = Date.parse(pyStr((o as Payload).timestamp));
      last = Math.max(last, Number.isFinite(t) ? t : 1);
    }
  }
  return last;
}

/** **Who wrote the record** (2026-12-15, the owner's decision: a review record counts only when someone other than the author wrote it).
 *  "subagent": in a subagent transcript of this session, the record tool run by Bash said it wrote the record; "other_session": the same
 *  in the transcripts of the session the record names (another one, on this machine); "author": neither, or the record file changed after
 *  the last such output (the parent rewrote it; review F2b). Transcripts are ordinary files and no gate stops a parent appending to them
 *  yet (premise P-TRANSCRIPTS). Files older than the record are not read (review F5) /
 *  **記録を書いたのは誰か**（2026-12-15、オーナーの決め: 査読の記録は本人以外が書いたものだけ数える）。
 *  "subagent": このセッションの子の体の会話の記録で、Bash で走らせた記録の道具が「その記録を書いた」と出力した。"other_session": 記録が
 *  名指す別のセッション（この機械）の会話の記録で同じことが起きた。"author": どちらでもない、または最後のその出力より後に記録の file が
 *  変わった（親が書き換えた）。会話の記録はふつうの file で、親の書き足しを止める門はまだ無い（前提 P-TRANSCRIPTS）。記録より古い file は読まない */
export function authorOf(transcriptPath: string, me: string, recSess: string, key: string, recMtimeMs: number): "subagent" | "other_session" | "author" {
  const SID = /^[\w-]+$/;
  //   A subagent's own transcript path (…/<session>/subagents/agent-*.jsonl) is read as its session's folder (review F6) /
  //   子の体の会話の記録の道が渡されたら、親のセッションの置き場として読む
  const parts = transcriptPath.split(/[\\/]/);
  const si = parts.lastIndexOf("subagents");
  const proj = si >= 2 ? parts.slice(0, si - 1).join("/") : dirname(transcriptPath);
  const SLACK = 2000;   // the tool writes the file, then its output is logged / 道具が file を書き、その後に出力が記録される
  const seen = (files: string[]): boolean => {
    let last = 0;
    for (const f of files) {
      try { if (statSync(f).mtimeMs + SLACK < recMtimeMs) continue; } catch { continue; }
      last = Math.max(last, keyInToolResults(f, key));
    }
    return last > 0 && recMtimeMs <= last + SLACK;
  };
  const agents = (root: string, sid: string): string[] => {
    const sub = join(root, sid, "subagents");
    try { return readdirSync(sub).filter((f) => f.startsWith("agent-") && f.endsWith(".jsonl")).map((f) => join(sub, f)); } catch { return []; }
  };
  if (SID.test(me) && seen(agents(proj, me))) return "subagent";
  if (recSess && recSess !== me && SID.test(recSess)) {
    const root = dirname(proj);
    let projs: string[] = [];
    try { projs = readdirSync(root); } catch { /* none / 無い */ }
    for (const pr of projs) {
      const main = join(root, pr, `${recSess}.jsonl`);
      if (existsSync(main) && seen([main, ...agents(join(root, pr), recSess)])) return "other_session";
    }
  }
  return "author";
}

export function reviewRequired(top: string): boolean {
  const e = process.env.MAYNAE_REVIEW_REQUIRED;
  if (e === "1") return true;
  if (e === "0") return false;
  const rv = repoConfig(top).review;
  const v = isDict(rv) ? rv.required : undefined;
  if (typeof v === "boolean") return v;
  const dv = process.env.MAYNAE_REVIEW_DEFAULT;
  if (dv === "1") return true;
  if (dv === "0") return false;
  return REVIEW_DEFAULT;
}

/** `ready` or `merge` when `gh pr ready` / `gh pr merge` stands as a command, else null. Read with the same unwrapping as create;
 *  unreadable falls back to the loose spelling, the stopping side (2026-09-04) /
 *  `gh pr ready`／`gh pr merge` が命令として在ればその語。読めなければ区切りを問わない綴りに落とす */
export function landingGate(cmd: string): string | null {
  for (const [name, words] of LANDING) {
    const hit = commandHit(cmd, words);
    if (hit === null) {
      const m = LANDING_LOOSE.exec(cmd);
      return m ? m[1] : null;
    }
    if (hit) return name;
  }
  return null;
}

const DRAFT_FLAGS = ["--draft", "-d"];
const GH_TRUE = new Set(["1", "t", "T", "true", "TRUE", "True"]);   // the spellings gh (Go's ParseBool) reads as true / gh が真と読む綴り

/** Whether the word is the draft flag: `--draft`/`-d`, or `--draft=<v>`/`-d=<v>` read **as gh reads it** (2026-09-05: `--draft=false`
 *  passed as a draft). An unreadable spelling is not a draft (needs a record; the stopping side) /
 *  この語は下書きの旗か。`=<値>` は gh と同じ綴りで解く。読めない綴りは下書きと読まない */
function draftToken(t: string): boolean {
  if (DRAFT_FLAGS.includes(t)) return true;
  for (const f of DRAFT_FLAGS) if (t.startsWith(f + "=")) return GH_TRUE.has(t.slice(f.length + 1));
  return false;
}

/** A draft: `gh pr create --draft`/`-d`, `gh pr ready --undo`. Unreadable: false (the stopping side) / 下書きか。読めなければ false */
export function draftFlag(cmd: string, gate: string): boolean {
  const segs = segments(cmd);
  if (segs === null) return false;
  for (const seg of segs) {
    const at = findWords(seg, ["gh", "pr", gate]);
    if (at < 0) continue;
    const rest = seg.slice(at + 3);
    if (gate === "create" && rest.some(draftToken)) return true;
    if (gate === "ready" && rest.includes("--undo")) return true;
  }
  return false;
}

//   **`gh pr merge --admin` lands past the branch protection** (2026-12-20): a public repo's main requires its checks, but the admin override
//   is kept, and an AI session's gh key holds the admin's rights. `--admin` merges with the checks red or not run. A review record does not
//   make it safe (the record says the contents were read, not that the checks passed), so this is looked at before everything else, in any
//   repository, inside or outside a tree. **No word lets it through**: an `allow` written in the command is written by the same session that
//   wants to merge. A person who means it merges on GitHub's page or types the command in their own terminal /
//   **`gh pr merge --admin` は枝の保護を飛ばして着地する**（2026-12-20）。公開の repo の main は check を必須にしているが、管理者の上書きは残してあり、
//   AI のセッションの gh の鍵は管理者の権限を持つ。`--admin` は check が赤でも走っていなくても合流する。査読の記録があっても安全にならない（記録は中身を
//   読んだことで、check が通ったことではない）ので、ほかのどの検査より先に、どの repo でも、木の内でも外でも見る。**どの語でも通さない**: 命令に書く `allow` は、
//   合流したいセッション自身が書ける。本当に要るなら、人が GitHub の画面で合流するか、自分の端末で打つ
const ADMIN_LOOSE = /(?<![\p{L}\p{N}_-])--admin(?![\p{L}\p{N}_-])(?!=(?:0|f|F|false|FALSE|False)(?![^\s;&|]))/u;
//   Flags may stand between the words (`gh -R o/r pr merge`), so only the order is asked for (2026-12-20, review A5) /
//   語の間に旗が入りうる（`gh -R o/r pr merge`）ので、順だけを見る（2026-12-20、査読 A5）
const MERGE_LOOSE = new RegExp(`${NB}gh${NA}[^;&|\\n]*?${NB}pr${NA}[^;&|\\n]*?${NB}merge${NA}`, "u");

/** Where `gh … pr … merge` stands in a step when flags stand between the words (`gh -R o/r pr merge 5`, `gh pr -R o/r merge 5`): the index
 *  as if the three words were together (the merge word minus 2), or -1. Only the order is asked for, the stopping side (2026-12-20, review A5) /
 *  語の間に旗が入った `gh … pr … merge` の位置（3 語が並んだときと同じ、merge の語の位置 − 2）。無ければ -1。順だけを見る（止める側） */
function mergeApart(seg: string[]): number {
  const g = seg.findIndex((w, i) => (w === "gh" || w.endsWith("/gh")) && runsAt(seg, i));
  if (g < 0) return -1;
  const p = subcommand(seg, g + 1, "pr");
  const m = p < 0 ? -1 : subcommand(seg, p + 1, "merge");
  return m < 0 ? -1 : m - 2;
}

/** Where the first word from `from` that is no flag (nor the value of `-R` / `--repo`) stands, when it is `name`; else -1. gh takes that
 *  word as the subcommand (2026-12-21, review B3: `gh pr list --label merge --admin` lists) /
 *  from から、旗（と `-R`・`--repo` の値）でない最初の語が name なら、その位置。でなければ -1。gh はその語を子の命令と読む（査読 B3） */
function subcommand(seg: string[], from: number, name: string): number {
  for (let i = from; i < seg.length; i++) {
    if (seg[i] === "-R" || seg[i] === "--repo") { i++; continue; }
    if (seg[i].startsWith("-")) continue;
    return seg[i] === name ? i : -1;
  }
  return -1;
}

//   Commands that read the words after them as data: searches and git (`git log --grep gh …`, `git grep`) / 後ろの語をデータとして読む命令: 探す命令と git
const DATA_READERS = new Set(["grep", "egrep", "fgrep", "rg", "ag", "ack", "git"]);
/** Whether the word at i runs as the step's command (2026-12-21, review B3): it does unless a command that reads its words as data stands
 *  before it. `grep -e gh -e pr -e merge -e --admin` and `git log --grep gh …` hold the words as data; any other word before gh (`ssh amate`,
 *  `watch -n 9`, `doas`, `npx`, `timeout 9`) may run it, the stopping side (review C1) /
 *  i の語が段の命令として走るか（2026-12-21、査読 B3）: 前に、語をデータとして読む命令が無ければ走る。`grep -e gh -e pr -e merge -e --admin`・
 *  `git log --grep gh …` の語はデータ。gh の前のほかの語（`ssh amate`・`watch -n 9`・`doas`・`npx`・`timeout 9`）は gh を走らせうる（止める側、査読 C1） */
function runsAt(seg: string[], i: number): boolean {
  return !seg.slice(0, i).some((w) => DATA_READERS.has((w.split("/").pop() || w).toLowerCase()));
}

/** The words of a step with a value flag's value blanked when that value is itself a value flag: `-t -b --admin` is `-t <value> --admin`,
 *  so the word before `--admin` is no value flag and `--admin` is read as a flag, as gh reads it (2026-12-20, review A4) /
 *  値を取る旗の値が、それ自体値を取る旗の綴りなら空にした段の語。`-t -b --admin` は `-t <値> --admin` になり、`--admin` の前の語は値の旗でなくなる
 *  （gh の読み方と同じ。2026-12-20、査読 A4） */
function blankFlagValues(seg: string[], from: number): string[] {
  const out = [...seg];
  for (let i = from; i < out.length - 1; i++) {
    if (VAL_FLAGS_LAND.has(out[i]) && VAL_FLAGS_LAND.has(out[i + 1])) { out[i + 1] = "\u0000"; i++; }
    else if (VAL_FLAGS_LAND.has(out[i])) i++;
  }
  return out;
}

/** Whether a `gh pr merge` step of the command carries `--admin` (or `--admin=<true>`, read as gh reads it). Read after unwrapping, the
 *  steps inside `bash -c '…'` and `eval` too; the word after a value flag is its value (`--body --admin` is no flag). Unreadable: the
 *  loose spellings, the stopping side /
 *  命令の `gh pr merge` の段が `--admin`（か gh が真と読む `--admin=<値>`）を持つか。ほどいてから読み、`bash -c '…'`・`eval` の中の段も読む。値を取る旗の
 *  次の語は値（`--body --admin` は旗でない）。読めなければ区切りを問わない綴りで見る（止める側） */
export function adminMerge(cmd: string, depth = 0): boolean {
  //   Only the words that run as gh are read (2026-12-21, review B3): a step is cut at a newline too, and what `$(…)` and backquotes run
  //   is read as its own command (the step keeps one word in its place), so the head of each step is its command /
  //   gh として走る語だけを読む（2026-12-21、査読 B3）: 改行でも段を割り、`$(…)`・逆引用符で走る物は別の命令として読む（段にはその所に 1 語を残す）。
  //   それで段の頭がその段の命令になる
  const subs = depth > 8 ? null : substitutions(maskHeredoc(cmd));
  let flat = maskHeredoc(cmd);
  for (let n = (subs ?? []).length - 1; n >= 0; n--) flat = flat.slice(0, subs![n][0]) + `\${__S${n}}` + flat.slice(subs![n][1]);
  const segs = subs === null ? null : segments(flat, { newline: true });
  if (segs === null) return MERGE_LOOSE.test(cmd) && ADMIN_LOOSE.test(cmd);
  for (const [, , inner] of subs ?? []) if (adminMerge(inner, depth + 1)) return true;
  for (const seg of segs) {
    //   A body run inside (`bash -c "$(echo gh pr merge 5 --admin)"`) that still holds a `$(…)` of this command: what it runs is printed by
    //   that `$(…)`. Put back, it is read by the loose spellings, the stopping side (2026-12-21, review C2) /
    //   中で走る本文（`bash -c "$(echo gh pr merge 5 --admin)"`）にこの命令の `$(…)` が残るなら、走る物はその `$(…)` が出す。戻して区切りを問わない綴りで見る
    //   （止める側、2026-12-21、査読 C2）
    for (const inner of payloads(seg)) {
      if (!/\$\{__S\d+\}/u.test(inner)) continue;
      const t = inner.replace(/\$\{__S(\d+)\}/gu, (m0, k: string) => (subs?.[Number(k)] ? `$(${subs[Number(k)][2]})` : m0));
      if (MERGE_LOOSE.test(t) && ADMIN_LOOSE.test(t)) return true;
    }
    for (const inner of payloads(seg)) if (adminMerge(inner, depth + 1)) return true;
    const f = findWords(seg, ["gh", "pr", "merge"]);
    const at0 = f >= 0 && runsAt(seg, f) ? f : -1;
    const at = at0 >= 0 ? at0 : mergeApart(seg);
    if (at < 0) continue;
    //   `--admin=<true>` before merge (`gh pr --admin=true merge 5`): gh takes a flag in that form wherever it stands while it looks for
    //   the subcommand (2026-12-21, review B4) / merge の前の `--admin=<真>`。gh は子の命令を探す間、どこに立つその形も旗と読む（査読 B4）
    if (at0 < 0 && seg.slice(0, at + 2).some((t) => /^--admin=/u.test(t) && GH_TRUE.has(t.slice(t.indexOf("=") + 1)))) return true;
    if (flagsAdmin(blankFlagValues(seg, at + 3), at)) return true;
    //   A word put in by `$(…)` that may print `--admin` (`gh pr merge 5 $(echo --admin)`): the stopping side /
    //   `--admin` を出しうる `$(…)` の語（`gh pr merge 5 $(echo --admin)`）は止める側
    //   A name of no `$(…)` of this command (one of the command around it, reaching here through `bash -c "gh pr merge 5 $(…)"`, or typed as
    //   it is) is a value not known: the stopping side (2026-12-21: push-guard's replay crashed on that form) /
    //   この命令の `$(…)` でない名（`bash -c "gh pr merge 5 $(…)"` から届いた外の命令の物か、そのまま打たれた物）は分からない値: 止める側
    //   （2026-12-21: push-guard の流し直しがその形で落ちた）
    for (const w of seg.slice(at + 3)) for (const m of w.matchAll(/\$\{__S(\d+)\}/gu)) if (ADMIN_LOOSE.test(subs![Number(m[1])]?.[2] ?? "--admin")) return true;
  }
  return false;
}

/** Whether the words after `gh pr merge` (at: where the three words start) carry `--admin` as a flag / `gh pr merge` の後の語が旗の `--admin` を持つか */
function flagsAdmin(seg: string[], at: number): boolean {
  {   // the block keeps the loop's lines as the ledger's targets name them / 台帳の的が名指す行の形を保つための塊
    for (let i = at + 3; i < seg.length; i++) {
      if (VAL_FLAGS_LAND.has(seg[i - 1])) continue;
      const t = seg[i];
      if (t === "--admin") return true;
      if (t.startsWith("--admin=") && GH_TRUE.has(t.slice("--admin=".length))) return true;
    }
  }
  return false;
}

/** **Is there a record that someone read these contents?** The record and the key that found it. Two keys (2026-08-30): the contents'
 *  key (the house way) and the sha (kept so older records stay readable). **An unreadable record is the same as none** (breaking a
 *  record must not be an escape), and so is one that is not an object /
 *  **この中身を読んだ記録が在るか。** 読めない記録・object でない記録は「無い」と同じ */
export function reviewed(...keys: (string | null)[]): [Payload | null, string | null] {
  for (const k of keys) {
    if (!k) continue;
    const p = join(reviewDir(), k + ".json");
    if (!pyExists(p)) continue;
    let r: unknown;
    try { r = pyJsonParse(UTF8.decode(readFileSync(p))); } catch { continue; }
    if (isDict(r)) return [r, k];
  }
  return [null, null];
}

// ---- a PR that only records mutation results / 変異試験の結果だけを書く PR ----

//   Such a PR is a table a workflow wrote; a reviewer only compared its numbers with the ones before. The gate compares them itself
//   (2026-12-30, the owner's decision, to be decided again after 2027-01-11: from then on a review record is needed as before).
//   It can only add a pass: anything different, unread or late is stopped as a PR without a record /
//   この PR は workflow が書いた表で、査読の係がしていたのは前の数との見比べだけだった。それを門が自分でする（2026-12-30、オーナーの決め。
//   2027-01-11 を過ぎたら決め直すので、その後は前と同じく査読の記録が要る）。足すのは通す道だけで、違う・読めない・期限の後は、記録の無い PR として止める
export const RESULTS_UNTIL = Date.parse("2027-01-12T00:00:00+09:00");
const RESULTS_FILE = /^(\.[\w-]+\/ledger)\/mutation_results\.json$/u;
type Results = { run: Payload; results: Map<string, string> };

/** The results file's text, or null when it is not in the form the workflow writes / 結果の file の字。workflow が書く形でなければ null */
export function parseResults(raw: string | null): Results | null {
  let v: unknown;
  try { v = JSON.parse(raw ?? ""); } catch { return null; }
  if (!isDict(v) || !isDict(v.last_full_run) || !isDict(v.results)) return null;
  if (Object.keys(v).some((k) => !["last_full_run", "results", "seconds"].includes(k))) return null;
  const es = Object.entries(v.results);
  return es.every((e): e is [string, string] => typeof e[1] === "string") ? { run: v.last_full_run, results: new Map(es) } : null;
}

/** What does not agree between the results before and now; empty = nothing. `ledger` is the target list of the commit the run was made on.
 *  A larger number of targets alone is no difference: targets are added all the time /
 *  前と今の結果の食い違い。空なら無し。`ledger` は、走行が当てた commit の的の一覧。的が増えただけでは食い違いとしない */
export function resultProblems(was: Results, now: Results, ledger: unknown): string[] {
  const out: string[] = [];
  const words = [...now.results.values()], of = (w: string): number => words.filter((x) => x === w).length;
  const n = now.run, red = of("red"), survived = of("survived"), equivalent = of("equivalent");
  //   Every other word is a target that could not be judged (`not_judged:<why>`) / ほかの語はどれも、判定できなかった的（`not_judged:<理由>`）
  const unjudged = words.length - red - survived - equivalent;
  if (n.targets !== words.length || n.red !== red || n.survived !== survived || n.equivalent !== equivalent || n.not_judged !== unjudged) out.push("counts");
  //   By number, not by key: the results' keys are made from a target's content, not taken from the ledger's `key` /
  //   数で照らす。結果の鍵は的の中身から作った字で、台帳の `key` ではない
  if (!Array.isArray(ledger) || !ledger.length || ledger.length !== words.length) out.push("targets");
  if ([...now.results].some(([k, v]) => v !== "red" && was.results.get(k) !== v)) out.push("not_red");
  if (unjudged > [...was.results.values()].filter((x) => !["red", "survived", "equivalent"].includes(x)).length) out.push("more_not_judged");
  return out;
}

/** null: not a PR of results only, or past the day. Else what differs, and the line to be found on the PR /
 *  null は、結果だけの PR でないか、期限の後。ほかは、食い違いと、PR に在るべき 1 行 */
export function resultsCheck(cwd: unknown, sha: string, at: number): { base: string; problems: string[]; line: string } | null {
  if (!(at < RESULTS_UNTIL)) return null;
  const base = git(cwd, "symbolic-ref", "--short", "refs/remotes/origin/HEAD") || "origin/main";
  const from = git(cwd, "merge-base", base, sha);
  const raw = from ? git(cwd, "diff", "--raw", "--no-renames", "--no-abbrev", "--ignore-submodules=none", from, sha) : null;
  //   One row, a changed plain file: an added, deleted or retyped file, or a second file, is not this kind of PR /
  //   1 行だけ、ふつうの file の変更。足した・消した・種類を変えた file や、2 つ目の file が在れば、この種の PR ではない
  const m = /^:100644 100644 [0-9a-f]{40} [0-9a-f]{40} M\t(\S+)$/u.exec(raw ?? "");
  const dir = m && RESULTS_FILE.exec(m[1])?.[1];
  if (!m || !dir) return null;
  const show = (c: string, p: string): string | null => git(cwd, "show", `${c}:${p}`);
  const was = parseResults(show(from!, m[1])), now = parseResults(show(sha, m[1]));
  const ranOn = pyStr(now?.run.commit ?? "");
  if (!was || !now || !/^[0-9a-f]{40}$/u.test(ranOn) || git(cwd, "merge-base", "--is-ancestor", ranOn, sha) === null) {
    return { base, problems: ["unread"], line: "" };
  }
  let ledger: unknown = null;
  try { ledger = JSON.parse(show(ranOn, `${dir}/mutations.json`) ?? ""); } catch { /* no list: "targets" / 一覧なしは targets */ }
  const problems = resultProblems(was, now, ledger);
  //   A run on an older commit than the results before does not replace them / 前の結果より古い commit の走行では、置き換えない
  if (git(cwd, "merge-base", "--is-ancestor", pyStr(was.run.commit), ranOn) === null) problems.push("older_run");
  //   The results before are the ones on the base now, not older ones / 前の結果は、いまの本線の物（古い物と比べない）
  if (git(cwd, "rev-parse", `${base}:${m[1]}`) !== git(cwd, "rev-parse", `${from}:${m[1]}`)) problems.push("base_moved");
  const pair = (k: string): string => `${pyStr(was.run[k])} -> ${pyStr(now.run[k])}`;
  return { base, problems, line: `Mutation results check: HEAD ${sha}, results before ${from!.slice(0, 12)}, targets ${pair("targets")}, red ${pair("red")}, `
    + `not judged ${pair("not_judged")}, differences 0` };
}

/** The seconds the last gh may take, from what the gate has used: the entry cuts a gate at 10 s and **a cut gate passes**, so 2 s are kept
 *  for the answer. Whole seconds: a time limit with a fraction of a ms is refused. Under 1: too late to ask / 最後の gh に使える秒。入口は門を 10 秒で切り、**切られると通る**ので、答える分に 2 秒残す。端数の
 *  ミリ秒は待ち時間として断られるので、秒は整数にする。1 に足りなければ、聞く時間が無い */
function ghSeconds(started: number): number {
  const left = Math.floor(8 - (performance.now() - started) / 1000);
  return Math.min(4, left);
}

/** Is this line in a comment of the PR a workflow opened from this HEAD to this base? null: the PR is not that one, or cannot be read /
 *  workflow がこの HEAD からこの土台へ開いた PR のコメントに、この 1 行が在るか。その PR でないか読めなければ null */
function commented(cwd: unknown, cmd: string, sha: string, base: string, line: string, sec: number): boolean | null {
  if (sec < 1) return null;
  const sel = prSelector(cmd), repo = prRepo(cmd), at = repo ? ["-R", repo] : [];
  try {
    const r = pyRun(["gh", "pr", "view", ...(sel ? [sel] : []), ...at, "--json", "headRefOid,baseRefName,author,comments"],
      cwd as string, sec);
    const v = r.status === 0 ? JSON.parse(r.stdout) as Payload : null;
    if (!isDict(v) || v.headRefOid !== sha || base !== `origin/${pyStr(v.baseRefName)}`) return null;
    if (!isDict(v.author) || v.author.is_bot !== true || v.author.login !== "app/github-actions") return null;
    return Array.isArray(v.comments) && v.comments.some((c) => isDict(c) && pyStr(c.body).split("\n").some((l) => l.trim() === line));
  } catch { return null; }
}

// ---- the owner's words that allowed a merge / 合流を許したオーナーの言葉 ----

//   gh runs under the owner's own name, so GitHub cannot say whether a merge was allowed, or by whom it was typed. The agent names the
//   words (`MAYNAE_APPROVAL='<words of the owner>' gh pr merge …`; `<session id>:<words>` for another conversation on this machine) and
//   **the gate looks them up itself in the lines the person typed**: a sentence the agent wrote is no evidence. Whether the words really
//   allow this PR is for a person to read later (2026-12-24, the owner's decision: count only at first) /
//   gh はオーナーの名で走るので、許しの在った合流かどうかが GitHub からは分からない。エージェントが言葉を指し（この機械の別の会話なら
//   `<会話の id>:<言葉>`）、**門が、人の打った行からその言葉を自分で探す**。エージェントが書いた文は証にならない。その言葉が本当にこの PR を
//   許すかは、後から人が読む（2026-12-24、オーナーの決め: 初めは数えるだけ）
const APPROVAL = "MAYNAE_APPROVAL=";
const approvalDir = (): string => process.env.MAYNAE_APPROVAL_DIR ?? join(stateDir(), "merge");
const oneLine = (s: string): string => s.normalize("NFKC").replace(/\s+/gu, " ").trim();

/** A merge step of a command: the words named in front of it ("" when none), the PR word and the repo of that step /
 *  命令の中の合流の段 1 つ。前で指した言葉（無ければ ""）と、その段の PR の語と repo */
type Merge = { named: string; sel: string; repo: string };

/** The words of each step, split inside "(…)" and "$(…)" too. **What is quoted stays a word**: a mark in quotes (`-b "a; b"`) is no separator, an
 *  empty quote (`-b ""`) is still a word, and the digit of a redirect (`2> err`) is no word (`5 > out` keeps the 5). Null when not readable /
 *  段ごとの語。「(…)」「$(…)」の中も割る。**引用の中の物は語のまま**: 引用の中の記号（`-b "a; b"`）は区切りでなく、空の引用（`-b ""`）も 1 語で、
 *  転送の数字（`2> err`）は語でない（`5 > out` の 5 は残る）。読めなければ null */
const MARKS = "();<>|&`'\"";
//   Read from the start: a comment, `\x`, `$'…'`, '…' and "…". An apostrophe in a comment or `\'` opens no quote /
//   頭から順に読む: 註・`\x`・`$'…'`・'…'・"…"。註の中の `'` と `\'` は、引用を開かない
const TOKENS = /(?<=^|[\s;|&()`])#[^\n]*|\\[^]|\$'(?:\\[^]|[^'\\])*'|'[^']*'|"(?:\\[^]|[^"\\])*"/gu;
const hide = (s: string): string => s.replace(/[();<>|&`]/gu, (c) => String.fromCharCode(0xE100 + MARKS.indexOf(c)));
const bareMark = (s: string): string => s.replace(/\\([();<>|&`'"])/gu, (_, c: string) => String.fromCharCode(0xE100 + MARKS.indexOf(c)));
function stepWords(cmd: string): string[][] | null {
  //   Marks in quotes become private-use characters while the steps are split, then come back / 引用の中の記号は、割る間だけ私用の字に替えて後で戻す
  const hid = maskHeredoc(cmd).replace(TOKENS, (q) => q[0] === "#" ? "" : q[0] === "\\" ? bareMark(q) : q[0] === "$" ? hide(bareMark(q.slice(1))) : hide(q))
    .replace(/(^|[\s;|&()`])\d(?=[<>])/gu, "$1").replace(/\)(?=[<>])/gu, ") ");
  const segs = segments(hid, { newline: true, nested: true });
  if (segs === null) return null;
  const out: string[][] = [];
  for (const seg of segs) {
    let cur: string[] = [];
    //   `(a); b`: the reader leaves `);` as a word / 共通の読み手は `(a); b` の `);` を語として残す
    for (const w of seg) { if (/^[();|&`]+$/u.test(w)) { out.push(cur); cur = []; } else cur.push(w); }
    out.push(cur);
  }
  return out;
}
const shown = (w: string): string => w.replace(/[\uE100-\uE109]/gu, (c) => MARKS[c.charCodeAt(0) - 0xE100]);

/** The PR word and the repo of a step, from its words after `gh pr merge`. A redirect and its target are neither /
 *  `gh pr merge` の後の語から、その段の PR の語と repo を読む。転送とその先は入れない */
function landed(rest: string[]): { sel: string; repo: string } {
  let sel = "", repo = "";
  for (let i = 0; i < rest.length; i++) {
    const w = rest[i], next = rest[i + 1] ?? "";
    if (/^[<>&|]+$/u.test(w)) { i++; continue; }
    if (w === "-R" || w === "--repo") { repo = next; i++; }
    else if (VAL_FLAGS_LAND.has(w)) i++;
    else if (/^(?:--repo=|-R)/u.test(w)) repo = w.replace(/^(?:--repo=|-R=?)/u, "");
    else if (!w.startsWith("-")) sel ||= w;
  }
  return { sel: shown(sel), repo: shown(repo) };
}

/** Every `gh pr merge` step the gate can read, in order. Words shown by a reader (`echo gh pr merge`), `--help` and `--disable-auto` merge
 *  nothing. A merge inside `bash -c` or with flags before `pr` is not read here /
 *  門が読める `gh pr merge` の段を順に。読み手の材料（`echo gh pr merge`）・`--help`・`--disable-auto` は合流しない。`bash -c` の中や、`pr` の前に旗の
 *  在る合流は、ここでは読めない */
export function merges(cmd: string): Merge[] {
  const segs = stepWords(cmd);
  if (segs === null) return MERGE_LOOSE.test(cmd) ? [{ named: "", sel: "", repo: "" }] : [];
  const out: Merge[] = [];
  for (const seg of segs) {
    const at = findWords(seg, ["gh", "pr", "merge"]);
    if (at < 0 || !runsAt(seg, at)) continue;
    const before = seg.slice(0, at), rest = seg.slice(at + 3);
    if (before.some((w) => /^(?:echo|printf)$/u.test(w)) || blankFlagValues(rest, 0).some((w) => /^(?:-h|--help|--disable-auto)$/u.test(w))) continue;
    const w = before.filter((t) => t.startsWith(APPROVAL)).pop();
    out.push({ named: w === undefined ? "" : shown(w.slice(APPROVAL.length)).trim(), ...landed(rest) });
  }
  return out;
}

/** The lines of a file from the last to the first, without holding the whole file (records of 900 MB are in use here) /
 *  file の行を後ろから順に。丸ごとは持たない（この機械には 900 MB の記録が在る） */
function* linesBack(file: string): Generator<Buffer> {
  const fd = openSync(file, "r"), STEP = 1 << 23;
  try {
    let pos = fstatSync(fd).size, tail: Buffer[] = [];
    while (pos > 0) {
      const n = Math.min(STEP, pos), buf = Buffer.alloc(n);
      pos -= n;
      for (let got = 0; got < n;) { const k = readSync(fd, buf, got, n - got, pos + got); if (!k) throw new Error("short read"); got += k; }
      let end = n;
      for (let i = buf.lastIndexOf(10); i >= 0; i = i ? buf.lastIndexOf(10, i - 1) : -1) {
        yield tail.length ? Buffer.concat([buf.subarray(i + 1, end), ...tail]) : buf.subarray(i + 1, end);
        tail = []; end = i;
      }
      tail.unshift(buf.subarray(0, end));
    }
    if (tail.length) yield Buffer.concat(tail);
  } finally { closeSync(fd); }
}

/** The last line the person typed that holds the words, or null. Typed means origin "human" and promptSource typed or queued: a notice, a
 *  peer's message, a summary, a tool result and an accepted suggestion are not, nor is what the person pasted (someone else may have written
 *  it). Fewer than four characters must be the whole line /
 *  その言葉を含む、人が打った最後の行。無ければ null。打った行とは、origin が human で promptSource が typed か queued の行。知らせ・ほかの会話の便・
 *  要約・道具の結果・受け入れた候補は入らず、行の中の貼った文も入らない（書いたのが別の者かもしれない）。4 字に満たない言葉は、行の全体と同じときだけ */
export function typedLine(file: string, words: string): { text: string; at: string } | null {
  const want = oneLine(words);
  if (!want) return null;
  const said = (c: unknown): string => typeof c === "string" ? c : !Array.isArray(c) ? "" :
    c.filter((x) => isDict(x) && x.type === "text").map((x) => pyStr((x as Payload).text)).join("\n");
  for (const raw of linesBack(file)) {
    if (!raw.includes('"human"')) continue;
    let d: unknown;
    try { d = JSON.parse(raw.toString("utf8")); } catch { continue; }
    if (!isDict(d) || d.isSidechain) continue;
    const att = isDict(d.attachment) ? d.attachment as Payload : null;
    let t = "";
    if (d.type === "attachment" && att?.type === "queued_command" && isDict(att.origin) && (att.origin as Payload).kind === "human") t = said(att.prompt);
    else if (d.type === "user" && isDict(d.origin) && (d.origin as Payload).kind === "human" && (d.promptSource === "typed" || d.promptSource === "queued")
      && !d.isMeta && !d.isCompactSummary && d.toolUseResult === undefined) t = said(isDict(d.message) ? (d.message as Payload).content : "");
    //   A paste ends at the closing tag with its own id: a pasted text can hold such tags itself. Without one it runs to the end /
    //   貼った文は、同じ id の閉じの札まで（貼った文の中にも札が在りうる）。無ければ終わりまで
    t = t.replace(/<pasted_content\b([^>]*)>[\s\S]*?(?:<\/pasted_content(?=[^>]*=)\1>|$)/gu, " ");
    const f = oneLine(t), i = f.indexOf(want);
    if (f === want || ([...want].length >= 4 && i >= 0)) return { text: t.length <= 2000 ? t.trim() : f.slice(Math.max(0, i - 900), i + want.length + 900), at: pyStr(d.timestamp) };
  }
  return null;
}

/** The transcript of a session: this one's own, or another's on this machine / 会話の記録の道。この会話の物か、この機械の別の会話の物 */
function transcriptOf(tp: string, sid: string): string | null {
  const parts = tp.split(/[\\/]/), si = parts.lastIndexOf("subagents");
  const proj = si >= 2 ? parts.slice(0, si - 1).join("/") : dirname(tp);
  if (!sid) return si >= 2 ? `${parts.slice(0, si).join("/")}.jsonl` : tp;
  const root = dirname(proj);
  for (const pr of readdirSync(root)) { const f = join(root, pr, `${sid}.jsonl`); if (existsSync(f)) return f; }
  return null;
}

/** Count each merge of a command that passes and keep the words that allowed it. The PR, the repo and the HEAD are the merge step's own: a
 *  command can land another PR beside it. Returns the note for the agent, or "". **Never stops**: whatever fails in here is a row /
 *  通る命令の合流を 1 つずつ数え、許した言葉を残す。PR・repo・HEAD は、その合流の段の物（同じ命令が別の PR を着地させることがある）。返すのは
 *  エージェントへの一言か ""。**止めない**: 中で何が落ちても行になるだけ */
function approval(d: Payload, cmd: string, cwd: unknown, sha: string): string {
  let notes = "", all: Merge[] = [], looks = 0;
  try { all = merges(cmd); } catch (e) { record(d, "note", "approval_unread", { x_error: cut(e instanceof Error ? e.message : String(e), 120) }); }
  for (const { named, sel, repo: flag } of all) {
    const pr = /^(?:https?:\/\/\S+\/pull\/)?#?(\d+)\/?$/u.exec(sel)?.[1] ?? "";
    let row: Record<string, unknown> = { x_pr: pr };
    try {
      if (!named) { record(d, "note", "approval_missing", row); continue; }
      const same = all.length === 1 && prSelector(cmd) === sel && prRepo(cmd) === flag;
      //   At most one more look at GitHub, and a short one: a hook has 30 seconds in all / GitHub を見に行くのは、あと 1 回、短く（hook は全部で 30 秒）
      const head = (same ? sha : looks++ ? "" : prHead(cwd, cmd, sel, flag, 5)) ?? "", repo = splitRepo(flag || originRepo(cwd).join("/"))[1];
      row = { sha: head.slice(0, 12), x_pr: pr };
      const m = /^([0-9a-f]{8}-[0-9a-f-]{27}):([\s\S]*)$/u.exec(named), tp = falsy(d.transcript_path) ? "" : pyStr(d.transcript_path);
      const file = tp ? transcriptOf(tp, m ? m[1] : "") : null;
      if (!file) { record(d, "note", "approval_unread", row); continue; }
      const line = typedLine(file, m ? m[2] : named);
      if (!line) { record(d, "note", "approval_not_found", row); continue; }
      const session = m ? m[1] : falsy(d.session_id) ? "" : pyStr(d.session_id);
      const kept = join(approvalDir(), `${repo.replace(/[^\w.-]+/gu, "-") || "repo"}-${pr || head.slice(0, 12) || "pr"}.jsonl`);
      mkdirSync(approvalDir(), { recursive: true, mode: 0o700 });
      //   One row for each try, so that a later one does not erase the first / 打つたびに 1 行。後の行が前の証を消さない
      appendFileSync(kept, JSON.stringify({ repo, pr, head, approved_at: line.at, session, named: m ? m[2] : named, line: line.text,
        seen_at: new Date().toISOString() }) + "\n", { mode: 0o600 });
      record(d, "note", "approval_found", { ...row, x_approved_at: line.at, x_other_session: !!m });
      notes += text("pr-guard.approval_found", { at: line.at, session, head: head.slice(0, 12), file: kept });
    } catch (e) {
      record(d, "note", "approval_unread", { ...row, x_error: cut(e instanceof Error ? e.message : String(e), 120) });
    }
  }
  return notes;
}

// ---- the gate / 門 ----

function main(d: Payload): void {
  const event = falsy(d.hook_event_name) ? "PreToolUse" : d.hook_event_name;
  try {
    gate(d, event);
  } catch (e) {
    //   **A crash closes** under the event the Python gate used (an empty name reads as PreToolUse) / 落ちたら閉じる（空の行事名は PreToolUse）
    const why = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    noteCrash(HOOK, d, why.slice(0, 300));
    close(typeof event === "string" ? event : "", why, HOOK, !falsy(d.stop_hook_active));
  }
}

function gate(d: Payload, event: unknown): void {
  const started = performance.now();
  if (event !== "PreToolUse") { record(d, "skip", "not_applicable"); return; }
  if (d.tool_name !== "Bash") { record(d, "skip", "not_bash"); return; }
  const ti = d.tool_input;
  const c0 = pyGet(falsy(ti) ? {} : ti, "command");
  const cmd = (falsy(c0) ? "" : c0) as string;
  //   **Only separators outside quotes count**; CD uses the same / 区切りは引用の外のものだけ数える
  const shell = unquoted(cmd);
  //   **Unwrap before matching** (2026-09-04): by spelling it missed six prefixes (timeout, env, nice, an absolute path …) and read
  //   heredoc bodies as commands. Unreadable: the raw spelling, quotes included, the stopping side. **The gate is the landing**
  //   (2026-09-04): `ready`, `merge`, and `create` without `--draft` /
  //   **ほどいてから当てる。** 読めなければ引用の中も含めた生の綴りに当てる（止める側）。**門は着地**
  let hit = commandHit(cmd, ["gh", "pr", "create"]);
  if (hit === null) hit = PR_LOOSE.test(cmd);
  const g = hit ? "create" : landingGate(cmd);   // create / ready / merge / null
  //   **`--admin` first, whatever g is** (2026-12-20): landingGate names the first landing, so `gh pr ready && gh pr merge --admin` is
  //   "ready". Before the not-a-landing return too: landingGate does not read `gh -R o/r pr merge` (review A5) /
  //   g が何でも `--admin` を先に見る（landingGate は最初の着地を名指すので、`gh pr ready && gh pr merge --admin` は ready になる）。
  //   着地でないときに返るより前に見る: landingGate は `gh -R o/r pr merge` を読まない（査読 A5）
  if (adminMerge(cmd)) {
    record(d, "deny", "admin_merge", { x_gate: g });
    deny(text("pr-guard.admin_merge", {}));
    return;
  }
  if (!g) { record(d, "skip", "not_create"); return; }

  //   **`cd X &&`: X first** (2026-08-30). **Every `cd` before the landing, in order** (2026-12-10): only the first was read, so
  //   `cd <scratch> && git clone … aa && cd aa && gh pr ready` judged the scratch folder. A `cd` to a folder that is not there yet (made by
  //   the same command) cannot be judged: remembered, and stopped below instead of passing as out of scope /
  //   `cd X &&` の X を先に見る。**着地より前の cd を順に全部読む**（最初の 1 つだけ読んでいた）。まだ無い folder への cd は判定できないので覚えておき、
  //   管轄外として通さず下で止める
  let cwd: unknown = falsy(d.cwd) ? process.cwd() : d.cwd;
  const landAt = shell.search(LAND_ANY);
  let cdMissing = "";
  for (const cdm of shell.matchAll(CD_ALL)) {
    if (landAt >= 0 && cdm.index! > landAt) break;
    let t = pyExpanduser(cdm[1].replace(/^['"]+|['"]+$/gu, ""));
    //   after a missing folder a relative cd has no known start: not followed, only an absolute one can recover /
    //   まだ無い folder の後の相対の cd は起点が分からないので辿らない（絶対の道だけ戻れる）
    if (!t.startsWith("/")) { if (cdMissing) continue; t = pyJoin(cwd, t); }
    if (pyIsdir(t)) { cwd = t; cdMissing = ""; }
    else if (!cdMissing) cdMissing = t;
  }

  //   **`-R owner/repo`: this tree's contents cannot judge it**; read every value after unwrapping (gh is last-wins) /
  //   `-R` はこちらの中身では判定できない。ほどいてから全部の値を見る
  let rfs = repoFlags(cmd);
  if (rfs === null) rfs = [...cmd.matchAll(REPO_FLAG)].map((m) => m[1]);   // unreadable: the raw spelling / 読めなければ生の綴り

  let sha = git(cwd, "rev-parse", "HEAD") || "";
  //   **ready and merge from outside a tree with `-R`** (2026-12-10): only create's `-R` was read, so `cd <not a tree> && … ; gh pr ready
  //   59 -R other` was out of scope (no_repo) and landed without a record. Read only here: inside a tree the record is looked up by the PR's
  //   HEAD (head / head_missing), so `-R` there is not another repo's problem /
  //   木の外から `-R` 付きの ready・merge（create の `-R` だけ読んでいたので、木の外からの ready が管轄外で通った）。木の中では PR の HEAD で引くので、ここだけで読む
  if (!sha && !rfs.length && g !== "create") {
    const lf = repoFlags(cmd, true);
    rfs = lf === null ? [...cmd.matchAll(REPO_FLAG)].map((m) => m[1]) : lf;
  }
  if (!sha && !rfs.length) {
    //   **A `cd` to a folder not there yet: the tree cannot be read, so stopped** (2026-12-10) / まだ無い folder への cd: 木が読めないので止める
    if (cdMissing) {
      record(d, "deny", "cd_unreadable", { x_gate: g, x_dir: cut(cdMissing.split("/").pop() || cdMissing, 60) });
      deny(text("pr-guard.cd_unreadable", { gate: g, dir: cdMissing }));
      return;
    }
    //   **Not a git tree: out of scope** — unless `-R` is given (2026-09-04, pass-through ⑥: `cd /tmp && gh pr create -R other`) /
    //   git ツリーでなければ管轄外。ただし `-R` が在れば管轄
    record(d, "skip", "no_repo");
    return;
  }

  //   **The escape counts only outside quotes** (2026-08-30). When a record exists and has repairs, their ids are copied too /
  //   **逃げ道は引用の外に書かれたときだけ効く。** 記録に repair が残れば id も写す
  if (ALLOW.test(bare(cmd))) {
    const [nr] = reviewed(contentKey(cwd as string), sha);
    const nrf = nr && Array.isArray(nr.findings) ? nr.findings : [];
    const said = merges(cmd).length === 0 ? "" : approval(d, cmd, cwd, prHead(cwd, cmd) ?? sha);
    record(d, "pass", "allow_noreview", { sha: sha.slice(0, 12), x_repair_ids: cut(nrf.filter((x) => isDict(x) && x.kind === "repair")
      .map((x) => pyStr(pyGet(x, "id"))).join(","), 120) });
    if (said) emit({ note: { event: "PreToolUse", text: said } });
    return;
  }
  //   **Only inside quotes**: not an escape, the words got into the body. Not passed; counted / 引用の中にだけ在る。通さない。数える
  if (ALLOW.test(cmd)) record(d, "pass", "allow_in_quotes", { sha: sha.slice(0, 12) });

  if (rfs.length) {
    //   **A flag equal to cwd's origin can be judged with this tree** (2026-09-03: a fork repo whose rules require `-R` on every call).
    //   Hosts are compared too. Outside a tree origin is empty and everything is bad /
    //   **短旗が cwd の origin と同じなら、こちらの中身で判定できる。** ホストも比べる
    const og = originRepo(cwd);
    const badList = rfs.filter((x) => { const [h, n] = splitRepo(x); return !(og[1] && h === og[0] && n === og[1]); });
    if (!badList.length) {
      record(d, "pass", "same_repo", { sha: sha.slice(0, 12), x_repo: cut(og.join("/"), 60), n_flags: rfs.length });
    } else {
      record(d, "deny", "other_repo", { sha: sha.slice(0, 12), x_repo: cut(badList[0], 60), n_flags: rfs.length });
      deny(text("pr-guard.other_repo", { repo: badList[0], flags: rfs.length > 1 ? text("pr-guard.flags_note", { n: rfs.length }) : "",
        sha: sha.slice(0, 12), cwd, origin: og[1] ? og.join("/") : text("pr-guard.unreadable") }));
      return;
    }
  }

  //   **A draft needs no record** (2026-09-04); `-R other` was checked above (no drafts to another repo either) /
  //   **下書きは記録なしで立てられる。** `-R 他所` の検査は手前で済ませてある
  if (draftFlag(cmd, g)) { record(d, "pass", "draft", { sha: sha.slice(0, 12), x_gate: g }); return; }

  let key = contentKey(cwd as string);
  //   **What lands is the PR's HEAD** (2026-10-20, pillar 3): when it differs from the tree's, the record is looked up by its contents;
  //   when that commit is not in this clone it stops (a fetch makes it readable); when the PR cannot be read, the tree as before /
  //   **着地するのは PR の HEAD。** 違えば PR の HEAD の中身で引く。clone に無ければ止める
  if (g === "merge" || g === "ready") {
    const ph = prHead(cwd, cmd);
    if (ph && ph !== sha) {
      const pk = commitKey(cwd, ph);
      if (pk === null) {
        record(d, "deny", "head_missing", { sha: sha.slice(0, 12), x_head: ph.slice(0, 12), x_gate: g });
        deny(text("pr-guard.pr_head_missing", { gate: g, head12: ph.slice(0, 12), sha12: sha.slice(0, 12) }));
        return;
      }
      record(d, "note", "head", { sha: sha.slice(0, 12), x_head: ph.slice(0, 12), x_gate: g });
      key = pk;
      sha = ph;
    }
  }
  const [r, hitKey] = reviewed(key, sha);
  //   An empty record `{}` is no record (the Python gate's `if r:`; ts-pr review, medium 1) / 空の記録 `{}` は無いと同じ（旧の `if r:`）
  if (r && !falsy(r)) {
    //   **The gate's own refusal text is an escape** (2026-08-30, from two sides): one line against a review round. Not stopped yet;
    //   counted first — the record's session against this session (`unknown` for older records: counted, not blamed) /
    //   **拒否の文面がそのまま抜け道。** まず数える（記録を書いた session と、いま着地させる session を比べる）
    const me = falsy(d.session_id) ? "" : pyStr(d.session_id);
    const sess = pyGet(r, "session");
    const bySess = falsy(sess) ? "" : pyStr(sess);
    const same = !bySess ? "unknown" : bySess === me ? "same" : "other";
    const rn = pyGet(r, "notes");
    const notes = (falsy(rn) ? [] : pyIter(rn)).filter(isDict) as Payload[];
    const all = [r, ...notes];
    //   **Branch 3 of the review loop** (2026-10-11): a new-form record (with findings) that still has kind: repair does not land.
    //   Only the record's JSON decides (no git, no core). findings that is there but not a list is marked `malformed` (not stopped) /
    //   **査読の輪の枝 3。** repair が残れば着地させない。決めるのは記録の JSON だけ
    const fnd = Array.isArray(r.findings) ? r.findings : null;
    const ri: Record<string, unknown> = fnd !== null ? roundInfo(hitKey!, cwd) : {};
    const kinds = new Map<string, number>();
    if (Object.hasOwn(r, "findings") && fnd === null) kinds.set("malformed", 1);
    for (const x of fnd || []) if (isDict(x)) { const k = pyStr(pyGet(x, "kind")); kinds.set(k, (kinds.get(k) ?? 0) + 1); }
    const rep = (fnd || []).filter((x) => isDict(x) && x.kind === "repair").map((x) => pyStr(pyGet(x, "id")));
    const rget = (k: string): unknown => Object.hasOwn(ri, k) ? ri[k] : "";
    if (rep.length) {
      const row = { sha: sha.slice(0, 12), key: (key || "").slice(0, 12), x_gate: g, x_repair_ids: cut(rep.join(","), 120),
        x_round: rget("x_round"), x_advice: rget("x_advice"), x_round_error: rget("x_round_error") };
      if (ALLOW_REPAIR.test(bare(cmd))) record(d, "pass", "allow_repair", row);
      else {
        record(d, "deny", "repair_left", row);
        deny(text("pr-guard.repair_left", { gate: g, ids: rep.join(", "), rec: cut(hitKey || "", 12) }));
        return;
      }
    }
    const byOf = (x: Payload): string => cut(pyStr(pyGet(x, "by")), 40);
    //   **Only a record someone other than the author wrote** (2026-12-15, the owner's decision; same: on 08-30 it was only shown, and a
    //   self-written `--none` landed PRs). Judged from the transcripts the harness hands over; without transcript_path (another harness,
    //   tests) it cannot be judged and passes as before, counted as unknown /
    //   **本人以外が書いた記録だけ**（2026-12-15、オーナーの決め。08-30 からは見せるだけで、本人が書いた `--none` で PR が着地していた）。
    //   ハーネスが渡す会話の記録の道で判じる。transcript_path が無ければ（別のハーネス・試験）判じられないので今までどおり通し、unknown と数える
    const tp = falsy(d.transcript_path) ? "" : pyStr(d.transcript_path);
    let recMtime = 0;
    try { recMtime = hitKey ? statSync(join(reviewDir(), `${hitKey}.json`)).mtimeMs : 0; } catch { /* unreadable: 0 / 読めない */ }
    const author = tp && hitKey ? authorOf(tp, me, bySess, hitKey, recMtime) : "unknown";
    if (author === "author" && reviewRequired(pyStrip(git(cwd, "rev-parse", "--show-toplevel") || ""))) {
      record(d, "deny", "author_record", { sha: sha.slice(0, 12), key: (key || "").slice(0, 12), x_gate: g, x_same_session: same,
        x_by: byOf(r) });
      deny(text("pr-guard.author_record", { gate: g, rec: cut(hitKey || "", 12), by: byOf(r) }));
      return;
    }
    const said = approval(d, cmd, cwd, sha);
    record(d, "pass", "reviewed", { sha: sha.slice(0, 12), x_author: author,
      x_round: rget("x_round"), x_advice: rget("x_advice"), x_round_error: rget("x_round_error"),
      x_findings: cut([...kinds.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, n]) => `${k}:${n}`).join(","), 80),
      key: (key || "").slice(0, 12),
      x_hit: hitKey === key ? "key" : "sha",
      x_gate: g,
      x_same_session: same,
      //   `x_` is written by the caller too (the contract test reads the calls; two guards) / 呼び出し側でも `x_` を付ける
      x_by: byOf(r),
      x_at: cut(pyStr(pyGet(r, "at")), 32),
      //   **The second and later readers too** (2026-09-04): how many notes, how many said read_prior, every name (each cut to 40 first) /
      //   2 人目以降も判定の記録に出す（各人を 40 字に切ってから繋ぐ）
      x_notes: notes.length,
      x_read_prior: notes.filter((n) => !falsy(pyGet(n, "read_prior"))).length,
      x_by_all: cut(all.map(byOf).join("|"), 200),
      //   **The scope as a field** (2026-09-04): `partial` means "do not count this record as a judge of substance"; a record without it
      //   is false (39 older records were full reviews but one) / **範囲を欄で持つ。** 欄が無い旧い記録は false
      x_partial: !falsy(pyGet(r, "partial")),
      x_partial_all: all.map((x) => (falsy(pyGet(x, "partial")) ? "0" : "1")).join("|") });
    if (same === "same") {
      //   **Passed, but shown on the spot** (2026-08-30, after a reviewer's point): not stopped, visible now, counted later /
      //   **通すが、その場で見せる。** 止めない・その場で見える・判定の記録に残る
      emit({ plain: text("pr-guard.same_session_review", { hit: cut(hitKey || "", 12), by: byOf(r) }) + said });
    } else if (said) emit({ note: { event: "PreToolUse", text: said } });
    return;
  }

  //   **Stopped where review is required** (2026-12-02; before, in any repository); where it acted is counted in `x_dir` (2026-09-03:
  //   `x_repo` is the `-R` value, and the two were misread) / **査読を求めた所で止める**（2026-12-02。前はどの repo でも）。鍵は `x_dir`
  const top = pyStrip(git(cwd, "rev-parse", "--show-toplevel") || "");
  if (!reviewRequired(top)) {
    //   **Not required here: told, not stopped** (2026-12-02) / **ここでは求めていない: 止めずに知らせる**
    const said = approval(d, cmd, cwd, sha);
    record(d, "note", "unreviewed_not_required", { sha: sha.slice(0, 12), key: (key || "").slice(0, 12), dir: reviewDir(),
      x_dir: top ? cut(top.slice(top.lastIndexOf("/") + 1), 40) : "", x_gate: g });
    emit({ plain: text("pr-guard.unreviewed_note", { gate: g, sha12: sha.slice(0, 12), review_dir: reviewDir() }) + said });
    return;
  }
  //   **A PR of mutation results only: the gate's own check stands in for the record** (2026-12-30) /
  //   **変異試験の結果だけの PR: 門の照らしが、記録の代わりになる**
  const rc = g === "create" ? null : resultsCheck(cwd, sha, Date.now());
  const told = rc && !rc.problems.length ? commented(cwd, cmd, sha, rc.base, rc.line, ghSeconds(started)) : null;
  if (rc && told !== null) {
    const row = { sha: sha.slice(0, 12), x_dir: top ? cut(top.slice(top.lastIndexOf("/") + 1), 40) : "", x_gate: g };
    if (!told) {
      record(d, "deny", "results_comment", row);
      deny(text("pr-guard.results_comment", { gate: g, line: rc.line }));
      return;
    }
    const said = approval(d, cmd, cwd, sha);
    record(d, "pass", "results_checked", row);
    if (said) emit({ note: { event: "PreToolUse", text: said } });
    return;
  }
  const differs = !rc ? "" : rc.problems.join(",") || "pr_unread";
  record(d, "deny", "unreviewed", { sha: sha.slice(0, 12), key: (key || "").slice(0, 12), dir: reviewDir(),
    x_dir: top ? cut(top.slice(top.lastIndexOf("/") + 1), 40) : "", x_gate: g, x_results: differs });
  deny((differs ? text("pr-guard.results_differ", { why: differs }) : "") + text("pr-guard.unreviewed", { gate: g, sha12: sha.slice(0, 12), key12: (key || "").slice(0, 12), review_dir: reviewDir(),
    key_or_sha: key || sha, sha, fpkey: key || "" }));
}

export { main };   // evaluate.mts calls it / evaluate.mts が呼ぶ

if (isEntry(import.meta.url)) await run(HOOK, main);
