// pr-guard's checks (the gate that looks for the review record of the tree before a PR lands). Most were moved from the contract test
// (2026-11-11): "do not open a PR before the review ends" with its sections (the anchors, the escape
// outside quotes, `cd X &&` and `-R`, the flag equal to cwd's origin, the flag reading, the gates in front, the pass-throughs ① to ⑦, the
// spaces, the separators inside quotes, the landing gate, the record's recipe, the fingerprint, the same session, the scope as a field,
// other repositories) and "do not land with findings left to fix first".
// The gate does not export main, so every check starts it as a child (node <gate>, the payload on stdin), as Claude Code does. Every call
// also checks that the gate exited 0 and wrote no crash row: a crash closes with "deny", which must not be read as the gate's decision.
// Names that already hold "pr-guard" are kept; the others get "pr-guard: " in front.
// pr-guard（PR が着地する前に、木の査読の記録を確かめる門）の検査。大半は契約試験から移した（2026-11-11）:
// 「レビューが終わる前に PR を立てさせない」とその節（錨・引用の外の逃げ道・`cd X &&` と `-R`・cwd の origin と同じ短旗・短旗の読み方・手前の門・
// 素通り①〜⑦・空白・引用の中の区切り・着地の門・記録の処方・中身の指紋・同じセッション・範囲の欄・他所のリポジトリ）と、
// 「直してからの指摘が残る記録で着地させない」。
// 門は main を書き出していないので、検査は全部、子の process で起こす（node <門>、入力は標準入力。Claude Code と同じ）。呼ぶたびに、終了値が 0 で
// 判定の記録に crash の行が増えていないことも見る（落ちたときも deny で閉じるので、それを門の判定と読まない）。
// 名前にもとから「pr-guard」があるものは元のまま、ほかは頭に「pr-guard: 」を足した。
//   Nothing is written into this repository. The repositories, the review folders, the decision logs, HOME and a stand-in `gh` (it fails, so the
//   real one is never asked over the network) are made in a temporary folder
//   このリポジトリには何も書かない。repo・記録の置き場・判定の記録・HOME・代わりの `gh`（失敗を返す。本物に網越しで聞かない）は一時の folder に作る
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, unlinkSync, utimesSync,
  writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
//   The head of a prescription's sample text / 処方の見本の文の頭
const PH = "<";

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
const GATE = join(PLUGIN, "hooks", "pr-guard.mts");
//   The repository's root (the round-counting tool lives there) / リポジトリの根（巡を数える道具が在る）
const REPO = resolve(PLUGIN, "..", "..");
const wk = realpathSync(mkdtempSync(join(tmpdir(), "pg-wk-")));
after(() => rmSync(wk, { recursive: true, force: true }));

//   The caller's state is not read: HOME, the state folders, the review folder, the decision log, the project folder and the observe flag /
//   呼び手の状態は読まない（HOME・状態の置き場・記録の置き場・判定の記録・project の folder・観測の旗）
const BIN0 = join(wk, "bin0");
mkdirSync(BIN0);
writeFileSync(join(BIN0, "gh"), "#!/bin/sh\nexit 1\n");
chmodSync(join(BIN0, "gh"), 0o755);
mkdirSync(join(wk, "home"));
process.env.HOME = join(wk, "home");
process.env.XDG_STATE_HOME = join(wk, "xdg");
process.env.MAYNAE_STATE_DIR = join(wk, "state");
process.env.MAYNAE_LANG = "ja";
process.env.GIT_CONFIG_NOSYSTEM = "1";
process.env.GIT_CONFIG_GLOBAL = "/dev/null";
process.env.PATH = BIN0 + ":" + (process.env.PATH ?? "");
for (const k of ["MAYNAE_OBSERVE", "MAYNAE_REVIEW_DIR", "MAYNAE_GUARD_LOG", "CLAUDE_PROJECT_DIR", "READ_PRIOR", "MAYNAE_REVIEW_DEFAULT"]) delete process.env[k];
//   The tests below judge the stopping side, so review is required for all of them; the tests at the end judge the switch itself /
//   下の試験は止める側を見るので、全部で査読を求める。切り替えそのものは末尾の試験が見る
process.env.MAYNAE_REVIEW_REQUIRED = "1";

const git = (cwd: string, ...a: string[]): string => {
  const r = spawnSync("git", a, { cwd, encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};
const commit = (cwd: string, ...a: string[]): string => git(cwd, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", ...a);
const tmp = (prefix: string): string => mkdtempSync(join(wk, prefix));

/** One repo, one record under the HEAD's sha, one `gh pr create`: [stdout, the decision log's decisions] /
 *  木を 1 つ作り、HEAD の sha の鍵で記録を置き、`gh pr create` を流す: [標準出力, 判定の記録の決め] */
function runWith(name: string, rec: unknown): [string, string[]] {
  const repo = join(wk, name);
  mkdirSync(repo);
  git(repo, "init", "-q");
  writeFileSync(join(repo, "a.txt"), "a\n");
  git(repo, "add", "a.txt");
  git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "a");
  const sha = git(repo, "rev-parse", "HEAD");
  const rdir = join(wk, name + "-review");
  mkdirSync(rdir);
  writeFileSync(join(rdir, sha + ".json"), JSON.stringify(rec));
  const log = join(wk, name + "-g.jsonl");
  const payload = { hook_event_name: "PreToolUse", tool_name: "Bash", session_id: "T-S", cwd: repo,
    tool_input: { command: "gh pr create --title x --body y" } };
  const env = { ...process.env, MAYNAE_REVIEW_DIR: rdir, MAYNAE_GUARD_LOG: log, MAYNAE_STATE_DIR: join(wk, name + "-state"),
    CLAUDE_PROJECT_DIR: repo, PATH: process.env.PATH ?? "" };
  delete (env as Record<string, string | undefined>).CLAUDE_PLUGIN_ROOT;
  const r = spawnSync(process.execPath, [GATE], { cwd: repo, input: JSON.stringify(payload), encoding: "utf8", env });
  const rows = existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).map((x) => JSON.parse(x)) : [];
  return [r.stdout, rows.map((x) => `${x.decision}_${x.rule}`)];
}

//   **An empty record `{}` is no record** (ts-pr review, medium 1): the Python gate's `if r:` stopped it, the first TS gate's `if (r)` let
//   it through as reviewed. A record with something in it is the control: it is not stopped as unreviewed
//   **空の記録 `{}` は記録が無いのと同じ**（ts-pr の査読の中 1）。旧の `if r:` は止め、TS に移した初めの `if (r)` は査読済みとして通した。
//   中身のある記録を対照に置く（unreviewed では止まらない）
test("pr-guard: **中身が空の記録 `{}` は、記録が無いのと同じく unreviewed で止める**（中身のある記録は unreviewed で止めない）", () => {
  const [out, rows] = runWith("empty", {});
  assert.ok(out.includes('"deny"') && rows.includes("deny_unreviewed"), `${out.slice(0, 200)} ／ ${rows}`);
  const [, rows2] = runWith("full", { by: "peer", session: "S" });
  assert.ok(!rows2.includes("deny_unreviewed") && rows2.length > 0, `${rows2}`);
});

// ---- the moved checks / 移した検査 ----

type Row = Record<string, unknown>;
type Out = { stdout: string; rows: Row[] };
const readRows = (p: string): Row[] =>
  existsSync(p) ? readFileSync(p, "utf8").split("\n").filter((x) => x.trim()).map((x) => JSON.parse(x) as Row) : [];
/** The decision log's old name: decision and rule (both, so a row with another decision is another name) /
 *  判定の記録の旧名と同じ区別（decision と rule の両方。decision が違えば別の名） */
const dn = (x: Row): string => `${x.decision}/${x.rule}`;

/** Start the gate with one payload; what it printed and the rows it added. **A crash is not a decision**: exit 0 and no crash row /
 *  門を 1 回起こす。刷った文と、足した判定の記録の行。**落ちたのは判定ではない**: 終了値 0 で crash の行が無いこと */
function hook(payload: Row, env: Record<string, string | undefined>): Out {
  const log = env.MAYNAE_GUARD_LOG as string;
  const before = readRows(log).length;
  const r = spawnSync(process.execPath, [GATE], { input: JSON.stringify(payload), encoding: "utf8", env });
  const all = readRows(log);
  const rows = all.slice(Math.min(before, all.length));
  const crashed = rows.filter((x) => x.decision === "crash");
  assert.ok(r.status === 0 && !crashed.length, `the gate crashed / 門が落ちた: rc=${r.status} ${JSON.stringify(crashed).slice(0, 300)} ${r.stderr.slice(-300)}`);
  return { stdout: r.stdout, rows };
}
const reasonOf = (out: string): string => {
  try {
    const j = JSON.parse(out) as Row;
    return String(((j.hookSpecificOutput ?? j) as Row).permissionDecisionReason ?? "");
  } catch { return ""; }
};
/** The fingerprint of a tree, counted here and not by the gate: each tracked name and the sha256 of its contents (`?` if unreadable) /
 *  木の中身の指紋（門の関数を使わず、ここで数える）: 追跡下の名前と中身の sha256（読めなければ `?`） */
function treeKey(repo: string): string {
  const out = spawnSync("git", ["ls-files", "-z"], { cwd: repo }).stdout as Buffer;
  const h = createHash("sha256");
  for (const n of out.toString("utf8").split("\0")) {
    if (!n) continue;
    h.update(Buffer.from(n, "utf8"));
    try { h.update(createHash("sha256").update(readFileSync(join(repo, n))).digest()); } catch { h.update("?"); }
  }
  return h.digest("hex");
}
const putRec = (dir: string, name: string, rec: unknown): void => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name + ".json"), typeof rec === "string" ? rec : JSON.stringify(rec));
};
const clearDir = (dir: string): void => { for (const f of readdirSync(dir)) unlinkSync(join(dir, f)); };

//   **Spell the command by parts**: written whole in this file, the command that edits this file would be stopped (the contract test's
//   fifth stop) / **綴りは組み立てる。** この file に直に書くと、この file を編集する命令が止まる（契約試験の 5 回目）
const G = "gh" + " pr " + "cre" + "ate";

//   The main tree (the contract test used this repository; here a made one with an origin of its own), its review folder and decision log /
//   主の木（契約試験はこのリポジトリを使った。ここでは origin つきの作った木）と、記録の置き場・判定の記録
const PGD = tmp("pgd-");
const LG = join(PGD, "g.jsonl");
const RV = join(PGD, "review");
const MAIN = join(PGD, "main");
mkdirSync(MAIN);
git(MAIN, "init", "-q", "-b", "main");
writeFileSync(join(MAIN, "a.txt"), "A\n");
writeFileSync(join(MAIN, "b.txt"), "B\n");
git(MAIN, "add", "-A");
commit(MAIN, "-m", "main");
git(MAIN, "remote", "add", "origin", "https://github.com/main-owner/main-repo.git");
const SHA = git(MAIN, "rev-parse", "HEAD");
const CK = treeKey(MAIN);
//   Not a git tree / git ツリーでない置き場
const NOTREPO = tmp("pgn-");
const ENV_PG: Record<string, string | undefined> = { ...process.env, MAYNAE_GUARD_LOG: LG, MAYNAE_REVIEW_DIR: RV, CLAUDE_PLUGIN_ROOT: PLUGIN };
const pg = (cmd: string, cwd = MAIN, extra: Row = {}): Out =>
  hook({ hook_event_name: "PreToolUse", tool_name: "Bash", cwd, tool_input: { command: cmd }, ...extra }, ENV_PG);
const decisionLog = (): Row[] => readRows(LG);
const lastRow = (o: Out): string => (o.rows.length ? dn(o.rows[o.rows.length - 1]) : "");

// ---- **Do not open a PR before the review ends** (2026-08-30) / **レビューが終わる前に PR を立てさせない**（2026-08-30。別のリポジトリでの実測）----
//   Another repository landed three times before the review. **The rule existed all three times**: stop before the button shows /
//   別のリポジトリで3回、レビュー前にマージされた。**3回ともルールは在った。** 注意喚起では直らないので、ボタンが出る前に止める
test("hooks/pr-guard.mts がある", () => {
  assert.ok(existsSync(GATE));
});
test("pr-guard: **読んだ記録が無ければ PR を立てさせない**", () => {
  assert.ok(pg(G + " --title x").stdout.includes("deny"));
});
test("pr-guard: **PR を立てない命令は止めない**（偽陽性を出さない）", () => {
  assert.ok(!pg("echo hello").stdout.includes("deny"));
});
test("pr-guard: **`&&` で繋いだ中の `gh pr create` も拾う**", () => {
  assert.ok(pg("git add -A && " + G + " --title x").stdout.includes("deny"));
});
test("pr-guard: **改行の次の行でも拾う**（`^` は行頭ではない。branch-guard が踏んだ形）", () => {
  assert.ok(pg("git add -A\n" + G + " --title x").stdout.includes("deny"));
});
test("pr-guard: **`allow NOREVIEW` と書けば通る**（効かない逃げ道は無視される）", () => {
  const o = pg(G + " --title x  # allow NOREVIEW");
  assert.ok(!o.stdout.includes("deny") && lastRow(o) === "pass/allow_noreview", lastRow(o));
});
//   The stopping text is short and keeps what is needed (2026-10-20, pillar 3). Counted: the prose without the recipe (``` blocks) and
//   without `…/…` paths (their length changes with TMPDIR) / 止める文は短く、要る指示は落とさない。数えるのは台本と道の塊を除いた地の文
test("pr-guard: **読んだ記録が無いときの止める文は、台本を除いて 450 字以内で、下書き・読む差分・先の記録・逃げ道を全部言う**", () => {
  const msg = pg(G + " --title x").stdout;
  const prose = (msg.trim().startsWith("{") ? reasonOf(msg) : msg).replace(/```.*?```/gs, "").replace(/`[^`\n]*\/[^`\n]*`/g, "");
  const need = ["--draft", "git diff main...HEAD", "READ_PRIOR", "allow NOREVIEW"];
  assert.ok(msg.includes("deny") && [...prose].length <= 450 && need.every((w) => prose.includes(w)),
    `地の文 ${[...prose].length} 字 ／ 欠けた指示: ${need.filter((w) => !prose.includes(w))}`);
});

