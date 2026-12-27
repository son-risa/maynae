// rc-guard's checks, moved from the contract test (P4: the contract test into TypeScript, 2026-10-31).
// The gate is called in the same process (its main, with stdout caught), not started as a child per payload.
// The names are the contract test's names with "rc-guard: " put in front (the old section had no gate name in them); the contract test
// runs this file and counts it as "TS の試験 test_gate_rc.ts: rc-guard: …".
// The check that the heredoc sink list was the same in _base.py and lib/gate.mts stayed in the contract test until 2026-11-09, when
// _base.py was removed and lib/gate.mts kept the only list.
// rc-guard の検査。契約試験から移した（P4: 契約試験を TypeScript に、2026-10-31）。
// 門は入力ごとに子の process で起こさず、同じ process の中で呼ぶ（main を呼び、標準出力を拾う）。
// 名前は契約試験の名前の頭に「rc-guard: 」を足したもの（旧い節の名前には門の名が無かった）。契約試験はこの file を走らせ、
// 「TS の試験 test_gate_rc.ts: rc-guard: …」として数える。
// heredoc を伏せる器の名簿が _base.py と lib/gate.mts で同じかの検査は契約試験に残したが、2026-11-09 に _base.py を消し、名簿は lib/gate.mts の 1 つになった。
//   2026-08-22: `check_skill.py … | tail -4; echo "rc=$?"` printed rc=0. That was tail's exit code; the real one was 3, and two WARNs were
//   missed. A kind of "absence looks like success", and the spelling shows it, so it can be a mechanism.
//   2026-08-22: `check_skill.py … | tail -4; echo "rc=$?"` が rc=0 と出た。それは tail の終了値で、本当は rc=3。WARN 2 件を見落とした。
//   「不在が成功に見える」の一種。綴りで判るので機構にできる。
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

//   Start from a clean environment: no knob of the session that runs the tests leaks in / 試験を走らせる側の摘みを持ち込まない
for (const k of Object.keys(process.env)) if (/^(MAYNAE_|CLAUDE_)/.test(k) || k === "NODE_TEST_CONTEXT") delete process.env[k];
//   The gate asks which shell runs the commands; the tests say it themselves / 門は命令の走る殻を見る。試験は自分で決める
process.env.SHELL = "/bin/bash";
const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
const GATE = join(PLUGIN, "hooks", "rc-guard.mts");

//   A state folder of our own; the gate reads it on each call / 自分だけの状態の置き場。門は呼ぶたびに読む
const wk = mkdtempSync(join(tmpdir(), "rc-wk-"));
const LOG = join(wk, "state", "guard.jsonl");
process.env.CLAUDE_PLUGIN_ROOT = PLUGIN;
process.env.MAYNAE_STATE_DIR = join(wk, "state");
delete process.env.MAYNAE_GUARD_LOG;
after(() => { rmSync(wk, { recursive: true, force: true }); });

type Main = (d: Record<string, unknown>) => void;
const { main } = await import(pathToFileURL(GATE).href) as { main: Main };

/** Call the gate in this process with a Bash command; what it printed / Bash の命令で門をこの process で呼ぶ。刷った文 */
function rc(command: string): string {
  let out = "";
  const write = process.stdout.write;
  process.stdout.write = ((s: string | Uint8Array) => { out += String(s); return true; }) as typeof process.stdout.write;
  try {
    main({ hook_event_name: "PreToolUse", tool_name: "Bash", session_id: "T-rc", tool_input: { command } });
  } finally { process.stdout.write = write; }
  return out;
}
const denied = (command: string) => rc(command).includes("deny");
/** The same, with the commands run in zsh / 命令が zsh で走るときの同じ物 */
function zsh(command: string): string {
  process.env.SHELL = "/bin/zsh";
  try { return rc(command); } finally { process.env.SHELL = "/bin/bash"; }
}

