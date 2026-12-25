// push-guard's checks (2026-11-10). The old checks were spread over
// five sections: "stop pushing to a merged branch", "pass `--repo` to `gh pr list`" (with splitRepo), "the end of a turn: draft PRs alone do not stop", "held commits miss the merge" and "pass the CI locally before pushing".
// The gate is called in the same process (its main, with stdout caught), not started as a child per payload. One check still starts it
// from outside, for the stdin / stdout mouth, and reads the reason so that a crash closing is not taken for the gate's decision.
// Names that already hold "push-guard" are kept; the others get "push-guard: " in front.
// push-guard の検査（2026-11-10）。旧い検査は 5 つの節に散っていた:「マージ済みの枝へ押すのを
// 止める」「`gh pr list` に `--repo` を渡す」（splitRepo とともに）「終了点: 下書きの PR だけなら止めない」
// 「溜めた commit が、マージに間に合わない」「手元で CI を通してから押す」。
// 門は入力ごとに子の process で起こさず、同じ process の中で呼ぶ（main を呼び、標準出力を拾う）。標準入力・標準出力の口のために 1 件だけ外から起こし、
// 落ちたときの閉じ方を門の判定と取り違えないよう、止めた理由の文面まで見る。
// 名前にもとから「push-guard」があるものは元のまま、ほかは頭に「push-guard: 」を足した。契約試験はこの file を走らせ、
// 「TS の試験 test_gate_push.ts: push-guard: …」として数える。
//   Nothing real is written, and no real origin or gh is used: every repository is made here, "origin" is a ref made with update-ref or a
//   bare folder that is never pushed to, and gh is a fake put first on PATH. One exception reads: called from outside a repository, the
//   end-point check climbs (ownRepo) to the gate's own working tree and reads it with git (read only)
//   本物には何も書かず、本物の origin・gh も使わない。repo はここで作り、origin は update-ref で作った参照か、押さない空の folder にし、gh は
//   PATH の先に置いた偽物にする。読むだけの例外が 1 つある: リポジトリの外から呼ぶ終了点の検査は、門の自分の作業木まで登り（ownRepo）、git で読む
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
const GATE = join(PLUGIN, "hooks", "push-guard.mts");

//   A folder of our own for the state, the decision log and HOME (git reads no one's config). The gate reads them on each call,
//   so set them first. GH_HOST is read when the gate is imported, so it is cleared before
//   状態・判定の記録・HOME の、自分だけの置き場（git は誰の設定も読まない）。門は呼ぶたびに読むので、先に置く。GH_HOST は門を読み込む
//   ときに読むので、その前に消す
const wk = mkdtempSync(join(tmpdir(), "pg-wk-"));
const PATH0 = process.env.PATH ?? "";
process.env.CLAUDE_PLUGIN_ROOT = PLUGIN;
process.env.XDG_STATE_HOME = wk;
process.env.MAYNAE_STATE_DIR = join(wk, "state");
process.env.MAYNAE_GUARD_LOG = join(wk, "g.jsonl");
process.env.MAYNAE_GATE_DIR = join(wk, "gate");
process.env.MAYNAE_LANG = "ja";
process.env.HOME = join(wk, "home");
process.env.GIT_CONFIG_NOSYSTEM = "1";
process.env.GIT_AUTHOR_NAME = process.env.GIT_COMMITTER_NAME = "t";
process.env.GIT_AUTHOR_EMAIL = process.env.GIT_COMMITTER_EMAIL = "t@t";
delete process.env.GH_HOST;
delete process.env.MAYNAE_PUSH_LOOKBACK;
mkdirSync(process.env.HOME, { recursive: true });
after(() => { rmSync(wk, { recursive: true, force: true }); });

type Main = (d: Record<string, unknown>) => void;
const { main, splitRepo, contentKey } = await import(pathToFileURL(GATE).href) as
  { main: Main; splitRepo: (x: unknown) => [string, string]; contentKey: (root: string) => string | null };
const SRC = readFileSync(GATE, "utf-8");

const git = (...a: string[]) => spawnSync("git", a, { encoding: "utf-8" });
const bashPayload = (command: string, cwd: string, sid = "T-pg") =>
  ({ hook_event_name: "PreToolUse", tool_name: "Bash", session_id: sid, cwd, tool_input: { command } });
const stopPayload = (cwd: string, sid = "T-pg") => ({ hook_event_name: "Stop", stop_hook_active: false, session_id: sid, cwd });

/** Call the gate in this process; what it printed. A throw fails the test (a throw is not a decision) /
 *  門をこの process で呼ぶ。刷った文。投げたら試験が落ちる（投げたのは判定ではない） */
function call(d: Record<string, unknown>): string {
  let out = "";
  const write = process.stdout.write;
  process.stdout.write = ((s: string | Uint8Array) => { out += String(s); return true; }) as typeof process.stdout.write;
  try { main(d); } finally { process.stdout.write = write; }
  return out;
}
type Row = Record<string, unknown>;
const rowsOf = (log: string): Row[] =>
  existsSync(log) ? readFileSync(log, "utf-8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Row) : [];
/** A fake `gh` in its own folder; the folder, to put first on PATH / 偽の gh を自分の folder に置く。PATH の先に置く folder を返す */
function fakeGh(dir: string, body: string): string {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "gh"), `#!/bin/sh\n${body}\n`);
  chmodSync(join(dir, "gh"), 0o755);
  return dir;
}
const withPath = (dir: string) => { process.env.PATH = dir + ":" + PATH0; };
/** A row's old name: the (hook, rule) point in the table above, given only when
 *  the row's decision agrees with the table; otherwise the row's decision / 行の旧名（旧い読み方）。表と食い違う行には
 *  旧名を名乗らせず、行の decision を返す */
//   The points this file uses, copied from the private tree's rule table (the plugin does not ship that table) /
//   この file が使う地点だけを、元の規則の表から写した（plugin はその表を配らない）
const RULES: { 地点: Record<string, { decision: string; 旧名: string }>; 横断: Record<string, { decision: string; 旧名: string }> } = {
  地点: {
    "push-guard/not_merged": { decision: "pass", 旧名: "push_not_merged" },
    "push-guard/ci_running": { decision: "deny", 旧名: "deny_push_ci_running" },
    "push-guard/unchecked": { decision: "deny", 旧名: "deny_push_unchecked" },
    "push-guard/checked": { decision: "pass", 旧名: "push_checked" },
    "push-guard/held": { decision: "deny", 旧名: "deny_push_held" },
    "push-guard/held_no_pr": { decision: "pass", 旧名: "push_held_no_pr" },
    "push-guard/nothing_held": { decision: "pass", 旧名: "push_nothing_held" },
    "push-guard/pr_unknown": { decision: "pass", 旧名: "push_pr_unknown" },
  },
  横断: {},
};
function dn(row: Row): unknown {
  if (row.rule === undefined || row.rule === null) return row.decision;
  const e = RULES["地点"][`${row.hook ?? ""}/${row.rule}`] ?? RULES["横断"][row.rule as string];
  if (!e) return row.decision;
  if (row.decision !== undefined && row.decision !== null && row.decision !== e.decision) return row.decision;
  return e["旧名"];
}
/** Whether the gate's source holds the point (hook, rule): the pair `"<decision>", "<rule>"` (the old _src_has) /
 *  門の原文に地点が在るか。決定の語は上の表から引き、対で探す（旧い _src_has） */
function srcHas(src: string, hook: string, rule: string): boolean {
  const e = RULES["地点"][`${hook}/${rule}`] ?? RULES["横断"][rule];
  return Boolean(e) && src.includes(`"${e.decision}", "${rule}"`);
}

// ---- **Stop pushing to a merged branch** (2026-08-22, stepped on twice) / **マージ済みの枝へ押すのを止める**（2026-08-22、2回踏んだ） ----
//   Pushed to the branch **10 minutes** after a merge, and **it did not reach main**. The same once more. Of 100 merged PRs, **10 were
//   pushed after the merge, and 3 of those had contents not in main**. → Matched by the branch name: `Merge pull request #N from <owner>/<branch>`
//   マージの**10分後**に、その枝へ押した。**main に入らなかった。** もう1回同じ。マージ済み100本を数えたら、**マージ後に押した PR が10本、
//   そのうち中身が main に無いものが3本**あった。→ 枝の名前で照合する。`Merge pull request #N from <所有者>/<枝>`
//   **A real git tree is made**, not a match on the spelling. The parent folder is kept: `git -C 'repo' push` from it is relative
//   **本物の git ツリーを作る。** 綴りの照合だけで済ませない。親の folder も使う（そこから `git -C 'repo' push` を相対で当てる）
const PGD = join(wk, "pg");
const PGR = join(PGD, "repo");
const PG_LOG = join(PGD, "g.jsonl");
{
  mkdirSync(PGR, { recursive: true });
  const g = (...a: string[]) => git("-C", PGR, ...a);
  g("init", "-q", "-b", "main");
  g("remote", "add", "origin", "https://github.com/owner/x.git");   // passed to gh as --repo (2026-10-29) / gh に --repo で渡す origin
  writeFileSync(join(PGR, "a.txt"), "a");
  g("add", "-A");
  g("commit", "-q", "-m", "base");
  //   Cut a branch and make **the merged shape** / 枝を切って、**マージした形**を作る
  g("switch", "-q", "-c", "done-branch");
  writeFileSync(join(PGR, "b.txt"), "b");
  g("add", "-A");
  g("commit", "-q", "-m", "work");
  g("switch", "-q", "main");
  g("merge", "-q", "--no-ff", "done-branch", "-m", "Merge pull request #1 from owner/done-branch");
  //   **The remote is imitated**: `origin/main` and `origin/<branch>` are needed / **遠隔を模す。** `origin/main` と `origin/<枝>` が要る
  g("update-ref", "refs/remotes/origin/main", "main");
  g("update-ref", "refs/remotes/origin/done-branch", "done-branch");
  g("switch", "-q", "-c", "live-branch");
  writeFileSync(join(PGR, "c.txt"), "c");
  g("add", "-A");
  g("commit", "-q", "-m", "more");
  g("update-ref", "refs/remotes/origin/live-branch", "live-branch");
}
//   **A fake `gh` that splits by the number of CI runs** (2026-08-22): the real one goes out to the network. It answers only when `--repo`
//   names origin (owner/x), and is empty otherwise (2026-10-29, a user's report: without --repo a fork read the upstream's list)
//   **偽の `gh` を置いて、CI の本数で分ける。**（2026-08-22）本物の `gh` を呼ぶと網に出る。**`--repo` が origin（owner/x）を指すときだけ**返し、
//   ほかは空（2026-10-29、利用者の報告: --repo 無しだと fork では上流の一覧を見ていた）
const GHD = join(PGD, "bin");
function runsGh(n: number): void {
  const rows = n ? "[" + Array.from({ length: n }, (_, i) => `{"status":"in_progress","databaseId":${i}}`).join(",") + "]" : "[]";
  fakeGh(GHD, `case " $* " in *" --repo github.com/owner/x "*) echo '${rows}';; *) echo '[]';; esac`);
}
/** `git push`-like command on a branch of the merged-branch repository / マージ済みの枝の repo の枝に立って命令を当てる */
function pg(cmd: string, branch: string, runs = 0): string {
  git("-C", PGR, "switch", "-q", branch);
  runsGh(runs);
  withPath(GHD);
  process.env.MAYNAE_GUARD_LOG = PG_LOG;
  return call(bashPayload(cmd, PGR));
}
const PSH = "git" + " push";

