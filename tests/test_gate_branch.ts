// branch-guard's checks, moved from the contract test (P4: the contract test into TypeScript, 2026-11-09). Two old sections: "stop pushing
// onto a merged branch" and "do not commit on the trunk". The section's last three (the wiring on PreToolUse, the one splitRepo, the
// declaration's name) followed in P4 段3-5 (2026-11-12), at the end of this file.
// The gate is called in the same process (its main, with stdout and stderr caught), not started as a child per payload. One check still
// starts it from outside, for the stdin / stdout mouth, and reads the reason so that a crash closing is not taken for the gate's decision.
// Names that already start with "branch-guard: " (or "**branch-guard: ") are kept; the others get "branch-guard: " in front. The contract
// test runs this file and counts it as "TS の試験 test_gate_branch.ts: branch-guard: …".
// branch-guard の検査。契約試験から移した（P4: 契約試験を TypeScript に、2026-11-09）。旧い節は 2 つ:「マージ済みの枝に積んで押すのを止める」
// と「本流の上で commit させない」。節に残っていた 3 本（PreToolUse の配線・splitRepo は 1 つ・宣言の名前）も P4 段3-5（2026-11-12）で
// この file の末尾へ移した。
// 門は入力ごとに子の process で起こさず、同じ process の中で呼ぶ（main を呼び、標準出力・標準エラーを拾う）。標準入力・標準出力の口のために
// 1 件だけ外から起こし、落ちたときの閉じ方を門の判定と取り違えないよう、止めた理由の文面まで見る。
// 名前がもとから「branch-guard: 」（「**branch-guard: 」）で始まるものは元のまま、ほかは頭に「branch-guard: 」を足した。契約試験はこの
// file を走らせ、「TS の試験 test_gate_branch.ts: branch-guard: …」として数える。
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

//   Start from a clean environment: no knob of the session that runs the tests leaks in / 試験を走らせる側の摘みを持ち込まない
for (const k of Object.keys(process.env)) if (/^(MAYNAE_|CLAUDE_)/.test(k) || k === "NODE_TEST_CONTEXT") delete process.env[k];
const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
const GATE = join(PLUGIN, "hooks", "branch-guard.mts");
const ROOT_REPO = dirname(dirname(PLUGIN));

//   A folder of our own for the state, the decision log and HOME. The gate reads them on each call, so set them first
//   状態・判定の記録・HOME の、自分だけの置き場。門は呼ぶたびに読むので、先に置く
const BGS = mkdtempSync(join(tmpdir(), "bg-wk-"));
process.env.CLAUDE_PLUGIN_ROOT = PLUGIN;
process.env.XDG_STATE_HOME = BGS;
process.env.MAYNAE_STATE_DIR = join(BGS, "state");
process.env.MAYNAE_GUARD_LOG = join(BGS, "g.jsonl");
process.env.MAYNAE_GATE_DIR = join(BGS, "gate");
process.env.MAYNAE_LANG = "ja";
process.env.HOME = join(BGS, "home");
process.env.GIT_CONFIG_NOSYSTEM = "1";
mkdirSync(process.env.HOME, { recursive: true });
after(() => { rmSync(BGS, { recursive: true, force: true }); });

type Main = (d: Record<string, unknown>) => void;
const mod = await import(pathToFileURL(GATE).href) as { main: Main; explicitTarget?: (c: string) => [string | null, string | null] };
const { main } = mod;
const SRC = readFileSync(GATE, "utf-8");

const payload = (command: string, cwd: string) =>
  ({ hook_event_name: "PreToolUse", tool_name: "Bash", session_id: "T-bg", cwd, tool_input: { command } });
/** Call the gate in this process with a Bash command; what it printed. A throw fails the test (a throw is not a decision), and so does
 *  anything written to stderr / Bash の命令で門をこの process で呼ぶ。刷った文。投げたら試験が落ちる（投げたのは判定ではない）。stderr に何か書いても落ちる */