//   **What lands is the PR's HEAD** (2026-10-20, pillar 3): a throwaway repo (A on main, B on feat) and a stand-in gh that prints the PR's
//   HEAD / **着地するのは PR の HEAD。** 使い捨ての repo（main に A、feat に B）と、PR の HEAD を返す偽の gh で見る
test("pr-guard: **着地（merge・ready）は PR の HEAD の中身で記録を引く**（木が別の枝でも取り違えない。PR の HEAD がこの clone に無ければ止め、PR が読めなければ木の中身で引く）", () => {
  const d = tmp("prhead-");
  const r = join(d, "r");
  mkdirSync(r);
  git(r, "init", "-q", "-b", "main");
  writeFileSync(join(r, "a.txt"), "A\n");
  git(r, "add", "-A");
  commit(r, "-m", "A");
  git(r, "checkout", "-qb", "feat");
  writeFileSync(join(r, "a.txt"), "B\n");
  commit(r, "-am", "B");
  const B = git(r, "rev-parse", "HEAD");
  const kB = treeKey(r);
  git(r, "checkout", "-q", "main");
  const A = git(r, "rev-parse", "HEAD");
  const kA = treeKey(r);
  const bin = join(d, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), '#!/bin/sh\nprintf "%s\\n" "$FAKE_PR_HEAD"\n');
  chmodSync(join(bin, "gh"), 0o755);
  const run = (head: string, rec: [string, string]): [string, string[]] => {
    const rvd = mkdtempSync(join(d, "rv-"));
    putRec(rvd, rec[1], { sha: rec[0], key: rec[1], by: "t", partial: false, note: "t" });
    const lg = join(rvd, "g.jsonl");
    const o = hook({ hook_event_name: "PreToolUse", tool_name: "Bash", cwd: r, tool_input: { command: "gh pr merge 5 --merge" } },
      { ...ENV_PG, PATH: bin + ":" + process.env.PATH, FAKE_PR_HEAD: head, MAYNAE_REVIEW_DIR: rvd, MAYNAE_GUARD_LOG: lg });
    return [o.stdout.includes("deny") ? "deny" : "allow", readRows(lg).map(dn)];
  };
  const v = [run(B, [B, kB]), run(B, [A, kA]), run("f".repeat(40), [A, kA]), run("", [A, kA])];
  assert.ok(JSON.stringify(v.map((x) => x[0])) === JSON.stringify(["allow", "deny", "deny", "allow"]) && v[2][1].includes("deny/head_missing"),
    `PR の記録あり・木の記録だけ・PR の HEAD が無い・PR が読めない = ${v.map((x) => x[0])} ／ 判定の記録 ${v.map((x) => x[1].slice(-2))}`);
});
//   **`--repo` is read, and a repo with symlinks is looked up by the PR's HEAD** (2026-10-20, a user's report). The stand-in gh gives the PR's
//   HEAD only when given `-R owner/x`, and another sha (upstream's) otherwise /
//   **`--repo` を読み、symlink のある repo でも PR の HEAD で引く**（利用者の報告）。偽の gh は `-R owner/x` のときだけ PR の HEAD を返す
test("pr-guard: **着地の PR は `--repo` の repo から引き、symlink のある PR でも HEAD の中身の指紋は木と同じ数え方になる**（上流の同じ番号を引かない。symlink を「clone に無い」と読まない）", () => {
  const d = tmp("prlink-");
  const r = join(d, "r");
  mkdirSync(r);
  git(r, "init", "-q", "-b", "main");
  writeFileSync(join(d, "outside.txt"), "O\n");
  mkdirSync(join(r, "d"));
  writeFileSync(join(r, "d", "f.txt"), "F\n");
  writeFileSync(join(r, "a.txt"), "A\n");
  for (const [src, dst] of [["a.txt", "l.txt"], ["../a.txt", "d/up.txt"], ["d", "dl"], ["nope", "gone"], ["../outside.txt", "out"], ["l.txt", "ll"]])
    symlinkSync(src, join(r, dst));
  git(r, "add", "-A");
  commit(r, "-m", "A");
  git(r, "checkout", "-qb", "feat");
  writeFileSync(join(r, "a.txt"), "B\n");
  commit(r, "-am", "B");
  const B = git(r, "rev-parse", "HEAD");
  const kB = treeKey(r);
  git(r, "checkout", "-q", "main");
  const bin = join(d, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), '#!/bin/sh\ncase " $* " in *" -R owner/x "*) printf "%s\\n" "$FAKE_PR_HEAD";; *) printf "%s\\n" ' + "e".repeat(40) + ";; esac\n");
  chmodSync(join(bin, "gh"), 0o755);
  const run = (cmd: string): [string, string[]] => {
    const rvd = mkdtempSync(join(d, "rv-"));
    putRec(rvd, kB, { sha: B, key: kB, by: "t", partial: false, note: "t" });
    const lg = join(rvd, "g.jsonl");
    const o = hook({ hook_event_name: "PreToolUse", tool_name: "Bash", cwd: r, tool_input: { command: cmd } },
      { ...ENV_PG, PATH: bin + ":" + process.env.PATH, FAKE_PR_HEAD: B, MAYNAE_REVIEW_DIR: rvd, MAYNAE_GUARD_LOG: lg });
    return [o.stdout.includes("deny") ? "deny" : "allow", readRows(lg).map(dn)];
  };
  const v = ["gh pr merge 5 --repo owner/x --merge", "gh pr merge 5 -R owner/x --merge", "gh pr merge 5 --merge"].map(run);
  assert.ok(JSON.stringify(v.map((x) => x[0])) === JSON.stringify(["allow", "allow", "deny"]) && v[2][1].includes("deny/head_missing"),
    `--repo・-R・repo 無し（上流の別の sha）= ${v.map((x) => x[0])} ／ 判定の記録 ${v.map((x) => x[1].slice(-2))}`);
});
test("pr-guard: **逃げ道を使った事実が判定の記録に残る**", () => {
  assert.ok(decisionLog().map(dn).includes("pass/allow_noreview"), `${decisionLog().map(dn).slice(-3)}`);
});
test("pr-guard: **通した段も判定の記録に残す**（0件が2通りに読めない）", () => {
  assert.ok(decisionLog().map(dn).includes("skip/not_create"));
});

//   **A record lets it through**, and **a broken record is no record** / **記録を置けば通る。** そして**壊れた記録は「無い」と同じ**
test("pr-guard: **読んだ記録が在れば通る**", () => {
  putRec(RV, SHA, { sha: SHA, by: "試験", at: "x", note: "y" });
  const o = pg(G + " --title x");
  assert.ok(!o.stdout.includes("deny") && lastRow(o) === "pass/reviewed", lastRow(o));
});
//   **Control**: counting a broken record as present makes breaking it an escape / 陽性対照: 壊れた記録を「在る」と数えると、壊すことが逃げ道になる
test("pr-guard: **壊れた記録は「無い」と同じ**（壊すことを逃げ道にしない）", () => {
  putRec(RV, SHA, "{ こわれている");
  const o = pg(G + " --title x");
  assert.ok(o.stdout.includes("deny") && lastRow(o) === "deny/unreviewed", lastRow(o));
});
//   **Control**: a record of another sha does not count / 陽性対照: 別の sha の記録では通らない
test("pr-guard: **別の sha の記録では通らない**（いまの HEAD を見る）", () => {
  unlinkSync(join(RV, SHA + ".json"));
  putRec(RV, "0".repeat(40), { sha: "0".repeat(40), by: "試験", at: "x" });
  const o = pg(G + " --title x");
  assert.ok(o.stdout.includes("deny") && lastRow(o) === "deny/unreviewed", lastRow(o));
});
test("pr-guard: **git ツリーでなければ止めない**（他所の流儀に口を出さない）", () => {
  const o = pg(G + " --title x", NOTREPO);
  assert.ok(!o.stdout.includes("deny") && lastRow(o) === "skip/no_repo", lastRow(o));
});

// ---- **Without an anchor, writing the spelling stops** (2026-08-30, five cases from an independent review) /
//      **錨が無いと、綴りを書いただけで止まる**（独立レビューの実測5件）----
//   The two neighbours (branch-guard, push-guard) had the anchor from the start; **the work of fixing this gate was itself stopped** /
//   隣の2本は最初から錨を持つ。**この器を直す作業そのものが止まっていた**
for (const [c, why] of [
  [`grep -rn "${G}" plugins/maynae/`, "**読むだけの grep**"],
  [`rg "${G}" docs/`, "ripgrep"],
  ["cat plugins/maynae/hooks/pr-guard.mts", "**この器を開く**"],
  [`git commit -m "${G} を止める機構"`, "**コミットの伝言**"],
  [`echo "手順: ${G} --title x" >> notes.md`, "**手順書を書く**"],
]) {
  test(`pr-guard: 綴りが在るだけでは止めない —— ${why}`, () => {
    const o = pg(c);
    assert.ok(!o.stdout.includes("deny") && lastRow(o) === "skip/not_create", `誤爆: ${c} ／ ${lastRow(o)}`);
  });
}
//   **No false negative**: with the anchor, the real one still stops (do not mix in `cd /tmp`: CD would make it out of scope) /
//   偽陰性を出していないこと。錨を置いても本物は止まる（`cd /tmp` を混ぜない —— CD が効いて管轄外になる）
test("pr-guard: **錨を置いても、行頭の `gh pr create` は止める**", () => {
  assert.ok(pg("git status\n" + G + " --title x").stdout.includes("deny"));
});

// ---- **The escape counts only outside quotes** (2026-08-30, independent review) / **逃げ道は引用の外だけ**（独立レビューの実測）----
//   Pasting a text that explains this gate into `--body` passed, and the decision log said "escaped on purpose" /
//   説明文を `--body` に貼るだけで素通りし、判定の記録には「意図して逃げた」と残った
test("pr-guard: **`--body` の中の綴りは逃げ道に数えない**", () => {
  const body = G + ' --title "pr-guard" --body "逃げ道は allow NOREVIEW と書くこと。判定の記録に残ります"';
  assert.ok(pg(body).stdout.includes("deny"), "説明文を貼るだけで素通りし、しかも「意図して逃げた」と判定の記録に残る");
});
test("pr-guard: **引用の中にだけ在る場合を、数える**（0件が読める）", () => {
  assert.ok(decisionLog().map(dn).includes("pass/allow_in_quotes"));
});
test("pr-guard: **引用の外の `allow NOREVIEW` は、いままでどおり効く**", () => {
  const o = pg(G + " --title x  # allow NOREVIEW");
  assert.ok(!o.stdout.includes("deny") && lastRow(o) === "pass/allow_noreview", lastRow(o));
});

// ---- **`cd X &&` and `-R`** (2026-08-30, independent review) / **`cd X &&` と `-R` を見る**（独立レビューの実測）----
//   The sha judged and the contents of the PR were different things / 判定に使った sha と、PR に入る中身が別物になっていた
const OTHER = tmp("pgo-");
git(OTHER, "init", "-q");
commit(OTHER, "--allow-empty", "-m", "x");
const OSHA = git(OTHER, "rev-parse", "HEAD");
test("pr-guard: **`cd X &&` の X を見る**（こちらの記録で別のツリーを通さない）", () => {
  //   This tree's HEAD has a record; the destination is another tree / こちらの HEAD の記録は在るが、行き先は別のリポジトリ
  putRec(RV, SHA, { sha: SHA, by: "試験", at: "x" });
  const o = pg(`cd ${OTHER} && ${G} --title x`);
  assert.ok(o.stdout.includes("deny") && lastRow(o) === "deny/unreviewed",
    `こちらの sha ${SHA.slice(0, 8)} の記録が、${OTHER} の PR を通していた ／ ${lastRow(o)}`);
});
test("pr-guard: **`-R owner/repo` は止める**（こちらの sha では判定できない）", () => {
  assert.ok(pg(G + " -R other/repo --title x").stdout.includes("deny"));
});
test("pr-guard: **別リポジトリを止めた事実が判定の記録に残る**", () => {
  assert.ok(decisionLog().map(dn).includes("deny/other_repo"));
});
//   **No false positive**: after `cd`, that tree's record lets it through / 偽陽性: `cd` してもそのツリーの記録が在れば通る
test("pr-guard: **`cd` した先の記録が在れば通る**（偽陽性を出さない）", () => {
  putRec(RV, OSHA, { sha: OSHA, by: "試験", at: "x" });
  const o = pg(`cd ${OTHER} && ${G} --title x`);
  assert.ok(!o.stdout.includes("deny") && lastRow(o) === "pass/reviewed", lastRow(o));
});

