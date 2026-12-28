// discard-guard's checks, moved from the contract test (P4: the contract test into TypeScript, 2026-11-09).
// The gate is called in the same process (its main, with stdout caught), not started as a child per payload. One check still starts it
// from outside, for the stdin / stdout mouth, and reads the reason so that a crash closing is not taken for the gate's decision.
// The names are the contract test's names with "discard-guard: " put in front (the old section had no gate name in them); the contract
// test runs this file and counts it as "TS の試験 test_gate_discard.ts: discard-guard: …".
// discard-guard の検査。契約試験から移した（P4: 契約試験を TypeScript に、2026-11-09）。
// 門は入力ごとに子の process で起こさず、同じ process の中で呼ぶ（main を呼び、標準出力を拾う）。標準入力・標準出力の口のために 1 件だけ外から起こし、
// 落ちたときの閉じ方を門の判定と取り違えないよう、止めた理由の文面まで見る。
// 名前は契約試験の名前の頭に「discard-guard: 」を足したもの（旧い節の名前には門の名が無かった）。契約試験はこの file を走らせ、
// 「TS の試験 test_gate_discard.ts: discard-guard: …」として数える。
//   We threw work away ourselves twice, both times meaning "put it back": 2026-08-22 `git reset --hard` (work in progress and one
//   check), 2026-08-23 `git checkout -- docs/11` (it undid the uncommitted edits too). Downstream, thrown away and never there look the same.
//   **A real repository is set up and the real path is taken**, not a match on the spelling.
//   どちらもこちらが自分で消した。08-22 `git reset --hard`（直しかけの作業と検査 1 件）／ 08-23 `git checkout -- docs/11`（試しに入れた変更を戻すつもりで、
//   本編も戻した）。2 回とも「元に戻す」つもりで、同じ場所に本編が乗っていることを見ていない。下流から見て、消したことと最初から無かったことは
//   区別が付かない。**本物のリポジトリを立てて、実際の経路を通す。** 綴りの照合で済ませない
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

//   Start from a clean environment: no knob of the session that runs the tests leaks in / 試験を走らせる側の摘みを持ち込まない
for (const k of Object.keys(process.env)) if (/^(MAYNAE_|CLAUDE_)/.test(k) || k === "NODE_TEST_CONTEXT") delete process.env[k];
const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
const GATE = join(PLUGIN, "hooks", "discard-guard.mts");

//   A folder of our own for the state, the decision log and HOME (git reads no one's config). The gate reads them on each call, so set them first
//   状態・判定の記録・HOME の、自分だけの置き場（git は誰の設定も読まない）。門は呼ぶたびに読むので、先に置く
const wk = mkdtempSync(join(tmpdir(), "dg-wk-"));
const LOG = join(wk, "g.jsonl");
process.env.CLAUDE_PLUGIN_ROOT = PLUGIN;
process.env.MAYNAE_GUARD_LOG = LOG;
process.env.XDG_STATE_HOME = wk;
process.env.MAYNAE_STATE_DIR = join(wk, "state");
process.env.MAYNAE_GATE_DIR = join(wk, "gate");
process.env.MAYNAE_LANG = "ja";
process.env.HOME = join(wk, "home");
process.env.GIT_CONFIG_NOSYSTEM = "1";
mkdirSync(process.env.HOME, { recursive: true });
after(() => { rmSync(wk, { recursive: true, force: true }); });

//   The repository: sub/dirty.txt is dirty, clean.txt is not touched. **A dirty file named like the branch** is put there too: without it
//   the `-b` case does not bite (removing the check finds nothing at `feature-x` read as a path, so the result does not change; measured by
//   removing the check, 2026-08-23)
//   リポジトリ: sub/dirty.txt を汚し、clean.txt は触らない。**枝名と同じ名前の、汚れたファイルも置く。** これが無いと `-b` の升が噛まない
//   —— 判定を消しても、経路として読んだ `feature-x` に当たるものが無く、結果が変わらないため（判定を外して実測 2026-08-23）
const REPO = join(wk, "r");
mkdirSync(join(REPO, "sub"), { recursive: true });
const git = (...a: string[]) => spawnSync("git", ["-C", REPO, ...a], { encoding: "utf-8" });
git("init", "-q");
git("config", "user.email", "x@y");
git("config", "user.name", "x");
for (const n of ["clean.txt", join("sub", "ok.md"), join("sub", "dirty.txt")]) writeFileSync(join(REPO, n), "v1");
git("add", "-A");
git("commit", "-q", "-m", "init");
writeFileSync(join(REPO, "sub", "dirty.txt"), "v2");
writeFileSync(join(REPO, "feature-x"), "v1");