function bg(command: string, cwd: string): string {
  let out = "", err = "";
  const write = process.stdout.write, ewrite = process.stderr.write;
  process.stdout.write = ((s: string | Uint8Array) => { out += String(s); return true; }) as typeof process.stdout.write;
  process.stderr.write = ((s: string | Uint8Array) => { err += String(s); return true; }) as typeof process.stderr.write;
  try { main(payload(command, cwd)); } finally { process.stdout.write = write; process.stderr.write = ewrite; }
  assert.equal(err, "", "stderr must stay empty / stderr は空のはず");
  return out;
}
const denied = (command: string, cwd: string) => bg(command, cwd).includes("deny");
const git = (...a: string[]) => spawnSync("git", a, { encoding: "utf-8" });

// ---- **Stop pushing onto a merged branch** (2026-08-21) / **マージ済みの枝に積んで押すのを止める**（2026-08-21） ----
//   Stepped on **3 times** in the same form: a section did not arrive and was picked up again / **50 checks did not reach
//   main** / a false-positive fix was left behind and picked up again. **Each time nothing happened at the push.** Only
//   the reading "it went into main" breaks, and **downstream cannot tell it from normal** ("passes even when broken"). The first time we took
//   "always `--base main`", but **the rule was not kept**
//   同じ形で **3回**踏んだ。ある節が届かず拾い直した／**50件の検査が main に入らなかった**／
//   偽陽性の直しが取り残され拾い直した。**3回とも、押した時点では何も起きない。** `git push` は成功し GitHub も
//   受け取る。壊れるのは「main に入ったつもり」という読みだけで、**下流から見て正常と区別が付かない**（「落ちても通る」）。
//   1回目で「常に `--base main`」を採ったが、**規律は守られなかった。**
test("branch-guard: **hooks/branch-guard.mts がある**", () => {
  assert.ok(existsSync(GATE));
});

//   **Measured on a made-up repository.** Leaning on the real branch, it turns green whenever the state changes
//   **作り物のリポジトリで測る。** 本物の枝に依存すると、状態が変われば緑になる
const BGR = join(BGS, "repo");
mkdirSync(BGR);
const g = (...a: string[]) => git("-C", BGR, ...a);
git("init", "-q", "-b", "main", BGR);
g("config", "user.email", "x@y");
g("config", "user.name", "x");
writeFileSync(join(BGR, "a.txt"), "1");
g("add", "-A");
g("commit", "-qm", "init");
//   The remote is made inside itself (origin/main and origin/<branch>) / 遠隔を、自分自身の中に作る（origin/main と origin/<枝> を持たせる）
g("update-ref", "refs/remotes/origin/main", "HEAD");
g("checkout", "-qb", "merged");
g("update-ref", "refs/remotes/origin/merged", "HEAD");

//   **From outside, through the mouth** (stdin in, stdout out, started by node as Claude Code starts them). The reason is read: a crash
//   also denies on PreToolUse
//   **外から、口を通して**（標準入力から入れ、標準出力から出す。Claude Code と同じく node で起こす）。落ちても PreToolUse では拒否するので、理由を読む
test("branch-guard: **マージ済みの枝に押そうとしたら止める**（3回踏んだ）", () => {
  const r = spawnSync("node", [GATE], { input: JSON.stringify(payload("git push", BGR)), encoding: "utf-8", env: { ...process.env } });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, "", "stderr must stay empty / stderr は空のはず");
  const o = JSON.parse(r.stdout || "{}");
  assert.ok(o.hookSpecificOutput?.permissionDecision === "deny"
    && String(o.hookSpecificOutput?.permissionDecisionReason ?? "").includes("すでに main に取り込まれた枝です"),
    `押しても main には入らない。**「入ったつもり」だけが残る** stdout=${r.stdout.slice(0, 160)}`);
});
test("branch-guard: **まだマージされていない枝は通す**（偽陽性を出さない）", () => {
  writeFileSync(join(BGR, "b.txt"), "2");
  g("add", "-A");
  g("commit", "-qm", "ahead");
  g("update-ref", "refs/remotes/origin/merged", "HEAD");
  assert.ok(!denied("git push", BGR));
});
//   **A branch not pushed cannot be judged, so it passes** / **押していない枝は判定できないので通す**
test("branch-guard: **遠隔に無い枝は通す**（判定できないときは通す側に倒す）", () => {
  g("checkout", "-qb", "brand-new");
  assert.ok(!denied("git push -u origin brand-new", BGR));
});
test("branch-guard: **push を含まない命令は見ない**", () => {
  g("checkout", "-q", "merged");
  g("reset", "-q", "--hard", "HEAD~1");
  g("update-ref", "refs/remotes/origin/merged", "refs/remotes/origin/main");
  assert.ok(!denied("git status", BGR));
});
//   The prefix is a command other than `cd` (since 2026-10-18 `cd X` makes X the repo pushed from; with `cd /tmp` it is not a repo and passes)
//   前置きは `cd` でない命令にする（2026-10-18 から `cd X` は押す repo を X に変える。`cd /tmp` だと repo でないので通る）
test("branch-guard: **`&&` で繋いだ中の push も見る**", () => {
  assert.ok(denied("git status && git push origin merged", BGR));
});
test("**branch-guard: `cd` した先が repo でなければ、押す枝を判じられないので通す**（セッションの repo の枝で判じない）", () => {
  assert.ok(!denied(`cd ${tmpdir()} && git push origin merged`, BGR));
});