// ---- **A flag equal to cwd's `origin` passes** (2026-09-03) / **短旗が cwd の `origin` と同じなら通す** ----
//   A fork repo whose rules require `-R` on every call (without it `gh repo view` returns upstream). **Another message than OTHER's**:
//   made in the same second with the same message, author and empty tree, the sha would be the same /
//   fork の repo で、`-R` を必ず渡す決まりの所。**文を変える** —— 直前の木と同じ文・著者・空の木で同じ秒に作ると sha が一致する
const PGO = tmp("pgorg-");
git(PGO, "init", "-q");
commit(PGO, "--allow-empty", "-m", "origin-probe");
git(PGO, "remote", "add", "origin", "https://github.com/test-owner/test-repo.git");
const GSHA = git(PGO, "rev-parse", "HEAD");
//   **Measure the premise first**: measuring "no record" on a sha that has one asserts nothing (C-3) /
//   **前提そのものを先に測る。** 記録が在る sha で「記録が無い」を測ると、検査が何も主張しない
test("pr-guard: **照合用のリポジトリが、直前の対照と別の sha を持つ**（前提の確認）", () => {
  assert.ok(GSHA !== SHA && GSHA !== OSHA, `${GSHA.slice(0, 8)} が ${OSHA.slice(0, 8)} と衝突している`);
});
test("pr-guard: **この sha の記録が、まだ置かれていない**（前提の確認）", () => {
  assert.ok(!existsSync(join(RV, GSHA + ".json")));
});
//   **Before the record**: with the same flag, the review gate still stands / 記録を置く前に測る。短旗が同じでも、レビューの門は残る
test("pr-guard: **短旗が同じでも、読んだ記録が無ければ止める**（照合を、レビューの門の迂回路にしない）", () => {
  const o = pg(G + " -R test-owner/test-repo --title x", PGO);
  assert.ok(o.stdout.includes("deny"), o.stdout.slice(0, 200));
});
test("pr-guard: **短旗が cwd の `origin` と同じなら通す**（こちらの sha で判定できる）", () => {
  putRec(RV, GSHA, { sha: GSHA, by: "試験", at: "x" });
  const o = pg(G + " -R test-owner/test-repo --title x", PGO);
  assert.ok(!o.stdout.includes("deny") && lastRow(o) === "pass/reviewed", lastRow(o));
});
test("pr-guard: **同じリポジトリと判定した事実が判定の記録に残る**（分母）", () => {
  assert.ok(decisionLog().map(dn).includes("pass/same_repo"));
});
//   **Both sides through the same function** / 両側を同じ関数に通す
test("pr-guard: **URL で渡しても、`owner/name` にそろえて照合する**", () => {
  const o = pg(G + " -R https://github.com/test-owner/test-repo.git --title x", PGO);
  assert.ok(!o.stdout.includes("deny") && o.rows.map(dn).includes("pass/same_repo"), o.rows.map(dn).join(","));
});
// ---- **Three gaps in reading the flag** (2026-09-03, independent review): the gate and the tool read one string two ways; unwrap first /
//      **短旗の読み方に3つ抜けが在った**（独立レビューの実測）。**ほどいてから当てる** ----
//   Medium 1, last wins / 中-1 後勝ち
test("pr-guard: **短旗を2回渡したら止める**（`gh` は後勝ち。最初だけ見ない）", () => {
  assert.ok(pg(G + " -R test-owner/test-repo -R other/evil --title x", PGO).stdout.includes("deny"),
    "`-R こちら -R 他所` で same_repo と判定し、**他所に立っていた**");
});
//   Medium 2, the host / 中-2 ホスト
test("pr-guard: **ホストが違えば止める**（`gh` は `[HOST/]OWNER/REPO` を受ける）", () => {
  assert.ok(pg(G + " -R ghe.internal/test-owner/test-repo --title x", PGO).stdout.includes("deny"),
    "**記録が、その PR に入っていない中身を保証したことになる**");
});
//   Medium 3, prose: the shipped gate stopped on a letter's `-R は` (a particle) / 中-3 散文。出荷中の器が、便の `-R は`（助詞）で拒否した
test("pr-guard: **散文の中の `-R` を旗と読まない**（助詞で止めない）", () => {
  const o = pg(G + ' --body "手順: -R は こう渡す" --title x', PGO);
  assert.ok(!o.stdout.includes("deny") && lastRow(o) === "pass/reviewed", lastRow(o));
});
test("pr-guard: **引用の中に別リポジトリの綴りが在っても止めない**", () => {
  const o = pg(G + ' --body "-R other/evil を渡す" --title x', PGO);
  assert.ok(!o.stdout.includes("deny") && lastRow(o) === "pass/reviewed", `**くっついた短旗に空白は入らない** ／ ${lastRow(o)}`);
});
//   **Controls**: the glued real one stops; an unreadable shell also stops / 陽性対照: くっついた形の本物は止める／殻が読めないときも止める
test("pr-guard: **くっついた短旗（`-Rowner/repo`）も読む**", () => {
  assert.ok(pg(G + " -Rother/evil --title x", PGO).stdout.includes("deny"));
});
test("pr-guard: **引用が閉じていなければ、生の綴りに落として止める**（読めないときは止める側）", () => {
  assert.ok(pg(G + " -R other/evil --title 'x", PGO).stdout.includes("deny"));
});
// ---- **The gates in front are unwrapped too** (2026-09-04; independent review agreed). Six false negatives: five prefixes and an
//      absolute path; the decision log said `skip not_create` and looked like the gate worked /
//      **手前の門も、ほどいてから当てる**。偽陰性 6 通り（前置き5つ＋絶対パス）。判定の記録には `skip not_create` と残り、門が働いた回に見えていた ----
for (const pre of ["timeout 60", "caffeinate -is", "env X=1", "nice", "command"]) {
  test(`pr-guard: **\`${pre.split(" ")[0]}\` を前置きしても止める**（前置きの名簿を持たない）`, () => {
    assert.ok(pg(`${pre} ${G} -R other/evil --title x`, PGO).stdout.includes("deny"), "判定の記録に `skip not_create` と残り、**門が働いた回に見えていた**");
  });
}
test("pr-guard: **絶対パスの `gh` でも止める**（`basename` で見る）", () => {
  assert.ok(pg(`/opt/homebrew/bin/${G} -R other/evil --title x`, PGO).stdout.includes("deny"));
});
//   **No false positive**: a heredoc's body is what gets written, not a command / 偽陽性: ヒアドキュメントの本体は「書かれる中身」であって命令ではない
test("pr-guard: **ヒアドキュメントの本体を命令と読まない**（**門について書ける**。この指摘を書く長い文が止められた）", () => {
  const body = `cat > /tmp/rg-probe.md <<'EOF'\n${G} -R other/evil\nEOF`;
  const o = pg(body, PGO);
  assert.ok(!o.stdout.includes("deny") && lastRow(o) === "skip/not_create", `${body.slice(0, 60)} ／ ${lastRow(o)}`);
});
//   **Control**: a body that may run is not hidden (`<<'EOF' | bash`) / 陽性対照: 本体が実行されうる形は伏せない
test("pr-guard: **`| bash` に繋がるヒアドキュメントは伏せない**（実行されうる）", () => {
  assert.ok(pg(`cat <<'EOF' | bash\n${G} -R other/evil\nEOF`, PGO).stdout.includes("deny"));
});
// ---- **Close the pass-throughs ① to ⑦ that were on main since the start** (2026-09-04). **Measured on a tree with a record** (PGO has
//      one): without it `unreviewed` stops first and whether the flag is read is never asked /
//      **本線から在った素通り①〜⑦を塞ぐ**。**記録ありの木で測る**（記録が無いと unreviewed が先に止めて、旗を読めているかが問われない）----
for (const [n, c, lbl] of [
  ["①", `url=$(${G} -R other/evil --title x)`, "`$(…)` の中の命令も止める"],
  ["②", `x=\`${G} -R other/evil --title x\``, "バッククォートの中の命令も止める"],
  ["③", `(${G} -R other/evil --title x)`, "サブシェルの中の命令も止める"],
  ["④", "gh pr \\\ncreate -R other/evil --title x", "`pr \\<改行>create` と割った命令も止める"],
  ["⑤", "$GH pr " + "cre" + "ate" + " -R other/evil --title x", "`$GH pr create` のように展開できない語が命令位置でも止める"],
  ["⑦", `bash -c '${G} -R other/evil --title x'`, "`bash -c '…'` の中の命令も止める"],
  ["⑦", `eval "${G} -R other/evil --title x"`, "`eval` の中の命令も止める"],
  ["⑦", `BASH -c "timeout 5 ${G} -R other/evil --title x"`, "大文字の `BASH -c` に前置きを重ねても止める"],
]) {
  test(`pr-guard: **${lbl}**（素通り${n}）`, () => {
    assert.ok(pg(c, PGO).stdout.includes("deny"), c.replace(/\n/g, "↵").slice(0, 60));
  });
}
//   **Unreadable is the stopping side**: an unclosed quote is matched on the raw spelling / 読めないときも止める側（引用が閉じていない形）
test("pr-guard: **`bash -c` の中身が読めなければ、伏せずに生の綴りで当てて止める**", () => {
  assert.ok(pg(`bash -c '${G} -R other/evil --title "x'`, PGO).stdout.includes("deny"));
});
//   ⑥ **From outside a tree to `-R elsewhere`**: `no_repo` used to return before the `-R` check / ⑥ 木の外から `-R 他所` へ
test("pr-guard: **木の外から `-R 他所` で立てる形も止める**（素通り⑥。落ちたのではなく判定）", () => {
  const o = pg(`${G} -R other/evil --head main`, NOTREPO).stdout;
  assert.ok(o.includes("deny") && o.includes("別のリポジトリ"), o.slice(-160));
});
test("pr-guard: **`cd 木の外 && gh pr create -R 他所` も止める**（素通り⑥。落ちたのではなく判定）", () => {
  const o = pg(`cd ${NOTREPO} && ${G} -R other/evil`, PGO).stdout;
  assert.ok(o.includes("deny") && o.includes("別のリポジトリ"), o.slice(-160));
});
//   **ready and merge from outside a tree, and every cd before the landing** (2026-12-10: `cd <scratch> && git clone … aa59 && cd aa59 &&
//   gh pr checkout 59 || … ; gh pr ready 59 -R other` landed without a record as no_repo: -R was read only on create, and only the first cd) /
//   木の外からの ready・merge と、着地より前の cd を全部読む（12-10 に記録なしの ready が no_repo で通った）
const RDY = "gh" + " pr " + "ready", MRG = "gh" + " pr " + "merge";
test("pr-guard: **木の外から `gh pr ready`・`gh pr merge` に `-R 他所` を付けた形も止める**（-R を create の段でしか読んでいなかった）", () => {
  for (const c of [`${RDY} 59 -R other/evil`, `${MRG} 59 --squash -R other/evil`, `${RDY} 59 --repo other/evil 2>&1 | head -2`]) {
    const o = pg(`cd ${NOTREPO} && git log --oneline -1; ${c}`, NOTREPO);
    assert.ok(o.stdout.includes("deny") && o.stdout.includes("別のリポジトリ") && lastRow(o) === "deny/other_repo", `${c}: ${lastRow(o)} ${o.stdout.slice(-120)}`);
  }
});
test("pr-guard: **まだ無い folder へ cd してから着地する形は、管轄外で通さず止める**（12-10 の 1 行の形。clone の先は判定のときに無い）", () => {
  const miss = join(NOTREPO, "aa59");
  const one = `cd ${NOTREPO} && rm -rf aa59 && git clone -q https://example.invalid/x aa59 && cd aa59 && ${RDY.replace("ready", "checkout")} 59 -q 2>/dev/null || git fetch -q origin pull/59/head:pr59 && git checkout -q pr59; ${RDY} 59`;
  const o = pg(one, NOTREPO);
  assert.ok(o.stdout.includes("deny") && o.stdout.includes("まだありません") && o.stdout.includes(miss) && lastRow(o) === "deny/cd_unreadable",
    `${lastRow(o)} ${o.stdout.slice(-200)}`);
  //   the same with create, and with merge / create と merge でも
  for (const g of [`${G} --title x`, `${MRG} 59`]) assert.equal(lastRow(pg(`cd aa59 && ${g}`, NOTREPO)), "deny/cd_unreadable", g);
});
test("pr-guard: **着地より前の cd は順に全部読み、最後に在る木で判じる**（最初の cd だけ読むと木の外と取り違える）。着地の後ろの cd は読まない", () => {
  //   outside, then the tree: judged in the tree (no record there: unreviewed) / 外から木へ: 木で判じる（記録が無いので unreviewed）
  const T = tmp("pgcd-");
  git(T, "init", "-q", "-b", "main");
  writeFileSync(join(T, "a.txt"), "cd\n");
  git(T, "add", "-A");
  commit(T, "-m", "cd");
  assert.equal(lastRow(pg(`cd ${NOTREPO} && cd ${T} && ${RDY} 59`, NOTREPO)), "deny/unreviewed");
  //   a missing folder after the landing is not read: out of scope as before / 着地の後ろのまだ無い folder は読まない（いままでどおり管轄外）
  assert.equal(lastRow(pg(`cd ${NOTREPO} && ${RDY} 59; cd later-made`, NOTREPO)), "skip/no_repo");
  //   a tree reached after a missing folder: judged in the tree, not stopped as unreadable / まだ無い folder の後に在る木へ: 木で判じる
  assert.equal(lastRow(pg(`cd nowhere-yet; cd ${T} && ${RDY} 59`, NOTREPO)), "deny/unreviewed");
  //   a relative cd after a missing folder is not followed from the old place (here NOTREPO/sub is a real tree) /
  //   まだ無い folder の後の相対の cd は、元の場所から辿らない（ここでは NOTREPO/sub が本物の木）
  const sub = join(NOTREPO, "sub");
  mkdirSync(sub, { recursive: true });
  git(sub, "init", "-q", "-b", "main");
  writeFileSync(join(sub, "a.txt"), "s\n");
  git(sub, "add", "-A");
  commit(sub, "-m", "s");
  assert.equal(lastRow(pg(`cd aa59 && cd sub && ${RDY} 59`, NOTREPO)), "deny/cd_unreadable");
});
//   **Substitutions, subshells and redirections before `-R` are read in the same segment** (2026-09-04; splitting at every separator
//   dropped `-R` into another segment and the record let it through; 12 regressions in b20e0a4). The same shapes with our own repo pass.
//   **A deny is read to its text**: a crash also denies / **`-R` の手前に置換・副殻・リダイレクトが在っても、同じ段で読む**。
//   同じ形で自分の repo の `-R` も当てる。**deny は文面まで見る**（落ちても deny）
for (const [lbl, t] of [
  ["プロセス置換", `${G} --body-file <(echo hi) -R {R}`],
  ["`$(…)`", `${G} --body $(cat note) -R {R}`],
  ["`$(…)` の中の `|`", `${G} --body $(cat a | head -1) -R {R}`],
  ["入れ子の `$( $( ) )`", `${G} --body $(echo $(cat note)) -R {R}`],
  ["バッククォート", `${G} --title \`date\` -R {R}`],
  ["副殻", `${G} --title x (echo y) -R {R}`],
  ["`2>&1`", `${G} --title x 2>&1 -R {R}`],
  ["`>` の後ろ", `${G} --title x > /dev/null -R {R}`],
  ["`>>` の後ろ", `${G} --title x >> log -R {R}`],
  ["`<` の後ろ", `${G} --body-file - < note -R {R}`],
  ["`&>` の後ろ", `${G} --title x &> log -R {R}`],
  ["here-string `<<<`", `${G} --body-file - <<< hi -R {R}`],
  ["`--repo`（長い形）", `${G} --title x 2>&1 --repo {R}`],
  ["`-R=`（くっついた形）", `${G} --title x 2>&1 -R={R}`],
]) {
  test(`pr-guard: **${lbl} の後ろの \`-R 他所\` も読む**（同じ段。記録あり。落ちたのではなく判定）`, () => {
    const c = t.replace("{R}", "other/evil");
    const o = pg(c, PGO).stdout;
    assert.ok(o.includes("deny") && o.includes("別のリポジトリ"), c.slice(0, 60));
  });
  test(`pr-guard: **${lbl} の後ろの \`-R\` が同じ origin なら通る**（記録あり）`, () => {
    const c = t.replace("{R}", "test-owner/test-repo");
    const o = pg(c, PGO);
    assert.ok(!o.stdout.includes("deny") && o.rows.map(dn).includes("pass/same_repo"), `${c.slice(0, 60)} ／ ${o.rows.map(dn)}`);
  });
}
//   **Negative controls**: whatever the split, what should pass passes / 陰性対照: 割り方を変えても、通るべきものは通る
test("pr-guard: **`$(…)` の中でも、短旗が同じ origin なら通る**（記録あり）", () => {
  const o = pg(`url=$(${G} -R test-owner/test-repo --title x)`, PGO);
  assert.ok(!o.stdout.includes("deny") && lastRow(o) === "pass/reviewed", lastRow(o));
});
test("pr-guard: **置換とリダイレクトの後ろの `-R` が同じ origin なら通る**（記録あり）", () => {
  const o = pg(`${G} --body $(cat note) 2>&1 -R test-owner/test-repo`, PGO);
  assert.ok(!o.stdout.includes("deny") && lastRow(o) === "pass/reviewed", lastRow(o));
});
test("pr-guard: **`2>&1 | tee` を後ろに付けても通る**（記録あり。`>` `&` `|` を割っても壊れない）", () => {
  const o = pg(`${G} --title x 2>&1 | tee log`, PGO);
  assert.ok(!o.stdout.includes("deny") && lastRow(o) === "pass/reviewed", lastRow(o));
});
test("pr-guard: **引用の中の綴りは、割り方を変えても当たらない**", () => {
  const o = pg(`echo "see ${G}" > note.md`, PGO);
  assert.ok(!o.stdout.includes("deny") && lastRow(o) === "skip/not_create", lastRow(o));
});
test("pr-guard: **木の外で `-R` が無ければ、いままでどおり管轄外**", () => {
  const o = pg(`${G} --title x`, NOTREPO);
  assert.ok(!o.stdout.includes("deny") && lastRow(o) === "skip/no_repo", lastRow(o));
});

// ---- **A space is no proxy for "is it prose"** (2026-09-03, independent review). **The PR bodies here are Japanese**, which has no spaces:
//      `--body "-Rを…"` was read as a flag. Read only when it has a repository's shape /
//      **空白は「散文かどうか」の代理指標にならない**。**この家の PR 本文は日本語**。リポジトリの形をしているときだけ読む ----
const JB = "-R" + "を渡すと上流に立つ";
//   **Measured at a flag's position** (after a boolean flag): at a value's position the next rule acts first and the proxy came back green /
//   **旗の位置に置いて測る**（真偽の旗の後ろ）。値の位置だと次の規則が先に効き、代理指標に戻しても緑だった
test("pr-guard: **日本語の本文が `-R` で始まっても旗と読まない**（空白は代理指標。**この家の本文は日本語**）", () => {
  const o = pg(`${G} --draft ${JB} --title x`, PGO);
  assert.ok(!o.stdout.includes("deny"), JB);
});
//   **At a value's position too** (the shape actually hit) / 値の位置でも通ること（実際に踏んだ形）
test("pr-guard: **`--body` の中の日本語でも止めない**（実際に踏んだ形）", () => {
  const o = pg(`${G} --body "${JB}" --title x`, PGO);
  assert.ok(!o.stdout.includes("deny") && lastRow(o) === "pass/reviewed", `${JB} ／ ${lastRow(o)}`);
});
//   **After a flag that takes a value, the word is a value** (`--body "-R"` took `--title` as its value) /
//   前の語が値を取る旗なら、この語は値である（`--body "-R"` で `--title` を値に取っていた）
test("pr-guard: **値の位置に在る `-R` を旗と読まない**（`--title` を値に取っていた）", () => {
  const o = pg(`${G} --body "-R" --title x`, PGO);
  assert.ok(!o.stdout.includes("deny") && lastRow(o) === "pass/reviewed", lastRow(o));
});
//   **Control**: `-R` after a boolean flag is a flag / 陽性対照: 真偽の旗の後ろの `-R` は旗である
test("pr-guard: **真偽の旗（`--draft`）の後ろの `-R` は旗と読む**", () => {
  assert.ok(pg(`${G} --draft -R other/evil --title x`, PGO).stdout.includes("deny"));
});
//   **`--draft=<value>` is read as gh reads it** (2026-09-05, codereview): `--draft=false` is not a draft and passed without a record.
//   **Measured with an empty review folder** (RV holds this tree's records by now) /
//   **`--draft=<値>` は gh と同じ綴りで解く。** **記録の無い置き場で見る**（ここまでで RV にこの木の記録を置いたので）
const RV_NR = tmp("pgnr-");
const pgNr = (cmd: string): Out =>
  hook({ hook_event_name: "PreToolUse", tool_name: "Bash", cwd: MAIN, tool_input: { command: cmd } }, { ...ENV_PG, MAYNAE_REVIEW_DIR: RV_NR });
