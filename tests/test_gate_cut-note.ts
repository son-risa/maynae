// cut-note's checks, moved from the contract test (P4: the contract test into TypeScript, 2026-11-10). The old section: "cut-note — add
// the whole line count and the range not looked at to the result of a cutting tool" (2026-09-26, from a gate to a mechanism).
// The gate is called in the same process (its main, with stdout caught), not started as a child per payload. One check still starts it
// from outside, for the stdin / stdout mouth, and runs what it printed; one more goes through the entry (dispatch.mts).
// The names are the contract test's names as they were (each already holds the gate's name, "cut-note: " or "cut-note (b): "); the contract
// test runs this file and counts it as "TS の試験 test_gate_cut-note.ts: …".
// Left in the contract test: "only the decided set of gates prints non-blocking JSON" and "the entry bundles them into one JSON" (they
// read every gate in the registry and the entry, not cut-note alone), and the PostToolUseFailure check of the entry (on_failure).
// cut-note の検査。契約試験から移した（P4: 契約試験を TypeScript に、2026-11-10）。旧い節は「cut-note —— 切る道具の結果に、全体の行数と
// 見ていない範囲を添える」（2026-09-26、門から機構へ）。
// 門は入力ごとに子の process で起こさず、同じ process の中で呼ぶ（main を呼び、標準出力を拾う）。標準入力・標準出力の口のために 1 件だけ外から起こし、
// 刷った命令を実際に走らせる。もう 1 件は受け口（dispatch.mts）を通す。
// 名前は契約試験の名前のまま（どれも門の名「cut-note: 」か「cut-note (b): 」を既に含む）。契約試験はこの file を走らせ、
// 「TS の試験 test_gate_cut-note.ts: …」として数える。
// 契約試験に残したもの: 「止めない JSON を出す門は、決めた組だけ」と「入口は 1 つの JSON に束ねる」（registry の門全部と入口を読む。cut-note だけの
// 検査ではない）、入口の PostToolUseFailure の検査（on_failure の印）。
//   The user decided the form: the mechanism is C (a form that can be rewritten is counted before cutting; any other gets a note), and the
//   sentence is form 2 (it says the range not looked at too)
//   利用者が形を決めた: 仕組みは C（書き換えられる形は数えてから切る／それ以外は注記）、添える文は形2（見ていない範囲まで書く）
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

//   In this repo the gate and the entry are dist/claude-code's; the tests were copied from the plugin that first held them, names unchanged /
//   この repo では門と入口は dist/claude-code のもの。試験は最初にこれを持っていた plugin から写した（名前は変えていない）
const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
const HOOKS = join(PLUGIN, "hooks");
const GATE = join(HOOKS, "cut-note.mts");
const ENTRY = join(HOOKS, "dispatch.mts");

//   A folder of our own for the state, the ledger and HOME (no shell snapshot of this machine is read). Each call below gets fresh
//   MAYNAE_STATE_DIR and MAYNAE_GUARD_LOG under it, as the old check made a fresh folder per call
//   状態・台帳・HOME の、自分だけの置き場（この機械の殻の写しは読まない）。下の呼び出しは、旧い検査が 1 回ごとに置き場を作ったのと同じく、
//   この下に新しい MAYNAE_STATE_DIR と MAYNAE_GUARD_LOG を毎回置く
//   Only our own settings: every MAYNAE_* and CLAUDE_* name and NODE_TEST_CONTEXT is taken out / 自分の設定だけ: MAYNAE_*・CLAUDE_* と NODE_TEST_CONTEXT を外す
for (const k of Object.keys(process.env)) if (/^(MAYNAE_|CLAUDE_)/u.test(k) || k === "NODE_TEST_CONTEXT") delete process.env[k];
const wk = mkdtempSync(join(tmpdir(), "cn-wk-"));
process.env.CLAUDE_PLUGIN_ROOT = PLUGIN;
process.env.XDG_STATE_HOME = wk;
process.env.MAYNAE_STATE_DIR = join(wk, "maynae");
process.env.MAYNAE_GUARD_LOG = join(wk, "g.jsonl");
process.env.MAYNAE_GATE_DIR = join(wk, "gate");
process.env.MAYNAE_LANG = "ja";
process.env.HOME = join(wk, "home");
delete process.env.MAYNAE_SHELL_SNAPSHOTS;
mkdirSync(process.env.HOME, { recursive: true });
after(() => { rmSync(wk, { recursive: true, force: true }); });