//   **Look at the repo the command goes to** (2026-10-18): with the session's cwd on main, a commit after `cd <another repo> &&` or
//   `git -C <another repo>` is not stopped; the other way round, with the session's cwd in another repo, a commit after `cd <the main repo> &&`
//   is stopped
//   **命令が向かう repo を見る**（2026-10-18）: セッションの cwd が main でも、`cd 別の repo &&`・`git -C 別の repo` の commit は止めない。
//   逆に、セッションの cwd が別の repo でも、`cd main の repo &&` の commit は止める
const XR_MAIN = join(BGS, "xr-main");
const XR_OTHER = join(BGS, "xr-other");
for (const xr of [XR_MAIN, XR_OTHER]) {
  git("init", "-q", "-b", "main", xr);
  if (xr === XR_MAIN) writeFileSync(join(xr, "maynae.json"), "{}");
  git("-C", xr, "-c", "user.email=x@y", "-c", "user.name=x", "commit", "-q", "--allow-empty", "-m", "init");
}
const TMP = tmpdir();
test("**branch-guard: 別の repo へ `cd`・`git -C` した commit は、セッションの repo が main でも止めない**", () => {
  assert.ok(!denied(`cd ${XR_OTHER} && git commit -m x`, XR_MAIN));
  assert.ok(!denied(`git -C ${XR_OTHER} commit -m x`, XR_MAIN));
  assert.ok(denied("git commit -m x", XR_MAIN));
});
test("**branch-guard: セッションの cwd が別の repo でも、main の repo へ `cd`・`git -C` した commit は止める**", () => {
  assert.ok(denied(`cd ${XR_MAIN} && git commit -m x`, XR_OTHER));
  assert.ok(denied(`git -C ${XR_MAIN} commit -m x`, XR_OTHER));
});
//   **Follow the shell** (2026-10-18, maynaereview's review F1-F3): five forms the trunk stopped, which the first fix let through
//   **殻の動きをたどる**（2026-10-18、maynaereview の査読 F1〜F3）。本線で止めていた 5 通りを、最初の直しは通していた
test("**branch-guard: 括弧の中の `cd` は、括弧を閉じた後の commit・push に効かない**（括弧の中の commit には効く）", () => {
  assert.ok(denied(`(cd ${XR_OTHER} && ls); git commit -m x`, XR_MAIN));
  assert.ok(denied(`(cd ${TMP} && ls); git push origin merged`, BGR));
  assert.ok(!denied(`(cd ${XR_OTHER} && git commit -m x)`, XR_MAIN));
});
test("**branch-guard: `cd -` は 1 つ前の道へ戻ると読む**", () => {
  assert.ok(denied(`cd ${XR_OTHER} && cd - && git commit -m x`, XR_MAIN));
  assert.ok(denied(`cd ${TMP} && cd - && git push origin merged`, BGR));
  //   Also a form whose way back is not the session's cwd (falling back to cwd as unreadable would pass here too)
  //   戻る先がセッションの cwd でない形も見る（読めないとして cwd に倒れても、ここは通ってしまう）
  assert.ok(denied(`cd ${XR_MAIN} && cd ${TMP} && cd - && git commit -m x`, XR_OTHER));
});
test("**branch-guard: commit・push が 2 つ以上あれば全部を判じ、どれかが本流（押すならマージ済みの枝）なら止める**", () => {
  assert.ok(denied(`cd ${XR_OTHER} && git commit -m a && cd ${XR_MAIN} && git commit -m b`, XR_MAIN));
  assert.ok(denied(`cd ${TMP} && git push origin merged; cd ${BGR} && git push origin merged`, BGR));
});
//   Safeguards (2026-10-18, maynaereview's second review G1, G2) and the commit in a heredoc's body
//   保険（2026-10-18、maynaereview の 2 巡目の査読 G1・G2）と、heredoc の本文の commit
test("**branch-guard: 読めない道に出会った後でも、絶対の道の `cd`・`git -C` は読む**", () => {
  assert.ok(denied(`cd "$D"; cd ${XR_MAIN} && git commit -m x`, XR_OTHER));
  assert.ok(denied(`cd "$D" && git -C ${XR_MAIN} commit -m x`, XR_OTHER));
  assert.ok(denied(`popd; cd ${XR_MAIN} && git commit -m x`, XR_OTHER));
});
test("**branch-guard: `\\` の次の字を引用の始まりと読まない**", () => {
  assert.ok(denied("echo it\\'s; cd " + XR_MAIN + " && git commit -m x", XR_OTHER));
});
test("**branch-guard: heredoc の本文に書いた commit は命令と読まない**（本文の後の commit は読む）", () => {
  assert.ok(!denied("cat <<'EOF' > /dev/null\nx && git commit -m y\nEOF", XR_MAIN));
  assert.ok(denied("cat <<'EOF' > /dev/null\nx\nEOF\ngit commit -m y", XR_MAIN));
});
//   The commit and push in a heredoc whose body runs are read (2026-10-18, review H1), and `\` inside `$'…'` (H2)
//   本文が走る heredoc の commit・push は読む（2026-10-18、査読 H1）と、`$'…'` の中の `\`（H2）
test("**branch-guard: 本文が走りうる heredoc（bash・python3 など）の commit・push は読む**（書き出すだけの cat の本文は読まない）", () => {
  assert.ok(denied("bash <<'EOF'\ngit commit -m x\nEOF", XR_MAIN));
  assert.ok(denied("python3 - <<'PY'\nimport subprocess; subprocess.run('true; git commit -m x', shell=True)\nPY", XR_MAIN));
  assert.ok(denied("bash <<'EOF'\ngit push origin merged\nEOF", BGR));
});
test("**branch-guard: `$'…'` の中の `\\'` で引用を閉じたと読まない**", () => {
  assert.ok(denied("echo $'it\\'s'; cd " + XR_MAIN + " && git commit -m x", XR_OTHER));
});
//   `\$'…'` is an ordinary quote (review K1), and the cd inside a heredoc whose body runs (K2)
//   `\$'…'` はふつうの引用（査読 K1）と、本文が走る heredoc の中の cd（K2）
test("**branch-guard: `\\$` の後の `'` は `$'…'` の頭と読まない**", () => {
  assert.ok(denied("echo \\$'a\\'; cd " + XR_MAIN + " && git commit -m x", XR_OTHER));
});
test("**branch-guard: 本文が走りうる heredoc の中の `cd` も、その中の commit の行き先として読む**", () => {
  assert.ok(denied("bash <<'EOF'\ncd " + XR_MAIN + " && git commit -m x\nEOF", XR_OTHER));
  assert.ok(!denied("bash <<'EOF'\ncd " + XR_OTHER + " && git commit -m x\nEOF", XR_MAIN));
});
//   A `'` in a body that is not shell is not read as the start of a quote (2026-10-18, review L1)
//   殻でない本文の `'` は引用の始まりと読まない（2026-10-18、査読 L1）
test("**branch-guard: 殻でない heredoc の本文（python・node・commit の文）の `'` を、後ろの cd を飛ばす引用と読まない**", () => {
  assert.ok(denied("python3 - <<'PY'\n# it's\nPY\ncd " + XR_MAIN + " && git commit -m x", XR_OTHER));
  assert.ok(denied("node <<'JS'\n// don't\nJS\ncd " + XR_MAIN + " && git commit -m x", XR_OTHER));
  assert.ok(denied("git -C " + XR_OTHER + " commit -F - <<'EOF'\ndon't\nEOF\ncd " + XR_MAIN + " && git commit -m x", XR_OTHER));
});
test("**branch-guard: `env bash <<EOF` の本文も殻の本文として読む**（査読 M1）", () => {
  assert.ok(denied("env bash <<'EOF'\ncd " + XR_MAIN + " && git commit -m x\nEOF", XR_OTHER));
  assert.ok(denied("env -i X=1 /bin/sh <<'EOF'\ncd " + XR_MAIN + " && git commit -m x\nEOF", XR_OTHER));
  assert.ok(denied("env -u X bash <<'EOF'\ncd " + XR_MAIN + " && git commit -m x\nEOF", XR_OTHER));
});