test("pr-guard: **記録の無い置き場では、下書きでない create は止まり、`--draft` は通る**（この節の対照）", () => {
  const d = pgNr(`${G} --draft --title x`);
  assert.ok(pgNr(`${G} --title x`).stdout.includes("deny") && !d.stdout.includes("deny") && lastRow(d) === "pass/draft", lastRow(d));
});
for (const v of ["false", "0", "f", "F", "FALSE", "False"]) {
  test(`pr-guard: **\`--draft=${v}\` は下書きでない**（記録が要る。gh の ParseBool と同じ綴り）`, () => {
    assert.ok(pgNr(`${G} --draft=${v} --title x`).stdout.includes("deny"));
  });
}
test("pr-guard: **`-d=false` も下書きでない**（短い旗の `=` 形）", () => {
  assert.ok(pgNr(`${G} -d=false --title x`).stdout.includes("deny"));
});
for (const v of ["true", "1", "T"]) {
  test(`pr-guard: **\`--draft=${v}\` は下書き**（記録なしで通る。偽陽性を出さない）`, () => {
    const o = pgNr(`${G} --draft=${v} --title x`);
    assert.ok(!o.stdout.includes("deny") && lastRow(o) === "pass/draft", lastRow(o));
  });
}
//   **An unknown flag defaults to the stopping side** (2026-09-03): the list was flipped to "flags that take a value"; an unknown flag is
//   boolean, so the check runs. A false positive stays in the decision log, a false negative does not /
//   **未知の旗の既定は、止める側。** 名簿を「値を取る旗」に反転した。偽陽性は判定の記録に残り、偽陰性は残らない
test("pr-guard: **未知の旗の後ろの `-R` も旗と読む**（未知の既定は**止める側**）", () => {
  assert.ok(pg(`${G} --newbool -R other/evil --title x`, PGO).stdout.includes("deny"),
    "「`gh` が真偽の旗を1つ足す」だけで、別リポジトリの PR が通っていた");
});
test("pr-guard: **`--title` の値の後ろの `-R` は旗と読む**", () => {
  assert.ok(pg(`${G} --title x -R other/evil`, PGO).stdout.includes("deny"));
});
//   **Control**: another repository stops as before / 陽性対照: 別のリポジトリは、いままでどおり止まる
test("pr-guard: **`origin` と違う短旗は、いままでどおり止める**", () => {
  assert.ok(pg(G + " -R other/repo --title x", PGO).stdout.includes("deny"));
});

// ---- **Only separators outside quotes count** (2026-09-03): the stopping side read the `|` of a regex inside quotes as a pipe.
//      **Measured on a tree with no record** (a record would let `reviewed` pass and the check would assert nothing) /
//      **区切りは、引用の外のものだけ数える**。**記録の無いツリーで測る**（記録が在ると reviewed で通り、何も主張しない）----
const PGQ = tmp("pgq-");
git(PGQ, "init", "-q");
commit(PGQ, "--allow-empty", "-m", "quote-probe");
const QSHA = git(PGQ, "rev-parse", "HEAD");
test("pr-guard: **この sha の記録が置かれていない**（前提の確認。引用の節）", () => {
  assert.ok(!existsSync(join(RV, QSHA + ".json")));
});
// ---- **The gate moves from "open" to "land"** (2026-09-04): ready, merge and a create without draft stop; a draft passes /
//      **門は「立てる」から「着地」へ**。止めるのは ready・merge・下書きでない create。下書きは記録なしで通す ----
for (const [lbl, c] of [
  ["ready", "gh pr ready 12"],
  ["merge", "gh pr merge 12 --squash"],
  ["前置きした ready", "timeout 60 gh pr ready 12"],
  ["`$(…)` の中の merge", "url=$(gh pr merge 12)"],
  ["下書きでない create", `${G} --title x`],
]) {
  test(`pr-guard: **記録が無ければ ${lbl} は止める**（着地の門。落ちたのではなく判定）`, () => {
    const o = pg(c, PGQ).stdout;
    assert.ok(o.includes("deny") && o.includes("着地"), c);
  });
}
//   Strengthened: the old check also passed on an empty output; the stop itself is now asserted /
//   強めた: 旧い検査は出力が空でも通った。止めたことも見る
test("pr-guard: **拒否文が、取り下げた「マージボタン」の診断を持たない**（取り下げは門に届ける）", () => {
  const o = pg("gh pr ready 12", PGQ).stdout;
  assert.ok(o.includes("deny") && !o.includes("マージボタン"), o.slice(0, 160));
});
for (const [lbl, c] of [
  ["`--draft`", `${G} --draft --title x`],
  ["`-d`", `${G} -d --title x`],
  ["`ready --undo`（下書きに戻す）", "gh pr ready --undo 12"],
]) {
  test(`pr-guard: **記録が無くても ${lbl} は通す**（下書きは着地ではない）`, () => {
    const o = pg(c, PGQ);
    assert.ok(!o.stdout.includes("deny") && lastRow(o) === "pass/draft", `${c} ／ ${lastRow(o)}`);
  });
}
test("pr-guard: **下書きは判定の記録に `pass draft` と門の名を残す**（`x_gate`）", () => {
  const last = [...decisionLog()].reverse().find((r) => r.hook === "pr-guard") ?? {};
  assert.ok(last.rule === "draft" && last.x_gate === "ready", JSON.stringify(last).slice(0, 120));
});
test("pr-guard: **下書きでも `-R 他所` は止める**（`-R` の検査は下書きの手前）", () => {
  assert.ok(pg(`${G} --draft -R other/evil --title x`, PGQ).stdout.includes("deny"));
});
//   **A record lets the landing through too** (PGO has one) / 記録が在れば、着地も通る
for (const [lbl, c] of [["ready", "gh pr ready 12"], ["merge", "gh pr merge 12"]]) {
  test(`pr-guard: **記録が在れば ${lbl} は通る**（いまの木の中身で記録を引く）`, () => {
    const o = pg(c, PGO);
    assert.ok(!o.stdout.includes("deny") && lastRow(o) === "pass/reviewed", `${c} ／ ${lastRow(o)}`);
  });
}
test("pr-guard: **引用の外の命令は、いままでどおり止める**", () => {
  assert.ok(pg(`${G} --title x`, PGQ).stdout.includes("deny"));
});
test("pr-guard: **`&&` の後ろも、いままでどおり止める**", () => {
  assert.ok(pg(`git add -A && ${G} --title x`, PGQ).stdout.includes("deny"));
});
for (const [lbl, c] of [
  ["正規表現の選択子", "grep -c 'e\\|" + G + "' f"],
  [";", `echo "a; ${G}"`],
  ["&", `echo "a & ${G}"`],
  ["短旗の同居", "echo 'a| " + G + " -R other/repo'"],
]) {
  test(`pr-guard: **引用の中の区切り（${lbl}）で発火しない**`, () => {
    const o = pg(c, PGQ);
    assert.ok(!o.stdout.includes("deny") && lastRow(o) === "skip/not_create", `${c} ／ ${lastRow(o)}`);
  });
}

// ---- **The record's recipe does not overwrite the earlier record** (2026-09-04). One file per key: two readers of one head
//      and the later wins (one reader's note was lost). **The recipe itself is run**: ① it places ② again it stops and the first is intact
//      ③ with `READ_PRIOR=1` it adds to `notes` / **記録の処方は、先の記録を上書きしない**。**処方そのものを走らせて測る** ----
let rc = "false";
test("pr-guard: **拒否文が記録の処方を1つ持つ**（そのまま打てる形）", () => {
  //   The output is JSON: the newlines are folded into `\n`, so unfold before looking / 出力は JSON。改行を畳んでいるので、ほどいてから探す
  const m = /```\n(mkdir -p .*?)\n```/s.exec(reasonOf(pg(`${G} --title x`, PGQ).stdout));
  if (m) rc = m[1];
  assert.ok(m);
});
//   **Isolation check ② (it names the contamination by the recipe's sample text) hangs on this spelling** (2026-09-04): Keep `PH` equal to
//   the constant that check uses, so the two cannot drift apart /
//   **隔離の検査の②（処方の見本の文で汚染を名指す）は、この処方の綴りに依存する。** `PH` は②と同じ定数にする（食い違わせない）
test("pr-guard: **処方の見本の文は `<` で始まる**（隔離の検査の②が、この綴りで汚染を名指す。変えたら両方を変える）", () => {
  const ph = PH;
  assert.ok(ph === "<" && rc.includes(`'by':'${ph}`) && rc.includes(`'session':'${ph}`), `PH=${ph} ／ ${rc.slice(0, 200)}`);
});
const rcRun = (extra: Record<string, string> = {}) => spawnSync("/bin/sh", ["-c", rc], { encoding: "utf8", env: { ...process.env, ...extra } });
const RC_P = join(RV, QSHA + ".json");
let rcFirst = "";
test("pr-guard: **処方を1度打つと記録が置かれる**", () => {
  const r = rcRun();
  rcFirst = existsSync(RC_P) ? readFileSync(RC_P, "utf8") : "";
  assert.ok(r.status === 0 && existsSync(RC_P), r.stderr.slice(-200));
});
let rc2: ReturnType<typeof rcRun> | null = null;
test("pr-guard: **記録が既に在れば、処方は止まる**（読んでから足す）", () => {
  rc2 = rcRun();
  assert.ok(rc2.status !== 0);
});
test("pr-guard: **止まった回は、先の記録が無傷**（後勝ちにならない）", () => {
  assert.ok(existsSync(RC_P) && readFileSync(RC_P, "utf8") === rcFirst && rcFirst !== "");
});
test("pr-guard: **止めるとき、先の記録の中身を見せる**（2人目に1人目を読ませる）", () => {
  assert.ok(rc2 !== null && (rc2.stdout + rc2.stderr).includes("先の記録"));
});
test("pr-guard: **読んだと言えば `notes` に足す**（1人目の欄はそのまま）", () => {
  const r = rcRun({ READ_PRIOR: "1" });
  const j = (existsSync(RC_P) ? JSON.parse(readFileSync(RC_P, "utf8")) : {}) as Row;
  assert.ok(r.status === 0 && Array.isArray(j.notes) && j.notes.length === 1 && j.sha === QSHA, JSON.stringify(j).slice(0, 200));
});
test("pr-guard: **足した記録でも `reviewed` で通る**（処方が器と同じ鍵を使っている）", () => {
  const o = pg(`${G} --title x`, PGQ);
  assert.ok(!o.stdout.includes("deny") && lastRow(o) === "pass/reviewed", lastRow(o));
});
//   **The second reader is in the decision log too** (2026-09-04, independent review (c)(d)) / **2人目も判定の記録に出る**
const lastReviewed = (): Row => [...decisionLog()].reverse().find((r) => r.hook === "pr-guard" && r.rule === "reviewed") ?? {};
test("pr-guard: **`notes` に足した2人目の数を判定の記録に写す**（`x_notes`）", () => {
  assert.ok(lastReviewed().x_notes === 1, JSON.stringify(lastReviewed()).slice(0, 160));
});
test("pr-guard: **`READ_PRIOR=1` で足した事実が判定の記録に残る**（`x_read_prior`。処方が note に印を付ける）", () => {
  assert.ok(lastReviewed().x_read_prior === 1);
});
test("pr-guard: **全員の名を判定の記録に写す**（`x_by_all`。1人目|2人目）", () => {
  assert.ok(String(lastReviewed().x_by_all ?? "").split("|").length === 2);
});

// ---- **The mark is the contents' fingerprint** (2026-08-30, independent review, medium 6) / **印は中身の指紋**（独立レビューの実測。中6）----
test("pr-guard: **中身の指紋で名づけた記録でも通る**（家の流儀に揃えた）", () => {
  clearDir(RV);
  putRec(RV, CK, { key: CK, by: "試験", at: "x" });
  const o = pg(`${G} --title x`);
  assert.ok(!o.stdout.includes("deny") && lastRow(o) === "pass/reviewed" && o.rows[o.rows.length - 1].x_hit === "key", JSON.stringify(o.rows).slice(0, 200));
});
//   **A record named by sha passes as before** (older records are named by sha) / sha で名づけた記録も、いままでどおり通る
test("pr-guard: **sha で名づけた記録も通る**（古い形の記録を読めなくしない）", () => {
  unlinkSync(join(RV, CK + ".json"));
  putRec(RV, SHA, { sha: SHA, by: "試験", at: "x" });
  const o = pg(`${G} --title x`);
  assert.ok(!o.stdout.includes("deny") && lastRow(o) === "pass/reviewed" && o.rows[o.rows.length - 1].x_hit === "sha", JSON.stringify(o.rows).slice(0, 200));
});
//   **Control**: a record that is not a dict is "none", without the gate crashing. Strengthened: the old check looked for `hook_crashed` in
//   stdout, which a crash never prints; the decision log is read instead / 陽性対照: 記録が dict でないと、落ちずに「無い」と扱う。
//   強めた: 旧い検査は stdout に `hook_crashed` が無いことを見ていたが、落ちても stdout にその字は出ない。判定の記録を見る
test("pr-guard: **記録が dict でなくても落ちない**（壊れているのは記録のほう）", () => {
  putRec(RV, SHA, [{ sha: SHA }]);
  const o = pg(`${G} --title x`);
  assert.ok(o.stdout.includes("deny") && lastRow(o) === "deny/unreviewed", `${o.stdout.slice(0, 160)} ／ ${lastRow(o)}`);
});

// ---- **Count "a record written in the same context"** (2026-08-30). Two independent routes: "the recipe in the stopping text is the way
//      around". **Not stopped; counted** / **「同じ文脈で書いた記録」を数える**。**止めない。数える** ----
function withSession(sess: string, recSess: string | null, extra: Row = {}): Out {
  clearDir(RV);
  const row: Row = { sha: SHA, by: "試験", at: "x", ...extra };
  if (recSess !== null) row.session = recSess;
  putRec(RV, SHA, row);
  return pg(`${G} --title x`, MAIN, { session_id: sess });
}
function sessKind(sess: string, recSess: string | null): unknown {
  writeFileSync(LG, "");
  withSession(sess, recSess);
  const rr = decisionLog().filter((x) => dn(x) === "pass/reviewed");
  return rr.length ? rr[rr.length - 1].x_same_session : null;
}
test("pr-guard: **同じセッションが書いた記録を「same」として数える**", () => {
  assert.ok(sessKind("T-S1", "T-S1") === "same", "「読んだと書いた」と「別の文脈で読んだ」を区別しないと、**拒否の文面が渡す1行が、そのまま抜け道になる**");
});
test("pr-guard: **別のセッションが書いた記録は「other」**", () => {
  assert.ok(sessKind("T-S1", "T-S2") === "other");
});
test("pr-guard: **`session` の無い旧い記録は「unknown」**（数えるが、責めない）", () => {
  assert.ok(sessKind("T-S1", null) === "unknown", "古い形の記録は、この形である");
});
//   **Not stopped; only counted.** Strengthened: the old check ran after the "unknown" record with no session, so it never met "same" /
//   止めていないこと。強めた: 旧い検査は「unknown」の記録のまま session なしで走らせており、same の場合を通っていなかった
test("pr-guard: **same でも止めない**（まず何回そうしているかを数える）", () => {
  const o = withSession("T-S1", "T-S1");
  assert.ok(!o.stdout.includes("deny") && lastRow(o) === "pass/reviewed" && o.rows[o.rows.length - 1].x_same_session === "same",
    JSON.stringify(o.rows).slice(0, 200));
});
//   **Passed, but shown on the spot** (2026-08-30, after a reviewer's point) / **通すが、その場で見せる。**（査読の指摘を受けて）
let oSame = "";
test("pr-guard: **same のときは、その場で見える**（緑のまま隠れない）", () => {
  oSame = withSession("T-S1", "T-S1").stdout;
  assert.ok(oSame.includes("同じセッションが書いて"), oSame.slice(0, 160));
});
test("pr-guard: **見せるが、止めない**（摩擦を増やさない）", () => {
  assert.ok(oSame !== "" && !oSame.includes("deny"), oSame.slice(0, 160));
});
//   **Control**: quiet for other (not every time) / 陽性対照: other のときは黙る（毎回鳴らない）
test("pr-guard: **other のときは黙る**（雑音にしない）", () => {
  assert.ok(!withSession("T-S1", "T-S2").stdout.includes("同じセッションが書いて"));
});
test("pr-guard: **unknown のときも黙る**（古い形の記録で毎回鳴らない）", () => {
  assert.ok(!withSession("T-S1", null).stdout.includes("同じセッションが書いて"));
});