type Main = (d: Record<string, unknown>) => void;
const { main } = await import(pathToFileURL(GATE).href) as { main: Main };

const payload = (command: string, cwd = REPO) =>
  ({ hook_event_name: "PreToolUse", tool_name: "Bash", session_id: "T-dg", cwd, tool_input: { command } });

//   In front of a command, a folder that the command does not tell: only the gate's first reading takes it, as the session's folder. Without it the
//   reading of each git one by one finds the same file, and a break in the first one stays green (2026-12-28) /
//   命令の前に置く、行き先の分からない folder。これを会話の folder として読むのは門の初めの読みだけ。無いと、git を 1 つずつ読む方が同じ file を
//   見つけて、初めの読みを壊しても緑のまま（2026-12-28）
const UNKNOWN = 'cd "$D" && ';
/** Call the gate in this process with a Bash command; what it printed. A throw fails the test (a throw is not a decision) /
 *  Bash の命令で門をこの process で呼ぶ。刷った文。投げたら試験が落ちる（投げたのは判定ではない） */
function dg(command: string, cwd?: string): string {
  let out = "";
  const write = process.stdout.write;
  process.stdout.write = ((s: string | Uint8Array) => { out += String(s); return true; }) as typeof process.stdout.write;
  try { main(payload(command, cwd)); } finally { process.stdout.write = write; }
  return out;
}
const denied = (command: string, cwd?: string) => dg(command, cwd).includes("deny");