//   **A push after a newline is seen too** (2026-08-21, found by counting the decision log's rows): `^` was the start of the string, not of a line (no
//   re.MULTILINE), and a `git push` on **the line after** a heredoc's `EOF` slipped through. **All three commits of one PR were pushed so**
//   **改行の後の push も見る**（2026-08-21、判定の記録の行を数えて見つけた）。`^` は文字列の先頭であって行頭ではない（`re.MULTILINE` が無い）。
//   ヒアドキュメントの `EOF` の**次の行**に `git push` を書くと素通りしていた。**ある PR の3コミットは、すべてこの経路で押された**
test("branch-guard: **改行の後の push も見る**（ヒアドキュメントの直後）", () => {
  assert.ok(denied("git commit -F - <<'EOF'\nmsg\nEOF\ngit push origin merged", BGR));
});
test("branch-guard: 改行の後の push も見る（単純な形）", () => {
  assert.ok(denied("true\ngit push origin merged", BGR));
});
test("branch-guard: **語の途中の push は見ない**（偽陽性を出さない）", () => {
  assert.ok(!denied("mygit push origin merged", BGR));
});

//   **The remote and the branch are not read from shell symbols** (2026-08-21, found by counting the decision log's rows): the two words after push were taken
//   unconditionally, and `git push 2>&1 | tail` read remote=`2>&1` / branch=`|` and **slipped through**. The gate is TS (2026-11-01):
//   explicitTarget is called directly and its [remote, branch] compared
//   **遠隔と枝を、殻の記号から読み取らない**（2026-08-21、判定の記録の行を数えて見つけた）。もとは push の後の2語を無条件に取り、`git push 2>&1 | tail` が
//   remote=`2>&1` / branch=`|` と読まれて**素通り**していた。門は TS（2026-11-01）: 書き出した explicitTarget を直に呼び、[遠隔, 枝] を比べる
const et = mod.explicitTarget;
test("branch-guard: `explicit_target` が在る（語の読み取りが関数になっている）", () => {
  assert.equal(typeof et, "function");
});
const etIs = (cmd: string, want: [string | null, string | null]) => {
  assert.equal(typeof et, "function");
  const got = et!(cmd);
  assert.deepEqual([...got], want, JSON.stringify(got));
};
test("branch-guard: 遠隔と枝を名指していれば読む（**パイプに惑わされない**）", () => {
  etIs("git push origin measure2 2>&1 | tail -2", ["origin", "measure2"]);
});
test("branch-guard: **`2>&1` を遠隔、`|` を枝と読まない**（素通りの原因だった）", () => {
  etIs("git push 2>&1 | tail -2", [null, null]);
});
test("branch-guard: **選択肢の後ろの `2>&1` も語と読まない**", () => {
  etIs("git push -q 2>&1 | tail -2", [null, null]);
});
test("branch-guard: `-C` つきでも読む", () => {
  etIs("git -C /x push origin feat", ["origin", "feat"]);
});
test("branch-guard: **`git` の後の push だけを見る**（偽陽性を出さない）", () => {
  etIs("echo push origin main", [null, null]);
});