// ---- **The scope as a field** (2026-09-04): one record's `by` said "partial …" in 73 characters, the decision log cut it at 40, and the scope survived
//      only because it came first. → a boolean field `x_partial`. **The decision does not change** /
//      **範囲を、欄で持つ**。ある記録の範囲は語順の偶然で残った。→ 真偽の欄 `x_partial`。**判定は変えない** ----
function partialRow(recPartial: boolean | null, notePartials: boolean[] | null = null): Row | null {
  writeFileSync(LG, "");
  const extra: Row = {};
  if (recPartial !== null) extra.partial = recPartial;
  if (notePartials !== null) extra.notes = notePartials.map((p, i) => ({ by: "n" + i, partial: p }));
  withSession("T-S9", "T-S9", extra);
  const rr = decisionLog().filter((x) => dn(x) === "pass/reviewed");
  return rr.length ? rr[rr.length - 1] : null;
}
test("pr-guard: **部分レビューの記録を `x_partial=True` で判定の記録に出す**（範囲を語順に頼らず、欄で持つ。`by` の40字切りが範囲を消した）", () => {
  const r = partialRow(true);
  assert.ok(r !== null && r.x_partial === true, JSON.stringify(r));
});
//   **Not stopped** — right after the partial record (later the record has no field and the check would test another thing) /
//   止めていないこと。**部分の記録の直後に置く**（後ろに置くと欄の無い記録を試すことになる）
test("pr-guard: **部分レビューでも止めない**（部分の記録でも着地できる）", () => {
  const o = pg(`${G} --title x`);
  assert.ok(!o.stdout.includes("deny") && lastRow(o) === "pass/reviewed" && o.rows[o.rows.length - 1].x_partial === true, JSON.stringify(o.rows).slice(0, 200));
});
test("pr-guard: **全体レビューの記録は `x_partial=False`**（部分と区別できる）", () => {
  const r = partialRow(false);
  assert.ok(r !== null && r.x_partial === false);
});
test("pr-guard: **`partial` 欄の無い旧い記録は `x_partial=False`**（欠測を「不明」にしない。0件が2通りに読めない）", () => {
  const r = partialRow(null);
  assert.ok(r !== null && r.x_partial === false, JSON.stringify(r));
});
//   **Each reader's scope** (paired with `x_by_all`): a partial top with a full note shows a 0 / 各人の範囲を写す。top が部分でも note に全体が在れば 0
test("pr-guard: **top が部分でも、note に全体レビューが在れば `x_partial_all` に 0**（1=部分/0=全体。「全体が1人でも居るか」を読む信号）", () => {
  const r = partialRow(true, [false]);
  assert.ok(r !== null && r.x_partial === true && r.x_partial_all === "1|0", String(r?.x_partial_all));
});

// ---- **Stopped in other repositories too, on purpose**: the two neighbours narrow by `maynae.json`, other repositories have none /
//      **他所のリポジトリでも止める。これは意図である**。隣2本は `maynae.json` で絞るが、他所のリポジトリに `maynae.json` は無い ----
const FOREIGN = tmp("pgf-");
git(FOREIGN, "init", "-q");
commit(FOREIGN, "--allow-empty", "-m", "foreign-probe");
test("pr-guard: 対照のリポジトリは `maynae.json` を持たない（**隣2本なら管轄外**）", () => {
  assert.ok(!existsSync(join(FOREIGN, "maynae.json")));
});
test("pr-guard: **`maynae.json` を持たないリポジトリでも止める**（他所のリポジトリを覆うため）", () => {
  assert.ok(pg(`${G} --title x`, FOREIGN).stdout.includes("deny"), "隣2本と線が違う。**絞ると他所のリポジトリが外れる**");
});
test("pr-guard: **どこで止めたかを判定の記録に残す**（他所を止めた回数が読める）", () => {
  assert.ok(decisionLog().some((x) => dn(x) === "deny/unreviewed" && x.x_dir === basename(FOREIGN)), JSON.stringify(decisionLog().slice(-1)));
});
//   **One key, one meaning** (2026-09-03): `x_repo` held the `-R` value in one place and the folder name in another. Strengthened:
//   the old check passed with no unreviewed row at all / 同じ鍵に、2つの別のものを入れない。強めた: 旧い検査は unreviewed の行が 0 件でも通った
test("pr-guard: **止めた場所の鍵が、`-R` の値と衝突しない**（`x_dir`）", () => {
  const un = decisionLog().filter((x) => dn(x) === "deny/unreviewed");
  assert.ok(un.length > 0 && !un.some((x) => "x_repo" in x), "同じ鍵に2つの意味が入ると、判定の記録が読めなくなる");
});

// ---- pr-guard **do not land with findings left to fix first** (2026-10-11). With a new-form record (findings) and a
//      kind: repair left, stop. Only the record's JSON decides; the tool (core) is called to copy rounds and advice to the decision log (its failure
//      does not stop the landing) / pr-guard **直してからの指摘が残る記録で着地させない**（査読の輪の枝 3）。止めるかは記録の JSON だけで決め、
//      道具（芯）は判定の記録に巡・助言を写すためだけに呼ぶ ----
const L3 = tmp("l3-");
const L3W = join(L3, "w");
mkdirSync(L3W);
git(L3W, "init", "-q", "-b", "main");
writeFileSync(join(L3W, "a.py"), "old = 1\n");
git(L3W, "add", "-A");
commit(L3W, "-m", "base");
const L3SHA = git(L3W, "rev-parse", "HEAD");
const L3D = join(L3, "review");
mkdirSync(L3D);
const L3LOG = join(L3, "g.jsonl");
const L3E: Record<string, string | undefined> = { ...process.env, XDG_STATE_HOME: L3, MAYNAE_STATE_DIR: join(L3, "state"),
  MAYNAE_GUARD_LOG: L3LOG, MAYNAE_REVIEW_DIR: L3D, CLAUDE_PLUGIN_ROOT: PLUGIN, CLAUDE_PROJECT_DIR: REPO, MAYNAE_LANG: "en" };
const l3rec = (kinds: string[]): void => putRec(L3D, L3SHA, { sha: L3SHA, key: L3SHA, by: "試験", at: "x", partial: false, base: L3SHA,
  scope: { files: ["a.py"], inputs: "commit を書く人" },
  findings: kinds.map((k, i) => ({ id: "f" + i, file: "a.py", find: "old = 1", kind: k, evidence: "見せた" })) });
const l3 = (cmd: string, env = L3E): string =>
  hook({ hook_event_name: "PreToolUse", tool_name: "Bash", cwd: L3W, tool_input: { command: cmd } }, env).stdout;
const l3rows = (): Row[] => readRows(L3LOG);
test("**pr-guard: 今の木の査読の記録に kind: repair が残っていれば着地させない。allow REPAIR（引用の外）で通す**", () => {
  l3rec(["repair", "insurance"]);
  const dny = l3("gh pr merge 1 --merge");
  const alw = l3("gh pr merge 1 --merge  # allow REPAIR");
  const quoted = l3(`${G} --title x --body "allow REPAIR"`);
  assert.ok(dny.includes("still has findings that must be fixed first") && dny.includes("f0") && !alw.includes("deny")
    && quoted.includes("must be fixed first"), `止める=${dny.slice(0, 100)} ／ allow=${alw.slice(0, 80)} ／ 引用の中=${quoted.slice(0, 80)}`);
});
test("**pr-guard: allow REPAIR で通した repair の id を判定の記録に残す**（止めた行にも id と巡を写す）", () => {
  const rows = l3rows();
  //   The round needs the tool that counts rounds, which this plugin does not ship, so only the ids are checked here /
  //   巡は巡を数える道具が要り、この plugin はその道具を配らないので、ここでは id だけを見る
  assert.ok(rows.some((x) => x.rule === "allow_repair" && x.x_repair_ids === "f0")
    && rows.some((x) => x.rule === "repair_left" && x.x_repair_ids === "f0"),
    JSON.stringify(rows.slice(-4).map((x) => [x.rule, x.x_repair_ids, x.x_round])));
});
//   allow NOREVIEW over a record with repairs still copies the ids (told apart from escaping with no record) /
//   allow NOREVIEW で repair の残る記録を通った回も、repair の id を判定の記録に残す（記録が無くて逃げた回と分ける）
test("**pr-guard: allow NOREVIEW で repair の残る記録を通っても、repair の id を判定の記録に残す**", () => {
  const o = l3("gh pr merge 1 --merge  # allow NOREVIEW");
  assert.ok(!o.includes("deny") && l3rows().some((x) => x.rule === "allow_noreview" && x.x_repair_ids === "f0"), JSON.stringify(l3rows().slice(-1)));
});
//   A record without repairs passes, and the reviewed row gets the round, the advice and the count per kind. A failing tool does not stop
//   and leaves its mark / repair の無い記録は通し、reviewed の行に巡・助言・種類ごとの数を写す。道具が落ちても止めず、落ちた印を残す
let l3ok = "";
let l3broken = "";
test("**pr-guard: repair の無い新しい形の記録は通し、判定の記録に巡・助言・種類ごとの数を写す**", () => {
  l3rec(["insurance", "unpinned"]);
  l3ok = l3("gh pr merge 1 --merge");
  const core = join(L3, "brokencore");
  mkdirSync(join(core, "packages", "core", "bin"), { recursive: true });
  writeFileSync(join(core, "packages", "core", "bin", "review-rounds.ts"), 'process.stderr.write("boom\\n"); process.exit(1);\n');
  l3broken = l3("gh pr merge 1 --merge", { ...L3E, CLAUDE_PROJECT_DIR: core });
  const rv = l3rows().filter((x) => x.rule === "reviewed");
  //   Round and advice need the tool that counts rounds (not shipped here): only the count per kind is checked /
  //   巡と助言は巡を数える道具が要る（ここでは配らない）。種類ごとの数だけを見る
  assert.ok(!l3ok.includes("deny") && rv.length >= 2 && rv[rv.length - 2].x_findings === "insurance:1,unpinned:1", `${l3ok.slice(0, 80)} ／ ${JSON.stringify(rv.map((x) => [x.x_round, x.x_advice, x.x_findings]))}`);
});
test("**pr-guard: 巡を数える道具が落ちても着地は止めず、判定の記録に落ちた印を残す**（空と 0 を分ける）", () => {
  const rv = l3rows().filter((x) => x.rule === "reviewed");
  const last = rv[rv.length - 1] ?? {};
  assert.ok(!l3broken.includes("deny") && last.x_round === "" && String(last.x_round_error).includes("boom"), `${l3broken.slice(0, 80)} ／ ${JSON.stringify(last)}`);
});
//   findings present but not a list: passed, with a malformed mark (told apart from the old form) /
//   findings が在るのに list でない記録は、止めずに通し、x_findings に malformed の印を写す（古い形と見分ける）
test("**pr-guard: findings が list でない記録は止めずに通し、判定の記録に malformed の印を写す**", () => {
  putRec(L3D, L3SHA, { sha: L3SHA, key: L3SHA, by: "試験", at: "x", findings: { id: "f0", kind: "repair" } });
  const o = l3("gh pr merge 1 --merge");
  const rv = l3rows().filter((x) => x.rule === "reviewed");
  assert.ok(!o.includes("deny") && rv[rv.length - 1]?.x_findings === "malformed:1", `${o.slice(0, 80)} ／ ${JSON.stringify(rv.slice(-1))}`);
});
//   No findings field (the old form): passed, x_findings empty (not read as malformed) /
//   findings の欄が無い古い形は、止めずに通し、x_findings を空にする（malformed と読まない）
test("**pr-guard: findings の欄が無い古い形の記録は止めずに通し、判定の記録の x_findings を空にする**", () => {
  putRec(L3D, L3SHA, { sha: L3SHA, key: L3SHA, by: "試験", at: "x" });
  const o = l3("gh pr merge 1 --merge");
  const rv = l3rows().filter((x) => x.rule === "reviewed");
  assert.ok(!o.includes("deny") && rv[rv.length - 1]?.x_findings === "" && rv[rv.length - 1]?.x_round === "", `${o.slice(0, 80)} ／ ${JSON.stringify(rv.slice(-1))}`);
});

// ---- **A landing without a record stops only where review is required** (2026-12-02) /
//      **記録の無い着地を止めるのは、査読を求めた repo だけ**（2026-12-02） ----
//   No settings file and no knob: told, not stopped (a note row, the text on stdout). The settings file's "review": {"required": true}
//   stops; the knob MAYNAE_REVIEW_REQUIRED "0" wins over the file /
//   設定 file も摘みも無ければ、止めずに知らせる（note の行と、標準出力の文）。設定 file の "review": {"required": true} なら止める。
//   摘み MAYNAE_REVIEW_REQUIRED の "0" は file より先に効く
function unreviewedWith(name: string, cfg: string | null, knob: string | undefined, dflt?: string): [string, string[]] {
  const repo = join(wk, name);
  mkdirSync(repo);
  git(repo, "init", "-q");
  writeFileSync(join(repo, "a.txt"), "a\n");
  if (cfg !== null) writeFileSync(join(repo, "maynae.json"), cfg);
  git(repo, "add", "-A");
  commit(repo, "-m", "a");
  const rdir = join(wk, name + "-review");
  mkdirSync(rdir);
  const log = join(wk, name + "-g.jsonl");
  const payload = { hook_event_name: "PreToolUse", tool_name: "Bash", session_id: "T-S", cwd: repo,
    tool_input: { command: "gh pr create --title x --body y" } };
  const env: Record<string, string | undefined> = { ...process.env, MAYNAE_REVIEW_DIR: rdir, MAYNAE_GUARD_LOG: log,
    MAYNAE_STATE_DIR: join(wk, name + "-state"), CLAUDE_PROJECT_DIR: repo, MAYNAE_REVIEW_REQUIRED: knob };
  if (knob === undefined) delete env.MAYNAE_REVIEW_REQUIRED;
  if (dflt !== undefined) env.MAYNAE_REVIEW_DEFAULT = dflt;
  delete env.CLAUDE_PLUGIN_ROOT;
  const r = spawnSync(process.execPath, [GATE], { cwd: repo, input: JSON.stringify(payload), encoding: "utf8", env });
  const rows = existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).map((x) => JSON.parse(x)) : [];
  return [r.stdout, rows.map((x) => `${x.decision}_${x.rule}`)];
}
test("pr-guard: **査読を求めていない repo では、記録の無い着地を止めずに知らせる**（設定 file が無い・\"review\" が無い）", () => {
  for (const [i, cfg] of [null, "{}", JSON.stringify({ ci: {} })].entries()) {
    const [out, rows] = unreviewedWith(`nreq${i}`, cfg, undefined);
    assert.ok(!out.includes('"deny"') && rows.includes("note_unreviewed_not_required") && !rows.includes("deny_unreviewed")
      && out.includes("止めていません"), `cfg=${cfg} ／ ${out.slice(0, 160)} ／ ${rows}`);
  }
});
test("pr-guard: **設定 file の \"review\": {\"required\": true} なら、記録の無い着地を止める**（摘みの \"0\" は file より先）", () => {
  const cfg = JSON.stringify({ review: { required: true } });
  const [out, rows] = unreviewedWith("req", cfg, undefined);
  assert.ok(out.includes('"deny"') && rows.includes("deny_unreviewed"), `${out.slice(0, 160)} ／ ${rows}`);
  const [out0, rows0] = unreviewedWith("req0", cfg, "0");
  assert.ok(!out0.includes('"deny"') && rows0.includes("note_unreviewed_not_required"), `${out0.slice(0, 160)} ／ ${rows0}`);
});