//   **From outside, through the mouth** (stdin in, stdout out, started by node as Claude Code starts them). The reason is read: a crash
//   also denies on PreToolUse
//   **外から、口を通して**（標準入力から入れ、標準出力から出す。Claude Code と同じく node で起こす）。落ちても PreToolUse では拒否するので、理由を読む
test("push-guard: **マージ済みの枝へ押したら止める**（`Merge pull request … from …/<枝>`）", () => {
  //   Pushed 10 minutes after the merge, and the fix did not reach main / マージの10分後に押して、修正が main に入らなかった
  git("-C", PGR, "switch", "-q", "done-branch");
  runsGh(0);
  withPath(GHD);
  process.env.MAYNAE_GUARD_LOG = PG_LOG;
  const r = spawnSync("node", [GATE], { input: JSON.stringify(bashPayload(PSH, PGR)), encoding: "utf-8", env: { ...process.env } });
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout || "{}");
  assert.ok(o.hookSpecificOutput?.permissionDecision === "deny"
    && String(o.hookSpecificOutput?.permissionDecisionReason ?? "").includes("この枝（`done-branch`）は、もう main に入っている"),
    `マージの10分後に押して、修正が main に入らなかった stdout=${r.stdout.slice(0, 160)}`);
});
test("push-guard: **未マージの枝は通す**（偽陽性を出さない）", () => {
  //   It once looked at "is the merge's second parent an ancestor of this branch" and stopped unmerged ones too /
  //   いちど「マージの第2親がこの枝の祖先か」で見て、未マージまで止めた
  assert.ok(!pg(PSH, "live-branch").includes("deny"));
});
//   On main a bare push writes main: since 2026-12-20 it is stopped as a push to the trunk, not judged as a merged branch /
//   main の上の素の push は main を書く。2026-12-20 から本線への押しとして止め、マージ済みの枝としては判じない
test("push-guard: main の上の素の押しは本線への押しとして止める（マージ済みの枝としては判じない）", () => {
  const out = pg(PSH, "main");
  assert.ok(out.includes("本線（`main`）へ直に押そうとしています"), out.slice(0, 200));
  assert.ok(!out.includes("もう main に入っている"), out.slice(0, 200));
});
test("push-guard: **push でなければ通す**", () => {
  assert.ok(!pg("git " + "status", "done-branch").includes("deny"));
});
test("push-guard: **`--force` でも止める**（マージ済みの枝を書き換えるのは、もっと悪い）", () => {
  assert.ok(pg("cd " + PGR + " && " + PSH + " --force", "done-branch").includes("deny"));
});

//   **The repo pushed is the one the command points at, not the session's cwd** (2026-10-20, pillar 3): `git -C X push`, and `cd X && git
//   push` relative to cwd. Its own state and decision log (the contract test's _isolated)
//   **押す repo は、セッションの cwd でなく命令が指す repo**（2026-10-20、柱 3）。`git -C X push` と、cwd から相対の `cd X && git push`。
//   状態と判定の記録は別に置く（契約試験の _isolated）
function pgAt(cmd: string, cwd: string): string {
  git("-C", PGR, "switch", "-q", "done-branch");
  runsGh(0);
  withPath(GHD);
  const iso = join(PGD, "iso");
  const keep = [process.env.MAYNAE_STATE_DIR, process.env.MAYNAE_GUARD_LOG, process.env.XDG_STATE_HOME, process.env.MAYNAE_GATE_DIR];
  process.env.XDG_STATE_HOME = iso;
  process.env.MAYNAE_STATE_DIR = join(iso, "state");
  process.env.MAYNAE_GATE_DIR = join(iso, "gate");
  process.env.MAYNAE_GUARD_LOG = join(iso, "g.jsonl");
  try { return call(bashPayload(cmd, cwd)); } finally {
    [process.env.MAYNAE_STATE_DIR, process.env.MAYNAE_GUARD_LOG, process.env.XDG_STATE_HOME, process.env.MAYNAE_GATE_DIR] = keep;
  }
}
test("push-guard: **`git -C X push` と、セッションの cwd から相対の `cd X && git push` は、X の repo の枝で判じる**（マージ済みの枝へ押す形を、別の cwd からでも止める）", () => {
  const xc = [pgAt("git -C " + PGR + " push", PGD), pgAt("git -C 'repo' push", PGD), pgAt("cd repo && " + PSH, PGD)];
  assert.ok(xc.every((x) => x.includes("deny")), `-C 絶対・-C 相対・cd 相対 = ${JSON.stringify(xc.map((x) => (x.includes("deny") ? "deny" : "allow")))}`);
});
//   **A branch made in the same command before the push is the one judged** (2026-10-01, fixing overreach form by form ②; samples S39, S40).
//   The forms that must keep stopping are listed too: making the branch after the push / only the words in a heredoc's body
//   **同じ命令の中で枝を作ってから押す形は、作った枝で判じる**（2026-10-01、言い過ぎを形ごとに直す ②。標本 S39・S40）。
//   止まり続けるべき例も並べる: 押した後に枝を作る形 ／ heredoc の本文に字があるだけの形
test("push-guard: **同じ命令で新しい枝を作ってから押す形は、作った枝で判じる**（押した後に作る形・heredoc の本文の字だけの形・作った後に既存の枝へ切り替える形・cd する形は、これまでどおり止める）", () => {
  const made = pg("git switch -c brand-new && " + PSH + " -u origin brand-new", "done-branch");
  //   Without naming it, so the branch made is what is judged (2026-11-21: a named one is judged by the name) /
  //   名を書かない形。作った枝で判じる（2026-11-21: 名を書けば名で判じるので）
  const madeBare = pg("git switch -c brand-bare && " + PSH, "done-branch");
  const afterPush = pg(PSH + " && git switch -c brand-next", "done-branch");
  const body = pg("cat > /dev/null <<'EOF'\ngit checkout -b brand-body\nEOF\n" + PSH, "done-branch");
  //   make → switch to an existing branch → push (judged on the branch of the moment) / 作る → 既存の枝へ切り替える → 押す（いまの枝で判じる）
  const back = pg("git switch -c brand-back && git switch done-branch && " + PSH, "done-branch");
  const cd = pg("git switch -c brand-cd && cd " + PGR + " && " + PSH, "done-branch");
  const pushd = pg("git switch -c brand-pd && pushd " + PGR + " && " + PSH, "done-branch");
  assert.ok(!made.includes("deny") && !madeBare.includes("deny") && afterPush.includes("deny") && body.includes("deny") && cd.includes("deny") && pushd.includes("deny")
    && back.includes("deny"),
    `作ってから=${JSON.stringify(made.slice(0, 60))} ／ 押した後=${JSON.stringify(afterPush.slice(0, 60))} ／ 本文だけ=${JSON.stringify(body.slice(0, 60))}`);
});
//   **CI running: hold, then push** (2026-08-22, 6 piled up) / **走っている CI が在れば、溜めてから押す。**（2026-08-22、6本積んだ）
test("push-guard: **その枝で CI が走っていたら止める**（押すたびに1本積まれる）", () => {
  //   6 pushes made 6 runs, about 30 minutes. **Pushing in small steps makes the wait longer** /
  //   6回押して6本・約30分になった。**小刻みに押すと待ち時間が伸びる**
  assert.ok(pg(PSH, "live-branch", 2).includes("deny"));
});
test("push-guard: 走っていなければ通す（**偽陽性を出さない**）", () => {
  assert.ok(!pg(PSH, "live-branch", 0).includes("deny"));
});