type Main = (d: Record<string, unknown>) => void;
const { main } = await import(pathToFileURL(GATE).href) as { main: Main };

type Row = Record<string, unknown>;
const rowsOf = (log: string): Row[] =>
  existsSync(log) ? readFileSync(log, "utf-8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Row) : [];

/** A fresh place for one call: cwd, state, ledger and an empty transcript / 1 回分の新しい置き場: cwd・状態・台帳・空の会話の記録 */
function place(): { w: string; log: string; transcript: string } {
  const w = mkdtempSync(join(wk, "c-"));
  const transcript = join(w, "t.jsonl");
  writeFileSync(transcript, "");
  return { w, log: join(w, "g.jsonl"), transcript };
}

/** Call the gate in this process with a payload and extra env; what it printed and its ledger rows. A throw fails the test (a throw is
 *  not a decision) / 門をこの process で呼ぶ。刷った文と台帳の行。投げたら試験が落ちる（投げたのは判定ではない） */
function call(build: (p: ReturnType<typeof place>) => Row, env: Record<string, string> = {}): { out: string; rows: Row[] } {
  const p = place();
  const saved: Record<string, string | undefined> = {};
  const set = { MAYNAE_STATE_DIR: p.w, MAYNAE_GUARD_LOG: p.log, ...env };
  for (const [k, v] of Object.entries(set)) { saved[k] = process.env[k]; process.env[k] = v; }
  let out = "";
  const write = process.stdout.write;
  process.stdout.write = ((s: string | Uint8Array) => { out += String(s); return true; }) as typeof process.stdout.write;
  try { main(build(p)); } finally {
    process.stdout.write = write;
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  const rows = rowsOf(p.log).filter((x) => x.hook === "cut-note");
  rmSync(p.w, { recursive: true, force: true });
  return { out, rows };
}

/** The Bash payload of the old `_cn` (PostToolUse gets stdout 'x') / 旧い `_cn` の Bash の入力（PostToolUse には stdout 'x'） */
const bashPayload = (event: string, cmd: string, extra: Row = {}, mode: string | null = "bypassPermissions") =>
  (p: ReturnType<typeof place>): Row => ({
    hook_event_name: event, session_id: "T-cutnote", cwd: p.w, tool_name: "Bash", permission_mode: mode,
    tool_input: { command: cmd, ...extra }, transcript_path: p.transcript,
    ...(event === "PostToolUse" ? { tool_response: { stdout: "x", stderr: "" } } : {}),
  });
const cn = (event: string, cmd: string, extra: Row = {}, mode: string | null = "bypassPermissions") =>
  call(bashPayload(event, cmd, extra, mode));

/** The old `_cn_out`: the one JSON line, or null when it is not exactly one line; and the line count /
 *  旧い `_cn_out`: ちょうど 1 行なら その JSON、でなければ null。と、行の数 */
function outOf(s: string): [Record<string, any> | null, number] {
  const ls = s.split("\n").filter((l) => l.trim());
  return [ls.length === 1 ? JSON.parse(ls[0]) : null, ls.length];
}
const ctxOf = (s: string): string => String(outOf(s)[0]?.hookSpecificOutput?.additionalContext ?? "");
const newInputOf = (s: string): Row => (outOf(s)[0]?.hookSpecificOutput?.updatedInput ?? {}) as Row;

//   **From outside, through the mouth** (stdin in, stdout out, started by node as Claude Code starts them), and the printed command is run
//   **外から、口を通して**（標準入力から入れ、標準出力から出す。Claude Code と同じく node で起こす）。刷った命令を走らせる
let rewrittenSeq = "";   // used again by the "no double note" check below / 下の「二重に添えない」検査でもう一度使う
test("**cut-note: 単純な `head` は、数えてから切り、全体の行数と見ていない範囲を添える**（他の入力の欄は残す）", () => {
  const p = place();
  const r = spawnSync("node", [GATE], {
    input: JSON.stringify(bashPayload("PreToolUse", "seq 1 57 | head -5", { description: "数を見る" })(p)), encoding: "utf-8",
    env: { ...process.env, MAYNAE_STATE_DIR: p.w, MAYNAE_GUARD_LOG: p.log }, timeout: 60_000,
  });
  const rows = rowsOf(p.log).filter((x) => x.hook === "cut-note");
  rmSync(p.w, { recursive: true, force: true });
  assert.equal(r.status, 0, r.stderr);
  const neu = newInputOf(r.stdout);
  rewrittenSeq = String(neu.command ?? "");
  const run = neu.command ? spawnSync("bash", ["-c", String(neu.command)], { encoding: "utf-8" }).stdout.trim().split("\n") : [];
  assert.deepEqual(run.slice(-1), ["[全体 57 行のうち 1〜5 行目を表示。6〜57 行目は見ていません]"], `stdout=${r.stdout.slice(0, 200)}`);
  assert.deepEqual(run.slice(0, 5), ["1", "2", "3", "4", "5"]);
  assert.equal(neu.description, "数を見る");
  assert.ok(rows.some((x) => x.rule === "rewrote"), `台帳=${JSON.stringify(rows.map((x) => x.rule))}`);
});

//   ★★ **Rewrite only in the form that skips permission checks** (2026-10-18, amate's trial: under default the wrapped command was refused by
//     the check and did not run)
//   ★★ **書き換えは、権限の確認を省く形のときだけ**（2026-10-18、amate の試し: default では包んだ命令が検査で断られ、走らなかった）
for (const mode of ["default", "acceptEdits", null]) {
  //   The name is the old f-string's, with Python's None / 名前は旧い f-string の展開後（Python の None のまま）
  test(`**cut-note: 権限の確認を省く形でなければ書き換えない**（${mode ?? "None"}。命令はそのまま走り、道具の後に注記を添える）`, () => {
    const { out, rows } = cn("PreToolUse", "seq 1 57 | head -5", {}, mode);
    assert.equal(out.trim(), "");
    assert.deepEqual(rows.map((x) => x.rule), ["not_bypass"]);
  });
}

test("**cut-note: 形の怪しい命令（後ろに続く・ヒアドキュメント・区切り）は書き換えない**（包みが判定を変えない形に限る）", () => {
  const cmds = [
    "cat a | head -5 && rm b", "cat <<E | head -2\nx\nE", "echo 'a | b' | head -1 ; ls",
    "seq 9 \\\n| head -2",   // a command continued by `\` at the line end breaks when wrapped (an example where UNSAFE works) / 行末の `\` で続く命令は包むと壊れる（UNSAFE が効く見本）
    //   ★ `&&` `||` `;` in the middle of the left change the meaning and the exit value (codereview measured: `false && … | head` rc=1 became 0)
    //   ★ 左の途中の && || ; は意味と終了値を変える（codereview の実測: false && … | head の rc=1 が 0 に）
    "false && seq 1 10 | head -n 3", "echo X; seq 1 10 | head -n 3",
    //   ★ A left that waits forever waits up to the limit when wrapped / ★ 待ち続ける左は、包むと上限まで待つ
    "tail -f /dev/null | head -1",
    //   ★ Seen by the pair of command name and flag (codereview's 4th round: a flag behind, upper case, the `logs` subcommand were missed)
    //   ★ 命令の名前と旗の組で見る（codereview の 4 巡目: 旗が後ろ・大文字・下位命令の logs を拾えなかった）
    "tail -n 5 -f x | head -1", "tail -F x | head -1", "docker logs -f c | head -3",
    "journalctl -fu svc | head -2",
    //   ★ 5th round: prefixes (sudo, stdbuf), `logs` as the 4th word, the regression of `gh run watch`
    //   ★ 5 巡目: 前置き（sudo・stdbuf）・4 語目の logs・gh run watch の退行
    "kubectl -n prod logs -f p | head -3", "sudo tail -f x | head -1",
    "stdbuf -oL tail -f x | head -1", "gh run watch 1 | tail -3",
  ];
  const res = cmds.map((c) => ({ c, ...cn("PreToolUse", c) }));
  const rewrote = res.filter((x) => x.out.trim()).map((x) => x.c);
  const noRow = res.filter((x) => !x.rows.some((y) => y.rule === "not_cut")).map((x) => x.c);
  assert.ok(!rewrote.length && !noRow.length, `書き換えた: ${JSON.stringify(rewrote)} ／ not_cut の行が無い: ${JSON.stringify(noRow)}`);
});

//   ★★ **A left that never stops still stops at the limit.** (2026-09-27. codereview really made 71.5GB with a wrapped `yes | head -n 2`)
//     **So that this check itself does not fill the disk**, the OS limit on what can be written (ulimit -f, about 30MB) is put on it, and it
//     is cut at 30 seconds
//     ★ **Tell the OS limit from the gate's limit (20MB)**: stopped by the OS, stderr says "Filesize limit exceeded" (measured). If it does,
//       the gate's limit did not work (with the mutant that removes the limit this could not be told at first, and it was green)
//   ★★ **止まらない左でも、上限で止まる。**（2026-09-27。codereview が包んだ `yes | head -n 2` で 71.5GB を実際に作った）
//     **この検査自体がディスクを埋めないように**、書ける量に OS の上限（ulimit -f、約 30MB）を掛け、30 秒で打ち切る
//     ★ **OS の上限で止まったのか、門の上限（20MB）で止まったのかを見分ける** —— OS に止められると stderr に
//       「Filesize limit exceeded」と出る（実測）。出ていれば門の上限が効いていない（上限を外す的で、最初はここが見分けられず緑だった）
test("**cut-note: 止まらない左（yes）でも、溜める量の上限で止まり、止めたことを添える**（包むと SIGPIPE が効かない）", async () => {
  const c = newInputOf(cn("PreToolUse", "yes | head -n 2").out).command;
  assert.ok(typeof c === "string" && c, "書き換えなかった");
  const ch = spawn("bash", ["-c", "ulimit -f 30000; " + c], { detached: true, stdio: ["ignore", "pipe", "pipe"] });
  let out = "", err = "";
  ch.stdout.setEncoding("utf-8").on("data", (s: string) => { out += s; });
  ch.stderr.setEncoding("utf-8").on("data", (s: string) => { err += s; });
  const timer = setTimeout(() => { try { process.kill(-ch.pid!, "SIGKILL"); } catch { /* gone */ } out = "（30 秒で打ち切った）"; }, 30_000);
  const [rc] = await once(ch, "close") as [number | null];
  clearTimeout(timer);
  const tail = out.trim().split("\n");
  assert.ok(rc === 0 && tail.slice(0, 2).join(",") === "y,y" && out.includes("MB で止めました") && !err.includes("limit exceeded"),
    `rc=${rc} ／ 末尾=${JSON.stringify(tail[tail.length - 1].slice(0, 120))} ／ stderr=${JSON.stringify(err.trim().slice(0, 120))}`);
});

//   **Negative control: a `-f` flag on a command that does not keep following is rewritten** (`grep -f`, `ls -lF`): seen by the pair of name
//   and flag, so these are not caught up
//   **陰性対照: 旗の -f でも、追い続けない命令は書き換える**（`grep -f`・`ls -lF`）—— 名前と旗の組で見るので巻き添えにしない
test("**cut-note: 追い続けない命令の -f（grep -f・ls -lF）は、待ち続ける左と取り違えない**（陰性対照）", () => {
  const cmds = ["grep -f pats file | head -2", "ls -lF | head -3", "git log -n 5 | head -3", "sudo cat f | head -2"];
  const missed = cmds.filter((c) => !cn("PreToolUse", c).out.includes("T=$(mktemp)"));
  assert.deepEqual(missed, [], `書き換えなかった: ${JSON.stringify(missed)}`);
});

//   ★ **The note names only the stage that cuts** (2026-09-27, codereview found it in real use). Read as one command, a `| tail -8` in the
//     middle of a many-line command got "the result is cut", with a quote holding the newline and the head of the next line
//   ★ **The body of a heredoc and the inside of quotes are not commands** (the same day, we stepped on it: a Python string `| cut -c1-80` in
//     a body got a note)
//   ★ **注記は、切っている段だけを名指す**（2026-09-27、codereview が本番で見つけた）。命令全体を 1 本として読むと、
//     複数行の命令の途中の `| tail -8` に、改行と次の行の頭を入れた引用で「結果が切られている」と添えた
//   ★ **ヒアドキュメントの本体と引用の中は、命令ではない**（同日、こちらが踏んだ: 本体の Python の文字列 `| cut -c1-80` に注記した）
test("**cut-note: 注記は切っている段だけを名指し、ヒアドキュメントの本体と引用の中は命令と読まない**", () => {
  const t = ctxOf(cn("PostToolUse", "git diff --stat a b | tail -8\nD=x; cat -n $D/f.sh").out);
  //   No quote in the body (it would be masked as a quote, and the heredoc masking could not be tried) /
  //   本体に引用符を置かない（引用として伏せられ、ヒアドキュメントの伏せが試せなくなる）
  const here = cn("PostToolUse", "cat <<'EOF' > notes.txt\ngrep x f | cut -c1-80\nEOF").out;
  const quoted = cn("PostToolUse", "echo 'a | head -3'").out;
  assert.ok(t.includes("切ったかもしれない段: `tail -8`") && !t.includes("\n") && !here.trim() && !quoted.trim(),
    `途中の段=${JSON.stringify(t)} ／ ヒアドキュメント=${JSON.stringify(here.slice(0, 120))} ／ 引用=${JSON.stringify(quoted.slice(0, 120))}`);
});

//   ★★ **(b) Add the range searched** (2026-09-27, the user decided the form: B, form 2)
//   ★★ **(b) 探した範囲を添える**（2026-09-27、利用者が形を決めた: B・形2）
const cnTool = (tool: string, ti: Row, tr: Row): string =>
  ctxOf(call((p) => ({ hook_event_name: "PostToolUse", session_id: "T-cutnote", cwd: p.w, tool_name: tool,
    tool_input: ti, tool_response: tr, transcript_path: p.transcript })).out);
test("**cut-note (b): Grep・Glob の結果に、探した範囲と見ていない数を添える**（Grep は .gitignore で除かれた file を探さない、Glob は含む）", () => {
  const b1 = cnTool("Grep", { pattern: "alpha", path: "sub", output_mode: "files_with_matches", head_limit: 5 },
    { mode: "files_with_matches", numFiles: 5, totalFiles: 29, appliedLimit: 5 });
  const b2 = cnTool("Glob", { pattern: "**/*.md", path: "docs" }, { numFiles: 100, truncated: true, totalMatches: 250, countIsComplete: true });
  const b3 = cnTool("Glob", { pattern: "sub/*.txt" }, { numFiles: 30, truncated: false, totalMatches: 30, countIsComplete: true });
  assert.ok(b1.includes("当たり 29 file のうち 5 file を表示。残り 24 file は見ていません") && b1.includes(".gitignore で除かれた file は探していません")
    && b2.includes("当たり 250 件のうち 100 件を表示。残り 150 件は見ていません") && b3.includes("当たり 30 件、全部表示"),
    `Grep=${JSON.stringify(b1)} ／ Glob 切れ=${JSON.stringify(b2)} ／ Glob 全部=${JSON.stringify(b3)}`);
});

//   Bash's `grep -r` is stated only when the shell snapshot shows the replacement by ugrep (the snapshot's place is swapped for the test; it
//   does not depend on the machine). **A snapshot without the replacement is put** (with no snapshot at all, it left before reaching the line
//   that tells them apart, and the mutant became equivalent)
//   Bash の `grep -r` は、殻の写しが ugrep への置き換えを示すときだけ断言する（写しの置き場は差し替えて試す。台に依らない）
//   **置き換えの無い写しを置く**（写しが 1 つも無いと、見分ける行に届く前に抜け、的が等価になった）
const snapUgrep = mkdtempSync(join(wk, "snap-"));
writeFileSync(join(snapUgrep, "snapshot-zsh-1.sh"), 'function grep {\n  ARGV0=ugrep x --ignore-files -I "$@"\n}\n');
const snapNone = mkdtempSync(join(wk, "snap-"));
writeFileSync(join(snapNone, "snapshot-zsh-1.sh"), 'export PATH=/usr/bin\nalias ll="ls -l"\n');
const cnEnv = (cmd: string, snapdir: string): string =>
  ctxOf(call((p) => ({ hook_event_name: "PostToolUse", session_id: "T-cutnote", cwd: p.w, tool_name: "Bash",
    tool_input: { command: cmd }, tool_response: { stdout: "x" }, transcript_path: p.transcript }), { MAYNAE_SHELL_SNAPSHOTS: snapdir }).out);
test("**cut-note (b): grep -r は ugrep への置き換えが写しに在るときだけ断言し、rg は既定の除外を添える**（-uuu なら添えない）", () => {
  const b5 = cnEnv("grep -rn FULL hooks/", snapUgrep);
  const b6 = cnEnv("grep -rn FULL hooks/", snapNone);
  const b7 = cnEnv("rg foo src", snapNone);
  const b8 = cnEnv("rg -uuu foo src", snapNone);
  const b9 = cnEnv("git grep -rn FULL", snapUgrep);   // ★ `git grep` is git's own command; the shell's replacement does not apply (5th round) / ★ git grep は git の中の命令。殻の置き換えは効かない（5 巡目）
  assert.ok(b5.includes("ugrep に置き換えられていて") && !b6 && b7.includes(".gitignore で除かれた file・隠し file・binary") && !b8 && !b9,
    `写しあり=${JSON.stringify(b5.slice(0, 80))} ／ 写しなし=${JSON.stringify(b6)} ／ rg=${JSON.stringify(b7.slice(0, 60))} ／ rg -uuu=${JSON.stringify(b8)} ／ git grep=${JSON.stringify(b9)}`);
});

//   ★ **Check whether it was really cut, by the line count of the output** (2026-10-01. amate found it: with 4 lines of output it still said
//     "is cut")
//   ★ **実際に切れたかを、出力の行数で確かめる**（2026-10-01。amate が見つけた: 出力 4 行でも「切られています」と言い切った）
const cnOutN = (n: number): string =>
  call((p) => ({ hook_event_name: "PostToolUse", session_id: "T-cutnote", cwd: p.w, tool_name: "Bash",
    tool_input: { command: "grep x f | head -n 5" }, transcript_path: p.transcript,
    tool_response: { stdout: Array.from({ length: n }, (_, i) => `l${i}`).join("\n") + "\n", stderr: "" } })).out;
test("**cut-note: 1 本だけの命令の head -n N は、出力が N 行に届いていれば言い切り、届いていなければ弱める**（消さない: 末尾の空行は数えられない。ほかも「切られている可能性があります」）", () => {
  const r3 = cnOutN(3), r5 = cnOutN(5);
  assert.ok(r3.includes("`head -n 5` で切ったかもしれません") && r5.includes("`head -n 5` で切りました。"),
    `3 行=${JSON.stringify(r3.slice(0, 80))} ／ 5 行=${JSON.stringify(r5.slice(0, 120))}`);
});

test("**cut-note: 書き換えなかった切り方には注記を添え、書き換えた命令には二重に添えない**", () => {
  const c3 = ctxOf(cn("PostToolUse", "ls | head -c 20").out);
  //   The command rewritten by the first check (the same fallback as the old check when it was not rewritten) /
  //   最初の検査が書き換えた命令（書き換えなかったときの代わりは旧い検査と同じ）
  const c4 = cn("PostToolUse", rewrittenSeq || 'T=$(mktemp); { x ; } > "$T"; head -n 5 "$T"').out;
  assert.ok(c3.includes("で切ったかもしれません") && !c4.trim(), `注記=${JSON.stringify(c3)} ／ 書き換えた命令への出力=${JSON.stringify(c4)}`);
});

test("**cut-note: 注記の終わりに、hearsay-guard と対のスキル research-manners を名指しする**（スキルを運ぶのは名指しするフックの知らせだけ）", () => {
  const c = ctxOf(cn("PostToolUse", "ls | head -c 20").out);
  assert.ok(c.includes("で切ったかもしれません") && c.endsWith("research-manners］"), `注記=${JSON.stringify(c)}`);
});

test("**cut-note: スキルの一文は会話ごとに 1 度だけ。2 度目の知らせには付けない。子の体は自分の 1 度目で付く**（12 月の読み込みの約 1.1% が知らせで、多くがこの一文のくり返し）", () => {
  const st = mkdtempSync(join(wk, "once-"));
  const env = { MAYNAE_STATE_DIR: st };
  const one = (agent?: string): string => ctxOf(call((p) => ({ ...bashPayload("PostToolUse", "ls | head -c 20")(p), transcript_path: join(st, "t.jsonl"),
    ...(agent ? { agent_id: agent } : {}) }), env).out);
  const [a1, a2, b1, b2] = [one(), one(), one("sub-1"), one("sub-1")];
  rmSync(st, { recursive: true, force: true });
  assert.ok(a1.endsWith("research-manners］") && !a2.includes("research-manners") && a2.includes("で切ったかもしれません")
    && b1.endsWith("research-manners］") && !b2.includes("research-manners"), JSON.stringify([a1, a2, b1, b2]));
});

test("**cut-note: 鍵が 1 つも無い入力（渡さないハーネス）では、毎回スキルの一文を付ける**（全部の会話が 1 つの印を分け合わない。査読 2）", () => {
  const st = mkdtempSync(join(wk, "nokey-"));
  const bare = (p: ReturnType<typeof place>): Row => {
    const r = bashPayload("PostToolUse", "ls | head -c 20")(p);
    delete r.session_id; delete r.transcript_path;
    return r;
  };
  const [c, c2] = [ctxOf(call(bare, { MAYNAE_STATE_DIR: st }).out), ctxOf(call(bare, { MAYNAE_STATE_DIR: st }).out)];
  rmSync(st, { recursive: true, force: true });
  assert.ok(c.endsWith("research-manners］") && c2.endsWith("research-manners］"), JSON.stringify([c, c2]));
});

test("**cut-note: 鍵が作れない入力（session_id が数）でも、スキルの一文を付け、門は落ちない**（査読 5）", () => {
  const st = mkdtempSync(join(wk, "badkey-"));
  const odd = (p: ReturnType<typeof place>): Row => ({ ...bashPayload("PostToolUse", "ls | head -c 20")(p), session_id: 123 });
  const c = ctxOf(call(odd, { MAYNAE_STATE_DIR: st }).out);
  rmSync(st, { recursive: true, force: true });
  assert.ok(c.includes("で切ったかもしれません") && c.endsWith("research-manners］"), JSON.stringify(c));
});

test("**cut-note: 印を書けない置き場でも、スキルの一文は付ける**（言わないより言い過ぎ）", () => {
  const st = mkdtempSync(join(wk, "ro-"));
  writeFileSync(join(st, "cut-note-skill"), "a file where the folder should be");
  const same = (p: ReturnType<typeof place>): Row => ({ ...bashPayload("PostToolUse", "ls | head -c 20")(p), transcript_path: join(st, "t.jsonl") });
  const c = ctxOf(call(same, { MAYNAE_STATE_DIR: st }).out);
  const c2 = ctxOf(call(same, { MAYNAE_STATE_DIR: st }).out);
  rmSync(st, { recursive: true, force: true });
  assert.ok(c.endsWith("research-manners］") && c2.endsWith("research-manners］"), JSON.stringify([c, c2]));
});

//   Through the entry (dispatch.mts), started from outside as Claude Code starts it / 受け口（dispatch.mts）を通す。Claude Code と同じく外から起こす
test("**cut-note: 受け口を通しても、書き換えは 1 行の JSON で届く**（複数の JSON を出すと、実行系が読めない）", () => {
  const p = place();
  const r = spawnSync("node", [ENTRY], {
    input: JSON.stringify(bashPayload("PreToolUse", "seq 1 9 | tail -n 3")(p)), encoding: "utf-8",
    env: { ...process.env, MAYNAE_STATE_DIR: p.w, MAYNAE_GUARD_LOG: p.log }, timeout: 60_000,
  });
  rmSync(p.w, { recursive: true, force: true });
  const [o, n] = outOf(r.stdout || "");
  assert.ok(n === 1 && JSON.stringify(o ?? {}).includes("T=$(mktemp)"), `出力の行数=${n} ／ 中身=${JSON.stringify((r.stdout || "").slice(0, 160))}`);
});

//   A failed tool (PostToolUseFailure) given to the entry still runs the after-tool gate: the note comes back under PostToolUseFailure,
//   the entry's row says "translated", and cut-note's rows carry the original event (moved from vicara's checks, 2026-12-12) /
//   道具が失敗した回（PostToolUseFailure）を受け口に渡しても、道具の後の門が走る。注記は PostToolUseFailure の名前で返り、受け口の行は translated、
//   cut-note の行は元の出来事の名前を持つ（vicara の検査から移した、2026-12-12）
test("**cut-note: 道具が失敗した（PostToolUseFailure）ときも、受け口を通して門が走り、注記が元の出来事の名前で返る**", () => {
  const p = place();
  const r = spawnSync("node", [ENTRY], {
    input: JSON.stringify({ hook_event_name: "PostToolUseFailure", tool_name: "Bash", session_id: "T-hp-probe", cwd: p.w,
      tool_input: { command: "ls zz_missing_qq | cut -c1-5", description: "probe" },
      error: "Exit code 1\nls: zz_missing_qq: No such file or directory", is_interrupt: false }),
    encoding: "utf-8", env: { ...process.env, MAYNAE_STATE_DIR: p.w, MAYNAE_GUARD_LOG: p.log }, timeout: 60_000,
  });
  const rows = existsSync(p.log) ? readFileSync(p.log, "utf-8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Row) : [];
  rmSync(p.w, { recursive: true, force: true });
  let o: Row = {};
  try { o = ((JSON.parse(r.stdout || "{}") as Row).hookSpecificOutput ?? {}) as Row; } catch { o = {}; }
  const disp = rows.filter((x) => x.hook === "dispatch");
  const cut = rows.filter((x) => x.hook === "cut-note");
  assert.ok(r.status === 0 && o.hookEventName === "PostToolUseFailure" && String(o.additionalContext ?? "").trim()
    && disp.some((x) => x.event === "PostToolUseFailure" && x.rule === "translated")
    && cut.length > 0 && cut.every((x) => x.event === "PostToolUseFailure"),
  `rc=${r.status} ／ 出力=${(r.stdout || "").slice(0, 160)} ／ 受け口の行=${JSON.stringify(disp.map((x) => [x.event, x.rule]))} ／ cut-note の行の出来事=${JSON.stringify(cut.map((x) => x.event))}`);
});