//   **The default knob comes after the repo's file** (2026-12-05): a product that takes the gates in can stop by default, and a repo that
//   says "required": false is still told only. The first knob still wins over both /
//   **既定の摘みは repo の設定 file の後**（2026-12-05）。門を取り込む製品は既定で止められ、"required": false と書いた repo は知らせだけのまま。
//   最初の摘みは両方より先
test("pr-guard: **MAYNAE_REVIEW_DEFAULT の \"1\" は、設定 file の無い repo で止め、\"required\": false の repo では知らせだけ**（最初の摘みはどちらより先）", () => {
  const [out, rows] = unreviewedWith("dflt1", null, undefined, "1");
  assert.ok(out.includes('"deny"') && rows.includes("deny_unreviewed"), `${out.slice(0, 160)} ／ ${rows}`);
  const off = JSON.stringify({ review: { required: false } });
  const [outF, rowsF] = unreviewedWith("dflt1-file", off, undefined, "1");
  assert.ok(!outF.includes('"deny"') && rowsF.includes("note_unreviewed_not_required"), `${outF.slice(0, 160)} ／ ${rowsF}`);
  const [out0, rows0] = unreviewedWith("dflt1-knob0", null, "0", "1");
  assert.ok(!out0.includes('"deny"') && rows0.includes("note_unreviewed_not_required"), `${out0.slice(0, 160)} ／ ${rows0}`);
});

//   ---- The round counter found by settings (0.30.1). A copy taken in one folder deeper found nothing from a repo without the tool and
//   recorded core_missing on every landing / 巡を数える道具を設定で探す。1 段深く取り込んだ写しは、道具の無い repo から使うと見つからなかった
test("pr-guard: **巡を数える道具は設定で指せる**（project からの道を先に、次に hooks の上からの道か絶対の道）", async () => {
  const { roundsCore } = await import(GATE) as { roundsCore: (env?: NodeJS.ProcessEnv) => string | null };
  const proj = tmp("rc-proj");
  const rel = join("tools", "rounds.ts");
  mkdirSync(join(proj, "tools"), { recursive: true });
  writeFileSync(join(proj, rel), "");
  const abs = join(proj, rel);
  assert.equal(roundsCore({ CLAUDE_PROJECT_DIR: proj, MAYNAE_ROUNDS_CORE_PROJECT: rel }), abs);
  assert.equal(roundsCore({ CLAUDE_PROJECT_DIR: wk, MAYNAE_ROUNDS_CORE: abs }), abs);
  assert.equal(roundsCore({ CLAUDE_PROJECT_DIR: wk, MAYNAE_ROUNDS_CORE: join("no", "such.ts") }), null);
  assert.equal(roundsCore({ CLAUDE_PROJECT_DIR: wk }), null);
});

//   The wait of the round-counting tool in pr-guard and peer-guard is shorter than the seconds the entry cuts each gate at (a cut gate
//   counts as not stopping) (moved from vicara's wiring test, 2026-12-12) /
//   pr-guard・peer-guard が巡を数える道具を待つ秒は、受け口が門ごとに切る秒より短い（切られた門は止めない扱いになる）（vicara の配線の試験から移した、2026-12-12）
test("pr-guard: **pr-guard・peer-guard: 巡を数える道具の待ちは、dispatch が本体ごとに切る秒より短い**", () => {
  const H = join(PLUGIN, "hooks");
  const dm = readFileSync(join(H, "dispatch.mts"), "utf-8").match(/^export const PER_GUARD_TIMEOUT_MS = ([\d_]+)/m);
  const disp = dm ? Math.floor(Number(dm[1].replaceAll("_", "")) / 1000) : null;
  const body = (src: string, head: string) => { const i = src.indexOf(head); return i < 0 ? "" : src.slice(i, src.indexOf("\n}\n", i)); };
  const pgfn = body(readFileSync(join(H, "pr-guard.mts"), "utf-8"), "export function roundInfo(");
  const prfn = body(readFileSync(join(H, "peer-guard.mts"), "utf-8"), "export function reviewRound(");
  const waits: Record<string, number[]> = {
    "peer-guard": [...prfn.matchAll(/runText\(\["node", core[\s\S]*?\], (\d+)/g)].map((m) => Number(m[1])),
    "pr-guard": [...pgfn.matchAll(/spawnSync\("node"[\s\S]*?timeout: (\d+)/g)].map((m) => Number(m[1]) / 1000),
  };
  assert.ok(disp && Object.values(waits).every((w) => w.length && Math.max(...w) < disp), `dispatch=${disp} ／ 待ち=${JSON.stringify(waits)}`);
});

// ---- **A record the author wrote does not land** (2026-12-15, the owner's decision) / **本人が書いた記録では着地させない** ----
//   会話の記録の置き場を作る: <root>/proj/T-ME.jsonl と <root>/proj/T-ME/subagents/agent-*.jsonl、別のセッションは <root>/other/<sid>.jsonl
const TROOT = tmp("tr-");
const TPROJ = join(TROOT, "proj");
const TSUB = join(TPROJ, "T-ME", "subagents");
const TP = join(TPROJ, "T-ME.jsonl");
mkdirSync(TSUB, { recursive: true });
writeFileSync(TP, "{}\n");
//   記録の道具を走らせた Bash の呼び出しと、その出力の行。頼みの文の行は実物どおり content が文字列（会話の記録の形は実物で確かめた）/
//   the Bash call that runs the record tool and its output; a prompt line has string content, as in real transcripts
let useN = 0;
const callLine = (cmd: string, out: string, at = new Date()): string => {
  const id = `t${++useN}`;
  return JSON.stringify({ type: "assistant", timestamp: at.toISOString(), message: { role: "assistant", content: [{ type: "tool_use", id, name: "Bash", input: { command: cmd } }] } }) + "\n"
    + JSON.stringify({ type: "user", timestamp: at.toISOString(), message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: out }] } }) + "\n";
};
const toolLine = (_txt: string, at = new Date()): string =>
  callLine("node bin/review-record.ts --by r --session s --none", `/state/review/${SHA}.json を書いた（sha ${SHA.slice(0, 8)}・変えた file 1・指摘 0）`, at);
const promptLine = (txt: string): string =>
  JSON.stringify({ type: "user", timestamp: new Date().toISOString(), message: { role: "user", content: txt } }) + "\n";
type AC = { recSess: string; sub?: string; subName?: string; subOld?: boolean; other?: string | null; tp?: string | false; required?: string; touchAfter?: boolean };
function authorCase(o: AC): Out {
  clearDir(RV);
  for (const f of readdirSync(TSUB)) unlinkSync(join(TSUB, f));
  rmSync(join(TROOT, "other"), { recursive: true, force: true });
  putRec(RV, SHA, { sha: SHA, by: "試験", at: "x", session: o.recSess });
  const sub = join(TSUB, o.subName ?? "agent-a1.jsonl");
  writeFileSync(sub, o.sub ?? "{}\n");
  if (o.subOld) { const old = new Date(Date.now() - 3600_000); utimesSync(sub, old, old); }
  if (o.other !== undefined && o.other !== null) {
    mkdirSync(join(TROOT, "other"), { recursive: true });
    writeFileSync(join(TROOT, "other", `${o.recSess}.jsonl`), o.other);
  }
  //   記録を道具の出力の 60 秒後に書き換えた形。子の体の記録の file はさらに後まで書かれている（古い file として飛ばされないように）/
  //   the record rewritten 60 s after the tool's output; the subagent file was written later still (so it is not skipped as old)
  if (o.touchAfter) {
    const later = new Date(Date.now() + 60_000), latest = new Date(Date.now() + 120_000);
    utimesSync(join(RV, SHA + ".json"), later, later);
    utimesSync(sub, latest, latest);
  }
  writeFileSync(LG, "");
  const tp = o.tp === false ? {} : { transcript_path: o.tp ?? TP };
  return hook({ hook_event_name: "PreToolUse", tool_name: "Bash", cwd: MAIN, tool_input: { command: `${G} --title x` }, session_id: "T-ME", ...tp },
    { ...ENV_PG, MAYNAE_REVIEW_REQUIRED: o.required ?? "1" });
}
const lastAuthor = (o: Out): unknown => o.rows[o.rows.length - 1].x_author;
test("pr-guard: **本人が書いた記録（どの会話の記録の道具の出力にも鍵が無い）では着地させない**（2026-12-15）", () => {
  const o = authorCase({ recSess: "T-ME" });
  assert.equal(lastRow(o), "deny/author_record", JSON.stringify(o.rows).slice(0, 300));
  assert.ok(reasonOf(o.stdout).includes("本人"), o.stdout.slice(0, 300));
});
test("pr-guard: **子の体の会話の記録で、道具の出力に鍵が出ていれば通す**（x_author は subagent）。子の体の記録の道が渡されても同じ", () => {
  const o = authorCase({ recSess: "T-ME", sub: toolLine(`wrote ${SHA}.json`) });
  assert.equal(lastRow(o), "pass/reviewed");
  assert.equal(lastAuthor(o), "subagent");
  const fromSub = authorCase({ recSess: "T-ME", sub: toolLine(`wrote ${SHA}.json`), tp: join(TSUB, "agent-a1.jsonl") });
  assert.equal(lastRow(fromSub), "pass/reviewed");
});
test("pr-guard: **頼みの文に鍵を書いただけ・agent- で始まらない file・記録より古い file では数えない**（査読 F2a・F5・F6）", () => {
  assert.equal(lastRow(authorCase({ recSess: "T-ME", sub: promptLine(`write --none for ${SHA}`) })), "deny/author_record");
  assert.equal(lastRow(authorCase({ recSess: "T-ME", sub: toolLine(`wrote ${SHA}.json`), subName: "notes.jsonl" })), "deny/author_record");
  assert.equal(lastRow(authorCase({ recSess: "T-ME", sub: toolLine(`wrote ${SHA}.json`), subOld: true })), "deny/author_record");
  //   別の道具（ls）が見せた鍵・review-record の呼び出しでも「書いた」と言っていない出力（査読 G1・G2）/ a key shown by ls; output without "wrote"
  assert.equal(lastRow(authorCase({ recSess: "T-ME", sub: callLine("ls ~/.local/state/review/", `${SHA}.json`) })), "deny/author_record");
  assert.equal(lastRow(authorCase({ recSess: "T-ME", sub: callLine("node bin/review-record.ts --help", `usage ... ${SHA}.json`) })), "deny/author_record");
  //   「書いた」の文面ごと別の道具（cat）が見せても数えない（記録の道具を走らせた呼び出しの出力だけ）/ the whole "wrote" line shown by cat does not count
  assert.equal(lastRow(authorCase({ recSess: "T-ME", sub: callLine("cat run.log", `/state/review/${SHA}.json を書いた（sha ${SHA.slice(0, 8)}・変えた file 1・指摘 0）`) })), "deny/author_record");
  //   記録が無いときの文が見せる 1 行を、係がそのまま走らせた形も数える（査読 H1）/ the one-liner from the unreviewed message, run by the reviewer
  {
    const msgs = JSON.parse(readFileSync(join(REPO, "packages/core/data/gate_messages.json"), "utf-8"));
    const body: string = msgs["pr-guard.unreviewed"].ja;
    const one = body.slice(body.indexOf("mkdir -p"), body.indexOf("```", body.indexOf("mkdir -p")));
    assert.ok(one.includes("を書いた（sha"), "案内の 1 行が「書いた」を出していない");
    assert.equal(lastRow(authorCase({ recSess: "T-ME", sub: callLine(one, `/state/review/${SHA}.json を書いた（sha ${SHA.slice(0, 8)}）`) })), "pass/reviewed");
  }
  //   英語の出力の形も数える / the English output counts too
  assert.equal(lastRow(authorCase({ recSess: "T-ME", sub: callLine("node bin/review-record.ts --none", `Wrote /state/review/${SHA}.json (sha 1, 1 changed file(s), 0 finding(s))`) })), "pass/reviewed");
});
test("pr-guard: **係の道具の出力より後に記録の file が変わっていれば止める**（親の上書き。査読 F2b）", () => {
  assert.equal(lastRow(authorCase({ recSess: "T-ME", sub: toolLine(`wrote ${SHA}.json`), touchAfter: true })), "deny/author_record");
});
test("pr-guard: **別のセッションの記録は、その会話の記録の道具の出力に鍵が出ていれば通し、名だけ・無い・道に使えない名は止める**（査読 F3）", () => {
  const ok = authorCase({ recSess: "T-OTHER", other: toolLine(`wrote ${SHA}.json`) });
  assert.equal(lastRow(ok), "pass/reviewed");
  assert.equal(lastAuthor(ok), "other_session");
  assert.equal(lastRow(authorCase({ recSess: "T-OTHER", other: "{}\n" })), "deny/author_record");
  assert.equal(lastRow(authorCase({ recSess: "T-OTHER" })), "deny/author_record");
  assert.equal(lastRow(authorCase({ recSess: "../proj/T-ME", other: null })), "deny/author_record");
});
test("pr-guard: **会話の記録の道が無いハーネスでは判じず、今までどおり通して unknown と数える**・査読を求めない repo では止めない", () => {
  const o = authorCase({ recSess: "T-ME", tp: false });
  assert.equal(lastRow(o), "pass/reviewed");
  assert.equal(lastAuthor(o), "unknown");
  assert.equal(lastRow(authorCase({ recSess: "T-ME", required: "0" })), "pass/reviewed");
});