//   **A push names what it writes** (2026-11-21, a second judge's reading: 18 of 30 stops were false). The forms are real cases, with the
//   names changed. Each test lists the forms that must keep stopping next to the ones that now pass /
//   **push は書く先を自分で名指す**（2026-11-21、2 人目の判じ: 30 件のうち 18 件が空振り）。形は実例で、名前だけ替えた。
//   通すようになった形の隣に、止まり続けるべき形を並べる
const ok = (x: string): boolean => !x.includes("deny");
test("push-guard: **宛先を refspec で名指す push は、宛先の枝で判じる**（合流済みの枝に立ったまま配備の枝へ早送りする形は通す。合流済みの枝を宛先に書く形は止める）", () => {
  const deploy = pg('M=$(git rev-parse origin/main); git merge-base --is-ancestor origin/main $M && git push origin "${M}:refs/heads/deploy/v1" 2>&1 | tail -3', "done-branch");
  const sha = pg("git push origin 0123abc:refs/heads/deploy/v1", "done-branch");
  //   A redirect's word is not a branch: `> $TMPDIR/p.txt` was read as a name not known, judged on the branch checked out /
  //   向け先の語は枝でない（`> $TMPDIR/p.txt` を分からない名と読み、今いる枝で判じていた）
  const redirect = pg('git push origin "${M}:refs/heads/deploy/v1" > $TMPDIR/p.txt 2>&1', "done-branch");
  const toMerged = pg("git push origin HEAD:done-branch", "live-branch");
  const named = pg("git push origin done-branch", "live-branch");
  const forced = pg("git push -f origin live-branch:refs/heads/done-branch", "live-branch");
  assert.ok(ok(deploy) && ok(sha) && ok(redirect) && !ok(toMerged) && !ok(named) && !ok(forced),
    JSON.stringify({ deploy: ok(deploy), sha: ok(sha), redirect: ok(redirect), toMerged: ok(toMerged), named: ok(named), forced: ok(forced) }));
});
test("push-guard: **合流済みの枝を遠隔から消すだけの push は通す**（`--delete`・`-d`・`:枝`。消す枝と一緒に書く枝があれば、書く枝で判じる）", () => {
  const del = pg("git push origin --delete done-branch", "done-branch");
  const d = pg("git push -d origin done-branch", "done-branch");
  const colon = pg("git push origin :done-branch", "done-branch");
  const mixed = pg("git push origin :live-branch HEAD:done-branch", "live-branch");
  assert.ok(ok(del) && ok(d) && ok(colon) && !ok(mixed), JSON.stringify({ del: ok(del), d: ok(d), colon: ok(colon), mixed: ok(mixed) }));
  const rows = rowsOf(PG_LOG);
  assert.ok(rows.some((x) => x.hook === "push-guard" && x.rule === "not_push" && JSON.stringify(x.deleting) === '["done-branch"]'),
    "消すだけの行に、消す枝を残す");
});
test("push-guard: **同じ命令で値を入れた変数の dir は、置き換えてから判じる**（合流済みの repo の cwd から別の repo を押す形は通す。変数が合流済みの枝の repo を指す形は止める）", () => {
  //   other: a repo of its own with no origin/<branch>, so its push is undecidable and passes / origin/<枝> の無い別の repo。判じられず通る
  const other = join(PGD, "other");
  mkdirSync(other, { recursive: true });
  git("-C", other, "init", "-q", "-b", "side");
  const viaC = pg(`S=${PGD}; git -C $S/other push -q origin side 2>&1 | tail -3`, "done-branch");
  const viaCd = pg(`S=${PGD}\ncd $S/other && git push -q origin side`, "done-branch");
  const braces = pg(`export S=${PGD}; git -C "\${S}/other" push`, "done-branch");
  const back = pgAt(`S=${PGD}; git -C $S/repo push`, PGD);
  const onlyFor = pg(`S=${PGD} true; git -C $S/other push`, "done-branch");   // `X=1 cmd` sets X for cmd alone / cmd の間だけの値
  assert.ok(ok(viaC) && ok(viaCd) && ok(braces) && !ok(back) && !ok(onlyFor),
    JSON.stringify({ viaC: ok(viaC), viaCd: ok(viaCd), braces: ok(braces), back: ok(back), onlyFor: ok(onlyFor) }));
});
test("push-guard: **git の heredoc の本文（`git commit -F - <<EOF` で書くコミットの文）に `git -C X push` の字があるだけでは止めない**（本文の外の `git -C X push` は、これまでどおり止める）", () => {
  //   A commit message: git never runs it (2026-11-21; other bodies may be run, so they are judged as before) /
  //   コミットの文。git は走らせない（2026-11-21。ほかの本文は走りうるので、前と同じに判じる）
  const body = pg("git commit -q -F - <<'EOF'\nnext: git -C /tmp/wt push origin HEAD:x\nEOF", "done-branch");
  const outside = pgAt("cat > /dev/null <<'EOF'\nnote\nEOF\ngit -C " + PGR + " push", PGD);
  assert.ok(ok(body) && !ok(outside), JSON.stringify({ body: ok(body), outside: ok(outside) }));
});
test("push-guard: **走っている CI を同じ命令で先に取り消すか待ってから押す形は通す**（番号で照らす。別の番号・押した後の取り消し・取り消しの無い形は止める）", () => {
  const cancel = pg("gh run cancel 0 --repo owner/x && " + PSH, "live-branch", 1);
  const until = pg('until [ "$(gh run view 0 --json status -q .status)" = completed ]; do sleep 5; done; ' + PSH, "live-branch", 1);
  const watch = pg("gh run watch 0 --exit-status >/dev/null && " + PSH, "live-branch", 1);
  const other = pg("gh run cancel 7 && " + PSH, "live-branch", 1);
  const after = pg(PSH + "; gh run cancel 0", "live-branch", 1);
  const half = pg("gh run cancel 0 && " + PSH, "live-branch", 2);
  const looked = pg("gh run view 0; " + PSH, "live-branch", 1);   // a look, not a wait / 見ただけで待っていない
  assert.ok(ok(cancel) && ok(until) && ok(watch) && !ok(other) && !ok(after) && !ok(half) && !ok(looked),
    JSON.stringify({ cancel: ok(cancel), until: ok(until), watch: ok(watch), other: ok(other), after: ok(after), half: ok(half), looked: ok(looked) }));
  const rows = rowsOf(PG_LOG);
  assert.ok(rows.some((x) => x.hook === "push-guard" && x.rule === "ok_after_runs" && JSON.stringify(x.settled) === '["0"]'), "通した行に、取り消すか待った番号を残す");
});
test("push-guard: **今いる枝を指す名や枝の名でない語の push は、今いる枝で判じる**（`@`・`head`・push の段の `$(…)` と逆引用符・xargs の `{}`。合流済みの枝の上なら止める）", () => {
  //   Names that are the branch checked out, or no name: judged on it, as before (2026-11-21, the safety review) /
  //   今いる枝を指す名や、名でない語は、前と同じく今いる枝で判じる（2026-11-21、安全の向きの査読）
  const asHead = ["git push origin @", "git push --force origin head", "git push -u origin `git branch --show-current`",
    "git push origin $(git branch --show-current)", "echo x | xargs -I{} git push origin {}"].map((x) => ok(pg(x, "done-branch")));
  assert.ok(asHead.every((x) => !x), JSON.stringify(asHead));
});
test("push-guard: **段で読めない push や括弧の中の cd がある命令は、前の読み方で判じる**（shell に渡す heredoc の本文・timeout の下の bash -c・括弧の中の cd）", () => {
  //   A push the steps cannot read, or a cd in parentheses: judged as before (2026-11-21, the safety review) /
  //   段で読めない push や括弧の中の cd は、前と同じに判じる（2026-11-21、安全の向きの査読）
  const unread = [`bash <<'EOF'\ngit -C ${PGR} push\nEOF`, `timeout 120 bash -c 'git -C ${PGR} push'`,
    `git push origin other-name; sh <<'EOF'\ngit -C ${PGR} push\nEOF`, `cd ${PGR} && (cd ${PGD}/other) && git push`,
    //   bodies run by a head other than a shell (2026-11-21, the second safety review) / shell 以外の頭が走らせる本文
    `git push origin other-name; env bash <<'EOF'\ngit -C ${PGR} push\nEOF`,
    `python3 - <<'EOF'\nimport os; os.system("git -C ${PGR} push")\nEOF`]
    .map((x) => ok(pgAt(x, PGD)));
  assert.ok(unread.every((x) => !x), JSON.stringify(unread));
  //   Only the word reader sees these: the steps cannot be read past the cd, and the two words do not stand side by side /
  //   語の読み手だけが拾う形: cd の後は段が読めず、2 語が字の上で並ばない
  const spelled = ['(cd . && git "push")', "(cd . && git \\\npush)", "(cd . && $GIT push)"].map((x) => ok(pg(x, "done-branch")));
  assert.ok(spelled.every((x) => !x), JSON.stringify(spelled));
});
test("push-guard: **待たない字面の取り消しや待ちでは、走っている CI の枝へ押させない**（後ろで走らせる・timeout で切る・for の回数の繰り返し・走らない・註・関数の中・completed を見ない繰り返し）", () => {
  //   Words that do not wait (2026-11-21, the safety review): in the background, cut by timeout, a counted loop, not run, a comment,
  //   a function's body / 待たない字面（2026-11-21、安全の向きの査読）: 後ろで走らせる・timeout で切る・回数の繰り返し・走らない・註・関数の中
  const fake = ["gh run cancel 0 & " + PSH, "timeout 10 gh run watch 0; " + PSH,
    "for i in 1 2 3; do s=$(gh run view 0 --json status -q .status); [ \"$s\" = completed ] && break; done; " + PSH,
    "false && gh run cancel 0; " + PSH, "# gh run cancel 0\n" + PSH, "f() { gh run cancel 0; }; " + PSH + "; f",
    "while gh run view 0 >/dev/null; do sleep 5; done; " + PSH,
    //   2026-11-21, the second safety review: may fail and push anyway, under a condition, gives up, cut by head, in the background /
    //   安全の向きの再査読: 失敗しても押す・条件の中・諦める・head で切る・後ろで走らせる
    "gh run cancel 0; " + PSH, "gh run cancel 0 || true; " + PSH, "gh run watch 0; " + PSH,
    "if [ \"$C\" = 1 ]; then gh run cancel 0 && true; fi; " + PSH,
    "until [ \"$(gh run view 0 --json status -q .status)\" = completed ] || [ $SECONDS -gt 30 ]; do sleep 5; done; " + PSH,
    "gh run watch 0 | head -5; " + PSH,
    "until [ \"$(gh run view 0 --json status -q .status)\" = completed ]; do sleep 5; done & " + PSH]
    .map((x) => ok(pg(x, "live-branch", 1)));
  assert.ok(fake.every((x) => !x), JSON.stringify(fake));
});
//   **The denominator is kept.** "Not found" means "how many were looked at and not found". Reads the rows the checks above left, so run
//   alone it is red
//   **分母を残す。** 「見つからなかった」は「何件見て見つからなかったか」。上の検査が残した行を読むので、この検査だけを選んで走らせると赤になる
test("push-guard: **通したときも、何件のマージを見たかを残す**（分母）", () => {
  const rows = rowsOf(PG_LOG);
  assert.ok(rows.some((x) => dn(x) === "push_not_merged" && Number(x.merges_seen ?? 0) > 0),
    JSON.stringify(rows.map((x) => [dn(x), x.merges_seen])));
});
test("push-guard: **止めたときも、何本走っていたかを残す**", () => {
  const rows = rowsOf(PG_LOG);
  assert.ok(rows.some((x) => dn(x) === "deny_push_ci_running" && Number(x.running ?? 0) > 0),
    JSON.stringify(rows.map((x) => [dn(x), x.running])));
});