// ---- **Do not commit on the trunk** (2026-08-24) / **本流の上で commit させない**（2026-08-24） ----
//   On one day we worked on main **twice** and **noticed just before opening the PR**. **Unnoticed, it would have gone straight
//   into main.** `git commit` **never asks which branch it is on**. → **Stop designing for remembering.** Only repositories with this kit
//   are bound
//   ある1日で、**2回** main の上で作業し、**PR を出す直前に気づいて枝を切り直した**。
//   **気づかなければ main に直接入っていた。** `git commit` は**どの枝に居るかを一度も聞かない**。
//   → **思い出す設計をやめる。** この門を持つリポジトリだけを縛る
/** Whether the gate's source holds the point (hook, rule) as the pair `"<decision>", "<rule>"` / 門の原文に地点が `"<決定>", "<規則>"` の対で在るか */
const DECISION_OF: Record<string, string> = { commit_on_trunk: "deny", commit_ok: "pass", commit_elsewhere: "skip" };
function srcHas(src: string, _hook: string, rule: string): boolean {
  const e = DECISION_OF[rule];
  return Boolean(e) && src.includes(`"${e}", "${rule}"`);
}
test("branch-guard: **本流の上で commit しようとしたら止める**（`allow MAIN` で抜ける）", () => {
  assert.ok(srcHas(SRC, "branch-guard", "commit_on_trunk") && SRC.includes("ALLOW_MAIN"));
});
test("branch-guard: **通した段も、理由ごとに判定の記録に残す**（0件の分母が読める）", () => {
  assert.ok(srcHas(SRC, "branch-guard", "commit_ok") && srcHas(SRC, "branch-guard", "commit_elsewhere"));
});