// ---- **`gh pr merge --admin` lands past the branch protection** (2026-12-20) / 枝の保護を飛ばす合流 ----
//   A public repo's main requires its checks, but the admin override is kept and an AI session's gh key holds the admin's rights. A
//   review record does not make `--admin` safe, so it stops with a record, outside a tree, and with any `allow` word /
//   公開の repo の main は check を必須にしているが、管理者の上書きは残してあり、AI のセッションの gh の鍵は管理者の権限を持つ。査読の記録があっても
//   `--admin` は安全にならないので、記録があっても・木の外でも・どの `allow` の語があっても止める
const MG = "gh" + " pr " + "mer" + "ge";
const RD = "gh" + " pr " + "rea" + "dy";
/** One landing with a review record of the main tree's contents in place; the last decision / 主の木の中身の記録を置いて 1 回着地させ、最後の判定 */
function adminCase(cmd: string, cwd = MAIN): [string, string] {
  clearDir(RV);
  putRec(RV, CK, { by: "peer", session: "T-OTHER", at: "x" });
  putRec(RV, SHA, { by: "peer", session: "T-OTHER", at: "x" });
  const o = pg(cmd, cwd);
  return [lastRow(o), reasonOf(o.stdout)];
}
test("pr-guard: **`gh pr merge --admin` は記録があっても止める**: 旗の位置・`=true`・包みの中・ほかの着地の後", () => {
  for (const cmd of [
    `${MG} 5 --admin`, `${MG} --admin 5 --squash`, `${MG} 5 --admin=true`, `${MG} 5 --squash --delete-branch --admin`,
    `bash -c '${MG} 5 --admin'`, `${RD} 5 && ${MG} 5 --admin`, `cd ${MAIN} && ${MG} 5 --admin`,
    //   A value flag whose value is a value flag: `--admin` after it is a flag, as gh reads it (review A4) /
    //   値の旗の値が値の旗の綴り: その後の `--admin` は旗（gh と同じ読み。査読 A4）
    `${MG} 5 -t -b --admin`, `${MG} 5 --body --body --admin`,
    //   Flags between gh, pr and merge (review A5) / gh・pr・merge の間の旗（査読 A5）
    `gh -R o/r pr ${"mer" + "ge"} 5 --admin`, `gh pr -R o/r ${"mer" + "ge"} 5 --admin`,
  ]) {
    const [row, why] = adminCase(cmd);
    assert.equal(row, "deny/admin_merge", cmd);
    assert.ok(why.includes("`gh pr merge --admin` は止めます") && why.includes("GitHub の PR の画面"), `${cmd} → ${why.slice(0, 160)}`);
  }
});
test("pr-guard: **`gh pr merge --admin` は木の外・`allow` の語・読めない命令でも止める**", () => {
  for (const [cmd, cwd] of [
    [`${MG} 5 --admin -R o/r`, NOTREPO], [`${MG} 5 --admin allow NOREVIEW`, MAIN], [`${MG} 5 --admin # allow REPAIR`, MAIN],
    [`${MG} 5 --admin --body 'x`, MAIN],
    [`gh -R o/r pr ${"mer" + "ge"} 5 --admin --body 'x`, MAIN],
  ] as [string, string][]) assert.equal(adminCase(cmd, cwd)[0], "deny/admin_merge", cmd);
});
test("pr-guard: **`--admin` の無い合流・値の中の `--admin`・`--admin=false`・データの中の綴りは admin で止めない**", () => {
  for (const cmd of [`${MG} 5 --squash`, `${MG} 5 --auto --squash`, `${MG} 5 --body --admin`, `${MG} 5 --subject "--admin"`,
    `${MG} 5 --admin=false`, `echo "${MG} 5 --admin"`, `${RD} 5`]) {
    const [row] = adminCase(cmd);
    assert.notEqual(row, "deny/admin_merge", cmd);
  }
  assert.equal(adminCase(`${MG} 5 --squash`)[0], "pass/reviewed");
  assert.equal(adminCase(`${MG} 5 --body --admin`)[0], "pass/reviewed");
});
//   2026-12-21 (review B3, B4): only a gh that runs as the step's command is read; `--admin=<true>` before merge is a flag to gh /
//   2026-12-21（査読 B3・B4）: 段の命令として走る gh だけを読む。merge の前の `--admin=<真>` も gh には旗
const MW = "mer" + "ge";
test("pr-guard: **段の命令として走る gh の合流だけを admin で止める**（査読 B3）: 走らせ役・改行・`$(…)` の中は読む", () => {
  for (const cmd of [`timeout 9 ${MG} 5 --admin`, `X=1 env -u Y ${MG} 5 --admin`, `echo x\n${MG} 5 --admin`, `echo $(${MG} 5 --admin)`,
    `if ${MG} 5 --admin; then echo; fi`, `${MG} 5 $(echo --admin)`, `echo 5 | xargs -n1 ${MG} --admin`,
    `bash -c "${MG} 5 $(echo --admin)"`,
    //   review C1: any word but a data reader may run gh / 査読 C1: データを読む命令のほかの語は gh を走らせうる
    `ssh amate ${MG} 5 --admin`, `watch -n 9 ${MG} 5 --admin`, `doas ${MG} 5 --admin`, `npx ${MG} 5 --admin`,
    //   review C2: a body still holding this command's `$(…)` / 査読 C2: この命令の `$(…)` が残る本文
    `bash -c "$(echo ${MG} 5 --admin)"`]) {
    assert.equal(adminCase(cmd)[0], "deny/admin_merge", cmd);
  }
});
test("pr-guard: **gh の命令でない段の語・merge でない子の命令は admin で止めない**（査読 B3）", () => {
  for (const cmd of [`grep -n -e gh -e pr -e ${MW} -e --admin docs/x.md`, `git log --grep gh --grep pr --grep ${MW} --admin`,
    `gh pr list --label ${MW} --admin`, `grep -c "gh pr ${MW} --admin" a.txt`,
    `gh search code -- pr ${MW} --admin`, `git log --grep gh pr ${MW} --admin`]) {
    assert.notEqual(adminCase(cmd)[0], "deny/admin_merge", cmd);
  }
});
test("pr-guard: **merge の前の `--admin=<真>` も止める**（査読 B4）", () => {
  for (const cmd of [`gh pr --admin=true ${MW} 5`, `gh --admin=true pr ${MW} 5`, `gh pr --admin=1 ${MW} 5 --squash`]) {
    assert.equal(adminCase(cmd)[0], "deny/admin_merge", cmd);
  }
  assert.notEqual(adminCase(`gh pr --admin=false ${MW} 5`)[0], "deny/admin_merge");
});

// ---- **The owner's words that allowed a merge are kept** (2026-12-24, counted only) / **合流を許したオーナーの言葉を残す**（数えるだけ） ----
const APD = tmp("ap-");
const APS = "0a1b2c3d-1111-4222-8333-444455556666";
/** A line of the transcript; by default one the person typed / 会話の記録の 1 行。既定は人が打った行 */
const typed = (text: string, over: Record<string, unknown> = {}): string => JSON.stringify({ type: "user", timestamp: "2026-12-24T09:34:00.000Z",
  origin: { kind: "human" }, promptSource: "typed", message: { role: "user", content: text }, ...over }) + "\n";
/** One merge with the review record in place: [every row of this gate, what was kept, stdout] / 査読の記録を置いて 1 回合流: [判定の行, 残した物, 標準出力] */
function approvalCase(cmd: string, lines: string | null, o: { other?: string; required?: string; noRec?: boolean; dir?: string } = {}): [string[], Record<string, unknown> | null, Out] {
  clearDir(RV); clearDir(APD);
  if (!o.noRec) { putRec(RV, CK, { by: "peer", session: "T-OTHER", at: "x" }); putRec(RV, SHA, { by: "peer", session: "T-OTHER", at: "x" }); }
  rmSync(join(TROOT, "other"), { recursive: true, force: true });
  if (o.other !== undefined) { mkdirSync(join(TROOT, "other"), { recursive: true }); writeFileSync(join(TROOT, "other", `${APS}.jsonl`), o.other); }
  if (lines !== null) writeFileSync(TP, lines);
  writeFileSync(LG, "");
  const out = hook({ hook_event_name: "PreToolUse", tool_name: "Bash", cwd: MAIN, tool_input: { command: cmd }, session_id: "T-ME",
    ...(lines === null ? {} : { transcript_path: TP }) }, { ...ENV_PG, MAYNAE_REVIEW_REQUIRED: o.required ?? "0", MAYNAE_APPROVAL_DIR: o.dir ?? APD });
  const kept = readdirSync(APD);
  return [out.rows.map((r) => `${r.decision}/${r.rule}`), kept.length ? { file: kept.join(), ...JSON.parse(readFileSync(join(APD, kept[0]), "utf8").trim().split("\n").pop()!) } : null, out];
}
const YES = "査読で直す指摘が 0 件になったら合流まで進めてよいです";
const named = (w: string, tail = `${MG} 5 --squash`): string => `MAYNAE_APPROVAL='${w}' ${tail}`;
test("pr-guard: **合流の前に指した言葉が、人の打った行に在れば、行と時刻と HEAD を手元に残す**", () => {
  const [rows, kept, out] = approvalCase(named("指摘が 0 件になったら合流まで"), typed("進捗は？") + typed(YES));
  assert.deepEqual(rows, ["note/approval_found", "pass/reviewed"]);
  assert.equal(kept!.pr, "5"); assert.equal(kept!.head, SHA); assert.equal(kept!.line, YES);
  assert.equal(kept!.approved_at, "2026-12-24T09:34:00.000Z"); assert.equal(kept!.session, "T-ME");
  assert.match(String(kept!.file), /-5\.jsonl$/);
  const note = JSON.parse(out.stdout).hookSpecificOutput.additionalContext as string;
  assert.ok(note.includes("2026-12-24T09:34:00.000Z") && note.includes(SHA.slice(0, 12)), note);
  assert.ok(!note.includes("合流まで進めて"), note);   // the words are not handed on for the PR / 言葉は PR に載せる側へ渡さない
});
test("pr-guard: **人の打った行でない所の言葉は、許しと数えない**: 便・知らせ・受け入れた候補・要約・道具の結果・子の体・自分の文", () => {
  const w = "指摘が 0 件になったら合流まで";
  for (const [what, line] of [["ほかの会話の便", typed(YES, { origin: { kind: "peer" } })], ["origin の無い行", typed(YES, { origin: undefined, x: "human" })],
    ["受け入れた候補", typed(YES, { promptSource: "suggestion_accepted" })], ["meta", typed(YES, { isMeta: true })], ["要約", typed(YES, { isCompactSummary: true })],
    ["道具の結果", typed(YES, { toolUseResult: "x" })], ["子の体", typed(YES, { isSidechain: true })],
    ["貼った文", typed(`これを読んで\n<pasted_content id="a1">\n${YES}\n</pasted_content id="a1">\nどう思う？`)], ["閉じていない貼り付け", typed(`<pasted_content>${YES}`)],
    ["貼った文の中の札", typed(`<pasted_content id="a">便 <pasted_content id="b">x</pasted_content id="b"> </pasted_content> ${YES} </pasted_content id="a">`)],
    ["自分の文", JSON.stringify({ type: "assistant", x: "human", message: { role: "assistant", content: [{ type: "text", text: YES }] } }) + "\n"],
    ["知らせの添え物", JSON.stringify({ type: "attachment", x: "human", attachment: { type: "queued_command", prompt: YES, origin: { kind: "task-notification" } } }) + "\n"]] as const) {
    const [rows, kept] = approvalCase(named(w), typed("進捗は？") + line);
    assert.deepEqual([rows, kept], [["note/approval_not_found", "pass/reviewed"], null], what);
  }
});
test("pr-guard: **ターンの途中に人が送った言葉も、許しとして残す**（添え物の行）", () => {
  const [rows, kept] = approvalCase(named("合流まで進めてよい"), JSON.stringify({ type: "attachment", timestamp: "2026-12-24T09:00:00.000Z",
    attachment: { type: "queued_command", prompt: YES, origin: { kind: "human" } } }) + "\n");
  assert.deepEqual(rows, ["note/approval_found", "pass/reviewed"]); assert.equal(kept!.line, YES);
});
test("pr-guard: **同じ言葉が何度も在れば、最後の行を残す**。空白と全角の違いは揃えて探す", () => {
  const [, kept] = approvalCase(named("指摘が ０ 件"), typed(`1 回目 ${YES}`, { timestamp: "2026-12-23T00:00:00.000Z" }) + typed("直す指摘が  0\n件なら合流"));
  assert.equal(kept!.approved_at, "2026-12-24T09:34:00.000Z");
});
test("pr-guard: **4 字に満たない言葉は、行の全体と同じときだけ数える**", () => {
  assert.equal(approvalCase(named("よい"), typed(YES))[0][0], "note/approval_not_found");
  assert.equal(approvalCase(named("OK"), typed("OK"))[0][0], "note/approval_found");
});
test("pr-guard: **指していない合流・見つからない合流・記録の読めない合流は、数えるだけで止めず、知らせも出さない**", () => {
  for (const [cmd, lines, want] of [[`${MG} 5 --squash`, typed(YES), "approval_missing"], [named("言っていない言葉です"), typed(YES), "approval_not_found"],
    [named("合流まで進めてよい"), null, "approval_unread"], [named(`${APS}:合流まで進めてよい`), typed(YES), "approval_unread"]] as const) {
    const [rows, kept, out] = approvalCase(cmd, lines);
    assert.deepEqual([rows, kept, out.stdout], [[`note/${want}`, "pass/reviewed"], null, ""], want);
  }
});
test("pr-guard: **許しの記録を残せなくても、合流は止めない**", () => {
  const blocked = join(wk, "ap-file"); writeFileSync(blocked, "x");
  const [rows, , out] = approvalCase(named("合流まで進めてよい"), typed(YES), { dir: join(blocked, "sub") });
  assert.deepEqual([rows, out.stdout], [["note/approval_unread", "pass/reviewed"], ""]);
});
test("pr-guard: **別の会話の許しは、会話の id を付けて指せる**（この機械の会話の記録から探す）", () => {
  const [rows, kept] = approvalCase(named(`${APS}:合流まで進めてよい`), typed("進捗は？"), { other: typed(YES) });
  assert.deepEqual(rows, ["note/approval_found", "pass/reviewed"]); assert.equal(kept!.session, APS);
});
test("pr-guard: **合流のほか（ready・create・見るだけ）と、止めた合流は、許しを数えない**", () => {
  for (const cmd of [named(YES, `${RD} 5`), named(YES, `${G} --title x`), named(YES, "gh pr view 5"), `echo "${MG} 5"`])
    assert.ok(!approvalCase(cmd, typed(YES))[0].some((r) => r.includes("approval")), cmd);
  const [rows, kept] = approvalCase(named("合流まで進めてよい"), typed(YES), { noRec: true, required: "1" });
  assert.deepEqual([rows, kept], [["deny/unreviewed"], null]);
});
test("pr-guard: **1 つの命令に着地が 2 つ在れば、言葉を指した合流の PR の番号で、合流ごとに残す**", () => {
  const [a, kept] = approvalCase(`${RD} 7 && ${named("合流まで進めてよい")}`, typed(YES));
  assert.equal(kept!.pr, "5"); assert.match(String(kept!.file), /-5\.jsonl$/); assert.ok(a.includes("note/approval_found"));
  const [b, k2] = approvalCase(`${MG} 4 && ${named("合流まで進めてよい")}`, typed(YES));
  assert.deepEqual(b.filter((r) => r.includes("approval")), ["note/approval_missing", "note/approval_found"]); assert.equal(k2!.pr, "5");
  for (const cmd of [`echo ${named(YES)}`, named(YES, `${MG} 5 --disable-auto`), named(YES, `${MG} --help`)])
    assert.ok(!approvalCase(cmd, typed(YES))[0].some((r) => r.includes("approval")), cmd);
});
test("pr-guard: **合流の番号は、その段の語から読む**。転送の数・本文の区切りの字・旗の値を番号と取り違えない", () => {
  for (const [tail, want] of [["--squash 2>&1 | tail -3", ""], [`-b "it's; fine" 5`, "5"], ["5 > out.txt 2> err.txt", "5"], ["-R o/r2 5 --squash 2>&1", "5"]] as const) {
    const [rows, kept] = approvalCase(named("合流まで進めてよい", `${MG} ${tail}`), typed(YES));
    assert.ok(rows.includes("note/approval_found"), tail); assert.equal(kept!.pr, want, tail);
    if (tail.startsWith("-R")) assert.equal(kept!.repo, "o/r2");
  }
});
test("pr-guard: **丸括弧や `$( )` の中・空の本文・転送の後でも、PR の番号はその合流の段の語だけから読む**", async () => {
  const { merges } = await import(GATE) as { merges: (cmd: string) => { named: string; sel: string }[] };
  const go = (cmd: string): unknown[] => merges(cmd).map((m) => [m.named, m.sel]);
  for (const cmd of [`(${MG} --squash; sleep 5)`, `(cd x && ${MG} --squash && gh pr view 7)`, `x=$(${MG} --squash; echo 7)`, `(${MG} --squash || echo 7)`,
    `(${MG} --squash); sleep 7`, `(${MG} --squash & sleep 5)`, `(${MG}\nsleep 5)`,
    `(${MG} --squash)2>&1`, `(${MG} --squash)>out`, `# don't stop\n${MG} --squash && echo 'done'`]) assert.deepEqual(go(cmd), [["", ""]], cmd);
  for (const cmd of [`${MG} --body "" 5`, `${MG} -b '' 5 --squash`, `(${MG} -b ";" 5; sleep 3)`, `${MG} --subject "a; b" 5`, `${MG} 5 > out; sort 5>o`, `${MG} 5 2> err`, `${MG} "5"`,
    `# don't stop\necho hi; ${MG} 5 && echo 'done'`, `echo it\\'s; ${MG} 5; echo 'x'`, `(${MG} -b \\; 5)`, `${MG} -t $'it\\'s; x' 5`, `(${MG} 5)>out`, `${MG} -b "say \\"a; b\\"" 5`])
    assert.deepEqual(go(cmd), [["", "5"]], cmd);
  assert.deepEqual(go(`(MAYNAE_APPROVAL='a; b' ${MG} 5; MAYNAE_APPROVAL='c' ${MG} 6)`), [["a; b", "5"], ["c", "6"]]);
});
test("pr-guard: **長い記録も後ろから読み、長い行は当たった所の前後を残す**。打ち直しても前の行は消えない", () => {
  const pad = JSON.stringify({ type: "assistant", message: { content: "あ".repeat(1 << 20) } }) + "\n";       // 3 MB a line, 8 MB a read / 1 行 3 MB、1 回に読むのは 8 MB
  const after = `{"x":"${"x".repeat((1 << 23) - 5000 - 9)}"}\n`;       // the read starts 5000 bytes before this, inside the owner's line / 読みの境は、許しの行の途中に来る
  const [rows, kept] = approvalCase(named("合流まで進めてよい"), pad.repeat(2) + typed("x".repeat(5000) + YES + "y".repeat(5000)) + after);
  assert.equal(rows[0], "note/approval_found"); assert.ok(String(kept!.line).includes(YES) && String(kept!.line).length < 2100);
  hook({ hook_event_name: "PreToolUse", tool_name: "Bash", cwd: MAIN, tool_input: { command: named("合流まで進めてよい") }, session_id: "T-ME", transcript_path: TP },
    { ...ENV_PG, MAYNAE_REVIEW_REQUIRED: "0", MAYNAE_APPROVAL_DIR: APD });
  assert.equal(readFileSync(join(APD, String(kept!.file)), "utf8").trim().split("\n").length, 2);
});
test("pr-guard: **査読を求めない repo の合流・`allow NOREVIEW` の合流でも、許しを残す**", () => {
  const a = approvalCase(named("合流まで進めてよい"), typed(YES), { noRec: true });
  assert.deepEqual(a[0], ["note/approval_found", "note/unreviewed_not_required"]);
  assert.ok(a[2].stdout.includes("査読の記録がありません") && a[2].stdout.includes("2026-12-24T09:34:00.000Z"), a[2].stdout);
  assert.deepEqual(approvalCase(`${named("合流まで進めてよい")} # allow NOREVIEW`, typed(YES), { noRec: true, required: "1" })[0], ["note/approval_found", "pass/allow_noreview"]);
});