// ---- **Pass `--repo` to `gh pr list`** (2026-09-03, handed over from the old skill) / **`gh pr list` に `--repo` を渡す**（2026-09-03。旧 skill の申し送り） ----
//   Without it `gh` resolves **the default repository**, **which in a fork is the upstream** (measured on a fork: `origin` is your fork,
//   `gh repo view` is the upstream) → **it reads the upstream's PR list and judges "this branch has no PR"**. **A fake `gh` reads the
//   words passed as they are** (measured, not a scan of the spelling). origin is a bare folder that is never pushed to: `origin/feat` is
//   made with update-ref (the contract test pushed to it)
//   渡さないと `gh` は**既定のリポジトリ**を解く。**フォークでは上流**である（フォークの実測: `origin` は自分の fork、`gh repo view` は
//   上流）。→ **上流の PR 一覧を見て「この枝の PR は無い」と判定する。** **偽の `gh` を置いて、渡した語をそのまま読む**（綴りの
//   走査ではなく実測）。origin は押さない空の folder にし、`origin/feat` は update-ref で作る（契約試験はそこへ押していた）
test("push-guard: **`gh pr list` に `--repo` を渡す**（渡さないと**フォークでは上流**を見る）", () => {
  const d = join(wk, "fork");
  const argvFile = join(d, "argv.txt");
  const bin = fakeGh(join(d, "bin"), `printf "%s\\n" "$@" > ${argvFile}\nexit 0`);
  const bare = join(d, "o.git");
  const r = join(d, "work");
  git("init", "-q", "--bare", bare);
  git("init", "-q", "-b", "main", r);
  git("-C", r, "remote", "add", "origin", bare);
  git("-C", r, "commit", "-q", "--allow-empty", "-m", "a");
  git("-C", r, "checkout", "-q", "-b", "feat");
  git("-C", r, "update-ref", "refs/remotes/origin/feat", "HEAD");
  git("-C", r, "commit", "-q", "--allow-empty", "-m", "b");
  withPath(bin);
  process.env.MAYNAE_GUARD_LOG = join(d, "g.jsonl");
  call(stopPayload(r, "T-pgr"));
  const argv = existsSync(argvFile) ? readFileSync(argvFile, "utf-8").split("\n") : [];
  assert.ok(argv.includes("--repo"), `${JSON.stringify(argv)}。**上流の PR 一覧で「この枝の PR は無い」と判定してしまう**`);
});
//   **The one matcher in the tree** (push-guard.mts's splitRepo; `_base.split_repo` until 2026-11-09). A copy is family I-42. "Only one
//   definition in the tree" reads every gate and stays in the contract test
//   **照合の器は木に1つだけ**（push-guard.mts の splitRepo。2026-11-09 までは `_base.split_repo`）。写すと族 I-42。「定義は木に 1 つだけ」は門を
//   全部読むので契約試験に残す
test("push-guard: `splitRepo`: **ホストを落とさない**（別ホストの同名を同じにしない）", () => {
  assert.notDeepEqual(splitRepo("ghe.internal/a/b"), splitRepo("a/b"),
    `${JSON.stringify(splitRepo("ghe.internal/a/b"))} と ${JSON.stringify(splitRepo("a/b"))}`);
});
test("push-guard: `splitRepo`: **URL でも短旗でも同じ形にそろえる**", () => {
  assert.deepEqual(splitRepo("https://github.com/a/b.git"), splitRepo("a/b"));
  assert.deepEqual(splitRepo("a/b"), ["github.com", "a/b"]);
});

// ---- **The end of a turn: draft PRs alone do not stop** (2026-10-14) / **push-guard の終了点: 下書きの PR だけなら止めない**（2026-10-14） ----
//   **Draft PRs alone do not stop; an open PR that is not a draft does** (2026-10-14, the maintainer's choice). A draft has no merge button, so what
//   is held does not miss a merge. While waiting for the local CI (which comes before a push) it stopped more than 10 times a day.
//   A gh that returns the JSON it is given stands first on PATH, and the end of the turn is raised where the branch is one ahead of origin.
//   **下書きの PR だけなら止めない。下書きでない PR が開いていれば止める**（2026-10-14、持ち主の決め）。下書きは合流のボタンが押せないので、
//   溜めた分が合流で落ちない。手元 CI を待つ間（押すには手元 CI が先）に、1 日で 10 回以上止めていた。
//   本物の gh の代わりに、渡した JSON を返す gh を PATH の先に置き、枝が origin より 1 つ先の置き場で終了点を起こす。
test("push-guard: **溜めた commit があっても、開いた PR が下書きだけなら止めず、下書きでない PR が開いていれば止める**（下書きは合流のボタンが押せない）", () => {
  const d = join(wk, "draft");
  const bin = fakeGh(join(d, "bin"), 'printf "%s" "$FAKE_GH_PRS"');
  const origin = join(d, "origin.git");
  const repo = join(d, "work");
  git("init", "-q", "--bare", origin);
  git("init", "-q", "-b", "main", repo);
  git("-C", repo, "remote", "add", "origin", origin);
  git("-C", repo, "commit", "-q", "--allow-empty", "-m", "a");
  git("-C", repo, "checkout", "-q", "-b", "topic");
  git("-C", repo, "update-ref", "refs/remotes/origin/topic", "HEAD");   // the contract test pushed; not pushed here / 契約試験は押していた。ここでは押さない
  git("-C", repo, "commit", "-q", "--allow-empty", "-m", "b");
  withPath(bin);
  const lg = join(d, "g.jsonl");
  process.env.MAYNAE_GUARD_LOG = lg;
  const stop = (prs: unknown[]): [boolean, unknown[][]] => {
    if (existsSync(lg)) unlinkSync(lg);
    process.env.FAKE_GH_PRS = JSON.stringify(prs);
    try {
      const out = call(stopPayload(repo, "T-pgd"));
      //   On Stop too the mouth prints the PreToolUse deny form (dispatch turns it into the stopping form); not read by the word 'block'.
      //   The TS gate writes with JSON.stringify, so the space after `:` is not required (2026-11-02, push-guard into TS)
      //   終了点でも口は PreToolUse の deny の形で印字する（止める形に直すのは dispatch）。'block' の字では読まない。
      //   TS の門は JSON.stringify で書くので、`:` の後の空白の有無は問わない（2026-11-02、push-guard を TS に）
      return [/"permissionDecision":\s*"deny"/u.test(out), rowsOf(lg).filter((x) => x.hook === "push-guard").map((x) => [x.decision, x.rule])];
    } finally { delete process.env.FAKE_GH_PRS; }
  };
  const draft = stop([{ number: 7, isDraft: true }]);
  const ready = stop([{ number: 7, isDraft: true }, { number: 8, isDraft: false }]);
  const none = stop([]);
  assert.deepEqual([draft, ready, none], [[false, [["pass", "held_draft_only"]]], [true, [["deny", "held"]]], [false, [["pass", "held_no_pr"]]]],
    `下書きだけ=${JSON.stringify(draft)} ／ 下書きでない PR も=${JSON.stringify(ready)} ／ PR 無し=${JSON.stringify(none)}`);
});

// ---- **Held commits miss the merge** (2026-08-24, the third time) / **溜めた commit が、マージに間に合わない**（2026-08-24。3回目） ----
//   `deny_push_ci_running` (hold while CI runs) and the user's merge mesh into harm. **Both mechanisms are right; the combination makes the
//   harm.** Held commits missed the merge and the PR had to be opened again.
//   **Instructions do not stop it** (all three times the choice to hold was ours; between the second and the third we wrote "this is
//   the third time's form")
//   `deny_push_ci_running`（CI が走っている間は溜めろ）と、利用者のマージが噛み合って害になる。**どちらの機構も正しい。組み合わせが害を作る。**
//   溜めた commit がマージに間に合わず、PR を立て直した。**指示では止まらない**（3回とも溜めると
//   決めたのはこちら。2回目と3回目のあいだに「3回目の形だ」と自分で書いている）
test("push-guard: **溜めた commit と、下書きでない開いた PR が重なったら止める**（下書きだけなら止めない。2026-10-14、持ち主の決め）", () => {
  //   The form where two right mechanisms make harm together / 2つの正しい機構の組み合わせが害を作る形
  assert.ok(srcHas(SRC, "push-guard", "held"));
});
test("push-guard: **終了点の網が、リポジトリの外からでも見える**（`own_repo`）", () => {
  //   This session's cwd is outside the repository. Looking only at `cwd` passes without looking (the form stepped on with another gate
  //   that day) / このセッションの cwd はリポジトリ外。`cwd` だけ見ると何も見ずに通す（別の門で踏んだ形）
  assert.ok(SRC.includes("export function ownRepo("));
});
test("push-guard: **通した段を、理由ごとに分けて残す**（0件の分母が読める）", () => {
  assert.ok(srcHas(SRC, "push-guard", "nothing_held") && srcHas(SRC, "push-guard", "pr_unknown") && srcHas(SRC, "push-guard", "held_no_pr"));
});
/** The end of a turn in its own state and decision log, with a gh that answers "[]" (from outside the repository the gate climbs to its own
 *  repository; the real gh is not asked); [stopped, old names of the rows] / 終了点を、自分の状態・判定の記録と「[]」を返す gh で起こす（リポジトリの外からだと
 *  門は自分の repo まで登る。本物の gh には聞かない）。[止めたか, 行の旧名] */
function pgStop(cwd: string): [boolean, unknown[]] {
  const d = mkdtempSync(join(wk, "pg1-"));
  const lg = join(d, "g.jsonl");
  const keep = [process.env.MAYNAE_STATE_DIR, process.env.MAYNAE_GUARD_LOG];
  process.env.MAYNAE_STATE_DIR = d;
  process.env.MAYNAE_GUARD_LOG = lg;
  withPath(fakeGh(join(d, "bin"), "echo '[]'"));
  try {
    const out = call(stopPayload(cwd, "T-pg1"));
    //   The contract test read 'block', which the TS gate never prints (it prints the deny form, as the draft check above says), so that
    //   check could not turn red. Read "deny" here / 契約試験は 'block' を読んでいたが、TS の門はその字を刷らない（上の下書きの検査の註のとおり deny の形で
    //   刷る）ので、赤になりえなかった。ここでは deny を読む
    return [/"permissionDecision":\s*"deny"/u.test(out), rowsOf(lg).map(dn)];
  } finally {
    [process.env.MAYNAE_STATE_DIR, process.env.MAYNAE_GUARD_LOG] = keep;
  }
}
//   **Called from outside the repository, a row still comes.** With 0 rows there is no denominator /
//   **リポジトリの外から呼んでも、行が出ること。** 0行だと分母が無い
test("push-guard: **リポジトリの外から呼んでも、終了点が判定の記録に残す**", () => {
  const outside = mkdtempSync(join(wk, "out2-"));
  const [, dec] = pgStop(outside);
  assert.ok(dec.length > 0, JSON.stringify(dec));
});
//   **On the trunk it does not stop** (no false positive) / **本流に居るときは止めない**（偽陽性を出さない）
test("push-guard: **まっさらなリポジトリでは止めない**（偽陽性）", () => {
  const trunk = mkdtempSync(join(wk, "trunk-"));
  git("init", "-q", trunk);
  const [blocked, dec] = pgStop(trunk);
  assert.ok(!blocked, JSON.stringify(dec));
});