test("rc-guard: **パイプの後ろで `$?` を読んだら止める**（rc=0 は tail の値だった）", () => {
  //   Stepped on 2026-08-22: check_skill was rc=3, and two WARNs were missed / 2026-08-22 に踏んだ。check_skill は rc=3 で、WARN 2 件を見落とした
  assert.ok(denied('python3 x.py | tail -4; echo "rc=$?"'));
});
test("rc-guard: パイプが無ければ通す（**偽陽性を出さない**）", () => {
  assert.ok(!denied("python3 x.py; echo $?"));
});
//   **The body of a heredoc that only writes data is not looked at** (2026-10-01, fixing overreach by form ②-3: on the night of 09-30 a
//   command that wrote a letter stopped in this form). Cases that must keep stopping are listed too: a body that runs (`| bash`), a real
//   pipe after the heredoc
//   **書き出すだけの heredoc の本文は見ない**（2026-10-01、言い過ぎを形ごとに直す ②-3。09-30 の夜に、便を書く命令がこの形で止まった）。
//   止まり続けるべき例も並べる: 本文が実行される heredoc（`| bash`）／ heredoc の後ろに本物のパイプ
test("rc-guard: **書き出すだけの heredoc の本文の字では止めない**（本文が実行される heredoc（`| bash`・`bash <<EOF`）・heredoc の後ろの本物のパイプは、これまでどおり止める）", () => {
  const body = rc("cat > letter.md <<'EOF'\npython3 x.py | tail -4; echo \"rc=$?\"\nEOF");
  const exec = rc("cat <<'EOF' | bash\npython3 x.py | tail -4; echo \"rc=$?\"\nEOF");
  const afterPipe = rc("cat > letter.md <<'EOF'\nhello\nEOF\npython3 x.py | tail -4; echo $?");
  const bash = rc("bash <<'EOF'\npython3 x.py | tail -4; echo \"rc=$?\"\nEOF");   // the body is eaten by a shell and runs / 本文が殻に食べられて実行される
  assert.ok(!body.includes("deny") && exec.includes("deny") && afterPipe.includes("deny") && bash.includes("deny"),
    `本文=${body.slice(0, 50)} ／ 実行される本文=${exec.slice(0, 30)} ／ 後ろ=${afterPipe.slice(0, 30)}`);
});
//   **When the last step of the pipe is the tool being measured, pass** (2026-10-01, fixing overreach by form ②, sample S42).
//   Cases that must keep stopping: last is grep / a tail with a path / a head with NAME=value in front
//   **パイプの最後が測りたい道具そのものなら通す**（2026-10-01、言い過ぎを形ごとに直す ②。標本 S42）。
//   止まり続けるべき例も並べる: 最後が grep ／ 最後が道の付いた tail ／ 頭に NAME=値 の付いた head
test("rc-guard: **パイプの最後が測りたい道具そのものなら通す**（最後が grep・道の付いた tail・頭に NAME=値 の付いた head・包みの語（command・env・timeout・nice）や括弧の先の切る道具・GNU 版なら、これまでどおり止める）", () => {
  const last = rc('printf x | python3 hooks/g.py; echo "rc=$?"');
  const grep = rc("python3 x.py | grep ok; echo $?");
  const path = rc("python3 x.py | /usr/bin/tail -2; echo $?");
  const env = rc("python3 x.py | LC_ALL=C head -3; echo $?");
  const wrap = ["command grep ok", "env LC_ALL=C head -3", "timeout 5 grep ok", "(grep ok)", "nice -n 5 tail -1", "ggrep ok"]
    .map((w) => denied(`python3 x.py | ${w}; echo $?`));
  assert.ok(!last.includes("deny") && grep.includes("deny") && path.includes("deny") && env.includes("deny") && wrap.every(Boolean),
    `最後が道具=${last.slice(0, 50)} ／ grep=${grep.slice(0, 30)} ／ 道つき=${path.slice(0, 30)} ／ NAME=値=${env.slice(0, 30)} ／ 包み=${wrap}`);
});
//   **This check does not go through ESCAPE.** `${PIPESTATUS[0]}` has no `$?` in it, so the early exit before passes it. The name says
//   what it checks
//   **この検査は `ESCAPE` を通らない。** `${PIPESTATUS[0]}` に `$?` は含まれず、手前の早期脱出で通る。**名前を、確かめている当のものに合わせる**
test("rc-guard: **`$?` を書いていなければ通す**（`PIPESTATUS` で取る書き方）", () => {
  assert.ok(!denied("python3 x.py | tail -4; echo ${PIPESTATUS[0]}"));
});
//   **The last step of the pipe is a cutting tool** (2026-10-01): if it were not, it would pass without pipefail too, and breaking the
//   part that looks at pipefail would not turn it red
//   **パイプの最後は切る道具にする**（2026-10-01）: 最後が切る道具でなければ、pipefail が無くても通るので、pipefail を見る所を壊しても赤くならない
test("rc-guard: **`pipefail` を先に置いていれば通す**", () => {
  assert.ok(!denied("set -o pipefail; a | tail -1; echo $?"));
});
test("rc-guard: **`||` はパイプではない**（区切りとして扱う）", () => {
  assert.ok(!denied("a || b; echo $?"));
});