// ---- a PR that only records mutation results is checked by the gate itself (2026-12-30, until 2027-01-11) /
//      変異試験の結果だけの PR は、門が自分で照らす（2026-12-30、2027-01-11 まで） ----
type Words = Record<string, string>;
const RF = ".vicara/ledger/mutation_results.json";
/** The results file as the workflow writes it, with the counts taken from the words / workflow が書く形の結果の file。数は語から数える */
function resultsText(commitSha: string, words: Words, over: Row = {}, top: Row = {}): string {
  const v = Object.values(words), of = (w: string): number => v.filter((x) => x === w).length;
  const red = of("red"), survived = of("survived"), equivalent = of("equivalent");
  return JSON.stringify({ last_full_run: { date: "2026-12-29", commit: commitSha, targets: v.length, red, survived, equivalent,
    not_judged: v.length - red - survived - equivalent, ...over }, results: words, ...top }, null, 1) + "\n";
}
type Made = { older?: boolean; was?: Words; now?: Words; targets?: number; over?: Row; top?: Row; ranOn?: string; also?: (repo: string) => void;
  baseAlso?: (repo: string) => void; fresh?: boolean };
/** A repo whose HEAD is a results PR on top of origin/main: [folder, HEAD] / origin/main の上に、結果の PR の commit が 1 つ載った木 */
function resultsRepo(o: Made = {}): [string, string] {
  const r = tmp("res-"), put = (name: string, text: string): void => { mkdirSync(dirname(join(r, name)), { recursive: true }); writeFileSync(join(r, name), text); };
  const now = o.now ?? { a: "red", b: "red", c: "red" };
  git(r, "init", "-q", "-b", "main");
  git(r, "remote", "add", "origin", "https://github.com/main-owner/main-repo.git");
  put("a.txt", "A\n");
  put(".vicara/ledger/mutations.json", JSON.stringify(Array.from({ length: o.targets ?? Object.keys(now).length }, (_, i) => ({ file: "a.txt", find: `x${i}` }))));
  git(r, "add", "-A");
  commit(r, "-m", "first");
  const first = git(r, "rev-parse", "HEAD");
  put("a.txt", "A2\n");
  git(r, "add", "-A");
  commit(r, "-m", "second");
  if (!o.fresh) put(RF, resultsText(git(r, "rev-parse", "HEAD"), o.was ?? { a: "red", b: "red" }));
  else put("b.txt", "B\n");
  git(r, "add", "-A");
  commit(r, "-m", "main");
  const from = git(r, "rev-parse", "HEAD");
  git(r, "checkout", "-qb", "results");
  put(RF, resultsText(o.older ? first : o.ranOn ?? from, now, o.over, o.top));
  o.also?.(r);
  git(r, "add", "-A");
  commit(r, "-m", "Record the mutation run");
  const head = git(r, "rev-parse", "HEAD");
  if (o.baseAlso) {
    git(r, "checkout", "-q", "main");
    o.baseAlso(r);
    git(r, "add", "-A");
    commit(r, "-m", "later");
  }
  git(r, "update-ref", "refs/remotes/origin/main", "main");
  git(r, "checkout", "-q", "results");
  return [r, head];
}
//   The stand-in gh: the PR's view for the check, the HEAD for the older question / 偽の gh: 照らしには PR の中身、前からの問いには HEAD を返す
const RBIN = tmp("rbin-");
writeFileSync(join(RBIN, "gh"), '#!/bin/sh\ncase " $* " in *comments*) sleep "${FAKE_SLOW:-0}"; printf "%s\\n" "$FAKE_PR";; *) : > "$FAKE_ASKED"; printf "%s\\n" "$FAKE_PR_HEAD";; esac\n');
chmodSync(join(RBIN, "gh"), 0o755);
/** Land it with no review record, on a given day / 記録の無いまま、決めた日に着地させる */
function landResults(repo: string, head: string, pr: Row, cmd = "gh pr merge 5 --squash", day = "2026-12-30T10:00:00+09:00", used = 0, slow = "0"): { row: Row; last: string; why: string } {
  const d = tmp("resrun-"), clock = join(d, "clock.mjs");
  //   The gate's own clock: `used` ms have gone once the first gh has answered / 門の中の時計: 1 回目の gh が答えたら used ミリ秒たっている
  writeFileSync(clock, `import { existsSync } from "node:fs";\nconst t = ${Date.parse(day)}; Date.now = () => t;\n`
    + `performance.now = () => existsSync(${JSON.stringify(join(d, "asked"))}) ? ${used} : 0;\n`);
  const view = { headRefOid: head, baseRefName: "main", author: { is_bot: true, login: "app/github-actions" }, comments: [], ...pr };
  const o = hook({ hook_event_name: "PreToolUse", tool_name: "Bash", cwd: repo, tool_input: { command: cmd } }, { ...ENV_PG,
    PATH: RBIN + ":" + process.env.PATH, FAKE_PR_HEAD: head, FAKE_ASKED: join(d, "asked"), FAKE_SLOW: slow, FAKE_PR: JSON.stringify(view), MAYNAE_REVIEW_DIR: join(d, "rv"), MAYNAE_GUARD_LOG: join(d, "g.jsonl"),
    //   Added to what is there: vicara counts the passed branches with its own --import / 足す。前からの物を消すと、vicara が通った枝を数えられない
    NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import=${clock}`.trim() });
  return { row: o.rows[o.rows.length - 1], last: lastRow(o), why: reasonOf(o.stdout) };
}
const lineIn = (why: string): string => why.split("\n").map((x) => x.trim()).find((x) => x.startsWith("Mutation results check: ")) ?? "";

test("pr-guard: **変異試験の結果だけの PR は、照らしの 1 行が PR のコメントに在れば、査読の記録なしで着地できる**。無ければ止めて、貼る 1 行を見せる", () => {
  const [r, head] = resultsRepo();
  for (const cmd of ["gh pr merge 5 --squash", "gh pr ready 5"]) {
    const no = landResults(r, head, {}, cmd), line = lineIn(no.why);
    assert.equal(no.last, "deny/results_comment", cmd);
    assert.ok(line.includes(`HEAD ${head}`) && line.includes("targets 2 -> 3, red 2 -> 3, not judged 0 -> 0, differences 0"), line);
    assert.equal(landResults(r, head, { comments: [{ body: `見ました\r\n${line}\r\n` }] }, cmd).last, "pass/results_checked", cmd);
    //   Another HEAD's line, or a line with something after it, is not it / 別の HEAD の行や、後ろに字の付いた行は、その行ではない
    for (const body of [line.replace(head, "e".repeat(40)), `${line} ?`]) assert.equal(landResults(r, head, { comments: [{ body }] }, cmd).last, "deny/results_comment", body);
  }
});
test("pr-guard: **結果の file のほかに 1 つでも変わる PR・結果の file を足す PR・下書きでない create は、照らさずに査読の記録を求める**", () => {
  const also = (name: string) => (r: string): void => writeFileSync(join(r, name), "B\n");
  for (const o of [{ also: also("a.txt") }, { also: also("new.txt") }, { also: (r: string) => unlinkSync(join(r, "a.txt")) }, { fresh: true },
    { also: (r: string) => chmodSync(join(r, RF), 0o755) }] as Made[]) {
    const [r, head] = resultsRepo(o), g = landResults(r, head, {});
    assert.deepEqual([g.last, g.row.x_results], ["deny/unreviewed", ""]);
  }
  //   A submodule's new commit is a change too, even where the repo says to ignore it / submodule の新しい commit も変更。repo が無視と決めていても
  const [m, mh] = resultsRepo({ also: (x) => { git(x, "config", "diff.ignoreSubmodules", "all"); git(x, "update-index", "--add", "--cacheinfo", `160000,${"1".repeat(40)},sub`);
    mkdirSync(join(x, "sub")); } });
  assert.ok(git(m, "ls-tree", mh, "sub").startsWith("160000"));
  assert.deepEqual([landResults(m, mh, {}).last, landResults(m, mh, {}).row.x_results], ["deny/unreviewed", ""]);
  const [r, head] = resultsRepo();
  assert.deepEqual([landResults(r, head, {}, G + " --title x").last], ["deny/unreviewed"]);
});
test("pr-guard: **結果が前と食い違えば、理由を言って止める**: 数の合計・台帳の的の数・赤でない的・判定できない的の増え・本線の新しい結果・読めない file", () => {
  const R3 = { a: "red", b: "red", c: "red" };
  const cases: [Made, string][] = [
    [{ over: { targets: 4 } }, "counts"], [{ over: { red: 2 } }, "counts"], [{ over: { survived: 1 } }, "counts"],
    [{ over: { equivalent: 1 } }, "counts"], [{ over: { not_judged: 1 } }, "counts"],
    [{ targets: 4 }, "targets"], [{ targets: 0, now: {} }, "targets"],
    [{ now: { ...R3, b: "survived" } }, "not_red"], [{ now: { ...R3, c: "equivalent" } }, "not_red"],
    [{ was: { a: "not_judged:timeout" }, now: { a: "red", b: "not_judged:timeout" } }, "not_red"],
    [{ now: { ...R3, c: "not_judged:timeout" } }, "not_red,more_not_judged"],
    [{ baseAlso: (r) => writeFileSync(join(r, RF), resultsText("0".repeat(40), R3)) }, "base_moved"],
    [{ older: true }, "older_run"], [{ ranOn: "main" }, "unread"], [{ ranOn: "d".repeat(40) }, "unread"], [{ top: { note: "x" } }, "unread"],
  ];
  for (const [o, want] of cases) {
    const [r, head] = resultsRepo(o), g = landResults(r, head, {});
    assert.deepEqual([g.last, g.row.x_results], ["deny/unreviewed", want]);
    assert.ok(g.why.includes(`理由: \`${want}\``), g.why.slice(0, 200));
    for (const w of want.split(",")) assert.ok(g.why.includes(` ${w}: `), `no words for ${w}`);
  }
});
test("pr-guard: **前と同じ赤でない的・本線のほかの file の新しい commit では、食い違いとしない**", () => {
  const was = { a: "red", b: "equivalent", c: "not_judged:timeout" };
  for (const o of [{ was, now: { ...was, d: "red" } }, { baseAlso: (r: string) => writeFileSync(join(r, "a.txt"), "C\n") }] as Made[]) {
    const [r, head] = resultsRepo(o);
    assert.equal(landResults(r, head, {}).last, "deny/results_comment");
  }
});
test("pr-guard: **workflow が開いた PR でない・HEAD や土台が違う・PR を読めないときは、コメントに 1 行が在っても査読の記録を求める**", () => {
  const [r, head] = resultsRepo(), comments = [{ body: lineIn(landResults(r, head, {}).why) }];
  assert.equal(landResults(r, head, { comments }).last, "pass/results_checked");
  for (const pr of [{ author: { is_bot: false, login: "app/github-actions" } }, { author: { is_bot: true, login: "app/other" } }, { author: null },
    { headRefOid: "e".repeat(40) }, { baseRefName: "next" }] as Row[]) {
    const g = landResults(r, head, { comments, ...pr });
    assert.deepEqual([g.last, g.row.x_results], ["deny/unreviewed", "pr_unread"], JSON.stringify(pr));
  }
});
test("pr-guard: **結果だけの PR の照らしは 2027-01-11 まで**。次の日からは査読の記録を求める", () => {
  const [r, head] = resultsRepo(), cmd = "gh pr merge 5 --squash";
  assert.equal(landResults(r, head, {}, cmd, "2027-01-11T23:59:59+09:00").last, "deny/results_comment");
  const g = landResults(r, head, {}, cmd, "2027-01-12T00:00:00+09:00");
  assert.deepEqual([g.last, g.row.x_results], ["deny/unreviewed", ""]);
});
test("pr-guard: **gh が遅くて門の持ち時間が足りないときは、コメントに 1 行が在っても査読の記録を求める**（切られて黙って通る前に止める）", () => {
  const [r, head] = resultsRepo(), comments = [{ body: lineIn(landResults(r, head, {}).why) }], cmd = "gh pr merge 5 --squash", day = "2026-12-30T10:00:00+09:00";
  for (const used of [3000, 4500.4]) assert.equal(landResults(r, head, { comments }, cmd, day, used).last, "pass/results_checked", String(used));
  //   Too late to ask; and asked with the whole seconds left (1), not with the full 4 / 聞く時間が無い回と、4 秒でなく残りの 1 秒だけ待つ回
  for (const [used, slow] of [[7500, "0"], [6500, "2.5"]] as [number, string][]) {
    const g = landResults(r, head, { comments }, cmd, day, used, slow);
    assert.deepEqual([g.last, g.row.x_results], ["deny/unreviewed", "pr_unread"], String(used));
  }
});