let bgN = 0;
/** One commit command with a fresh state and decision log; whether it was denied / 状態と判定の記録を新しくして commit の命令を 1 つ当てる。止めたか */
function bgCommit(cmd: string, cwd: string): boolean {
  const d = join(BGS, `commit${bgN++}`);
  mkdirSync(d);
  process.env.MAYNAE_STATE_DIR = d;
  process.env.MAYNAE_GUARD_LOG = join(d, "g.jsonl");
  return denied(cmd, cwd);
}
//   **Say nothing in someone else's repository** (their ways differ) / **他所のリポジトリには口を出さない**（流儀が違う）
test("branch-guard: **この器を持たないリポジトリでは止めない**（他所の流儀に口を出さない）", () => {
  const other = mkdtempSync(join(BGS, "bgo-"));
  git("init", "-q", other);
  assert.ok(!bgCommit("git commit -m x", other));
});

//   **Make a trunk and aim at it.** Clone and stand on main / **本流を作って当てる。** 複製して main に立つ
const CLONE = join(BGS, "bgt", "r");
mkdirSync(dirname(CLONE));
git("clone", "-q", "--depth", "1", ROOT_REPO, CLONE);
git("-C", CLONE, "checkout", "-q", "-B", "main");
//   The gate binds only repos with a declaration; this repo carries none at its root, so the clone gets one / 門は宣言の在る repo だけを縛る。この repo の根には無いので、写しに置く
writeFileSync(join(CLONE, "maynae.json"), "{}");
test("branch-guard: **main の上の commit は止める**", () => {
  assert.ok(bgCommit("git commit -m x", CLONE));
});
test("branch-guard: **`allow MAIN` と書けば通る**（判定の記録に残る）", () => {
  assert.ok(!bgCommit("git commit -m x  # allow MAIN", CLONE));
});
//   **Do not aim at the real repository** (2026-08-30). It used to aim at ROOT_REPO and **depended on the branch of the moment**: green at
//   hand (always a work branch), **red only when CI pushed to main**. Measured: **8 pushes to main in a row failed**, the nightly cron twice.
//   → **make the branch inside the clone and aim there**, not depending on the branches around
//   **実物のリポジトリを当てない。**（2026-08-30）もとは `ROOT_REPO` に当てていた。**そのときの枝に依存する。** 手元は常に作業枝なので緑、
//   **CI が main に push したときだけ赤**になる。実測: main への push **8回連続で失敗**、夜の cron も2回失敗。
//   → **複製の中で枝を作って当てる。** 周りの枝に依存しない
test("branch-guard: **枝の上の commit は止めない**（偽陽性を出さない。**複製の中で当てる**）", () => {
  git("-C", CLONE, "checkout", "-q", "-B", "topic/x");
  assert.ok(!bgCommit("git commit -m x", CLONE));
});