// ---- **Pass the CI locally before pushing** (2026-08-24) / **手元で CI を通してから押す**（2026-08-24） ----
//   CI is slow, so pass the checks locally first. Two failed on 2026-08-24, **both of them findable
//   locally** (a stale test / a fixed path in a document). **Both were "forgot to run", not hard content.** → **A form that
//   cannot be forgotten**: stopped just before the push. The local CI tool that writes the stamp is separate and not shipped here (2026-11-11)
//   CI が遅いので、手元で先に通す。2026-08-24 に2本落とし、**どちらも手元で出せたもの**
//   だった（そのひとつは文書の固定パス）。**両方とも「走らせ忘れ」で、内容の難しさではない。** → **忘れられない形**にする。押す手前で止める。
//   印を書く手元の CI の道具は別で、ここには入れていない（2026-11-11）
test("push-guard: **印が無い／古い／落ちているなら、押させない**", () => {
  assert.ok(srcHas(SRC, "push-guard", "unchecked") && SRC.includes("export function contentKey("));
});
//   A made-up repository with maynae.json (the contract test aimed at the real repository; the gate only reads it, but its branch
//   leaked in)
//   maynae.json を持つ作り物の repo で当てる（契約試験は本物の repo に当てていた。門は読むだけだが、その枝が混ざる）
const CIR = join(wk, "cir");
git("init", "-q", "-b", "main", CIR);
writeFileSync(join(CIR, "maynae.json"), JSON.stringify({ ci: {} }));
writeFileSync(join(CIR, "a.txt"), "a");
git("-C", CIR, "add", "-A");
git("-C", CIR, "commit", "-q", "-m", "init");
git("-C", CIR, "checkout", "-q", "-b", "x");
let ppN = 0;
/** Put the stamp (or none) and aim a push at the gate: [stopped, rows] / 印を置いて（無しも）押す手前の門に当てる。[止めたか, 行] */
function pgPush(stamp: Record<string, unknown> | null, byKey?: Record<string, unknown>): [boolean, Row[]] {
  const d = join(wk, `pgp${ppN++}`);
  mkdirSync(d);
  if (stamp !== null) writeFileSync(join(d, "ci-local.json"), JSON.stringify(stamp));
  if (byKey) {
    mkdirSync(join(d, "ci-local"));
    writeFileSync(join(d, "ci-local", `${byKey.key}.json`), JSON.stringify(byKey));
  }
  const lg = join(d, "g.jsonl");
  const keep = [process.env.MAYNAE_STATE_DIR, process.env.MAYNAE_GUARD_LOG];
  process.env.MAYNAE_STATE_DIR = d;
  process.env.MAYNAE_GUARD_LOG = lg;
  try {
    return [call(bashPayload("git push origin x", CIR, "T-pgp")).includes("deny"), rowsOf(lg)];
  } finally {
    [process.env.MAYNAE_STATE_DIR, process.env.MAYNAE_GUARD_LOG] = keep;
  }
}
const unchecked = (rows: Row[]) => rows.filter((x) => dn(x) === "deny_push_unchecked");
test("push-guard: **印が無ければ押させない**", () => {
  const [stopped, rows] = pgPush(null);
  assert.ok(stopped && unchecked(rows).length === 1, JSON.stringify(rows.map(dn)));
});
test("push-guard: **中身が違う印では押させない**（コミット前の緑を使い回さない）", () => {
  const [stopped, rows] = pgPush({ key: "ちがう", ok: true });
  assert.ok(stopped && unchecked(rows).length === 1, JSON.stringify(rows.map(dn)));
});
//   The contract test used the key "ちがう" here too, so this check stopped on the key, not on "failed". The right key is used now, and
//   the same key with ok:true is the positive control (it must pass the stamp)
//   契約試験はここでも鍵を「ちがう」にしていたので、「落ちた」でなく鍵の違いで止まっていた。いまは正しい鍵を使い、同じ鍵で ok:true を陽性対照にする
//   （印の照合を通るはず）
test("push-guard: **落ちた印では押させない**", () => {
  const key = contentKey(CIR);
  assert.ok(key, "作り物の repo の鍵が引けない");
  const [stopped, rows] = pgPush({ key, ok: false, "落ちた": 2 });
  const [, okRows] = pgPush({ key, ok: true });
  assert.ok(stopped && unchecked(rows).length === 1 && String(unchecked(rows)[0].why).startsWith("落ちたまま")
    && unchecked(okRows).length === 0 && okRows.some((x) => dn(x) === "push_checked"),
    `落ちた印=${JSON.stringify(rows.map((x) => [dn(x), x.why]))} ／ 通った印=${JSON.stringify(okRows.map(dn))}`);
});

test("push-guard: **中身の鍵ごとの印（ci-local/<鍵>.json）を先に読み、共有の印が別の repo のものでも押せる**（落ちた鍵ごとの印では止める）", () => {
  const key = contentKey(CIR);
  assert.ok(key, "作り物の repo の鍵が引けない");
  const other = { key: "別の repo の中身", ok: true };
  const [stopped, rows] = pgPush(other, { key, ok: true });
  const [stoppedRed, redRows] = pgPush(other, { key, ok: false, "落ちた": 1 });
  assert.ok(!stopped && rows.some((x) => dn(x) === "push_checked") && stoppedRed && unchecked(redRows).length === 1,
    `緑=${JSON.stringify(rows.map(dn))} ／ 赤=${JSON.stringify(redRows.map(dn))}`);
});

// ---- **The local CI's stamp is looked at only where the settings file has "ci"** (2026-12-02) /
//      **手元 CI の印を見るのは、設定 file に "ci" が在る repo だけ**（2026-12-02） ----
//   Without "ci" (no settings file, or one without the key) the stamp is not asked for: a repo without a local CI runner is not stopped on
//   every push. With "ci" and no stamp, it stops. A merged branch still stops either way (that part does not read the settings)
//   "ci" が無ければ（設定 file が無い・鍵が無い）印を求めない: 手元 CI の走らせ役の無い repo で押しが全部止まらない。"ci" が在って印が無ければ止める。
//   マージ済みの枝は、どちらでも止める（そこは設定を読まない）
function cfgPush(cfg: string | null, name = "maynae.json", names?: string): Row[] {
  const d = join(wk, `cfg${ppN++}`);
  git("init", "-q", "-b", "main", d);
  if (cfg !== null) writeFileSync(join(d, name), cfg);
  writeFileSync(join(d, "a.txt"), "a");
  git("-C", d, "add", "-A");
  git("-C", d, "commit", "-q", "-m", "init");
  git("-C", d, "checkout", "-q", "-b", "x");
  const st = join(wk, `cfgst${ppN++}`);
  mkdirSync(st);
  const lg = join(st, "g.jsonl");
  const keep = [process.env.MAYNAE_STATE_DIR, process.env.MAYNAE_GUARD_LOG, process.env.MAYNAE_CONFIG_NAMES];
  process.env.MAYNAE_STATE_DIR = st;
  process.env.MAYNAE_GUARD_LOG = lg;
  if (names === undefined) delete process.env.MAYNAE_CONFIG_NAMES; else process.env.MAYNAE_CONFIG_NAMES = names;
  try { call(bashPayload("git push origin x", d, "T-cfg")); } finally {
    for (const [k, v] of [["MAYNAE_STATE_DIR", keep[0]], ["MAYNAE_GUARD_LOG", keep[1]], ["MAYNAE_CONFIG_NAMES", keep[2]]] as const) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }
  return rowsOf(lg);
}
const rulesOf = (rows: Row[]): string => rows.map((x) => `${String(x.decision)}/${String(x.rule)}`).join(",");
test("push-guard: **設定 file が無い・\"ci\" が無い repo では、印が無くても押しを止めない**", () => {
  for (const cfg of [null, "{}", JSON.stringify({ review: { required: true } })]) {
    const r = rulesOf(cfgPush(cfg));
    assert.ok(!r.includes("deny/unchecked") && r.includes("skip/no_ci_mirror"), `cfg=${cfg} ／ ${r}`);
  }
});
test("push-guard: **設定 file に \"ci\" が在る repo では、印が無ければ押しを止める**", () => {
  const r = rulesOf(cfgPush(JSON.stringify({ ci: {} })));
  assert.ok(r.includes("deny/unchecked"), r);
});
//   2026-12-04: MAYNAE_CONFIG_NAMES adds a settings name, as for branch-guard; a path-like name is dropped /
//   MAYNAE_CONFIG_NAMES で設定の名前を足せる（branch-guard と同じ）。道に見える名前は捨てる
test("push-guard: **MAYNAE_CONFIG_NAMES で足した名前の設定 file の \"ci\" も読む**（道に見える名前は読まない）", () => {
  const ci = JSON.stringify({ ci: {} });
  assert.ok(rulesOf(cfgPush(ci, "old.json", "old.json")).includes("deny/unchecked"), "足した名前で読む");
  assert.ok(rulesOf(cfgPush(ci, "old.json")).includes("skip/no_ci_mirror"), "足さなければ読まない");
  assert.ok(rulesOf(cfgPush(ci, "old.json", "./old.json")).includes("skip/no_ci_mirror"), "「/」を含む名前は捨てる");
});

// ---- **`gh run rerun` of a pull_request run after main moved** (2026-12-04) / main が進んだ後の pull_request の走り直し ----
//   A gh on PATH answers `run view` with FAKE_RUN, the repo's default branch with "main", and the commits after the run with
//   FAKE_MOVED (FAKE_GH_FAIL=1 makes every call fail) / PATH の先の gh が、run view に FAKE_RUN、既定の枝に main、走行より後の commit の数に FAKE_MOVED を返す
const { rerunTarget } = await import(pathToFileURL(GATE).href) as
  { rerunTarget: (c: string) => { id: string | null; repo: string | null } | null };