//   **A `|` inside quotes is not a pipe** (2026-08-23, from the decision log): 4 of the 13 stops (31%) were wrong, all for one cause —
//   the alternation in `grep -e "A\|B"`, the expression in `--jq '.x[] | {y}'`. Wrong stops pile up, the way out becomes a habit, and
//   the mechanism dies. **Do not overfix either**: masking the whole inside of quotes also hid the `$?` of `echo "rc=$?"` and passed all
//   8 real ones (measured). The shell expands `$?` inside double quotes too; **only `|` is masked.**
//   **引用符の中の `|` はパイプではない**（2026-08-23、判定の記録の実測から）。止めた 13 件のうち 4 件が誤発火（31%）。4 件とも原因は 1 つ ——
//   `grep -e "A\|B"` の正規表現の選択 ／ `--jq '.x[] | {y}'` の式。誤発火は溜まると逃げ道が常用され、機構が死ぬ。
//   **直しすぎにも注意する。** 引用符の中身を丸ごと伏せたら、`echo "rc=$?"` の `$?` まで消えて、本物 8 件を全部通した（実測）。
//   二重引用符の中でも `$?` は殻が展開する。**伏せるのは `|` だけでよい。**
//   The `|` inside quotes is also followed by a cutting tool (2026-10-01): otherwise breaking the masking would still pass, since the last
//   step would not be a cutting tool
//   引用符の中の `|` の後ろも切る道具にする（2026-10-01）: そうしないと、引用符を伏せる所を壊しても最後が切る道具でないので通る
test("rc-guard: **引用符の中の `|` で止めない**（正規表現の選択）", () => {
  //   A wrong stop on 2026-08-23: `grep -e "A\|B"` was read as a shell pipe / 2026-08-23 に誤発火。`grep -e "A\|B"` を殻のパイプと読んだ
  assert.ok(!denied('grep -n "a\\| head -1 " f.py > o.txt; echo "rc=$?"'));
});
test("rc-guard: **単引用符の中の `|` で止めない**（jq の式）", () => {
  assert.ok(!denied("gh api \"repos/x/y\" --jq '.runs[] | {id}' > o.json; echo \"rc=$?\""));
});
test("rc-guard: **引用符の外に本物のパイプが在れば、止める**", () => {
  //   Masking quotes must not let the real one through / 引用符を伏せるついでに、本物まで見逃してはいけない
  assert.ok(denied('grep -e "a\\|b" f > o; cmd | tail -1; echo "rc=$?"'));
});

//   **Leave the denominator**: the number stopped alone does not say "0 of how many". It reads the rows the checks above left, so run
//   alone it is red
//   **分母を残す。** 止めた数だけでは「何件を検査して 0 件か」が読めない。上の検査が残した行を読むので、この検査だけを選んで走らせると赤になる
test("rc-guard: **通した／逃げ道で通した／止めた を、判定の記録で区別して残す**（分母）", () => {
  const ks = new Set(readFileSync(LOG, "utf-8").split("\n").filter(Boolean).map((l) => {
    try { const x = JSON.parse(l); return x.hook === "rc-guard" ? `${x.decision}/${x.rule}` : ""; } catch { return ""; }
  }));
  assert.ok(["pass/ok", "pass/escaped", "deny/after_pipe"].every((k) => ks.has(k)), [...ks].sort().join(", "));
});

