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
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
for (const n of ["clean.txt", join("sub", "dirty.txt")]) writeFileSync(join(REPO, n), "v1");
git("add", "-A");
git("commit", "-q", "-m", "init");
writeFileSync(join(REPO, "sub", "dirty.txt"), "v2");
writeFileSync(join(REPO, "feature-x"), "v1");

type Main = (d: Record<string, unknown>) => void;
const { main } = await import(pathToFileURL(GATE).href) as { main: Main };

const payload = (command: string, cwd = REPO) =>
  ({ hook_event_name: "PreToolUse", tool_name: "Bash", session_id: "T-dg", cwd, tool_input: { command } });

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
//   **The denominator**: reads the rows the checks above left, so run alone it is red /
//   **分母。** 上の検査が残した行を読むので、この検査だけを選んで走らせると赤になる
test("discard-guard: **逃げ道で通したことが、判定の記録に残る**（分母）", () => {
  const rows = existsSync(LOG) ? readFileSync(LOG, "utf-8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  assert.ok(rows.some((x) => x.hook === "discard-guard" && x.decision === "pass" && x.rule === "allow_discard"), `判定の記録 ${rows.length}行`);
});