test("push-guard: rerunTarget は `gh run rerun` の番号と -R を読み、ほかの命令は null", () => {
  assert.deepEqual(rerunTarget("gh run rerun 42 --failed -R o/x"), { id: "42", repo: "o/x" });
  assert.deepEqual(rerunTarget("cd /tmp && gh run rerun --repo=o/y 7"), { id: "7", repo: "o/y" });
  assert.deepEqual(rerunTarget("gh run rerun --job 99"), { id: null, repo: null });
  assert.equal(rerunTarget("git push origin topic"), null);
  assert.equal(rerunTarget("gh run list --limit 3"), null);
});
test("push-guard: **pull_request の走行を、main が進んだ後に走り直そうとしたら止め、閉じて開き直す手順を示す**。main が動いていない・push の走行・gh が答えないときは通す", () => {
  const d = join(wk, "rerun");
  const bin = fakeGh(join(d, "bin"), [
    'if [ -n "$FAKE_GH_FAIL" ]; then exit 1; fi',
    'case "$*" in',
    '  "run view"*) printf "%s" "$FAKE_RUN";;',
    '  *"/commits?"*) printf "%s" "$FAKE_MOVED";;',
    '  "api repos/"*) printf "main";;',
    '  *) exit 1;;',
    'esac',
  ].join("\n"));
  mkdirSync(d, { recursive: true });
  withPath(bin);
  const lg = join(d, "g.jsonl");
  process.env.MAYNAE_GUARD_LOG = lg;
  const go = (cmd: string, run: Row, moved: string, fail = false): [boolean, string, unknown[][]] => {
    if (existsSync(lg)) unlinkSync(lg);
    process.env.FAKE_RUN = JSON.stringify(run);
    process.env.FAKE_MOVED = moved;
    if (fail) process.env.FAKE_GH_FAIL = "1"; else delete process.env.FAKE_GH_FAIL;
    try {
      const out = call({ hook_event_name: "PreToolUse", tool_name: "Bash", session_id: "T-rr", cwd: d, tool_input: { command: cmd } });
      return [/"permissionDecision":\s*"deny"/u.test(out), out, rowsOf(lg).filter((x) => x.hook === "push-guard").map((x) => [x.decision, x.rule])];
    } finally { delete process.env.FAKE_RUN; delete process.env.FAKE_MOVED; delete process.env.FAKE_GH_FAIL; }
  };
  const pr = { event: "pull_request", headBranch: "topic", createdAt: "2026-12-04T07:00:00Z" };
  const stale = go("gh run rerun 47277417175 --failed -R o/x", pr, "2");
  assert.ok(stale[0] && stale[1].includes("閉じて開き直す") && stale[1].includes("予約し直す"), stale[1].slice(0, 300));
  assert.deepEqual(stale[2], [["deny", "rerun_stale"]]);
  const fresh = go("gh run rerun 47277417175 -R o/x", pr, "0");
  assert.ok(!fresh[0]);
  assert.deepEqual(fresh[2].filter((r) => String(r[1]).startsWith("rerun")), [["pass", "rerun_ok"]]);
  const push = go("gh run rerun 5 -R o/x", { ...pr, event: "push" }, "3");
  assert.ok(!push[0]);
  assert.deepEqual(push[2].filter((r) => String(r[1]).startsWith("rerun")), [["pass", "rerun_not_pr"]]);
  const down = go("gh run rerun 5 -R o/x", pr, "3", true);
  assert.ok(!down[0]);
  assert.deepEqual(down[2].filter((r) => String(r[1]).startsWith("rerun")), [["pass", "rerun_unknown"]]);
  const noid = go("gh run rerun", pr, "3");
  assert.ok(!noid[0]);
  assert.deepEqual(noid[2].filter((r) => String(r[1]).startsWith("rerun")), [["pass", "rerun_unknown"]]);
});

// ---- **pushTargets: where a command pushes** (2026-12-04) / 命令がどこへ押すか ----
//   Exported for a product's own gate (e.g. one that checks deferred tests) / 製品の自分の門のために外へ出す
const { pushTargets } = await import(pathToFileURL(GATE).href) as
  { pushTargets: (cmd: unknown, cwd: unknown) => { targets: [string, string | null][] | null; deleting?: string[] } };
test("pushTargets: **押さない・消すだけ・cd・-C・同じ命令で作った枝** を読み分ける", () => {
  const r = join(wk, `pt${ppN++}`);
  git("init", "-q", "-b", "main", r);
  writeFileSync(join(r, "a.txt"), "a");
  git("-C", r, "add", "-A");
  git("-C", r, "commit", "-q", "-m", "init");
  git("-C", r, "checkout", "-q", "-b", "cur");
  assert.deepEqual(pushTargets("git status", r), { targets: null });
  assert.deepEqual(pushTargets("echo 'git push'", r), { targets: null });
  assert.deepEqual(pushTargets("git push origin --delete old", r), { targets: null, deleting: ["old"] });
  assert.deepEqual(pushTargets("git push -u origin cur", r).targets, [[r, "cur"]]);
  assert.deepEqual(pushTargets(`cd ${r} && git push`, wk).targets, [[r, "cur"]]);
  assert.deepEqual(pushTargets(`git -C ${r} push origin other`, wk).targets, [[r, "other"]]);
  assert.deepEqual(pushTargets("git switch -c made && git push -u origin HEAD", r).targets?.map(([, b]) => b), ["made"]);
});

// ---- **The spelling of a push inside data is no push** (2026-12-16) / データの中の push の綴りは push でない ----
//   A command that only wrote a test fragment with a heredoc (`cat > f <<'EOF'` … `EOF`) and ran it was stopped as a push, because the
//   body held the test input `git -C <d> push public b`. The gate now drops the heredoc bodies that only go to a file and the quoted
//   strings before it looks for the spelling, except a string handed to `bash -c` / `sh -c` / `eval` and a body handed to a shell.
//   Real pushes stay stopped /
//   heredoc（`cat > f <<'EOF'` … `EOF`）で試験の断片を書いて走らせるだけの命令が、本文の試験の入力 `git -C <d> push public b` のせいで
//   push として止まった。門は綴りを探す前に、file に書くだけの heredoc の本文と引用符の中の文字列を外す。ただし `bash -c`・`sh -c`・`eval` に
//   渡る文字列と、殻に渡る本文は外さない。本物の push は止まったまま
const hd = join(wk, `hd${ppN++}`);
git("init", "-q", "-b", "work", hd);
const P = "push";   // kept apart so that this file's own text is not read as a push / この file の文が push と読まれないように語を分ける
const isPush = (cmd: string): boolean => pushTargets(cmd, hd).targets !== null;
const DATA: [string, string][] = [
  ["heredoc の本文の文字列（2026-12-16 に止まった形）",
    `cat > ${hd}/t.test.ts <<'EOF'\nconst cmd = "git -C /x ${P} public b";\nEOF\nnode --test ${hd}/t.test.ts`],
  ["heredoc の本文の素の行", `cat > ${hd}/note.md <<'EOF'\ngit ${P} origin main\nEOF`],
  ["heredoc の本文の -C の行（引用なし）", `cat > ${hd}/note.md <<EOF\ngit -C /x ${P} public b\nEOF\necho done`],
  ["cat <<EOF > f の形", `cat <<'EOF' > ${hd}/note.md\ngit -C /x ${P} public b\nEOF`],
  ["tee f <<EOF の形", `tee ${hd}/note.md <<'EOF'\ngit -C /x ${P} public b\nEOF`],
  ["tee -a f <<EOF の形", `tee -a ${hd}/note.md <<'EOF'\ngit -C /x ${P} public b\nEOF`],
  ["cat >> f <<EOF の形", `cat >> ${hd}/note.md <<'EOF'\ngit -C /x ${P} public b\nEOF`],
  ["git commit -F - の本文", `git commit -q -F - <<'EOF'\nfix: git -C /x ${P} public b was read\nEOF`],
  ["二重引用の中の文字列", `echo "git -C /x ${P} public b"`],
  ["一重引用の中の文字列", `grep -n 'git ${P}' ${hd}/note.md`],
  ["引用の中の区切りの後", `printf '%s\\n' "ok; git -C /x ${P} public b"`],
  ["commit の文の中", `git commit -q -m "fix: the gate read git ${P} in a heredoc"`],
];
for (const [name, cmd] of DATA) {
  test(`push-guard: **データの中の綴りは push でない**: ${name}`, () => {
    assert.equal(isPush(cmd), false, cmd);
  });
}
const REAL: [string, string][] = [
  ["素の push", `git ${P} origin work`],
  ["&& の後", `echo ok && git ${P} origin work`],
  ["; の後", `echo ok; git ${P} origin work`],
  ["bash -c で包む", `bash -c 'git ${P} origin work'`],
  ["sh -c で包む（二重引用）", `sh -c "git ${P} origin work"`],
  ["前に命令が付いた bash -c", `timeout 9 bash -c 'git ${P} origin work'`],
  ["eval", `eval "git ${P} origin work"`],
  ["前に命令が付いた eval", `command eval "git ${P} origin work"`],
  ["閉じない引用の後", `echo don't && git ${P} origin work`],
  ["サブシェルの中", `(git ${P} origin work)`],
  ["git -C dir", `git -C ${hd} ${P} origin work`],
  ["heredoc を書いた後の push", `cat > ${hd}/n.md <<'EOF'\nhello\nEOF\ngit ${P} origin work`],
  ["殻に渡す heredoc の本文", `bash <<'EOF'\ngit ${P} origin work\nEOF`],
  ["cat の本文を道つきの殻へパイプ", `cat <<'EOF' | /bin/bash\ngit ${P} origin work\nEOF`],
  ["source /dev/stdin の本文", `source /dev/stdin <<'EOF'\ngit ${P} origin work\nEOF`],
  [". /dev/stdin の本文", `. /dev/stdin <<'EOF'\ngit ${P} origin work\nEOF`],
  ["python3 - の本文（os.system）", `python3 - <<'EOF'\nimport os\nos.system("git ${P} origin work")\nEOF`],
  ["cat の本文をプロセス置換の殻へ", `cat <<'EOF' > >(sh)\ngit ${P} origin work\nEOF`],
  ["tee の本文をプロセス置換の殻へ", `tee ${hd}/n.md <<'EOF' >(bash)\ngit ${P} origin work\nEOF`],
  ["行を継いだ次の行のプロセス置換", `cat <<'EOF' >\\\n>(sh)\ngit ${P} origin work\nEOF`],
  ["前の行から継いだ cat", `echo x | \\\ncat > ${hd}/n.md <<'EOF'\ngit ${P} origin work\nEOF`],
  ["file の名に $ を含む cat", `cat > $(echo ${hd}/n.md) <<'EOF'\ngit ${P} origin work\nEOF`],
  ["file に書かない cat の本文", `cat <<'EOF'\ngit ${P} origin work\nEOF`],
  ["file に書いて続けて走らせる cat", `cat > ${hd}/r.sh <<'EOF' && bash ${hd}/r.sh\ngit ${P} origin work\nEOF`],
  ["二重引用の中の $(…)", `echo "$(git ${P} origin work)"`],
  ["段で読めない命令の、二重引用の中の $(…)", `(cd ${hd} && true); echo "$(git ${P} origin work)"`],
];
for (const [name, cmd] of REAL) {
  test(`push-guard: **本物の push は止まったまま**: ${name}`, () => {
    assert.equal(isPush(cmd), true, cmd);
  });
}
//   A string in quotes does not make the push unreadable: the branch named by the refspec is judged /
//   引用の中の綴りで push が読めなくならない: refspec が名指す枝で判じる
test("push-guard: **引用の中の綴りがあっても、refspec の宛先の枝で判じる**", () => {
  const cmd = `git ${P} origin work:rel; echo "git ${P} x"`;
  assert.deepEqual(pushTargets(cmd, hd).targets, [[hd, "rel"]], cmd);
});