// ---- The observe flag for named gates, through the entry (moved from vicara's entry checks, 2026-12-12) /
//   名指しの門だけの観測の旗を受け口で（vicara の受け口の検査から移した、2026-12-12）。日付まで名指しの門だけ止めず、止めたはずの回を残す。
//   名指しでない門は止める。日付は 5 日先（31 日より先は受けない）
test("rc-guard: **名指しの観測の旗: 日付までは名指しの門だけ止めず、止めたはずの回を残す。ほかの門は止める**", () => {
  const SOON = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
  const BAD = "x=$(ls" + " | hea" + "d -3); echo \"rc=$" + "?\"";
  const go = (knob: string): [string, Record<string, unknown>[]] => {
    const d = mkdtempSync(join(tmpdir(), "rc-obs-"));
    const lg = join(d, "g.jsonl");
    const r = spawnSync(process.execPath, [join(PLUGIN, "hooks", "dispatch.mts")], {
      input: JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "Bash", stop_hook_active: false, session_id: "T-obsg", cwd: d,
        tool_input: { command: BAD } }),
      encoding: "utf-8", env: { ...process.env, MAYNAE_STATE_DIR: d, MAYNAE_GUARD_LOG: lg, MAYNAE_OBSERVE_GATES: knob }, timeout: 60_000,
    });
    let rows: Record<string, unknown>[] = [];
    try { rows = readFileSync(lg, "utf-8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l)); } catch { rows = []; }
    rmSync(d, { recursive: true, force: true });
    return [r.stdout ?? "", rows];
  };
  const [outN, rowsN] = go(`${SOON}:rc-guard`);
  assert.equal(outN.trim(), "", `名指しの門で止めた: ${outN.slice(0, 160)}`);
  const disp = rowsN.filter((r) => r.hook === "dispatch");
  assert.ok(disp.some((r) => r.rule === "observe_gate_pass" && JSON.stringify(r.would_block).includes("rc-guard")),
    JSON.stringify(disp.map((r) => [r.rule, r.would_block])));
  const rc = rowsN.filter((r) => r.hook === "rc-guard");
  assert.ok(rc.length > 0 && rc.every((r) => r.observe === true), JSON.stringify(rc.map((r) => [r.decision, r.observe])));
  const [outO] = go(`${SOON}:secret-guard`);
  assert.ok(outO.includes("deny"), `名指しでない rc-guard が止めなかった: ${outO.slice(0, 120)}`);
});

//   A flag that this machine's process finder does not have, covered by a default (2026-08-24): the count was always 0 / この機械の道具に無い旗を既定値で覆う形
const PG = "pg" + "rep", DN = "2>" + "/dev/" + "null";
test("rc-guard: **在らない旗を既定値で覆ったら止める**（「測れない」が「0」に化ける。旗の在る機械では止めない）", () => {
  const lacks = process.platform === "darwin";
  if (lacks) assert.notEqual(spawnSync(PG, ["-c", "launchd"]).status, 0, "旗が在るなら、この検査は何も主張していない");
  assert.equal(denied(`n=$(${PG} -cf '[O]rb' ${DN} || echo 0)`), lacks);
  assert.ok(!denied(`${PG} -f '[O]rb' | wc -l`));
});