//   **From outside, through the mouth** (stdin in, stdout out, started by node as Claude Code starts them). The reason is read: a crash
//   also denies on PreToolUse
//   **外から、口を通して**（標準入力から入れ、標準出力から出す。Claude Code と同じく node で起こす）。落ちても PreToolUse では拒否するので、理由を読む
test("discard-guard: **未コミットが在るとき、`git reset --hard` を止める**", () => {
  //   Stepped on 2026-08-22: work in progress and one check were lost and made again / 2026-08-22 に踏んだ。直しかけの作業と検査 1 件が消え、作り直した
  const r = spawnSync("node", [GATE], { input: JSON.stringify(payload("git reset --hard")), encoding: "utf-8", env: { ...process.env } });
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout || "{}");
  assert.ok(o.hookSpecificOutput?.permissionDecision === "deny"
    && String(o.hookSpecificOutput?.permissionDecisionReason ?? "").includes("未コミットの変更が"), `stdout=${r.stdout.slice(0, 160)}`);
});
test("discard-guard: **範囲を絞った `git checkout -- <path>` も、その範囲が汚れていれば止める**", () => {
  //   The very form stepped on 2026-08-23 / 2026-08-23 に踏んだ形そのもの
  assert.ok(denied("git checkout -- sub/dirty.txt"));
});
//   **The bases must agree**: `git status --porcelain` is from the root, the command from cwd. Compared without that, it fell to passing
//   (measured while probing). This is the key case
//   **基準を揃えること。** `git status --porcelain` は根から、コマンドは cwd から。揃えずに比べて**通す側へ倒れた**（探りで実測）。ここが要の升である
test("discard-guard: **下の階層から出しても、根からの名前と突き合わせて止める**", () => {
  assert.ok(denied("git checkout -- dirty.txt", join(REPO, "sub")), "揃えずに比べると当たらず、通す側へ倒れる");
  assert.ok(denied(`${UNKNOWN}git checkout -- dirty.txt`, join(REPO, "sub")), "行き先の分からない cd の後ろ");
});
test("discard-guard: **汚れていない範囲は通す**（空振りで作業を止めない）", () => {
  assert.ok(!denied("git checkout -- clean.txt"));
});
test("discard-guard: **枝を作るのは通す**（`-b` は範囲ではない）", () => {
  //   It once read the branch name as a path / もとは枝名を経路として読んでいた
  assert.ok(!denied("git checkout -b feature-x"));
});
test("discard-guard: **`git stash` は止めない**（退避であって破棄ではない）", () => {
  assert.ok(!denied("git stash -u"));
});
test("discard-guard: **`allow DISCARD` を書けば通る**（逃げ道が在る）", () => {
  assert.ok(!denied("git reset --hard  # allow DISCARD"));
});
//   A pattern that matches no file where the command runs reaches git as it is, and git matches it in the folders below too. In these cases
//   only sub/dirty.txt is changed / 打った所に合う file が無い型は字のまま git に届き、git は下の階層まで当てる。変更が在るのは sub/dirty.txt だけ
test("discard-guard: **git に届く `*` の型は、git 自身に当てさせて止める**（下の階層の変更も）", () => {
  for (const c of ["git checkout -- *irty.txt", "git checkout -- 'sub/*.txt'", "git checkout -- '*.txt'", "git restore s*/dirty.txt", "git restore -- sub/d?rty.txt", "git checkout -- sub/[d]irty.txt"].flatMap((x) => [x, UNKNOWN + x])) {
    const out = dg(c);
    assert.ok(out.includes("deny") && out.includes("sub/dirty.txt"), c);
  }
});
test("discard-guard: **殻がここの file に開く型・何にも合わない型は、変更が無ければ通す**", () => {
  //   *.txt opens to clean.txt here, so sub/dirty.txt is not touched; feature-x is not tracked, so a pattern does not touch it /
  //   ここでは *.txt は clean.txt に開くので sub/dirty.txt には触れない。feature-x は追跡していないので、型は触れない
  for (const c of ["git checkout -- *.txt", "git checkout -- *.none", "git checkout -- 'feature-*'", "git checkout -- feature-*", "git restore f*"]) assert.ok(!denied(c), c);
  //   Opened folder by folder: */*.txt here is only one folder deep, [!x]* is clean.txt, and a path left out does not widen the rest /
  //   階層ごとに開く: ここの s*/*.md は sub/ok.md だけ、[!x]* は clean.txt だけ。除く道は、ほかの道の範囲を広げない
  for (const c of ["git checkout -- s*/*.md", "git checkout -- [!x]*.txt", "git checkout -- clean.txt ':!*.md'"]) assert.ok(!denied(c), c);
});
test("discard-guard: **空白や日本語の名の file・zsh の `**/` が開く根の file の変更も、型で見落とさない**", () => {
  const r = join(wk, "names");
  mkdirSync(join(r, "deep"), { recursive: true });
  const g = (...a: string[]) => spawnSync("git", ["-C", r, ...a], { encoding: "utf-8" });
  g("init", "-q");
  for (const n of ["sp ace.txt", "日本.md", "root.log", join("deep", "a.log")]) writeFileSync(join(r, n), "v1");
  g("add", "-A"); g("-c", "user.name=x", "-c", "user.email=x@y", "commit", "-q", "-m", "init");
  for (const n of ["sp ace.txt", "日本.md", "root.log"]) writeFileSync(join(r, n), "v2");
  for (const [c, n] of [["git checkout -- *.txt", "sp ace.txt"], ["git checkout -- 日*", "日本.md"], ["git checkout -- 日本.md", "日本.md"], ["git checkout -- **/*.log", "root.log"]]) {
    const out = dg(c, r);
    assert.ok(out.includes("deny") && out.includes(n), c);
  }
});
test("discard-guard: **変更の在る file への `git rm -f` を止める**（変更の無い file・`--cached`・`-f` なしは通す）", () => {
  for (const c of ["git rm -f sub/dirty.txt", "git rm -rf sub", "git rm --force -- '*.txt'", "git rm -f *irty.txt", `${UNKNOWN}git rm -f sub/dirty.txt`]) assert.ok(denied(c), c);
  for (const c of ["git rm -f clean.txt", "git rm -f feature-x", "git rm --cached -f sub/dirty.txt", "git rm sub/dirty.txt", "git rm -f sub/dirty.txt # allow DISCARD"]) assert.ok(!denied(c), c);
});
test("discard-guard: **失う中身が無い `git rm -f` は通す**（先に消した file・片方が消した衝突の file）。衝突の file を手で直していれば止める", () => {
  const r = join(wk, "gone");
  mkdirSync(r, { recursive: true });
  const g = (...a: string[]) => spawnSync("git", ["-C", r, "-c", "user.name=x", "-c", "user.email=x@y", ...a], { encoding: "utf-8" });
  g("init", "-q", "-b", "a");
  for (const n of ["x.txt", "y.txt"]) writeFileSync(join(r, n), "v1");
  g("add", "-A"); g("commit", "-q", "-m", "1");
  g("checkout", "-q", "-b", "b"); writeFileSync(join(r, "x.txt"), "v2"); g("commit", "-q", "-a", "-m", "2");
  g("checkout", "-q", "a"); g("rm", "-q", "x.txt"); g("commit", "-q", "-m", "3"); g("merge", "-q", "b");
  assert.match(g("status", "--porcelain").stdout, /^DU x\.txt/mu);
  assert.ok(!denied("git rm -f x.txt", r), "衝突のまま");
  writeFileSync(join(r, "x.txt"), "by hand");
  assert.ok(denied("git rm -f x.txt", r), "手で直した後");
  rmSync(join(r, "y.txt"));
  for (const c of ["git rm -f y.txt", "git rm -f y*"]) assert.ok(!denied(c, r), c);
  writeFileSync(join(r, "z.txt"), "only in the index"); g("add", "z.txt"); rmSync(join(r, "z.txt"));
  assert.ok(denied("git rm -f z.txt", r), "index にだけ在る中身");
});
test("discard-guard: **木の全体に効く操作が並ぶとき、もう 1 つの操作の道で範囲を狭めない**", () => {
  for (const c of ["git rm -f clean.txt && git clean -fd", "git checkout -- clean.txt && git reset --hard"]) assert.ok(denied(c), c);
});
const far = mkdtempSync(join(tmpdir(), "dg-far-")); after(() => rmSync(far, { recursive: true, force: true }));   // a folder outside the session's / 会話の folder の外
//   The gate read the first checkout only, so a branch switch in front hid the discard behind it (2026-12-28) /
//   門は最初の checkout だけを読んだので、前に枝の切り替えが在ると後ろの破棄が隠れた（2026-12-28）
test("discard-guard: **枝の切り替えや別の道の操作の後ろに在る破棄も止める**（会話の folder で走る `checkout`・`restore`・`rm -f` を 1 つずつ読む）", () => {
  for (const c of ["git checkout -q --detach HEAD && git checkout -q -- .", "git checkout -q HEAD; git checkout -- .", "git checkout -b topic && git checkout HEAD -- sub/dirty.txt",
    "git checkout -- clean.txt; git checkout -- sub/dirty.txt", "git checkout -- clean.txt && git restore sub/dirty.txt", "git rm -f clean.txt && git rm -f sub/dirty.txt",
    "if true; then git checkout -q HEAD; git restore .; fi", `GIT_WORK_TREE=${far} git log -1; git checkout -q HEAD; git checkout -- sub`,
    `GIT_WORK_TREE=${far}; git checkout -q HEAD; git checkout -- sub`, "GIT_DIR=$(git rev-parse --git-dir); git checkout -q HEAD; git checkout -- sub", "git checkout -q HEAD; GIT_WORK_TREE=. git checkout HEAD -- sub",
    "git checkout -q HEAD; GIT_WORK_TREE=sub git checkout HEAD -- sub", `git checkout -q HEAD; GIT_WORK_TREE=${wk} git checkout HEAD -- sub`]) assert.ok(dg(c).includes("sub/dirty.txt"), c);
  dg("git checkout -q HEAD; git checkout -- sub");
  const row = JSON.parse(readFileSync(LOG, "utf-8").trim().split("\n").at(-1)!);
  assert.deepEqual([row.rule, row.kinds, row.files.includes("sub/dirty.txt")], ["uncommitted", ["git checkout/restore <path>"], true], "判定の行");
});
test("discard-guard: **枝の切り替えの後ろを読んでも、失う物が無い形と、別の folder で走る形は通す**", () => {
  for (const c of ["git checkout -q --detach HEAD && git checkout -", "git checkout -b topic && git checkout topic", "git checkout -q HEAD && git checkout -- clean.txt",
    "git checkout -q HEAD && git rm --cached -f sub/dirty.txt", "git checkout -q HEAD && echo 'x; git checkout -- .'",
    `cd ${wk} && git checkout -q HEAD && git checkout -- .`, `git checkout -q HEAD; cd "$(mktemp -d)" && git checkout -q x; git checkout -q -- .`,
    "git checkout -q HEAD; git checkout -qb sub", "git checkout -q HEAD; git checkout -bsub", "git checkout -q HEAD; git checkout --orphan=sub", `git checkout -q HEAD; GIT_WORK_TREE=${far} git checkout HEAD -- .`, `git checkout -q HEAD; env GIT_DIR=${far}/.git GIT_WORK_TREE=${far} git checkout -- .`,
    "git checkout -q HEAD && git checkout -- . # allow DISCARD"]) assert.ok(!denied(c), c);
});
//   A word outside the repository made git refuse the whole question, and the gate read the refusal as "cannot tell" and passed (2026-12-28) /
//   repo の外の語が 1 つ在ると git は問い全体を断り、門はそれを「分からない」と読んで通した（2026-12-28）
test("discard-guard: **git が受け取らない道が並んでも、読める道の変更は止める**（注釈の語・並んだ別の命令の、木の外の型）", () => {
  for (const c of ["git checkout -- sub/dirty.txt # see /tmp/*.log", "git checkout -- sub/dirty.txt # undo /x/y?", "git rm -f sub/dirty.txt # see /tmp/*.log",
    "git restore sub/dirty.txt && git rm -f /private/tmp/zz*.none", "git restore /private/tmp/zz*.none; git rm -f sub/dirty.txt"].flatMap((x) => [x, UNKNOWN + x])) assert.ok(dg(c).includes("sub/dirty.txt"), c);
  for (const c of ["git checkout -- clean.txt # see /tmp/*.log", "git restore clean.txt && git rm -f /private/tmp/zz*.none", "git checkout -- /tmp/*.log",
    "git restore 'sub/*.txt' ':!sub/dirty.txt' # see /tmp/*.log"]) assert.ok(!denied(c), c);
});
test("discard-guard: **commit を指した `checkout`・`restore` が上書きする、追跡していない file も止める**（`[` の在る名・型・まだ追跡の無い folder の中・無視される file。その commit に無い名と、中身が同じ物は通す）", () => {
  const r = join(wk, "over"), g = (...a: string[]) => spawnSync("git", ["-C", r, "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a], { encoding: "utf-8" });
  mkdirSync(join(r, "src"), { recursive: true });
  g("init", "-q", "-b", "a"); writeFileSync(join(r, "src", "k.ts"), "1"); g("add", "-A"); g("commit", "-q", "-m", "1");
  g("checkout", "-q", "-b", "o"); mkdirSync(join(r, "app"));
  for (const n of ["src/[new].ts", "src/plain.ts", "app/z.ts", "k.dat", "same.ts"]) writeFileSync(join(r, n), "theirs");
  g("add", "-A"); g("commit", "-q", "-m", "2"); g("checkout", "-q", "a"); mkdirSync(join(r, "app"));
  for (const n of ["src/[new].ts", "src/plain.ts", "app/z.ts", "k.dat", "src/only-here.ts"]) writeFileSync(join(r, n), "mine");
  writeFileSync(join(r, "same.ts"), "theirs"); writeFileSync(join(r, ".git", "info", "exclude"), "*.dat\n");
  for (const [c, n] of [["git checkout o -- k.dat", "k.dat"], ["git checkout o -- k*.dat", "k.dat"], ["git restore -Ws o -- src/pl*.ts", "src/plain.ts"], ["git restore -SWso -- src/pl*.ts", "src/plain.ts"],
    ["git restore --sourc=o -- src/pl*.ts", "src/plain.ts"], ["git checkout o -- src/pl*.ts # see /tmp/*.log", "src/plain.ts"],
    ["git checkout - -- k.dat", "k.dat"], ["git checkout - k.dat", "k.dat"], ["git checkout o...o -- k.dat", "k.dat"], ["git restore --source=o...o k.dat", "k.dat"],
    ["git clean -fd && git checkout o -- k.dat", "k.dat"]]) assert.ok(dg(c, r).includes(n), c);
  for (const [c, n] of [["git checkout o -- src/[new].ts", "src/[new].ts"], ["git checkout o src/[new].ts", "src/[new].ts"], ["git restore --source=o 'src/[new].ts'", "src/[new].ts"],
    ["git restore -s o -- src/pl*.ts", "src/plain.ts"], ["git checkout o -- app/z.ts", "app/z.ts"], ["git checkout o -- ap*", "app/z.ts"], ["cd src && git checkout o -- pl*.ts", "src/plain.ts"]]) assert.ok(dg(c, r).includes(n), c);
  for (const c of ["git checkout o -- src/only*.ts", "git checkout o -- sam*.ts", "git checkout a -- src/*.ts", "git checkout -- src/*.ts", "git restore src/[new].ts"]) assert.ok(!denied(c, r), c);
});
test("discard-guard: **commit を指した上書きは、その名の場所に実際に在る物で判じる**（folder の所に在る file・大文字と小文字だけが違う名・同じ先を指すリンク。変更の無い追跡中の file では止めない）", () => {
  const r = join(wk, "way"), g = (...a: string[]) => spawnSync("git", ["-C", r, "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a], { encoding: "utf-8" });
  mkdirSync(r); g("init", "-q", "-b", "a"); writeFileSync(join(r, "app"), "1"); writeFileSync(join(r, "low.txt"), "1"); g("add", "-A"); g("commit", "-q", "-m", "1");
  g("checkout", "-q", "-b", "o"); g("rm", "-q", "app", "low.txt"); mkdirSync(join(r, "app")); mkdirSync(join(r, "bin"));
  for (const n of ["app/z.ts", "bin/z.ts", "Low.txt"]) writeFileSync(join(r, n), "theirs");
  symlinkSync("low.txt", join(r, "lnk")); g("add", "-A"); g("commit", "-q", "-m", "2"); g("checkout", "-q", "a"); assert.ok(!denied("git checkout o -- .", r), "変更の無い木");
  symlinkSync("low.txt", join(r, "lnk"));
  for (const c of ["git checkout o -- app", "git restore --source=o ap*", "git checkout o -- Low.txt", "git checkout o -- ln*"]) assert.ok(!denied(c, r), c);
  writeFileSync(join(r, "app"), "changed"); assert.ok(dg("git checkout o -- app/z.ts", r).includes("app"), "変更の在る、追跡中の file が folder に替わる");
  writeFileSync(join(r, "bin"), "mine"); assert.ok(dg("git checkout o -- bi*", r).includes("bin"), "追跡外の file が folder に替わる");
  rmSync(join(r, "lnk")); symlinkSync("app", join(r, "lnk")); assert.ok(dg("git checkout o -- ln*", r).includes("lnk"), "先の違うリンク");
});
//   The command runs in another folder than the session's: the pattern is read where git runs (2026-12-27: `git -C <repo> checkout -- *.log` lost
//   the changes and this gate looked at the session's folder) / 会話と別の folder で走る命令: 型は git が走る所で読む（2026-12-27: 会話の folder だけを見て、
//   `git -C <repo> checkout -- *.log` の変更を失う形を通した）
const AWAY = join(wk, "away");
mkdirSync(AWAY, { recursive: true });
test("discard-guard: **別の folder で走る git の型も、そこで当てて止める**（`cd`・`git -C`・`( )`・命令の中で決めた名）", () => {
  for (const c of [`git -C ${REPO} checkout -- *irty.txt`, `cd ${REPO} && git restore *irty.txt`, `cd ${REPO}/sub; git rm -f *irty.txt`, `R=${REPO}; cd "$R" && git restore s*/dirty.txt`,
    `R=${wk}; git -C $R/r restore -- '*.txt'`, `(cd ${REPO} && git rm -f *irty.txt)`, `cd ${REPO} && git checkout -q main; git checkout -- *irty.txt`, `if true; then cd ${REPO}; git restore *irty.txt; fi`, `cd ${wk}; cd r && git restore *irty.txt`]) {
    const out = dg(c, AWAY);
    assert.ok(out.includes("deny") && out.includes("dirty.txt"), c);
  }
  assert.ok(denied("cd sub && git restore ../s*/dirty.txt"), "会話の木の中で移った所");
});
const ODD = join(wk, "s p");
spawnSync("git", ["clone", "-q", REPO, ODD]);
writeFileSync(join(ODD, "sub/dirty.txt"), "changed\n");
mkdirSync(join(AWAY, "in"), { recursive: true });
writeFileSync(join(AWAY, "in", "clean.txt"), "x");
test("discard-guard: **`git -C` の型は、殻の居る所で開いてから git に渡る**（開かなければ git が下の階層まで当てる）", () => {
  assert.ok(denied(`git -C ${REPO} checkout -- *.txt`, AWAY), "殻の所に無い型は、根に変更の無い file が在っても下まで届く");
  assert.ok(!denied(`git -C ${REPO} checkout -- *.txt`, join(AWAY, "in")), "殻の所で開いた名だけが渡る");
});
test("discard-guard: **空白の在る folder・`export` した名・git の全体の指定も読む**", () => {
  for (const c of [`cd "${ODD}/sub" && git restore *irty.txt`, `git -C '${ODD}' checkout -- '*irty.txt'`, `R="${ODD}"; cd "$R/sub" && git restore *irty.txt`, `cd ${ODD.replace(" ", "\\ ")} && git restore '*irty.txt'`,
    `export R=${REPO}; cd $R/sub && git restore *irty.txt`, `cd ${REPO} && git -c a.b=c restore '*irty.txt'`, `git -c x.y=z -C ${wk} -C r restore '*irty.txt'`, `git --no-pager -C ${REPO} restore '*irty.txt'`,
    `pushd ${REPO} && pushd ${AWAY} && popd && git restore '*irty.txt'`, `cd ${REPO} && git rm -qf '*irty.txt' 2>&1 | tail -1`,
    `cd ${REPO} && git status --short | grep "log$"; git restore '*irty.txt'`, `cd ${REPO} && sed -n "3,$" x; timeout 5 git restore '*irty.txt'`]) assert.ok(denied(c, AWAY), c);
});
test("discard-guard: **別の folder で、失わない形は型が在っても通す**（`clean` と追跡中の変更・`--staged`・注釈・本文）", () => {
  for (const c of [`cd "${ODD}" && git clean -fd '*.txt'`, `cd "${ODD}" && git clean -fd -e 'keep*'`, `cd "${ODD}" && git restore --staged '*irty.txt'`, `cd "${ODD}" && git checkout -- sub/dirty.txt # why?`,
    `cd "${ODD}" && git log -F - <<'X'\ngit restore '*irty.txt'\nX`, `cd "${ODD}" && git clean -nf '*'`,
    `cd "${ODD}" && grep "a$" x; echo "\ngit restore '*irty.txt'\n"`]) assert.ok(!denied(c, AWAY), c);
  writeFileSync(join(ODD, "new.tmp"), "x");
  assert.ok(denied(`cd "${ODD}" && git clean -f '*.tmp'`, AWAY), "追跡していない file は clean で失う");
  assert.ok(!denied(`cd "${ODD}" && git clean -f '*.tmp' -e 'new*'`, AWAY), "除いた物は残る");
  spawnSync("git", ["-C", ODD, "add", "sub/dirty.txt"]);
  assert.ok(!denied(`cd "${ODD}" && git restore '*irty.txt'`, AWAY), "add した中身は index から戻る");
  assert.ok(denied(`cd "${ODD}" && git checkout HEAD -- '*irty.txt'`, AWAY), "commit から戻すと失う");
});
test("discard-guard: **別の folder で、型が変更に触れない形・読めない folder・逃げ道は通す**", () => {
  for (const c of [`git -C ${REPO} checkout -- *.none`, `cd ${REPO} && git restore *.txt`, `(cd ${REPO} && ls); git restore *irty.txt`, `cd ${REPO} && git checkout -b new`, `cd ${REPO} && git log -- *irty.txt`,
    `cd "$(pwd)/x" && git restore *irty.txt`, `cd ${REPO}/not-there && git restore *irty.txt`, `cd ${REPO} && git restore *irty.txt # allow DISCARD`]) assert.ok(!denied(c, AWAY), c);
});
test("discard-guard: **別の folder で型の無い破棄は止めず、失う変更を行 elsewhere に残す**", () => {
  for (const c of [`git -C ${REPO} reset --hard`, `cd ${REPO} && git checkout -- sub/dirty.txt`]) {
    assert.ok(!denied(c, AWAY), c);
    const row = readFileSync(LOG, "utf-8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.rule === "elsewhere").at(-1);
    assert.ok(row?.decision === "note" && row.files.includes("sub/dirty.txt") && row.place.endsWith("/r"), c);
    writeFileSync(LOG, readFileSync(LOG, "utf-8").split("\n").filter((l) => !l.includes('"elsewhere"')).join("\n"));
  }
});
//   **The denominator**: reads the rows the checks above left, so run alone it is red /
//   **分母。** 上の検査が残した行を読むので、この検査だけを選んで走らせると赤になる
test("discard-guard: **逃げ道で通したことが、判定の記録に残る**（分母）", () => {
  const rows = existsSync(LOG) ? readFileSync(LOG, "utf-8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  assert.ok(rows.some((x) => x.hook === "discard-guard" && x.decision === "pass" && x.rule === "allow_discard"), `判定の記録 ${rows.length}行`);
});