//   Every ledger row that read the stamp copies the installed version and why it is unknown (moved from vicara's local CI checks,
//   2026-12-12). A key counts with its quotes and colon ("配布_不明": does not hold "配布":) /
//   印を読んだ段の台帳の行は、必ず配布物の版と、その不明の理由を写す（vicara の手元 CI の検査から移した、2026-12-12）。鍵は引用符と : ごと
test("push-guard: **印を読んだ段は、必ず配布物の版と、その不明の理由を写す**（段の名前を書かずに縛る）", () => {
  const recs: [number, string][] = [];
  for (const m of SRC.matchAll(/\brecord\(d, /gu)) {
    let dep = 0, i = m.index! + "record".length;
    for (; i < SRC.length; i++) {
      dep += SRC[i] === "(" ? 1 : SRC[i] === ")" ? -1 : 0;
      if (dep === 0) break;
    }
    recs.push([SRC.slice(0, m.index!).split("\n").length, SRC.slice(m.index!, i + 1)]);
  }
  const reads = recs.filter(([, b]) => b.includes("pyGet(st, ") && !b.includes("st === null")).map(([n]) => n);
  assert.ok(reads.length > 0, "印を読む段が 0");
  assert.deepEqual(reads, recs.filter(([, b]) => b.includes('"配布":')).map(([n]) => n));
  assert.deepEqual(reads, recs.filter(([, b]) => b.includes('"配布_不明":')).map(([n]) => n));
});

// ---- **No direct push to the trunk** (2026-12-20) / 本線へ直に押さない ----
//   A public repo's main requires its checks, but the admin override is kept and an AI session's key holds the admin's rights: a push to
//   main lands past the checks. Every form that writes main or master for real is stopped (a refspec's target, the branch checked out,
//   a delete, `--all`), also inside `bash -c` and when the command cannot be read. `--dry-run` / `-n` write nothing and pass. No word
//   lets it through /
//   公開の repo の main は check を必須にしているが、管理者の上書きは残してあり、AI のセッションの鍵は管理者の権限を持つ。main への push は check を
//   飛ばして入る。main・master を本当に書く形（refspec の宛先・今いる枝・消す・`--all`）を、`bash -c` の中でも、読めない命令でも止める。
//   `--dry-run`・`-n` は何も書かないので通す。どの語でも通さない
const { pushTargets: ptT } = await import(pathToFileURL(GATE).href) as
  { pushTargets: (cmd: unknown, cwd: unknown) => { targets: [string, string | null][] | null; deleting?: string[]; trunk?: string[] } };
const trk = join(wk, `trk${ppN++}`);
git("init", "-q", "-b", "main", trk);
writeFileSync(join(trk, "a.txt"), "a");
git("-C", trk, "add", "-A");
git("-C", trk, "commit", "-q", "-m", "init");
git("-C", trk, "checkout", "-q", "-b", "feat");
const trunkOf = (cmd: string, cwd = trk): string[] | undefined => ptT(cmd, cwd).trunk;
test("push-guard: **本線へ直に押す形は止める**: refspec の宛先と今いる枝", () => {
  const CASES: [string, string[]][] = [
    [`git ${P} origin main`, ["main"]],
    [`git ${P} origin HEAD:main`, ["main"]],
    [`git ${P} origin feat:main`, ["main"]],
    [`git ${P} origin feat:refs/heads/master`, ["master"]],
    [`git ${P} -f origin +feat:main`, ["main"]],
    [`git ${P} -u origin feat HEAD:main`, ["main"]],
    //   `heads/main` names refs/heads/main; a glob or a destination that cannot be put in is read as the trunk (review A2) /
    //   `heads/main` は refs/heads/main。glob と展開できない宛先は本線と読む（査読 A2）
    [`git ${P} origin HEAD:heads/main`, ["main"]],
    [`git ${P} origin 'refs/heads/*:refs/heads/*'`, ["refs/heads/*:refs/heads/*"]],
    [`git ${P} origin HEAD:$X`, ["HEAD:$X"]],
    //   `--no-dry-run` after `--dry-run` / `-n` undoes it, the last wins (review A1) / 後の `--no-dry-run` で戻る。後勝ち（査読 A1）
    [`git ${P} --dry-run --no-dry-run origin HEAD:main`, ["main"]],
    [`git ${P} -n --no-dry-run origin HEAD:main`, ["main"]],
    //   `--tags` with a ref: the ref is read (review A3) / `--tags` に参照があれば参照を読む（査読 A3）
    [`git ${P} --tags origin HEAD:main`, ["main"]],
  ];
  for (const [cmd, want] of CASES) assert.deepEqual(trunkOf(cmd), want, cmd);
  //   On main itself a bare push writes main (the first push of a new repo too: the owner types that one) /
  //   main の上の素の push は main を書く（新しい repo の最初の push も。その 1 回はオーナーが打つ）
  const onMain = join(wk, `trm${ppN++}`);
  git("init", "-q", "-b", "main", onMain);
  writeFileSync(join(onMain, "a.txt"), "a");
  git("-C", onMain, "add", "-A");
  git("-C", onMain, "commit", "-q", "-m", "init");
  assert.deepEqual(trunkOf(`git ${P}`, onMain), ["main"]);
  assert.deepEqual(trunkOf(`git ${P} -u origin main`, onMain), ["main"]);
  assert.deepEqual(trunkOf(`git ${P} origin HEAD`, onMain), ["main"]);
  //   Tags only write no branch, on main too (review A3) / 札だけの押しは main の上でも枝を書かない（査読 A3）
  for (const cmd of [`git ${P} --tags`, `git ${P} origin --tags`, `git ${P} origin refs/tags/v1`, `git ${P} origin v1:refs/tags/v1`]) {
    assert.equal(trunkOf(cmd, onMain), undefined, cmd);
  }
  assert.deepEqual(trunkOf(`git ${P} origin refs/tags/v1 HEAD`, onMain), ["main"]);
});
test("push-guard: **本線へ直に押す形は止める**: 本線を消す形と全部の枝を押す形", () => {
  assert.deepEqual(trunkOf(`git ${P} origin :main`), ["main"]);
  assert.deepEqual(trunkOf(`git ${P} origin --delete master`), ["master"]);
  assert.deepEqual(trunkOf(`git ${P} -d origin main`), ["main"]);
  assert.deepEqual(trunkOf(`git ${P} --all origin`), ["--all"]);
  assert.deepEqual(trunkOf(`git ${P} --branches origin`), ["--all"]);
  assert.deepEqual(trunkOf(`git ${P} --mirror origin`), ["--all"]);
});
test("push-guard: **本線へ直に押す形は止める**: 包みの中・-C・読めない命令", () => {
  assert.deepEqual(trunkOf(`bash -c 'git ${P} origin HEAD:main'`), ["main"]);
  assert.deepEqual(trunkOf(`git -C ${trk} ${P} origin HEAD:main`, wk), ["main"]);
  assert.deepEqual(trunkOf(`cd ${trk} && git ${P} origin feat:main`, wk), ["main"]);
  //   An open quote: the steps cannot be read, so the spelling after the push word is read (the stopping side) /
  //   閉じない引用: 段が読めないので、push の語の後の綴りを読む（止める側）
  const open = `git ${P} origin HEAD:main; echo "x`;
  assert.ok(trunkOf(open)?.includes("main"), open);
  const openHeads = `git ${P} origin HEAD:heads/main; echo "x`;
  assert.ok(trunkOf(openHeads)?.includes("main"), openHeads);
});
test("push-guard: **本線でない枝・下書きの押し・札だけ・データの中の綴りは本線の押しにしない**", () => {
  for (const cmd of [
    `git ${P} origin feat`, `git ${P} -u origin HEAD`, `git ${P}`, `git ${P} origin main-fix`, `git ${P} origin main:feature`,
    `git ${P} --dry-run origin HEAD:main`, `git ${P} -n origin main`, `git ${P} -nf origin HEAD:main`, `git ${P} --tags origin`,
    `git ${P} origin --delete old`, `echo 'git ${P} origin main'`, `git status`,
    `git ${P} --no-dry-run --dry-run origin HEAD:main`, `git ${P} origin HEAD:heads/feat`, `git ${P} origin refs/tags/v1`,
    `cat > ${trk}/note.md <<'EOF'\ngit ${P} origin main\nEOF`,
  ]) assert.equal(trunkOf(cmd), undefined, cmd);
});
test("push-guard: **本線への押しは門が止め、文にわけと人の道を書く。どの語でも通さない**（本線でない枝は止めない）", () => {
  for (const cmd of [`git ${P} origin HEAD:main`, `git ${P} origin HEAD:main # allow MAIN`, `git ${P} origin HEAD:main # allow NOREVIEW`]) {
    const out = pg(cmd, "live-branch");
    assert.ok(out.includes('"deny"') && out.includes("本線（`main`）へ直に押そうとしています"), `${cmd} → ${out.slice(0, 200)}`);
    assert.ok(out.includes("人が自分の端末で押してください"), out.slice(0, 300));
  }
  const ok = pg(`git ${P} origin live-branch`, "live-branch");
  assert.ok(!ok.includes("本線（"), ok.slice(0, 200));
  const dry = pg(`git ${P} --dry-run origin HEAD:main`, "live-branch");
  assert.ok(!dry.includes("本線（"), dry.slice(0, 200));
});

// ---- 2026-12-21: **only the steps that run are read** (the owner's 12-20 choice; the replay's 85 and review B1, B2, B7, B8) /
//   実行される段だけを読む（オーナーの 12-20 の決め。流し直しの 85 回と査読 B1・B2・B7・B8） ----
const trMain = join(wk, `trn${ppN++}`);
git("init", "-q", "-b", "main", trMain);
writeFileSync(join(trMain, "a.txt"), "a");
git("-C", trMain, "add", "-A");
git("-C", trMain, "commit", "-q", "-m", "init");
const gone = join(wk, "no-such-dir");
test("push-guard: **段で読めない命令でも、git の旗を挟んだ push は push と読む**（`-c`・`--no-pager`・`--git-dir`。旗でない語を挟んだ物は読まない）", () => {
  //   Until 2026-12-25 only `-C` was known here, so each of these reached main / 2026-12-25 までは `-C` しか知らず、どれも本線へ届いた
  for (const fl of ["-c k=v", "--no-pager", "-c user.name='A B' --no-pager", "--git-dir .git", "--git-dir=.git --work-tree=.", "-p -c k=v"]) {
    assert.deepEqual(trunkOf(`(cd . && git ${fl} ${P} origin main)`), ["main"], fl);
  }
  //   Values as a shell reads them: a continued line, `$(…)`, backquotes, an escaped blank, quotes inside `"$(…)"`, and a flag that takes its value as a word /
  //   値は shell と同じに読む: 継いだ行・`$(…)`・逆引用符・逃がした空白・`"$(…)"` の中の引用・値を別の語で取る旗
  const vals = ["-c k=v \\\n", "\\\n -c k=v", "--git-dir=$(git rev-parse --git-dir)", "-C $(git rev-parse --show-toplevel)", "-c k=a\\ b", "--attr-source HEAD", "-c k=`echo a b`", '-c k="$(echo "a )b")"'];
  for (const fl of vals) assert.deepEqual(trunkOf(`(cd . && git ${fl} ${P} origin main)`), ["main"], fl);
  for (const x of [`(cd . && git --no-pager log ${P} main)`, `(cd . && git -c k=v log --grep ${P} main)`, `(cd . && git -c k="$(echo "a )b")" log ${P} main)`]) assert.equal(ptT(x, trk).targets, null, x);
  //   The dir of a `-C` among other flags is the one pushed from / ほかの旗と並ぶ `-C` の dir から押す
  assert.deepEqual(ptT(`(cd / && git -c k=v -C ${trk} ${P} origin feat)`, "/").targets?.map((t) => t[0]), [trk]);
  assert.deepEqual(ptT(`(cd / && git -C ${dirname(trk)} -C ${basename(trk)} ${P} origin feat)`, "/").targets?.map((t) => t[0]), [trk]);
  //   No branch named: the one checked out is pushed, whatever flags stand before / 枝を名指さなければ今いる枝。前にどの旗が在っても同じ
  for (const fl of ["-c user.name='A B'", "--work-tree .", "--git-dir .git", "-c k=v \\\n"]) assert.deepEqual(ptT(`(cd . && git ${fl} ${P})`, trMain).trunk, ["main"], fl);
  //   What the reading before 2026-12-25 stopped is still stopped / 2026-12-25 より前の読みで止まった形は、今も止まる
  for (const x of [`bash -c "git -C \\$(pwd) ${P} origin main"`, `timeout 9 bash -c "git -C \\"\\$(pwd)\\" ${P} origin main"`, `python3 - <<'E'\nos.system(f"git -C {repo()} ${P} origin main")\nE`]) {
    assert.deepEqual(trunkOf(x), ["main"], x);
  }
  const M = trMain;
  for (const [x, at] of [[`(cd . && git --no-pager -C $PWD ${P})`, M], [`(cd . && git -c a.b=c -C "$(pwd)" ${P})`, M], [`(cd . && git ${P} && if true; then git -C ${M} ${P}; fi)`, trk],
    [`(cd . && for r in a; do git -C ${M} ${P}; done; git ${P})`, trk], [`timeout 9 bash -c 'git -C '"$(pwd) ${P} origin main" && echo 'all done'`, M]]) {
    assert.deepEqual(ptT(x, at).trunk, ["main"], x);
  }
  assert.deepEqual(ptT(`git commit -m "$(cat <<'EOF'\nit's a\nEOF\n)" && echo 'a) git ${P} b' && git ${P} --all origin`, trk).trunk, ["--all"]);
  //   Each push by its own -C: one into another repo does not hide the one beside it / push ごとに自分の -C で見る。別の repo への -C は、並ぶ push を隠さない
  assert.deepEqual(ptT(`(cd . && git -C ${trk} ${P} origin feat; git --work-tree . ${P})`, trMain).trunk, ["main"]);
  for (const d of ['-C "$(git rev-parse --show-toplevel)"', "-c k=v -C $W", `-c k=v -C ${trk}`]) {
    assert.deepEqual(ptT(`(cd . && git ${d} ${P} origin HEAD:feat; git ${P})`, trMain).trunk, ["main"], d);
  }
  for (const d of ["-C $W", '-C "$W"']) assert.equal(ptT(`(cd . && git ${d} ${P} origin feat)`, trMain).trunk, undefined, d);
  //   An odd ' in a commit text does not pair with a later quote and hide the push / commit の文の奇数の ' が、後ろの引用と組になって push を隠さない
  assert.deepEqual(trunkOf(`(cd . && git commit --allow-empty -m "$(cat <<'EOF'\nit's fine\nEOF\n)"; echo 'a)' "b"; git ${P} origin main; echo "c")`), ["main"]);
  //   A long command that never closes stays quick (the hook has 10 seconds) / 閉じない長い命令でも、読みは延びない（受け口は 10 秒）
  const t0 = performance.now();
  for (const x of ["-c git ", "git -c $(", 'git -c "$(', "git -c `"]) ptT("(cd . && git " + x.repeat(4000) + ")", trk);
  assert.ok(performance.now() - t0 < 5000, String(performance.now() - t0));
});
test("push-guard: **`$(…)` と逆引用符は 1 語に戻し、中は別の命令として読む**（査読 B1）", () => {
  assert.deepEqual(trunkOf(`git ${P} --mirror \`git remote\``), ["--all"]);
  assert.ok(trunkOf(`git ${P} origin :main $(true)`)?.includes("main"));
  assert.ok(trunkOf(`git ${P} origin HEAD:$(echo main)`)?.length);
  assert.deepEqual(trunkOf(`echo $(git ${P} origin main)`), ["main"]);
  //   No trunk name is spelled here, so the spelling cannot stand in for reading inside $( ) / 本線の名が字に無いので、綴りでは代われない
  assert.deepEqual(trunkOf(`OUT=$(git ${P} --mirror origin 2>&1)`), ["--all"]);
  //   A command run inside (`bash -c "…"`) gets back what `$(…)` held, and reads it (2026-12-21: the replay crashed here) /
  //   中で走る命令（`bash -c "…"`）には `$(…)` の中身を戻して読む（2026-12-21: 流し直しがここで落ちた）
  assert.ok(trunkOf(`bash -c "git ${P} origin $(echo main)"`)?.length);
  assert.equal(trunkOf(`bash -c "$(echo ls)"; git ${P} origin feat`), undefined);
  //   A command whose name `$(…)` prints cannot be read: the stopping side (review C2) / 名を `$(…)` が出す命令は読めない（止める側、査読 C2）
  assert.ok(trunkOf(`bash -c "$(printf %s 'git ${P}') origin main"`)?.includes("main"));
  assert.deepEqual(trunkOf(`eval "$(echo git ${P})"`, trMain), ["main"]);
  assert.deepEqual(trunkOf(`git ${P} origin "$(git branch --show-current)"`, trMain), ["main"]);
  for (const [cmd, cwd] of [
    [`git ${P} --tags "$(git remote)"`, trMain], [`git ${P} --dry-run origin "$(git branch --show-current)"`, trMain],
    [`git ${P} origin "$(git branch --show-current)"`, trk], [`BR=$(git branch --show-current); git ${P} -u origin "$BR"`, trk],
  ] as [string, string][]) assert.equal(trunkOf(cmd, cwd), undefined, cmd);
});
test("push-guard: **長い旗の前置きを git と同じに読む**（査読 B2）", () => {
  for (const cmd of [`git ${P} --dry-run --no-dry origin HEAD:main`, `git ${P} -n --no-dry-ru origin HEAD:main`,
    `git ${P} --dry-run --no-d origin HEAD:main`]) assert.deepEqual(trunkOf(cmd), ["main"], cmd);
  for (const cmd of [`git ${P} --mir origin`, `git ${P} --al origin`, `git ${P} --branc origin`]) assert.deepEqual(trunkOf(cmd), ["--all"], cmd);
});
test("push-guard: **`cd <無い dir> &&` の後ろの段は走らないので読まない**。`;`・改行・`||` の後は今いる枝で読む", () => {
  for (const cmd of [`cd ${gone} && git ${P}`, `cd ${gone} && git add -A && git commit -qm x && git ${P} -q 2>&1 | tail -1`,
    `cd ${gone} && for a in 1 2; do echo $a; done | cat && git ${P}`, `set -e; cd ${gone}; git ${P}`, `cd ${gone} && git ${P} origin main`,
    `git -C ${gone} ${P}`]) {
    assert.equal(trunkOf(cmd, trMain), undefined, cmd);
  }
  for (const cmd of [`cd ${gone}; git ${P}`, `cd ${gone}\ngit ${P}`, `cd ${gone} && echo x; git ${P}`, `cd ${gone} || git ${P}`,
    `cd ${gone} && for a in 1; do echo; done; git ${P}`]) {
    assert.deepEqual(trunkOf(cmd, trMain), ["main"], cmd);
  }
});
test("push-guard: **前の段が作りうる dir への cd は、dir が分からないとして今いる枝を本線と読まない**。名指した本線は数える（査読 B8）", () => {
  const wt = join(wk, `wt${ppN++}`);
  assert.equal(trunkOf(`git worktree add ${wt} -b nb && cd ${wt} && git ${P} -u origin HEAD`, trMain), undefined);
  assert.equal(trunkOf(`mkdir -p ${gone} && cd ${gone} && git ${P}`, trMain), undefined);
  assert.equal(trunkOf(`D=$(mktemp -d) && cd $D && git ${P}`, trMain), undefined);
  assert.deepEqual(trunkOf(`git worktree add ${wt} -b nb && cd ${wt} && git ${P} origin HEAD:main`, trMain), ["main"]);
  assert.deepEqual(trunkOf(`mkdir -p ${gone} && cd ${gone} && git ${P} -q origin main`, trMain), ["main"]);
  //   Narrowed by review C3: the dir the command runs in, a new dir in the same repo, and a value not known read the repo's branch /
  //   査読 C3 で狭めた: 走る dir・同じ repo の中の新しい dir・分からない値は、repo の枝を読む
  for (const cmd of [`cd "$(git rev-parse --show-toplevel)" && git ${P}`, `git -C "$(pwd)" ${P}`, `R=$(pwd); cd $R && git ${P}`,
    `cd $REPO && git ${P}`, `cd - && git ${P}`, `mkdir -p sub${ppN++} && cd sub${ppN - 1} && git ${P}`, `git -C "$X" ${P}`]) {
    assert.deepEqual(trunkOf(cmd, trMain), ["main"], cmd);
  }
});
test("push-guard: **読めない命令で今いる枝を数えるのは、push が段の頭に立つときだけ**（査読 B7）", () => {
  //   A body read by python3 whose push word is only text / python3 が読む本文で、push の語がただの字
  assert.equal(trunkOf(`python3 - <<'EOF'\n# the git ${P} step is next\nEOF`, trMain), undefined);
  for (const cmd of [`python3 - <<'EOF'\nimport os; os.system("git ${P}")\nEOF`, `bash <<'EOF'\ngit ${P}\nEOF`,
    `cat <<'EOF' | bash\ngit ${P} -q\nEOF`]) assert.deepEqual(trunkOf(cmd, trMain), ["main"], cmd);
});
test("push-guard: **file に書くだけの heredoc の本文と、二重引用の中の `\\$(` はデータ**", () => {
  for (const cmd of [`mkdir -p ${gone} && cat > ${gone}/n.md <<'EOF'\ngit ${P} origin main\nEOF`,
    `R=${gone}; cat >> $R/n.md <<'EOF'\ngit ${P} origin main\nEOF`, `t "x \\$(y) && git ${P} origin main"`]) {
    assert.equal(trunkOf(cmd, trMain), undefined, cmd);
  }
});