//   In zsh `${PIPESTATUS[0]}` is empty, and the gate's own message recommended it (December 2026: 4 of the 4 outputs that could be read
//   were empty) / zsh では `${PIPESTATUS[0]}` は空で、門の知らせがそれを勧めていた（2026 年 12 月。読めた出力 4 件の全部が空）
const TAIL = "python3 x.py | tail -4; echo ";
test("rc-guard: **zsh で `${PIPESTATUS[0]}` を読む命令は、正しい名を添えて止める**（bash で走るときと、別の殻に渡す字・単引用の中では止めない）", () => {
  for (const c of [TAIL + "${PIPESTATUS[0]}", TAIL + '"rc=$PIPESTATUS"', "./run.sh | tail -4; echo ${PIPESTATUS[0]}", "bash run.sh | tail -4; echo ${PIPESTATUS[0]}", "command grep '${pipestatus' a | tail -4; echo ${PIPESTATUS[0]}", TAIL + "${PIPESTATUS[0]} $?",
    "python3 - <<'PY' | tail -1; echo ${PIPESTATUS[0]}\nprint(1)\nPY", "python3 - <<PY\nprint(\"${PIPESTATUS[0]}\")\nPY", "node x.ts <<'A' | tail\n1\nA\necho ${PIPESTATUS[0]}",
    "x=`" + TAIL + "${PIPESTATUS[0]}`",
    //   A single quote right inside `"…"` is a plain character, also after a `$( )` in it / `"…"` のすぐ中の単引用はただの字。中の `$( )` の後ろでも
    TAIL + `"it's \${PIPESTATUS[0]}, isn't it"`, TAIL + `"$(date) it's \${PIPESTATUS[0]}, isn't it"`, `out="$(${TAIL}\${PIPESTATUS[0]})"`, TAIL + '"(it\'s ${PIPESTATUS[0]}, isn\'t it)"']) {
    const o = zsh(c);
    assert.ok(o.includes("deny") && o.includes("${pipestatus[1]}"), `止めないか、正しい名が無い: ${c} → ${o.slice(0, 80)}`);
  }
  for (const c of [`bash -c '${TAIL}\${PIPESTATUS[0]}'`, `ssh host "${TAIL}\\\${PIPESTATUS[0]}"`, "bash <<'EOF'\n" + TAIL + "${PIPESTATUS[0]}\nEOF",
    "command grep -n '${PIPESTATUS' a.md",
    "python3 - <<'PY'\nprint(\"${PIPESTATUS[0]}\")\n\nprint(1)\nPY", "git commit -F - <<\"M\" -q\nit's zsh: ${PIPESTATUS[0]} is empty\nM\n", "python3 x.py | tail -1 # don't read ${PIPESTATUS[0]}", 'command grep -n "\\${PIPESTATUS" a.md', TAIL + "${pipestatus[1]}", TAIL + "${pipestatus[1]} $?",
    //   Inside `$( )` in `"…"`, single quotes and comments are themselves again (review) / `"…"` の中の `$( )` では、単引用と注釈は元の意味に戻る（査読）
    `out="$(bash -c '${TAIL}\${PIPESTATUS[0]}')"; echo "$out"`, `echo "$(printf '%s' '\${PIPESTATUS[0]}')"`, 'x="$(ls # ${PIPESTATUS[0]}\n)"', `x="$( (cd a; ls "b c") ; bash -c '${TAIL}\${PIPESTATUS[0]}')"`,
    //   Shapes in which the gate does not follow the quotes, with a quote in them (review) / 門が引用を追わない形に、引用符が混ざる（査読）
    ...["out=\"`%`\"", "wc -l <<EOF\nit's\nEOF\n%", "x=\"$(case a in a) %;; esac)\"", "echo \"${x:-\"it's\"}\"; %", "echo $'it\\'s'; %", "(# it's\n%)", "(true)# it's\n%", "true &# it's\n%", "true |# it's\ncat; %"].map((f) => f.replace("%", () => `bash -c '${TAIL}\${PIPESTATUS[0]}'`)),
    //   `'\''` is the usual way to put a quote in single quotes; reading both names is right in either shell (review) /
    //   `'\''` は単引用に引用符を入れるふつうの書き方。両方の名を並べれば、どちらの殻でも正しい（査読）
    "git commit -m 'don'\\''t read ${PIPESTATUS[0]} in zsh'", "echo it\\'s; echo 'a ${PIPESTATUS[0]}'", TAIL + '"${PIPESTATUS[0]}${pipestatus[1]}"', TAIL + "${PIPESTATUS[0]:-${pipestatus[1]}}"])
    assert.ok(!zsh(c).includes("deny"), `止めすぎ: ${c}`);
  assert.ok(!denied(TAIL + "${PIPESTATUS[0]} $?"), "bash では正しい綴り");
  process.env.CLAUDE_CODE_SHELL = "/bin/bash";
  try { assert.ok(!zsh(TAIL + "${PIPESTATUS[0]}").includes("deny"), "Claude Code に渡した殻を先に見る"); } finally { delete process.env.CLAUDE_CODE_SHELL; }
});
test("rc-guard: **パイプの後ろの `$?` の知らせは、走っている殻の名を勧める**（zsh は `${pipestatus[1]}`、bash は `${PIPESTATUS[0]}`）", () => {
  const z = zsh(TAIL + "$?"), b = rc(TAIL + "$?");
  assert.ok(z.includes("deny") && z.includes("${pipestatus[1]}") && !z.includes("PIPESTATUS"), z);
  assert.ok(b.includes("deny") && b.includes("${PIPESTATUS[0]}") && !b.includes("pipestatus[1]"), b);
  //   zsh's name means nothing in bash, so it is no way out there / zsh の名は bash では何も言わないので、逃げ道にしない
  assert.ok(denied(TAIL + "${pipestatus[1]} $?"));
});