//   ---- Moved from the contract test's section "マージ済みの枝に積んで押すのを止める" (P4 段3-5, 2026-11-12): the wiring (PreToolUse), the one
//   splitRepo, and the declaration's name. The contract test no longer keeps a helper of its own for branch-guard ----
//   ---- 契約試験の節「マージ済みの枝に積んで押すのを止める」から移した（P4 段3-5、2026-11-12）: 配線（PreToolUse）・splitRepo は 1 つ・宣言の名前。
//   契約試験に branch-guard の手伝いはもう無い ----
test("branch-guard: **branch-guard が PreToolUse に載っている**（押す前でしか止められない）", () => {
  const reg = JSON.parse(readFileSync(join(PLUGIN, "hooks", "registry.json"), "utf-8")) as Record<string, { script?: string }[]>;
  assert.ok((reg.PreToolUse ?? []).some((r) => r.script === "branch-guard.mts"));
});
//   **One matcher in the tree** (push-guard.mts splitRepo; until 2026-11-09 `_base.split_repo`). A copy is family I-42. It reads every gate
//   **照合の器は木に 1 つだけ**（push-guard.mts の splitRepo。2026-11-09 までは `_base.split_repo`）。写すと族 I-42。門を全部読む
test("branch-guard: **`splitRepo` の定義は木に1つまで**（写すと同じ直しが 2 か所に要る）", () => {
  const dirs = [join(PLUGIN, "hooks"), join(PLUGIN, "hooks", "lib")];
  const hits = dirs.flatMap((d) => readdirSync(d).filter((f) => f.endsWith(".mts")).map((f) => join(d, f)))
    .filter((f) => readFileSync(f, "utf-8").includes("function splitRepo("));
  assert.ok(hits.length <= 1, JSON.stringify(hits));
});
//   **The declaration's rename** (2026-10-26, to maynae): the gate takes its repository by either name. It does not stop a commit on main in
//   a tree without a declaration, and stops one in a tree with only maynae.json. (The local CI runner that writes the stamp is a separate tool and is not shipped here)
//   **宣言の名前の改名**（2026-10-26、maynae へ）: 門は新旧どちらの名前でも自分の repo と見る。宣言の無い木の main の commit は止めず、
//   maynae.json だけの木の main の commit は止める（印を書く手元の CI の道具は別で、ここには入れていない）
test("branch-guard: **宣言の名前**: 門は maynae.json だけの木も自分の repo と見て、宣言の無い木の main の commit は止めない", () => {
  const seen: boolean[] = [];
  for (const cn of ["none", "maynae"]) {
    const d = join(BGS, "cfg-" + cn);
    git("init", "-q", "-b", "main", d);
    if (cn === "maynae") writeFileSync(join(d, "maynae.json"), "{}");
    git("-C", d, "-c", "user.email=x@y", "-c", "user.name=x", "commit", "-q", "--allow-empty", "-m", "init");
    seen.push(bgCommit("git commit -m x", d));
  }
  assert.deepEqual(seen, [false, true]);
});
//   **More declaration names from the environment** (2026-12-02): a product that embeds maynae keeps its own old name /
//   **宣言の名前を環境から足す**（2026-12-02）: maynae を取り込む製品が自分の古い名前を使える
test("branch-guard: **MAYNAE_CONFIG_NAMES**: 足した名前だけの木の main の commit も止め、道の形の名前は捨てる", () => {
  const d = join(BGS, "cfg-extra");
  git("init", "-q", "-b", "main", d);
  writeFileSync(join(d, "other.json"), "{}");
  git("-C", d, "-c", "user.email=x@y", "-c", "user.name=x", "commit", "-q", "--allow-empty", "-m", "init");
  try {
    process.env.MAYNAE_CONFIG_NAMES = "../x.json, sub/other.json";
    const pathLike = bgCommit("git commit -m x", d);
    process.env.MAYNAE_CONFIG_NAMES = "x.json, other.json";
    const named = bgCommit("git commit -m x", d);
    assert.deepEqual([pathLike, named], [false, true]);
  } finally { delete process.env.MAYNAE_CONFIG_NAMES; }
});
