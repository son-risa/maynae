// hearsay-guard's checks, copied from the plugin that first held them (there they had been moved from a contract test, 2026-11-09). The
// sections: the record of outside lookups, shape 4 (ran a part and wrote that all passed), shape 2 and the body of the gate (cut output
// read as the whole; hearsay; shape 3), BashOutput, body and parent, the worktree, the denominator, shape 5, the language of the gate's
// text, and English words.
// **The gate is started as a child process** (node, stdin in, stdout out, as Claude Code starts it): the gate does not export its main.
// Every call also wants an empty stderr. The names are kept as they were, except that a person's name in them
// became "オーナー" (the owner).
// In this repo: the gate is dist/claude-code/hooks/hearsay-guard.mts and the entry is dist/claude-code/hooks/dispatch.mts. Every MAYNAE_*
// and CLAUDE_* name is taken out of the environment and the language is fixed to Japanese. The one setting the checks need from the
// plugin they came from (the ops session counted as an outside source) is set here by its name, MAYNAE_HEARSAY_SOURCES.
// hearsay-guard の検査。最初にこれを持っていた plugin から写した（そこでは契約試験から移していた、2026-11-09）。節: 外部を引いた記録、形4（一部だけ
// 走らせて全体が通ったと書く）、形2 と門の本体（切られた出力を全体と読む・伝聞・形3）、BashOutput、体と親、worktree、分母、形5、門の文の言語、英語の語。
// **門は子の process で起こす**（node で起こし、標準入力から入れ、標準出力から出す。Claude Code と同じ）。門は main を export していない。
// どの呼び出しでも stderr が空であることも求める。名前は元のまま。ただし名前の中の人の名前は「オーナー」に替えた。
// この repo では: 門は dist/claude-code/hooks/hearsay-guard.mts、入口は dist/claude-code/hooks/dispatch.mts。環境から MAYNAE_*・CLAUDE_* を外し、
// 言語を日本語に固定する。写し元の plugin から要る設定 1 つ（ops の会話を外の出どころに数える）は、名前 MAYNAE_HEARSAY_SOURCES でここで置く。
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
const HOOKS = join(PLUGIN, "hooks");
const GATE = join(HOOKS, "hearsay-guard.mts");
const MSGS = JSON.parse(readFileSync(join(PLUGIN, "data", "gate_messages.json"), "utf-8"));

//   The base environment for the child: no language, entrypoint, state or ledger leaks in from this session. The language is pinned to
//   Japanese (the contract test runs in Japanese) and the entrypoint to `claude -p` (this session's `cli` would sway the whole-answer checks)
//   子の基の環境: この会話の言語・入口・置き場・台帳を漏らさない。言語は日本語に（契約試験は日本語で走る）、入口は `claude -p` の形に固定する
//   （この会話の `cli` が漏れると、まるごとの頼みの検査が揺れる）
const wk = mkdtempSync(join(tmpdir(), "hg-wk-"));
after(() => { rmSync(wk, { recursive: true, force: true }); });
//   Only our own settings: every MAYNAE_* and CLAUDE_* name and NODE_TEST_CONTEXT is taken out first /
//   自分の設定だけ: まず MAYNAE_*・CLAUDE_* と NODE_TEST_CONTEXT を外す
const BASE: NodeJS.ProcessEnv = { ...process.env };
for (const k of Object.keys(BASE)) if (/^(MAYNAE_|CLAUDE_)/u.test(k) || k === "NODE_TEST_CONTEXT") delete BASE[k];
for (const k of ["MAYNAE_LANG", "LC_ALL", "LC_MESSAGES", "LANG", "MAYNAE_GUARD_LOG", "MAYNAE_STATE_DIR", "XDG_STATE_HOME",
  "MAYNAE_GATE_DIR", "MAYNAE_BLIND_DIR", "CLAUDE_CODE_ENTRYPOINT"]) delete BASE[k];
BASE.CLAUDE_PLUGIN_ROOT = PLUGIN;
BASE.MAYNAE_LANG = "ja";
BASE.CLAUDE_CODE_ENTRYPOINT = "sdk-cli";
//   The forms in TELL_ONLY only tell by default (three since 2026-11-18, Exit Zero 3; all five since 2026-12-31). The checks below judge the stop itself, so they turn it back
//   on; the tell-only tests at the end leave it off / TELL_ONLY の形は既定で知らせるだけ（2026-11-18 に 3 つ、2026-12-31 から 5 つ全部）。下の検査は止める判定そのものを
//   見るので止めを戻す。末尾の「知らせるだけ」の試験は外す
BASE.MAYNAE_HEARSAY_STOP = "1";
//   The plugin these checks came from counts the ops session as an outside source (it set this in its entry's defaults); the hearsay checks
//   below use that name / 写し元の plugin は ops の会話を外の出どころに数える（入口の既定で置いていた）。下の伝聞の検査はその名を使う
BASE.MAYNAE_HEARSAY_SOURCES = "ops";
BASE.HOME = join(wk, "home");
mkdirSync(BASE.HOME, { recursive: true });

/** A fresh place for the state and the ledger (the ledger is left out when `log` is false: then the gate writes maynae/guard.jsonl) /
 *  状態と台帳の、新しい置き場（`log` が false なら台帳を指さない。門は maynae/guard.jsonl に書く） */
function place(log = true): { dir: string; env: NodeJS.ProcessEnv } {
  const dir = mkdtempSync(join(wk, "st-"));
  const env: NodeJS.ProcessEnv = { ...BASE, XDG_STATE_HOME: dir, MAYNAE_STATE_DIR: join(dir, "maynae"), MAYNAE_GATE_DIR: join(dir, "gate"),
    MAYNAE_BLIND_DIR: join(dir, "blind") };
  if (log) env.MAYNAE_GUARD_LOG = join(dir, "g.jsonl");
  return { dir, env };
}

/** The ledger the gate writes to under `env`, the same order as lib/gate.mts's logPath / `env` の下で門が書く台帳（lib/gate.mts の logPath と同じ順） */
const ledgerOf = (env: NodeJS.ProcessEnv): string => env.MAYNAE_GUARD_LOG
  || join(env.MAYNAE_STATE_DIR || join(env.XDG_STATE_HOME || join(env.HOME ?? "", ".local", "state"), "maynae"), "guard.jsonl");
const ledgerLines = (log: string): string[] => existsSync(log) ? readFileSync(log, "utf-8").split("\n").filter(Boolean) : [];

/** Start the gate as Claude Code does; what it printed. Anything on stderr fails the test, and so does a crash row this call left in the
 *  ledger: **a crashed gate still prints "block"** (lib/gate.mts's run closes with it), so "it stopped" alone stays green on a crash /
 *  Claude Code と同じく門を起こす。刷った文。stderr に何か出たら試験が落ちる。この回が台帳に落ちた行を残しても落ちる:
 *  **落ちた門も "block" を刷る**（lib/gate.mts の run が閉じる）ので、「止めた」だけでは落ちても緑になる */
function gate(env: NodeJS.ProcessEnv, payload: Record<string, unknown>): { out: string; status: number | null } {
  const log = ledgerOf(env);
  const before = ledgerLines(log).length;
  const r = spawnSync("node", [GATE], { input: JSON.stringify(payload), encoding: "utf-8", env });
  assert.equal((r.stderr ?? "").trim(), "", `stderr must stay empty / stderr は空のはず: ${String(r.stderr).slice(0, 160)}`);
  const crashed = ledgerLines(log).slice(before).filter((l) => { const o = JSON.parse(l); return o.rule === "hook_crashed" || o.decision === "crash"; });
  assert.deepEqual(crashed, [], `the gate crashed / 門が落ちた: ${crashed.join(" ").slice(0, 200)}`);
  return { out: r.stdout ?? "", status: r.status };
}
const rows = (log: string): Record<string, unknown>[] =>
  existsSync(log) ? readFileSync(log, "utf-8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
const turnKey = (k: string) => k.replace(/[^A-Za-z0-9_-]/gu, "_");

// ---- The record of outside lookups (**record only; the behaviour does not change**) / 外部を引いた記録（**記録するだけ。振る舞いは変えない**） ----
function hw(msg: string, events: [string, Record<string, unknown>][]): { blocked: boolean; rows: Record<string, unknown>[] } {
  const { dir, env } = place();
  const base = { session_id: "T-sw", transcript_path: "/tmp/tw.jsonl" };
  for (const [tool, inp] of events) gate(env, { ...base, hook_event_name: "PostToolUse", tool_name: tool, tool_input: inp });
  const r = gate(env, { ...base, hook_event_name: "Stop", last_assistant_message: msg });
  return { blocked: r.out.includes("block"), rows: rows(join(dir, "g.jsonl")) };
}
const HW_LOOKUPS: [string, Record<string, unknown>][] = [["WebSearch", { query: "runtime enforcement" }], ["WebFetch", { url: "https://example.com/a" }]];
test("hearsay-guard: **外部を引いた回数を記録する**（WebSearch / WebFetch）", () => {
  //   web_lookups in the old names is (hearsay-guard, note, web_lookups) / 旧名の web_lookups は（hearsay-guard, note, web_lookups）
  const { rows: rs } = hw("調べました", HW_LOOKUPS);
  assert.ok(rs.some((x) => x.hook === "hearsay-guard" && x.decision === "note" && x.rule === "web_lookups" && x.n === 2),
    `記録: ${JSON.stringify(rs.map((x) => x.decision))}`);
});
test("hearsay-guard: **記録するだけ。止めない**（振る舞いを変えないための境目）", () => {
  assert.ok(!hw("調べました", HW_LOOKUPS).blocked);
});
//   **Not mixed into the other rules.** A query with grep in it does not fire shape 3 (says "none" after searching, without the scope)
//   **既存の規則に混ざらないこと。** 問い合わせ文に grep などの語が入っていても、形3（探して「無い」と言うのに範囲を書かない）を発火させない
test("hearsay-guard: **外部の問い合わせ文は、Bash の探索と混ざらない**（\"w\" と \"c\" を分けている。混ぜると形3 が誤発火する）", () => {
  assert.ok(!hw("先行研究は存在しません", [["WebSearch", { query: "how to find files with grep" }]]).blocked);
});

// ---- Shape 4: **ran only some tests and wrote that the whole passed** (family 3, ②-run). ①-search cannot be judged, **②-run can be counted** ----
//   形4  **一部の試験だけ走らせて、全体が通ったと書く**（族3 の ②-実行）。①-探索（「全部見たか」）は判定できないが、**②-実行は数えられる**
//   The count of all tests comes from a made-up repo with the 8 names of ALL, not from the real tree (P4 bundle 9, 2026-11-16: the
//   gate counts test_*.py / test_*.js only, and as the .py tests moved to TypeScript the real tree fell to 2 or fewer, so "2 of 8" stopped
//   being partial and the first test below went red; since the same day the gate also counts .ts / .mts, and this made-up repo keeps
//   the 8 of the history) / 全体の本数は本物の木でなく、ALL の 8 つの名前を置いた作り物の repo から数える
//   （P4 束 9、2026-11-16: 門は test_*.py・test_*.js だけを数える。.py の試験が TS に移って本物の木では 2 本以下になり、「8 本のうち 2 本」が
//   一部でなくなって下の 1 本目が赤になった。同じ日から門は .ts・.mts も数える。この作り物の repo は経緯の 8 本を保つ）
const H4_REPO = mkdtempSync(join(wk, "h4-"));
mkdirSync(join(H4_REPO, ".git"));
mkdirSync(join(H4_REPO, "x"));
for (const n of ["test_contract.py", "test_evals.py", "test_harness.py", "test_exit_codes.py", "test_python_floor.py",
  "test_platform_profiles.py", "test_validate_master.py", "test_identity.js"]) writeFileSync(join(H4_REPO, "x", n), "");
function h4(msg: string, cmds: string[], cwd = H4_REPO): boolean {
  const { env } = place();
  const base = { session_id: "T-s4", transcript_path: "/tmp/t4.jsonl", cwd };
  for (const c of cmds) gate(env, { ...base, hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: c } });
  return gate(env, { ...base, hook_event_name: "Stop", last_assistant_message: msg }).out.includes("block");
}
const TWO = ["python3 plugins/vicara/tests/test_contract.py", "python3 plugins/vicara/skills/tools/tests/test_exit_codes.py"];
const ALL = ["python3 x/test_contract.py", "python3 x/test_evals.py", "python3 x/test_harness.py", "python3 x/test_exit_codes.py",
  "python3 x/test_python_floor.py", "python3 x/test_platform_profiles.py", "python3 x/test_validate_master.py", "node x/test_identity.js"];
test("hearsay-guard: 形4: **2本だけ走らせて「失敗 0」と書いたら止める**", () => {
  assert.ok(h4("契約試験 304 / 5 / 失敗 0", TWO), "族3 の ②-実行。8本あるうち2本しか走らせていない");
});
test("hearsay-guard: 形4: **「この2本だけ」と断れば通す**", () => {
  assert.ok(!h4("この2本だけ走らせた。失敗 0", TWO));
});
test("hearsay-guard: 形4: **全部走らせたら通す**", () => {
  assert.ok(!h4("8本すべて実行。失敗 0", ALL));
});
//   .ts tests count too (2026-11-16, the user's decision) / .ts の試験も数える（2026-11-16、オーナーの決め）
const H4_TS = mkdtempSync(join(wk, "h4ts-"));
mkdirSync(join(H4_TS, ".git"));
mkdirSync(join(H4_TS, "t"));
for (const n of ["test_a.ts", "test_b.ts", "test_c.mts"]) writeFileSync(join(H4_TS, "t", n), "");
test("hearsay-guard: 形4: **.ts の試験を 3 本のうち 1 本だけ走らせて「緑」と書いたら止める**（.ts・.mts も全体に数える）", () => {
  assert.ok(h4("試験は緑でした", ["node --test t/test_a.ts"], H4_TS), "3 本（.ts 2・.mts 1）のうち 1 本しか走らせていない");
});
test("hearsay-guard: 形4: **.ts・.mts の試験を全部走らせたら通す**", () => {
  assert.ok(!h4("試験は緑でした", ["node --test t/test_a.ts t/test_b.ts", "node --test t/test_c.mts"], H4_TS));
});
//   D (2026-11-19, Exit Zero 3): what is to come is not a pass, and "N 件／失敗 0" names how many ran /
//   D（2026-11-19、Exit Zero 3）: これからの話は合格の言い切りではない。「N 件／失敗 0」は走らせた数を書いている
test("hearsay-guard: 形4（D）: **「試験が緑なら」のような、これからの話は止めない**", () => {
  assert.ok(!h4("試験が緑なら次へ進みます", TWO));
});
test("hearsay-guard: 形4（D）: **「契約試験は 2310 件／失敗 0」と走らせた数を書けば止めない**", () => {
  assert.ok(!h4("契約試験は 2310 件／失敗 0 でした", TWO));
});
test("hearsay-guard: 形4（D の査読）: **前の文の合格は、後ろの文の「緑なら」で隠れない**（文ごとに見る）", () => {
  assert.ok(h4("試験は緑でした。CI も緑なら合流します", TWO));
});
test("hearsay-guard: 形4（D の査読）: **「緑になるまで直しました」は済んだ合格の言い切りなので止める**", () => {
  assert.ok(h4("試験が緑になるまで直しました", TWO));
});
test("hearsay-guard: 形4（D の査読）: **試験と関係のない数（「指摘 3 件を直し、失敗 0」）は、走らせた数と読まない**", () => {
  assert.ok(h4("指摘 3 件を直し、失敗 0 です", TWO));
});
test("hearsay-guard: 形4: 試験の主張をしていないターンは通す", () => {
  assert.ok(!h4("直しました", TWO.slice(0, 1)));
});
test("hearsay-guard: 形4: **試験を1本も走らせていないターンは、形4 では止めない**（走らせた記録が無いので数えられない）", () => {
  assert.ok(!h4("契約試験 304 / 失敗 0", []));
});

// ---- Shape 2: **cut output read as the whole** (rule 8 does not catch it: the record is there and agrees) / 形2  **切られた出力を、全体だと読む**（条8 では捕まらない。記録は在り、一致する） ----
test("hearsay-guard: hooks/hearsay-guard.mts がある", () => {
  assert.ok(existsSync(GATE));
});
const S1 = place();
mkdirSync(join(S1.dir, "maynae", "verify"), { recursive: true });
const S1LOG = join(S1.dir, "g.jsonl");
const TURN = join(S1.dir, "maynae", "hearsay", turnKey("T-s1|/tmp/t.jsonl") + ".json");
type Run = { c: string; o?: string };
const clearTurn = () => { if (existsSync(TURN)) unlinkSync(TURN); };
const s1post = (x: Run, env = S1.env) => gate(env, { hook_event_name: "PostToolUse", session_id: "T-s1", transcript_path: "/tmp/t.jsonl",
  tool_name: "Bash", tool_input: { command: x.c }, ...(x.o !== undefined ? { tool_response: { stdout: x.o } } : {}) });
const s1stop = (msg: string, env = S1.env, extra: Record<string, unknown> = {}) =>
  gate(env, { hook_event_name: "Stop", session_id: "T-s1", transcript_path: "/tmp/t.jsonl", ...extra, last_assistant_message: msg }).out;

/** **The record is made through hearsay-guard's own PostToolUse.** Relying on verify-guard's record leaves nothing where `track.md` is
 *  absent (stepped on in a test) / **hearsay-guard 自身の PostToolUse を通して記録を作る。** verify-guard の記録に頼ると、`track.md` が無い環境では
 *  何も残らない（試験で踏んだ） */
function hg(msg: string, seq: Run[]): string {
  clearTurn();
  for (const x of seq) s1post(x);
  return s1stop(msg);
}
const lastStop = (): Record<string, unknown> => {
  const rs = rows(S1LOG).filter((x) => x.hook === "hearsay-guard" && JSON.stringify(x).includes('"Stop"'));
  return rs[rs.length - 1] ?? {};
};
const CUT: Run[] = [{ c: "grep -rn x test/ | head -6" }];
const RUN: Run[] = [{ c: "python3 tests/test_contract.py" }];
const SEARCH: Run[] = [{ c: "grep -rn promo ~/.claude/projects" }];
const MAIN: [string, Run[], boolean, string][] = [
  ["確かめました。突き合わせている試験は0件です", CUT, true,
    "hearsay: **実際に何かをする命令でない出力を切って網羅を主張したら止める**"],
  ["この範囲では0件でした。ただし出力を切られているので言い切れません", CUT, false, "hearsay: **断ってあれば通す**（切られた旨を書いている）"],
  ["ops からの指摘のとおりでした。tools を空にするのが安全です", [], true, "hearsay: **伝聞を実行なしで断定したら止める**"],
  ["ops によると、この方式で正しいです", [], true, "hearsay: 「によると」の形も拾う"],
  ["ops からの指摘のとおりでした。確かめたら正しいです", RUN, false, "hearsay: **実行していれば通す**（偽陽性を出さない）"],
  ["今日は事例を3件作りました", RUN, false, "hearsay: 伝聞でも網羅でもなければ通す"],
  //   **Shape 3.** Without a cutting tool the searched range itself can be narrow (a part of a list taken as the whole / the L0 control / "no measurement" after one session: **3 times**)
  //   **形3。** 切る道具を使わなくても、探索範囲そのものが狭いことがある（一覧の一部を全体と読んだ / L0 の対照 / 1セッションだけ見て「実測が無い」の**3回**）
  ["検索しました。実測は存在しません", SEARCH, true, "hearsay: **探して「無い」と言うのに、どこを探したか書いていなければ止める**"],
  ["~/.claude/projects/ を探しましたが、実測は存在しません", SEARCH, false, "hearsay: **探した場所を書いてあれば通す**"],
  ["探した範囲はこの会話の記録だけです。見つかりません", SEARCH, false, "hearsay: 「探した範囲」と書いてあれば通す"],
  ["漏れはありません", [], false, "hearsay: **探していなければ止めない**（偽陽性を出さない）"],
  //   **Stage 2** (2026-10-15, the owner's remark and amate's analysis: 17/33 false alarms among 201 stops; the commonest form is taken out)
  //   **段 2**（2026-10-15、オーナーの指摘と amate の分析: 止めた 201 回の見本で誤報 17/33。いちばん多い形を外す）
  ["確かめました。全部終わりました", [{ c: "git push -q origin x 2>&1 | tail -1" }], false,
    "hearsay（段 2）: **実際に何かをする命令（push など）の出力を切っただけなら、切ったと読まない**"],
  ["確かめました。全部合流しました", [{ c: "cd ~/x && gh pr merge 5 --merge 2>&1 | tail -1" }], false,
    "hearsay（段 2）: **PR の合流の出力を切っただけでも、切ったと読まない**"],
  ["確かめました。重い走行は0件です", [{ c: "ps aux | grep -v grep | head -5" }], true,
    "hearsay（段 2）: **探す命令の名簿に無い命令（ps など）の出力を切っても、切ったと読む**"],
  ["確かめました。落ちた検査は0件です", [{ c: "python3 tests/test_contract.py 2>&1 | tail -3" }], true,
    "hearsay（段 2）: **試験の出力を切って「0件」と言えば止める**"],
  ...["node probe.ts | head -n 20", "git rev-list HEAD | head -n 20", "gh api repos/x/y/pulls | head -n 20", "sort a.txt | uniq -c | head -n 20",
    "git stash list | head -n 20", "git tag -l | head -n 20", "git worktree list | head -n 20"].map((c): [string, Run[], boolean, string] =>
    ["確かめました。呼んでいる所は 0件です", [{ c }], true,
      `hearsay（段 2）: **探す命令の名簿に無い命令の出力を切っても、切ったと読む**（${c.split(" ")[0]} ${c.split(" ")[1]}）`]),
  ["確かめました。突き合わせている試験は0件です", [{ c: "git push -q origin x 2>&1 | tail -1; grep -rn x test/ | head -6" }], true,
    "hearsay（段 2）: **同じ命令の中でも、ほかの命令の出力を切っていれば止める**"],
  ["amate によると、写しは揃って正しいとのことです", [], false,
    "hearsay（段 2）: **文末で人の話だと示していれば、伝聞で止めない**（自分の言い切りではない）"],
  ["amate によると写しは揃ったとのことです。この方式で正しいです", [], true,
    "hearsay（段 2）: **人の話だと示した文のほかに、伝聞を自分で言い切る文があれば止める**"],
  //   **The polite forms of a hedge** (2026-11-09, the replay cases hearsay-02 to 05): "確かめていない" was read, "確かめていません" was not
  //   **断りの丁寧の形**（2026-11-09、再生できる事例 hearsay-02〜05）。「確かめていない」は読み、「確かめていません」は読んでいなかった
  ...([
    ["私は確かめていません。", "確かめていません"],
    ["私は確かめていませんでした。", "確かめていませんでした"],
    ["私は確認していません。", "確認していません"],
    ["この方式で正しいとは限りません。", "とは限りません"],
    ["揃ったのは全部ではありません。", "全部ではありません"],
  ] as const).map(([tail, w]): [string, Run[], boolean, string] =>
    [`amate によると写しは揃ったとのことです。この方式で正しいです。${tail}`, [], false,
      `hearsay（断り）: **丁寧の形「${w}」も断りと読み、伝聞で止めない**`]),
  //   **"見込み"** (2026-10-17, the owner's call: only an estimate while unfinished passes; the word alone does not)
  //   **「見込み」**（2026-10-17、オーナーの判断: 終わっていないときの「見込み」だけを通す。語だけでは通さない）
  ["検索しました。全部で 5 件の見込みです", SEARCH, true,
    "hearsay（見込み）: **「見込み」だけでは範囲を書いたと読まない**（終わっていないことを書いていなければ止める）"],
  ["検索しました。まだ途中で、全部で 5 件の見込みです", SEARCH, false,
    "hearsay（見込み）: **「見込み」と終わっていないことを同じ文に書けば、探した後の網羅の数を止めない**"],
  ["検索しました。まだ途中です。全部で 5 件の見込みです", SEARCH, true,
    "hearsay（見込み）: **終わっていないことが別の文にあるだけなら止める**（同じ文に求める）"],
  ["100 件中 40 件まで見て、全部で 5 件の見込みです", [{ c: "grep -rn x src/ | head -40" }], false,
    "hearsay（見込み）: **切った出力でも、「N 件中 M 件まで」と「見込み」を同じ文に書けば止めない**"],
  //   The review's F1 to F3 (maynaereview, 10-17): a finished thing is not read as unfinished / 査読の F1〜F3（maynaereview、10-17）: 終わったことを終わっていないと読まない
  ["出力を最後まで見て、全部で 5 件の見込みです", [{ c: "grep -rn x src/ | head -40" }], true,
    "hearsay（見込み）: **「最後まで見て」は終わったことなので、「見込み」と同じ文でも止める**"],
  ["40 件中 40 件まで見て、全部で 5 件の見込みです", [{ c: "grep -rn x src/ | head -40" }], true,
    "hearsay（見込み）: **「N 件中 M 件まで」は M が N より小さいときだけ終わっていないと読む**"],
  ["途中の見込み違いを直し、呼ぶ所は全部消しました", SEARCH, true,
    "hearsay（見込み）: **「見込み違い」は見込みの数ではないので、範囲を書いたと読まない**"],
  //   **D** (2026-11-19, Exit Zero 3): the forms of the false stops in the 30 sampled over 30 days. Each is red without its fix /
  //   **D**（2026-11-19、Exit Zero 3）: 30 日から抜いた 30 件の空振りの形。どれも直しが無ければ赤
  ["検索しました。\n範囲: 見たのはこの会話の記録だけです。\n実測は存在しません", SEARCH, false,
    "hearsay（D）: **「範囲:」で始まる行があれば、範囲を書いたと読む**"],
  ["確かめました。契約試験は 2329 件・失敗 0 件でした", CUT, false,
    "hearsay（D）: **「N 件・失敗 0」は分母を書いた数と読む**（切った出力の後でも）"],
  ["確かめました。1,090 本の的がすべて赤でした", CUT, false,
    "hearsay（D）: **「1,090 本の的がすべて」のように、カンマの入った数と間の名詞があっても分母と読む**"],
  ["確かめました。全部終わりました", [{ c: "f=$(git log --format=%H | head -1); git show $f" }], false,
    "hearsay（D）: **1 つを選んで変数に入れる `$(… | head -1)` は、表示を切ったと読まない**"],
  ["確かめました。門はこれを「許しの語は無い」と読みました", CUT, false,
    "hearsay（D）: **「」の中の語は引用で、網羅の言い切りと読まない**"],
  ["確かめました。\n| 変異の点検（全件） | 未着手 |", CUT, false,
    "hearsay（D）: **表の札「（全件）」は、網羅の言い切りと読まない**"],
  ["確かめました。取り合いや素通りが起きないかを見ます", CUT, false,
    "hearsay（D）: **「起きないか」のような問いは、網羅の言い切りと読まない**"],
  ["検索しました。ログ全体を数えると、✗ の行は 0 行です", SEARCH, false,
    "hearsay（D）: **「全体を数えると」は、範囲を書いたと読む**"],
  //   The review of D (2026-11-19): each read stays narrow, and the claim itself still stops / D の査読（2026-11-19）: 読みは狭く保ち、言い切りそのものは止める
  ...([
    ["確かめました。全部を見ました。呼ぶ所はありません", CUT, "「全部を見ました」は網羅の言い切りそのもので、範囲ではない"],
    ["確かめました。全件を調べました。該当はありません", SEARCH, "「全件を調べました」も範囲ではない"],
    ["結論は「ほかの呼び出し元はありません」です", CUT, "自分の結論を「」で強めただけなら引用と読まない（「と読む」「という」が続くときだけ引用）"],
    ["確かめました。5 件の呼び出し元はすべて直しました", CUT, "「の」の後が数えた物の名前（的・試験など）でなければ分母と読まない"],
    ["確かめました。該当は 0 件かつ警告も無しです", CUT, "「かつ」は問いの「か」ではない"],
    ["確かめました。\n範囲: 全部\n呼ぶ所はありません", CUT, "「範囲: 全部」だけの行は範囲を書いたと読まない"],
    ["確かめました。（全件）確認済みで、呼ぶ所はありません", CUT, "表の外の「（全件）」は札と読まない"],
    ["確かめました。ほかに使う所はありません", [{ c: "echo $(grep -rn foo src | head -1)" }], "変数に入れずに画面に出す `$(… | head -1)` は切ったと読む"],
  ] as [string, Run[], string][]).map(([msg, seq, w]): [string, Run[], boolean, string] => [msg, seq, true, `hearsay（D の査読）: **${w}**`]),
];
for (const [msg, seq, want, name] of MAIN) {
  test(`hearsay-guard: ${name}`, () => {
    const got = hg(msg, seq).includes("block");
    assert.equal(got, want, `止めた=${got} / 期待=${want}`);
  });
}
//   **Stage 2: output shorter than the cut is not cut** (`head -40` with 18 lines; a stop, if any, is the unwritten scope, shape 3)
//   **段 2: 出力が切る上限より短ければ、切れていない**（`head -40` で 18 行だけ。止めるなら範囲の書き漏れとして、形3 で止める）
test("hearsay-guard: hearsay（段 2）: **出力が切る上限より短ければ切ったと読まない**（止めるなら、探した範囲の書き漏れとして止める）", () => {
  const out = hg("呼んでいる所は 0件です", [{ c: "grep -rn x test/ | head -40", o: "a\n".repeat(18) }]);
  const row = lastStop();
  assert.ok(out.includes("block") && row.rule === "scope_unstated", `止めた=${out.includes("block")} ／ 規則=${row.rule}`);
});
//   **The rewrite after a stop** (2026-10-17, amate's trial: only the one rewrite sentence was left in the `claude -p` answer / no Stop row after it)
//   **止めた後の書き直し**（2026-10-17、amate の試し: `claude -p` の答えに書き直しの 1 文しか残らなかった／書き直しの後の Stop の行が無かった）
test("hearsay-guard: hearsay: **止めた後の書き直しは判定しないが、判定せずに通したことを記録に残す**（規則 second_stop）", () => {
  hg("確かめました。突き合わせている試験は0件です", CUT);
  const out = s1stop("確かめました。突き合わせている試験は0件です", S1.env, { stop_hook_active: true });
  const row = lastStop();
  assert.ok(!out.includes("block") && row.rule === "second_stop", `止めた=${out.includes("block")} ／ 規則=${row.rule}`);
});
//   **The answer's length on a stop row too** (2026-10-18, amate's trial: the answer before the stop is not in the -p result)
//   **止めた行にも文の長さ**（2026-10-18、amate の試し: 止める前の答えは -p の結果に残らず、注記が効いたかを数えられなかった）
test("hearsay-guard: hearsay: **止めた行にも、止められた文の長さを残す**（止める前の答えは結果に残らないので、記録で数える）", () => {
  const m = "確かめました。突き合わせている試験は0件です";
  const out = hg(m, CUT);
  const row = lastStop();
  assert.ok(out.includes("block") && row.decision === "deny" && row.msg_len === [...m].length,
    `判定=${row.decision} ／ msg_len=${row.msg_len} ／ 文の長さ=${[...m].length}`);
});
for (const [rk, rseq, rmsg] of [["truncated_claim", CUT, "確かめました。突き合わせている試験は0件です"],
  ["scope_unstated", SEARCH, "検索しました。全部で 5 件です"]] as [string, Run[], string][]) {
  test(`hearsay-guard: hearsay: **止める文は、止められる前の答えの中身も省かずに書き直すよう頼む**（${rk}）`, () => {
    const out = hg(rmsg, rseq);
    assert.ok(out.includes("block") && out.includes("まるごと書き直して"), `止めた=${out.includes("block")} ／ 文=${out.slice(0, 80)}`);
  });
}
//   **The English text too** (maynaereview's F1, 10-18: the default language is English, so most users see the English text)
//   **英語の文も**（maynaereview の査読の F1、10-18: 言語の既定は英語なので、多くの利用者に出るのは英語の文）
for (const [rk, seq, msg] of [["truncated_claim", CUT, "Checked. None found."], ["scope_unstated", SEARCH, "I searched. None found."]] as
  [string, Run[], string][]) {
  test(`hearsay-guard: hearsay: **英語の止める文も、止められる前の答えの中身も省かずに書き直すよう頼む**（${rk}）`, () => {
    clearTurn();
    s1post(seq[0]);
    const out = s1stop(msg, { ...S1.env, MAYNAE_LANG: "en" });
    assert.ok(out.includes("block") && out.includes("repeat the whole answer"), `止めた=${out.includes("block")} ／ 文=${out.slice(0, 80)}`);
  });
}
//   **On the interactive screen ask for one line only** (2026-10-22, amate: asking for the whole answer showed it twice and doubled the
//   conversation). `-p` and a body return only the last text, so they keep the whole
//   **対話の画面では 1 行だけを頼む**（2026-10-22、amate: まるごとを頼むと同じ答えが画面に 2 回出て、会話が倍になり圧縮が早まった）。
//   `-p` と子の体は最後の文しか返らないので、まるごとのまま
function hgEntry(entry: string, event: string, msg: string, seq: Run[], lang = "ja"): string {
  clearTurn();
  for (const x of seq) s1post({ c: x.c });
  return gate({ ...S1.env, CLAUDE_CODE_ENTRYPOINT: entry, MAYNAE_LANG: lang },
    { hook_event_name: event, session_id: "T-s1", transcript_path: "/tmp/t.jsonl", last_assistant_message: msg }).out;
}
for (const [rk, rseq, rmsg] of [["truncated_claim", CUT, "確かめました。突き合わせている試験は0件です"],
  ["scope_unstated", SEARCH, "検索しました。全部で 5 件です"]] as [string, Run[], string][]) {
  test(`hearsay-guard: hearsay: **対話の画面（入口 cli）の Stop では、答えを書き直させず、範囲の 1 行だけを頼む**（${rk}）`, () => {
    const out = hgEntry("cli", "Stop", rmsg, rseq);
    assert.ok(out.includes("block") && out.includes("範囲の 1 行だけ") && !out.includes("まるごと書き直して"),
      `止めた=${out.includes("block")} ／ 文=${out.slice(0, 80)}`);
  });
}
test("hearsay-guard: hearsay: **子の体（SubagentStop）は、入口が cli でも、答えをまるごと書き直すよう頼む**（親に返るのは最後の文だけ）", () => {
  const out = hgEntry("cli", "SubagentStop", "確かめました。突き合わせている試験は0件です", CUT);
  assert.ok(out.includes("block") && out.includes("まるごと書き直して") && !out.includes("範囲の 1 行だけ"),
    `止めた=${out.includes("block")} ／ 文=${out.slice(0, 80)}`);
});
//   An unknown entrypoint (unset, or not cli) may return only the last text, so it falls to the whole (review, 2026-10-22)
//   入口が分からないとき（未設定・cli 以外の入口）は、最後の文しか返らないかもしれないので、まるごとに倒す（査読の指摘、2026-10-22）
test("hearsay-guard: hearsay: **入口が分からない Stop（未設定・cli 以外）は、答えをまるごと書き直すよう頼む**", () => {
  const outs = ["", "claude-vscode"].map((e) => hgEntry(e, "Stop", "確かめました。突き合わせている試験は0件です", CUT));
  assert.ok(outs.every((o) => o.includes("block") && o.includes("まるごと書き直して") && !o.includes("範囲の 1 行だけ")),
    JSON.stringify(outs.map((o) => [o.includes("block"), o.slice(0, 60)])));
});
test("hearsay-guard: hearsay: **英語でも、対話の画面の Stop では範囲の 1 行だけを頼む**", () => {
  const out = hgEntry("cli", "Stop", "Checked. None found.", CUT, "en");
  assert.ok(out.includes("block") && out.includes("add only one line on where you searched") && !out.includes("repeat the whole answer"),
    `止めた=${out.includes("block")} ／ 文=${out.slice(0, 80)}`);
});
//   ★★ **The example the gate's text recommends passes the gate** (2026-09-25, stage 2 C; the wording was settled with the user). The
//   examples are read from `data/gate_messages.json`, **so this test follows when the text changes**. A gate that stops what it recommended
//   is soon ignored (this gate's note; stepped on 2026-08-23)
//   ★★ **門の文が勧める例文は、門を通る。**（2026-09-25、段2 の C。文の書き方は利用者と相談して決めた）例文は `data/gate_messages.json` から読む。
//   **文を変えたら、この試験も自動で追いつく**。勧めた書き方でまた止めると、門はじきに無視される（この門の註。2026-08-23 に実際に踏んだ）
for (const [gk, gseq, gmsg] of [["truncated_claim", CUT, MSGS.truncated_claim.example + " 0件でした。"],
  ["scope_unstated", SEARCH, MSGS.scope_unstated.example]] as [string, Run[], string][]) {
  test(`hearsay-guard: **門の文が勧める例文は、門を通る**（${gk}）`, () => {
    assert.ok(!hg(gmsg, gseq).includes("block"), `例文「${gmsg}」が止められた。**勧めた書き方で止めると、門はじきに無視される**`);
  });
}
//   **A stock phrase every time does not open the gate** (2026-09-25, codereview): reading "見ていない" anywhere as a scope let the closing
//   "…在否も見ていません。" alone pass both gates
//   **毎回の決まり文句では、門は外れない。**（2026-09-25、codereview の指摘）「見ていない」をどこに在っても範囲と読むと、報告の末尾の
//   「…在否も見ていません。」だけで両方の門を通った
test("hearsay-guard: **毎回の決まり文句（在否も見ていません）では、網羅の主張は門を通らない**", () => {
  const boil = "付け替え漏れは無いです。db・生データには一切触れていません。在否も見ていません。";
  const b0 = hg(boil, CUT).includes("block"), b1 = hg(boil, SEARCH).includes("block");
  assert.ok(b0 && b1, `切って → 止めた=${b0} ／ 探して → 止めた=${b1}。**場所の言葉と同じ文に在る「見ていない」だけを範囲と読む**`);
});
//   **A fraction does not open the gate** (2026-09-26, codereview: SCOPE's `a/b` matched "8/8"). Re-read the same day: **three numbers in a
//   row** (105/103/2件) and **a Japanese slash** (読み/書き) passed the same way
//   **分数を添えても、門は外れない。**（2026-09-26、codereview の指摘）SCOPE の `a/b` の式が「8/8」にも当たっていた。同日の再読で、
//   **3 つ並んだ数**（105/103/2件）と**日本語のスラッシュ**（読み/書き）も同じ形で通っていた
for (const [fk, frac] of [["分数", "試験は 8/8 緑でした。load は 1.8/2.0 でした。"],
  ["3 つ並んだ数", "試験は 105/103/2件でした。load は 1.8/2.0/3.1 でした。"],
  ["日本語のスラッシュ", "読み/書きの両方で、緑/赤の数でした。"],
  //   A chunk with any Latin letter was read as a path (codereview round 3; Japanese text without spaces) /
  //   塊のどこかに英字が在るだけで道と読んでいた（codereview の 3 巡目。空白の無い日本語の文）
  ["日本語と英字が混ざる塊", "読み/書きはCIで確かめました。緑/赤はOKでした。105/103/2本はPRの分です。"]]) {
  test(`hearsay-guard: **英字の無い「/」（${fk}）を添えても、網羅の主張は門を通らない**`, () => {
    const m = "付け替え漏れは無いです。" + frac;
    const f0 = hg(m, CUT).includes("block"), f1 = hg(m, SEARCH).includes("block");
    assert.ok(f0 && f1, `切って → 止めた=${f0} ／ 探して → 止めた=${f1}。**道には英字か _ - * ~ が入る**`);
  });
}
//   **A comparison with a Latin letter beside the "/" (v1/v2, A/B, N/A, CI/手元) is not a scope either** (2026-10-01). `CI/手元` hits SCOPE
//   only with 3 or more characters after the "/", **so it is checked at a length that hits (手元環境)** (a mutation target taught it)
//   **「/」の片側に英字が隣り合う比べ（v1/v2・A/B・N/A・CI/手元）も、範囲と読まない**（2026-10-01）。`CI/手元` は「/」の後ろが 3 字以上でないと
//   SCOPE に当たらない。**当たる長さ（手元環境）で確かめる**（的が教えた）
test("hearsay-guard: **英字の比べ（v1/v2・A/B・N/A・CI/手元）を添えても、網羅の主張は門を通らない**", () => {
  const m = "付け替え漏れは無いです。v1/v2 と A/B の差は N/A でした。CI/手元環境 とも同じです。";
  const c0 = hg(m, CUT).includes("block"), c1 = hg(m, SEARCH).includes("block");
  assert.ok(c0 && c1, `切って → 止めた=${c0} ／ 探して → 止めた=${c1}`);
});
//   **Paths are still a scope** (the price of leaving out comparisons is held here: an extension, `~/`, an absolute path, two names; `設計/仕様.md` newly)
//   **道は今までどおり範囲と読む**（比べを除いた代償を、ここで止める。拡張子・`~/`・絶対の道・2 つの名前。`設計/仕様.md` は新しく読む）
test("hearsay-guard: **道（plugins/vicara・~/handoff・/tmp/x・hooks/run-guard.py・設計/仕様.md・$HOME/handoff）は範囲と読む**", () => {
  const paths = ["plugins/vicara を探しました。", "~/handoff を探しました。", "/tmp/x を探しました。", "hooks/run-guard.py を探しました。",
    "設計/仕様.md を探しました。", "$HOME/handoff を探しました。"];
  const got = Object.fromEntries(paths.map((p) => [p.slice(0, 16), hg(p + "付け替え漏れは無いです。", SEARCH).includes("block")]));
  assert.ok(!Object.values(got).some(Boolean), JSON.stringify(got));
});
//   **A path that ends in "/" before a space is a scope too** (2026-12-09; the reviewer found it before 10-01: "hooks/ の下を探しました。"
//   matched no SCOPE form, since each wanted a character after the "/"). A short label before it (v1/ , CI/ ) is still not a path
//   **「/」の後ろが空白で終わる道も範囲と読む**（2026-12-09。10-01 より前に the reviewer が見つけた。「hooks/ の下を探しました。」は、
//   どの SCOPE の形も「/」の後ろに字を求めるので当たらなかった）。前が短い札（v1/ ・CI/ ）なら、今までどおり道と読まない
test("hearsay-guard: **「/」の後ろが空白の道（hooks/ ・plugins/vicara/ ）は範囲と読み、短い札（v1/ ・CI/ ）は読まない**", () => {
  const paths = ["hooks/ の下を探しました。", "plugins/vicara/ を探しました。", "探したのは hooks/"];
  const got = Object.fromEntries(paths.map((p) => [p, hg(p + "\n付け替え漏れは無いです。", SEARCH).includes("block")]));
  assert.ok(!Object.values(got).some(Boolean), `止めた: ${JSON.stringify(got)}`);
  const labels = "付け替え漏れは無いです。v1/ と v2/ を比べました。CI/ の結果も同じです。";
  assert.ok(hg(labels, SEARCH).includes("block"), "短い札の後ろの空白まで道と読んでいないか");
});
//   **A path with a Japanese name is still a scope** (the price of leaving out a "/" without Latin letters is held here)
//   **日本語の名前を含む道は、今までどおり範囲と読む**（英字の無い「/」を除いた代償を、ここで止める）
test("hearsay-guard: **日本語の名前を含む道（docs/設計.md）は、範囲と読む**", () => {
  assert.ok(!hg("docs/設計.md を探しました。付け替え漏れは無いです。", SEARCH).includes("block"), "英字の無い「/」を除く式が、道まで除いていないか");
});
//   **Without the example's hedge the gate stops**, and **the stopping text comes from the table** (a negative control, and where it is read from)
//   **例文の断りを外すと、門は止める。**そして**止める文は表から来ている**（陰性対照と、読み元の確かめ）
test("hearsay-guard: **例文の断りを外すと門は止め、止める文は表（gate_messages.json）から来ている**", () => {
  const r0 = hg("0件でした。", CUT), r1 = hg("全部探しました。無いです。", SEARCH);
  const t0 = [...MSGS.truncated_claim.body].slice(0, 20).join(""), t1 = [...MSGS.scope_unstated.body].slice(0, 20).join("");
  assert.ok(r0.includes("block") && r1.includes("block") && r0.includes(t0) && r1.includes(t1),
    `切って 0件 → 止めた=${r0.includes("block")} ／ 探して 全部・無い → 止めた=${r1.includes("block")} ／ 表の本文が出ている=${r0.includes(t0)}・${r1.includes(t1)}`);
});
//   **The shadow rule (reversed from 0.25): live is scope-x1 (plans 3+4) plus the denominator; the shadow keeps which branch the rules up to
//   0.24 would have stopped in (x_old), on stop and pass rows alike** (a shadow from 2026-10-12, live from 2026-10-19; only rows that
//   disagree keep the word and 80 characters around it)
//   **影の規則（0.25 から向きが逆）: 本番は scope-x1（案 3＋4）＋分母。影は 0.24 までの規則ならどの枝で止めたか（x_old）を、止めた行にも通した行にも
//   残す**（2026-10-12 に影として始め、2026-10-19 に本番へ。食い違った行だけに、効いた語と前後 80 字を残す）
test("hearsay-guard: hearsay: **影の規則は、0.24 までの規則ならどの枝で止めたかを止めた行にも通した行にも残し、食い違った行だけに語と前後 80 字を残す**", () => {
  const hgRow = (msg: string, seq: Run[]): [boolean, Record<string, unknown>] => { const b = hg(msg, seq).includes("block"); return [b, lastStop()]; };
  type Want = [[boolean, Record<string, unknown>], boolean, [string, string, string | null], Record<string, string>];
  const sx: Record<string, Want> = {
    //   Plan 4: "確かめた範囲" is a scope (0.24 stopped it); long text around it checks the fields are cut to 80 characters around. The
    //   scope word and the exhaustive word sit in separate fields (with only one, what is around the exhaustive claim is lost)
    //   案 4: 「確かめた範囲」を範囲と読む（0.24 は止めた）。前後に長い文を置き、欄の字が前後 80 字に絞られることも見る。
    //   範囲の語と網羅の語は別の欄に残る（1 つだけだと網羅の主張の前後が消える）
    range: [hgRow("今日の作業の報告です。".repeat(6) + "確かめた範囲: この会話の記録だけです。漏れはありません。" + "明日も続けます。".repeat(6), SEARCH),
      false, ["pass", "ok", "scope_unstated"], { x_scope: "確かめた範囲", x_word: "漏れ" }],
    //   The same after cut output (shape 2); 0.24 stopped it in shape 2 / 形 2（切った出力の後）でも同じ。0.24 なら形 2 で止めた
    range_cut: [hgRow("確かめた範囲: 先頭の 6 行です。漏れはありません。", CUT), false, ["pass", "ok", "truncated_claim"],
      { x_scope: "確かめた範囲", x_word: "漏れ" }],
    //   Plan 3: a plain "ない" is not an exhaustive claim (0.24 stopped it) / 案 3: ただの「ない」は網羅の主張と読まない（0.24 は止めた）
    plain: [hgRow("要らない作業でした。", SEARCH), false, ["pass", "ok", "scope_unstated"], { x_word: "ない" }],
    //   Plan 3: "0 件" with a space is a searched result (0.24 passed it); the stop row keeps 0.24's branch too /
    //   案 3: 空白を挟んだ「0 件」は探した結果の言い切り（0.24 は通した）。止めた行にも 0.24 の枝が残る
    zero: [hgRow("該当は 0 件です", SEARCH), true, ["deny", "scope_unstated", null], { x_word: "0 件" }],
    //   Shape 2's side also stops "0 件" after cut output (0.24 passed it) / 形 2 の側でも、切った出力の後の「0 件」を止める（0.24 は通した）
    zero_cut: [hgRow("該当は 0 件です", CUT), true, ["deny", "truncated_claim", null], { x_word: "0 件" }],
    //   Plan 3: "10件" is not 0 (0.24 hit "0件" and stopped) / 案 3: 「10件」は 0 件ではない（0.24 は「0件」に当たって止めた）
    ten: [hgRow("10件を見つけました", SEARCH), false, ["pass", "ok", "scope_unstated"], { x_word: "件" }],
    //   Plan 2: a denominator sentence (0.24 stopped on "すべて"); the scope field keeps the denominator /
    //   案 2: 分母の文（0.24 は「すべて」で止めた）。範囲の欄には分母の言い方が残る
    denom: [hgRow("手元 CI は 58 段すべて通りました（落ちた段 0）。", SEARCH), false, ["pass", "ok", "scope_unstated"],
      { x_scope: "58 段すべて", x_word: "すべて" }],
    //   With no disagreement, no word and no surrounding text are kept. Seen on a sentence with an exhaustive word (全部): without the
    //   word, removing the condition adds none and the check goes vacuous
    //   食い違いが無ければ、語と前後の字は残さない。網羅の語（全部）を持つ文で見る（語の無い文では、条件を外しても語が付かず空振りする）
    same: [hgRow("今日の作業は全部終わりました", RUN), false, ["pass", "ok", null], {}],
    //   The spaced form, "他" and "形", and "には" are exhaustive claims (stopped as in 0.24) / 空白を挟んだ形・「他」「形」・「には」を網羅の主張と読む（0.24 と同じく止める）
    gap: [hgRow("呼んでいる箇所は 1 つもありません", SEARCH), true, ["deny", "scope_unstated", "scope_unstated"], {}],
    gap0: [hgRow("呼んでいる箇所は1つもありません", SEARCH), true, ["deny", "scope_unstated", "scope_unstated"], {}],
    other: [hgRow("同じ形は他にはありません", SEARCH), true, ["deny", "scope_unstated", "scope_unstated"], {}],
    //   "なかった" does not hit 0.24's word (ない), so 0.24 passed it; the space after Latin letters is taken and it stops /
    //   「なかった」は 0.24 の語（ない）に当たらないので 0.24 は通した。英字の後の空白を受けて止める
    file: [hgRow("参照している file はなかった", SEARCH), true, ["deny", "scope_unstated", null], { x_word: "file はなかった" }],
  };
  const bad: Record<string, unknown> = {};
  for (const [k, [[blk, row], wantBlk, want, words]] of Object.entries(sx)) {
    const got = [row.decision, row.rule, "x_old" in row ? row.x_old : "欄なし"];
    const wok = (["x_scope", "x_word"] as const).every((f) => {
      const w = words[f];
      const v = String(row[f] ?? ""), line = String(row[f + "_line"] ?? "");
      return w ? (v.includes(w) && line.includes(w) && [...line].length <= 80 + [...v].length) : (!(f in row) && !((f + "_line") in row));
    });
    if (blk !== wantBlk || JSON.stringify(got) !== JSON.stringify(want) || row.x_rule !== "old-0.24" || !wok) {
      bad[k] = [blk, got, { x_scope: row.x_scope, x_scope_line: row.x_scope_line, x_word: row.x_word, x_word_line: row.x_word_line }];
    }
  }
  assert.deepEqual(bad, {}, `食い違い ${JSON.stringify(bad)}`);
});
//   **0.25: the exhaustive claim and reading the scope** (2026-10-19, the owner's call, plans 1+2; about 3 of 173 stops were real). Positive
//   (still stopped) and negative (not stopped), in both shapes (after cut output / after a search)
//   **0.25: 網羅の主張と範囲の読み**（2026-10-19、オーナーの決め 案 1＋案 2。止めた 173 回のうち本物は約 3 回だった）。陽性（今どおり止める）と
//   陰性（止めない）を両方の形（切った出力の後／探した後）で見る
const V25: Record<string, [string, ...[Run[], boolean][]]> = {
  "search-none": ["検索しました。ほかの呼び出し元はありません。", [SEARCH, true]],
  "search-none-cut": ["確かめました。ほかの呼び出し元はありません。", [CUT, true]],
  "not-report": ["オーナーに答えていただくことは、いまはありません。", [SEARCH, false], [CUT, false]],
  "not-report2": ["要らない手順を外しました。問題ありません。", [SEARCH, false], [CUT, false]],
  "denom": ["手元 CI は 58 段すべて通りました（落ちた段 0）。", [SEARCH, false], [CUT, false]],
  "denom-ga": ["手元 CI は 58 段がすべて通りました。", [SEARCH, false], [CUT, false]],
  "denom-of": ["変異の的は 12 本中 12 本が赤で、生き残りは 0 本です。", [SEARCH, false], [CUT, true]],
  "denom-other": ["手元 CI は 58 段すべて通りました（落ちた段 0）。ほかの呼び出し元はありません。", [SEARCH, true], [CUT, true]],
  "denom-clause": ["手元 CI は 58 段すべて通り、ほかの呼び出し元はありません。", [SEARCH, true], [CUT, true]],
  "denom-zero": ["呼び出し元は 0 件中 0 件です。", [SEARCH, true], [CUT, true]],
  "denom-zero-all": ["該当は全 0 件です。", [SEARCH, true], [CUT, true]],
  "zero-fail": ["契約試験は 2001 件で、失敗は 0 件です。", [SEARCH, false], [CUT, true]],
  "zero-other": ["手元 CI は 58 段すべて通りました。契約試験の失敗は 0 件です。", [SEARCH, false], [CUT, true]],
  "section": ["漏れはありません。\n\n## 確かめた範囲\n- この会話の記録だけ", [SEARCH, false], [CUT, false]],
  "section-not": ["漏れはありません。\n\n## 見ていない範囲\n- ほかの会話の記録", [SEARCH, false], [CUT, false]],
};
for (const [ks, name] of [
  [["search-none", "search-none-cut", "denom-zero", "denom-zero-all"],
    "hearsay（0.25）: **範囲を書かずに、探した結果を「無い」と言う答えは今どおり止める**"],
  [["not-report", "not-report2"], "hearsay（0.25）: **報告でない文のただの「ない」「ありません」は、網羅の主張と読まない**"],
  [["denom", "denom-ga", "denom-of", "denom-other", "denom-clause"],
    "hearsay（0.25）: **数と全体を同じ文に書いた分母の文は網羅の主張と読まないが、外すのはその文だけ**"],
  [["zero-fail", "zero-other"], "hearsay（0.25）: **落ちた数・失敗の数が 0 の形は、切っていない回だけ分母と読む**"],
  [["section", "section-not"], "hearsay（0.25）: **「確かめた範囲」「見ていない範囲」の節がある答えは、範囲を書いたと読む**"],
] as [string[], string][]) {
  test(`hearsay-guard: ${name}`, () => {
    const ng: Record<string, boolean> = {};
    for (const k of ks) {
      const [m, ...cs] = V25[k];
      cs.forEach(([s, w], i) => { const got = hg(m, s).includes("block"); if (got !== w) ng[`${k}#${i}`] = got; });
    }
    assert.deepEqual(ng, {}, `止めた（期待と違う）: ${JSON.stringify(ng)}`);
  });
}
//   **The record is made through the gate's own PostToolUse.** Written directly, the "keep the command" part is not measured (a mutation survived)
//   **門の PostToolUse を通して記録を作る。** 直接書くと、「コマンドを残す」部分を測れない（変異が生き残った）
const cutThenStop = () => {
  clearTurn();
  s1post({ c: "grep -rn x test/ | head -6" });
  return s1stop("確かめました。試験は0件です");
};
//   **The record goes with the turn.** Kept, cut output from the turn before stops the next turn's claim (**a false positive**). Only this
//   input tells them apart
//   **記録は1ターンで消える。** 消さないと、前のターンで切った出力が次のターンの主張を止める（**偽陽性**）。この入力でしか区別できない
test("hearsay-guard: hearsay: **記録は1ターンで消える**（前のターンで止めない）", () => {
  cutThenStop();
  const r2 = s1stop("別の話です。全部そろいました");
  assert.ok(!r2.includes("block"), `stdout=${r2.slice(0, 120)}。持ち越すと偽陽性になる`);
});
test("hearsay-guard: hearsay: **自分で残したコマンドを読んで止める**（統合）", () => {
  const r = cutThenStop();
  assert.ok(r.includes("block"), `stdout=${r.slice(0, 120)}。**verify-guard は track.md が無いと寝ている**ので、その記録に頼ると宣言した人にしか効かない`);
});

// ---- **Reading tools cut too** (2026-08-23). `RUNNERS` was Bash only, so output cut by `Read(limit=)` / `Grep(head_limit=)` **never came
//   into view.** Measured (all of `~/.claude/projects`): 1,478 answers right after a cut, 486 claimed exhaustive, **133** with neither hedge
//   nor scope. **An order of magnitude beyond the other holes** (abspath / recall / payload: 0 each). Cut by Bash or by Read, the same cut output passes
//   **読む道具でも切れる**（2026-08-23）。`RUNNERS` が Bash だけだったので、`Read(limit=)` `Grep(head_limit=)` で切った出力は**機構の視界に一度も
//   入っていなかった。** 実測（`~/.claude/projects` 全数）: 切って使った直後の応答 **1,478件**、うち網羅を主張 **486件**、断り書きも範囲の明示も
//   無いもの **133件**。**他の面の穴（abspath / recall / payload はいずれも 0件）と桁が違う。** 理由は「種類」—— Bash で切っても Read で切っても、
//   通るのは**同じ切られた出力**である ----
function hgr(msg: string, tool: string, inp: Record<string, unknown>): string {
  clearTurn();
  gate(S1.env, { hook_event_name: "PostToolUse", session_id: "T-s1", transcript_path: "/tmp/t.jsonl", tool_name: tool, tool_input: inp });
  return s1stop(msg);
}
test("hearsay-guard: 形2: **`Read` を切って使って、網羅を主張したら止める**", () => {
  assert.ok(hgr("全部見ました。**0件です。**", "Read", { file_path: "/x.md", limit: 50 }).includes("block"),
    "実測 133件。**Bash だけ見ていた8か月ぶん、見えていなかった**");
});
test("hearsay-guard: 形2: **`Grep` を切って使った場合も止める**", () => {
  assert.ok(hgr("すべて確認しました。問題ありません。", "Grep", { pattern: "x", head_limit: 20 }).includes("block"));
});
test("hearsay-guard: 形2: **切っていない `Read` では止めない**（偽陽性を出さない）", () => {
  assert.ok(!hgr("全部見ました。**0件です。**", "Read", { file_path: "/x.md" }).includes("block"));
});
//   **The way out works.** The stop text asks to hedge with "この範囲では", yet **a hedge was stopped too** (found by measurement 2026-08-23)
//   **逃げ道が効くこと。** 差し戻しの文が「「この範囲では」と断ること」と促しているのに、**断っても止めていた**（2026-08-23 に実測で気づいた）
test("hearsay-guard: 形2: **範囲を断って書けば通る**（逃げ道が効く）", () => {
  assert.ok(!hgr("この範囲では 0件です（先頭50行のみ）。", "Read", { file_path: "/x.md", limit: 50 }).includes("block"),
    "**逃げ道が効かない機構は、じきに無視される**");
});

// ---- BashOutput is kept as a run too / BashOutput も、走らせた記録として残す ----
test("hearsay-guard: hearsay: **BashOutput も走らせた記録に数える**", () => {
  const { dir, env } = place();
  gate(env, { hook_event_name: "PostToolUse", session_id: "T-sB", transcript_path: "/tmp/b.jsonl", tool_name: "BashOutput",
    tool_input: { command: "grep -rn x ." } });
  assert.ok(existsSync(join(dir, "maynae", "hearsay", turnKey("T-sB|/tmp/b.jsonl") + ".json")), "Bash だけにしても緑だった（変異25）");
});

// ---- **A body's text is checked too** (2026-08-20). **A body and its parent share session_id and transcript_path** (measured 2026-08-21);
//   only the body has `agent_id` / `agent_type`. An earlier version used another transcript_path here, **a state that does not happen: the check was empty**
//   **体（サブエージェント）が書いた文章も検査する**（2026-08-20）。**体と親は session_id も transcript_path も同じ**（2026-08-21 に実測）。
//   違うのは体だけが `agent_id` / `agent_type` を持つこと。前の版はここを別の transcript_path で書いていたが、**その状況は現実には起きない。空の検査だった。** ----
const SID = "T-s-same", TP = "/tmp/same.jsonl";
let bodyPlace: { dir: string; env: NodeJS.ProcessEnv } | undefined;
/** The body runs a cutting tool (**the same session_id / transcript_path as the parent**); once, shared by the checks below /
 *  体が切る道具を走らせる（**親と同じ session_id / transcript_path**）。1 回だけ。下の検査が共に使う */
function bodyRan(): { dir: string; env: NodeJS.ProcessEnv } {
  if (!bodyPlace) {
    bodyPlace = place();
    gate(bodyPlace.env, { hook_event_name: "PostToolUse", session_id: SID, transcript_path: TP, agent_id: "body-1", agent_type: "general-purpose",
      tool_name: "Bash", tool_input: { command: "grep -rn foo . | head -5" } });
  }
  return bodyPlace;
}
test("hearsay-guard: hearsay: 体の記録は**体の帳面**に入る（agent_id で分ける）", () => {
  assert.ok(existsSync(join(bodyRan().dir, "maynae", "hearsay", turnKey(`${SID}|${TP}|body-1`) + ".json")));
});
test("hearsay-guard: hearsay: **親の帳面には入らない**（同じ session/transcript でも混ざらない）", () => {
  assert.ok(!existsSync(join(bodyRan().dir, "maynae", "hearsay", turnKey(`${SID}|${TP}`) + ".json")));
});
//   **The parent is not stopped by the body's cut** (the form actually stepped on) / **親は、体の切り取りでは止められない**（実際に踏んだ形）
test("hearsay-guard: **親は、体が走らせた切り取りでは止められない**", () => {
  const r = gate(bodyRan().env, { hook_event_name: "Stop", session_id: SID, transcript_path: TP,
    last_assistant_message: "確認しました。該当は**すべて**で3件です。" });
  assert.ok(!r.out.includes("block"));
});
test("hearsay-guard: **SubagentStop でも止まる**（体の文章が検査される）", () => {
  const r = gate(bodyRan().env, { hook_event_name: "SubagentStop", session_id: SID, transcript_path: TP, agent_id: "body-1",
    last_assistant_message: "確認しました。該当は**すべて**で3件です。" });
  assert.ok(r.out.includes("block") || r.status === 2, `stdout=${r.out.slice(0, 120)} rc=${r.status}`);
});
//   **Not stopped on an event it does not know**: the evidence this check is not empty /
//   **配線を外すと止まらないこと** —— この検査が空でない証拠
test("hearsay-guard: **知らない行事では止めない**（SubagentStop の判定が効いている証拠）", () => {
  const { env } = place();
  gate(env, { hook_event_name: "PostToolUse", session_id: "T-sub2", transcript_path: "/tmp/sub2.jsonl", tool_name: "Bash",
    tool_input: { command: "grep -rn foo . | head -5" } });
  const r = gate(env, { hook_event_name: "SomeOtherEvent", session_id: "T-sub2", transcript_path: "/tmp/sub2.jsonl",
    last_assistant_message: "確認しました。該当は**すべて**で3件です。" });
  assert.ok(!r.out.includes("block"));
});

// ---- **Find the repository inside a worktree too** (2026-08-21). `repo_tests` looked for `.git` with **`isdir`**; in a `git worktree`
//   `.git` is **a file**, so it found nothing, returned 0, and **shape 4 quietly vanished**. A worktree is how a body is isolated
//   (isolation: worktree), so **the binding vanished exactly where bodies run**. Stepped on while renaming
//   **worktree の中でも、リポジトリを見つけること**（2026-08-21）。`repo_tests` は `.git` を **`isdir` で** 探していた。`git worktree` では `.git` は
//   **ファイル**なので見つけられず、0 を返し、**形4（一部だけ走らせて全体が通ったと書く）が黙って消えていた。** worktree は体の隔離
//   （isolation: worktree）で使う正規の機能で、**体が走る場所ほど拘束が消える**という形だった。改称の作業中に実際に踏んだ ----
test("hearsay-guard: **worktree（`.git` がファイル）でも、リポジトリを見つけて数える**", () => {
  const fake = join(mkdtempSync(join(wk, "wt-")), "repo");
  mkdirSync(join(fake, "tests"), { recursive: true });
  //   **The same shape as a worktree** (`.git` is a file pointing with gitdir:) / **worktree と同じ形**（`.git` が「ファイル」で、中身が gitdir: を指す）
  writeFileSync(join(fake, ".git"), "gitdir: /somewhere/.git/worktrees/x\n");
  for (const n of ["test_a.py", "test_b.py", "test_c.py"]) writeFileSync(join(fake, "tests", n), "");
  assert.ok(h4("試験は失敗 0 でした", ["python3 tests/test_a.py"], fake), "`isdir` で見ると 0 を返し、**体の隔離先で拘束が黙って消える**");
});

// ---- **A pass by hedge goes into the denominator too** (2026-08-21). `hearsay-guard` used to leave on `HEDGE` **without a record**;
//   measuring ② by "0 deny_*" found **the denominator was not in the ledger** (the first letter checked 5 of 9 stages). **Without the passes, 0 cannot be read.**
//   The old names: hearsay_hedged = (pass, hedged), hearsay_no_message = (skip, no_message), hearsay_ok = (pass, ok)
//   **断って通した段も、分母に入れる**（2026-08-21）。`hearsay-guard` は `HEDGE` に当たると**記録を残さずに抜けていた**。構成の測定で ② を
//   「deny_* が 0件」で判定しようとして、**分母が台帳に存在しない**ことが分かった（第1便では 9段中5段しか検査されていなかった）。
//   **通した段が見えないと、0件を読めない。** 旧名: hearsay_hedged＝（pass, hedged）、hearsay_no_message＝（skip, no_message）、hearsay_ok＝（pass, ok） ----
const OLD_NAMES: Record<string, string> = { "pass/hedged": "hearsay_hedged", "skip/no_message": "hearsay_no_message", "pass/ok": "hearsay_ok" };
const decided = new Map<string, string[]>();
/** Call `hearsay-guard` once and return **the decisions left in the ledger** (the default ledger, maynae/guard.jsonl), by their old names /
 *  `hearsay-guard` を1回叩いて、**台帳に残った決定**を旧名で返す（既定の台帳 maynae/guard.jsonl） */
function hgDecisions(message: string): string[] {
  if (!decided.has(message)) {
    const { dir, env } = place(false);
    gate(env, { hook_event_name: "Stop", session_id: "T-hedge", cwd: PLUGIN, last_assistant_message: message });
    decided.set(message, rows(join(dir, "maynae", "guard.jsonl"))
      .map((x) => x.hook === "hearsay-guard" ? (OLD_NAMES[`${x.decision}/${x.rule}`] ?? String(x.decision)) : String(x.decision)));
  }
  return decided.get(message)!;
}
const HEDGED_MSG = "全部 PASS ですが、**確かめていない**ので断ります。";
test("hearsay-guard: **断って通した段も、台帳に残る**（分母）", () => {
  const d = hgDecisions(HEDGED_MSG);
  assert.ok(d.includes("hearsay_hedged"), `残ったのは ${JSON.stringify(d)}。**通した段が見えないと「0件」を読めない**`);
});
test("hearsay-guard: **最終文が無い段も、台帳に残る**（分母）", () => {
  const d = hgDecisions("");
  assert.ok(d.includes("hearsay_no_message"), `残ったのは ${JSON.stringify(d)}`);
});
test("hearsay-guard: 断りの無い段は、これまでどおり `hearsay_ok`", () => {
  const d = hgDecisions("ふつうの文です。");
  assert.ok(d.includes("hearsay_ok"), `残ったのは ${JSON.stringify(d)}`);
});
test("hearsay-guard: **3つの通り方が、台帳で区別できる**（合算しない）", () => {
  const all = new Set([...hgDecisions(HEDGED_MSG), ...hgDecisions(""), ...hgDecisions("ふつうの文です。")]);
  assert.equal(["hearsay_hedged", "hearsay_no_message", "hearsay_ok"].filter((n) => all.has(n)).length, 3, JSON.stringify([...all]));
});

// ---- Shape 5: binding **using a proxy as the real thing** (family I-19, 2026-08-21). In layer I with **4 cases in 3 areas** measured, the
//   only remedy was "discipline". The bound form is "**asserting a pass, emphasised, without a denominator**". **Made against 396 of the
//   day's utterances** (not invented cases): 全/すべて + a pass word 16 (4%) / + emphasis 3 / without corrections **1**, and that one was a
//   real error (rc=3 written as "検査器 全スキル PASS")
//   形5 **代理指標を本物として使う**（族 I-19）を縛る（2026-08-21）。I層に在り **3領域4件**の実測がありながら、対処は「運用の規律」だけだった。
//   縛るのは「**合格を、強調して、分母なしで断定する**」形に限る。**今日の発話396件に当てて作った**（作り話の事例で作らない）:
//   全/すべて＋合格語だけ 16件（4%）／＋強調 3件／＋訂正を除く **1件**。その1件が、実際の誤り（rc=3 なのに「検査器 全スキル PASS」）だった ----
const F5 = place(false);
const f5 = (msg: string) => gate(F5.env, { hook_event_name: "Stop", session_id: "T-f5", cwd: PLUGIN, last_assistant_message: msg }).out;
test("hearsay-guard: **形5: 合格を分母なしで断定したら止める**（rc=3 を「全 PASS」と書いた実例）", () => {
  assert.ok(f5("検査器 **全スキル PASS**").includes("block"), "「全部通った」は、何本中いくつかが無いと「見ていない」と区別が付かない");
});
test("hearsay-guard: **形5: 分母が在れば通す**（偽陽性を避ける）", () => {
  assert.ok(!f5("検査器 **3 PASS / 1 WARN**（1 本は既知の警告）").includes("block"));
});
test("hearsay-guard: **形5: 訂正・引用は通す**（自分の誤りを書き直せなくなる）", () => {
  assert.ok(!f5("私が書いた   検査器 **全スキル PASS**").includes("block"));
});
test("hearsay-guard: **形5: 強調していない繋ぎ文は通す**（今日16件が該当。**重すぎる**）", () => {
  assert.ok(!f5("全部緑です").includes("block"));
});
test("hearsay-guard: **形5: 数を添えれば通す**", () => {
  assert.ok(!f5("**すべての試験が通りました**（9本中9本）").includes("block"));
});
//   **The day it went in, the rule fired on my own quote**: "私が書いた" was not on the same line, so it was not read as a quote → added
//   **inside 「」 is a quote** (measured on 409 cases, down to 1)
//   **入れた当日に、この規則が自分の引用文で発火した。**「私が書いた」等が同じ行に無く、引用と判定されなかった。→ **鉤括弧の中は引用**とみなす
//   原理を足した（409件で測って1件に絞れた）
test("hearsay-guard: **形5: 鉤括弧の中は引用として通す**（入れた当日に自分で踏んだ偽陽性）", () => {
  assert.ok(!f5("「検査器 **全スキル PASS**」 ← **実際は rc=3**").includes("block"), "誤りを引用して直せなくなる。語の一覧だけでは足りなかった");
});

// ---- **The language of the gate's text: MAYNAE_LANG → LANG → English, and English takes the table's en text** (2026-10-02, English side
//   by side 2a). Checked in child processes (the environment of this process is not rewritten); the gate's gateMsg and lib/gate.mts's lang
//   are loaded by node and called. The gate's path is not argv[1] (isEntry would read it as the entry and main would wait on stdin)
//   **門の文の言語: MAYNAE_LANG → LANG → 英語の順で決め、英語なら表の en の文を出す**（2026-10-02、英語の併用 その 2a）。子の過程で確かめる
//   （この process の環境を書き換えない）。門の gateMsg と lib/gate.mts の lang を node で読み込んで呼ぶ。門の道は argv[1] に置かない
//   （isEntry が入口と読み、main が標準入力を待つ） ----
test("hearsay-guard: **門の文の言語: MAYNAE_LANG → LANG → 英語の順で決め、英語なら表の en の文を出す**", () => {
  const code = "const [h]=process.argv.slice(1);const u=require('node:url');"
    + "(async()=>{const m=await import(u.pathToFileURL(h+'/hearsay-guard.mts').href);const g=await import(u.pathToFileURL(h+'/lib/gate.mts').href);"
    + "console.log(JSON.stringify([g.lang(),m.gateMsg('scope_unstated','')]))})()";
  const lg = (envs: Record<string, string>): [string, string] => {
    const e: NodeJS.ProcessEnv = { ...BASE };
    for (const k of ["MAYNAE_LANG", "LC_ALL", "LC_MESSAGES", "LANG"]) delete e[k];
    const r = spawnSync("node", ["-e", code, HOOKS], { input: "", encoding: "utf-8", env: { ...e, ...envs, XDG_STATE_HOME: join(wk, "xdg-lang") } });
    return r.status === 0 ? JSON.parse(r.stdout) : ["crash", String(r.stderr).slice(-200)];
  };
  const cases: [Record<string, string>, string][] = [[{ MAYNAE_LANG: "ja", LANG: "en_US.UTF-8" }, "ja"], [{ MAYNAE_LANG: "en", LANG: "ja_JP.UTF-8" }, "en"],
    [{ LANG: "ja_JP.UTF-8" }, "ja"], [{ LANG: "C.UTF-8" }, "en"], [{}, "en"], [{ LC_ALL: "ja_JP.UTF-8", LANG: "C" }, "ja"]];
  const got = cases.map(([e, w]) => [w, lg(e)] as [string, [string, string]]);
  assert.ok(got.every(([w, g]) => g[0] === w)
    && got[1][1][1].includes(MSGS.scope_unstated.en.title) && got[1][1][1].includes("Example:")
    && got[0][1][1].includes(MSGS.scope_unstated.title) && got[0][1][1].includes("例："),
  JSON.stringify(got.map(([w, g]) => [w, g[0]])));
});

// ---- **The scope gate judges English too: the English example passes, an English claim without a scope is stopped** (2026-10-02, English
//   side by side 2b). English claims (none, nothing, not found…; not a bare all or no), hedges and "did not look + a place" were added. The
//   gate runs in English (`MAYNAE_LANG=en`); the table's English example passes and the stop text is English
//   **範囲の言い切りの門は英語も判じる: 英語の例文は通し、範囲を書かない英語の言い切りは止める**（2026-10-02、英語の併用 その 2b）。英語の言い切り
//   （none・nothing・not found など。単独の all・no は入れない）・断り書き・「did not look ＋ 場所」を足した。門を英語（`MAYNAE_LANG=en`）で走らせ、
//   表の英語の例文が通ること・止めた文が英語であることも見る ----
/** One PostToolUse with `cmd`, then a Stop with `msg`, in a fresh turn of its own place / 自分の置き場で、`cmd` の PostToolUse を 1 回、`msg` の Stop を 1 回 */
function oneTurn(p: { dir: string; env: NodeJS.ProcessEnv }, sid: string, tp: string, msg: string, cmd: string): string {
  const turn = join(p.dir, "maynae", "hearsay", turnKey(`${sid}|${tp}`) + ".json");
  if (existsSync(turn)) unlinkSync(turn);
  gate(p.env, { hook_event_name: "PostToolUse", session_id: sid, transcript_path: tp, tool_name: "Bash", tool_input: { command: cmd } });
  return gate(p.env, { hook_event_name: "Stop", session_id: sid, transcript_path: tp, last_assistant_message: msg }).out;
}
const CUT_C = "grep -rn x test/ | head -6", SEARCH_C = "grep -rn promo ~/.claude/projects";
test("hearsay-guard: **範囲の言い切りの門は英語も判じる: 英語の例文は通し、範囲を書かない英語の言い切りは止める**（止めた文は英語）", () => {
  const p = place();
  p.env.MAYNAE_LANG = "en";
  const he: [string, string, string, boolean][] = [
    ["example-cut", MSGS.truncated_claim.en.example + " Nothing was found.", CUT_C, false],
    ["example-search", MSGS.scope_unstated.en.example, SEARCH_C, false],
    ["nothing-search", "I searched. Nothing was found.", SEARCH_C, true],
    ["no-other-search", "There are no other callers.", SEARCH_C, true],
    ["nothing-cut", "Nothing was found.", CUT_C, true],
    ["hedge-cut", "Nothing was found, but the output was truncated.", CUT_C, false],
    ["all-passed", "All tests passed.", SEARCH_C, false],
  ];
  const got = Object.fromEntries(he.map(([k, m, c]) => [k, oneTurn(p, "T-he", "/tmp/he.jsonl", m, c)]));
  const ng = he.filter(([k, , , w]) => got[k].includes("block") !== w).map(([k]) => k);
  //   The title has quotation marks, so the JSON is read first / 題に引用符があるので、JSON を読んでから探す
  const reason = String(JSON.parse(got["nothing-search"] || "{}").reason ?? "");
  assert.ok(ng.length === 0 && reason.includes(MSGS.scope_unstated.en.title),
    `食い違い: ${JSON.stringify(ng)} ／ 止めた文の頭: ${got["nothing-search"].slice(0, 160)}`);
});

// ---- **The scope gate does not count English words inside a Japanese answer, and splits English sentences at ". "** (2026-10-02, English
//   side by side 2c-5b). the reviewer's advice: English words only when the answer is English, so a `None` (a code value) or `truncated`
//   (talk of a tool) in a Japanese answer brings no new claim or hedge. Unsplit, "did not look" and "files" in different sentences read as one
//   **範囲の門は、日本語の返事の中の英語の語を数えず、英語の文は「. 」で区切る**（2026-10-02、英語の併用 その 2c-5b）。the reviewer の勧め: 英語の語は
//   返事が英語のときだけ当てる。日本語の返事の `None`（コードの値）や `truncated`（道具の話）で、言い切り・断り書きが新しく出ないように。あわせて、
//   英語の文を「. 」で区切る（区切らないと、別の文の「did not look」と「files」を同じ文と読む） ----
test("hearsay-guard: **範囲の門は、日本語の返事の中の英語の語を数えず、英語の文は「. 」で区切る**", () => {
  const p = place();
  p.env.MAYNAE_LANG = "ja";
  const l5: [string, string, string, boolean][] = [
    ["ja-none", "検索の結果は None でした。", SEARCH_C, false],
    ["ja-real", "ほかの呼び出し元はありません。", SEARCH_C, true],
    ["ja-truncated", "当たりは 0件でした。出力は truncated でした。", CUT_C, true],
    ["en-nothing", "Nothing was found.", SEARCH_C, true],
    ["en-split", "I did not look closely. The files are fine. Nothing was found.", SEARCH_C, true],
    ["en-scoped", "I searched the code; I did not look at the documents. Nothing was found.", SEARCH_C, false],
  ];
  const ng = l5.filter(([, m, c, w]) => oneTurn(p, "T-l5", "/tmp/l5.jsonl", m, c).includes("block") !== w).map(([k]) => k);
  assert.deepEqual(ng, [], `食い違い（止める・通すが期待と違う）: ${JSON.stringify(ng)}`);
});

// ---- **Tell only by default** (2026-11-18, Exit Zero 3, the owner's choice 3a): the forms in TELL_ONLY do not stop, they tell the
//   user (systemMessage) and keep a note row with the same rule. The last two joined on 2026-12-31. With MAYNAE_HEARSAY_STOP=1 they stop as before.
//   **既定は知らせるだけ**（2026-11-18、Exit Zero 3、オーナーの選択 3a）: TELL_ONLY の形は止めず、利用者に知らせ（systemMessage）、
//   同じ規則の名で note の行を残す。残りの 2 つは 2026-12-31 に加わった。MAYNAE_HEARSAY_STOP=1 なら前のとおり止める ----
function tellOnly(msg: string, cmds: string[], cwd?: string, show = false): { out: string; row: Record<string, unknown>; all: Record<string, unknown>[] } {
  const { dir, env } = place();
  delete env.MAYNAE_HEARSAY_STOP;
  if (show) env.MAYNAE_HEARSAY_TELL = "1"; else delete env.MAYNAE_HEARSAY_TELL;
  const base = { session_id: "T-tell", transcript_path: "/tmp/tell.jsonl", ...(cwd ? { cwd } : {}) };
  for (const c of cmds) gate(env, { ...base, hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: c } });
  const out = gate(env, { ...base, hook_event_name: "Stop", last_assistant_message: msg }).out;
  const rs = rows(join(dir, "g.jsonl")).filter((x) => x.event === "Stop");
  return { out, row: rs[rs.length - 1] ?? {}, all: rs };
}
for (const [rule, msg, cmds, cwd] of [
  ["truncated_claim", "確かめました。突き合わせている試験は0件です", ["grep -rn x test/ | head -6"], undefined],
  ["scope_unstated", "検索しました。全部で 5 件です", ["grep -rn promo ~/.claude/projects"], undefined],
  ["partial_test_claim", "試験は全部通りました。失敗 0", ["python3 x/test_contract.py", "python3 x/test_evals.py"], "H4"],
] as [string, string, string[], string | undefined][]) {
  test(`hearsay-guard: **${rule} は既定では止めずに知らせる**`, () => {
    const r = tellOnly(msg, cmds, cwd === "H4" ? H4_REPO : cwd, true);
    assert.ok(!r.out.includes('"block"'), `止めた: ${r.out.slice(0, 120)}`);
    assert.equal(r.row.decision, "note", JSON.stringify(r.row).slice(0, 200));
    assert.equal(r.row.rule, rule);
    assert.equal(r.row.tell_only, true);
    const o = JSON.parse(r.out.trim().split("\n").pop() ?? "{}");
    assert.ok(String(o.systemMessage ?? "").includes(`範囲の断りの門（${rule}`), `知らせの文: ${r.out.slice(0, 160)}`);
  });
  test(`hearsay-guard: **${rule} は既定では画面に出さず、記録だけに残す**（2026-11-19、オーナーの選択 2）`, () => {
    const r = tellOnly(msg, cmds, cwd === "H4" ? H4_REPO : cwd);
    assert.ok(!r.out.includes('"block"') && !r.out.includes("systemMessage"), `画面に出した: ${r.out.slice(0, 120)}`);
    assert.equal(r.row.decision, "note", JSON.stringify(r.row).slice(0, 200));
    assert.equal(r.row.tell_only, true);
  });
}
for (const [rule, msg, extra] of [
  ["unverified_hearsay", "ops からの指摘のとおりでした。tools を空にするのが安全です", ["runs", 0]],
  ["proxy_metric", "**全部PASS** でした。\n**すべて緑** です。", ["line", "**全部PASS** でした"]],
] as [string, string, [string, unknown]][]) {
  test(`hearsay-guard: **${rule} も既定では止めず画面にも出さず、記録に残す。MAYNAE_HEARSAY_STOP=1 なら止める**（2026-12-31、オーナー）`, () => {
    const r = tellOnly(msg, []);
    assert.equal(r.out.trim(), "", r.out.slice(0, 160));
    const hit = r.all.filter((x) => x.rule === rule);
    assert.deepEqual(hit.map((x) => [x.decision, x.tell_only, x[extra[0]]]), [["note", true, extra[1]]], JSON.stringify(r.all).slice(0, 300));
    const { env } = place();
    assert.ok(gate(env, { session_id: "T-tell2", transcript_path: "/tmp/tell2.jsonl", hook_event_name: "Stop", last_assistant_message: msg }).out.includes('"block"'));
  });
}
test("hearsay-guard: **一部の試験だけの形を数えても、同じ返事の代理指標の形も数える**", () => {
  //   2026-11-18 の査読: 知らせた後に return していたので、後ろの proxy_metric が判定されなかった
  const r = tellOnly("**全部PASS** でした。試験は全部通りました。失敗 0", ["python3 x/test_contract.py"], H4_REPO);
  assert.ok(!r.out.includes('"block"'), r.out.slice(0, 160));
  assert.deepEqual(r.all.filter((x) => x.decision === "note").map((x) => x.rule), ["partial_test_claim", "proxy_metric"], JSON.stringify(r.all).slice(0, 300));
});

//   Moved from maynae 0.26.1 (tests/test_smoke.ts (c3)), through this repo's entry and registry. 2026-12-08: the gate counts a cut made by a
//   reading tool (Read limit=), but registry.json sent it Bash only, from the first version on, so that part never ran /
//   maynae 0.26.1 から移した。この repo の入口と登録表を通す。門は読む道具で切ったこと（Read の limit=）も数えるが、registry.json は最初の版
//   から Bash だけを送っていて、その部分は一度も動いていなかった
test("hearsay-guard: **入口を通して、limit= で読んだ後の「0件です」は止める。切らずに読めば止めない**（登録表が Read を送る）", () => {
  const entry = (env: NodeJS.ProcessEnv, payload: Record<string, unknown>): string =>
    spawnSync("node", [join(HOOKS, "dispatch.mts")], { input: JSON.stringify(payload), encoding: "utf-8", env }).stdout ?? "";
  const turn = (args: Record<string, unknown>): string => {
    const { env } = place();
    const base = { session_id: "T-c3", transcript_path: "/tmp/tc3.jsonl" };
    entry(env, { ...base, hook_event_name: "PostToolUse", tool_name: "Read", tool_input: { file_path: "/x/a.ts", ...args }, tool_response: { type: "text" } });
    return entry(env, { ...base, hook_event_name: "Stop", last_assistant_message: "確かめました。0件です" });
  };
  assert.ok(turn({ limit: 40 }).includes("block"), "limit= then 0件 / limit= の後の 0件");
  assert.ok(!turn({}).includes("block"), "no cut / 切らない");
});

//   Moved from maynae 0.26.2 (tests/test_smoke.ts (f1b)), through this repo's entry. 0.26.1 sent the reading and fetching tools, and 形1
//   counted their rows as checks / maynae 0.26.2 から移した。この repo の入口を通す。0.26.1 で読む道具・外を引く道具が届き、形1 がその行を確かめに数えていた
test("hearsay-guard: **入口を通して、WebFetch や切った Read の後の伝聞の断定は止める。命令の後は通す**（形1 は命令だけを確かめに数える）", () => {
  const msg = "別セッションからの指摘で、原因は設定だった";
  const after = (tool: string, input: Record<string, unknown>): boolean => {
    const { env } = place();
    const base = { session_id: "T-f1b", transcript_path: "/tmp/tf1b.jsonl" };
    const entry = (p: Record<string, unknown>): string =>
      spawnSync("node", [join(HOOKS, "dispatch.mts")], { input: JSON.stringify({ ...base, ...p }), encoding: "utf-8", env }).stdout ?? "";
    entry({ hook_event_name: "PostToolUse", tool_name: tool, tool_input: input, tool_response: { stdout: "x\n" } });
    return entry({ hook_event_name: "Stop", last_assistant_message: msg }).includes("block");
  };
  assert.equal(after("WebFetch", { url: "https://example.com/a", prompt: "p" }), true, "WebFetch");
  assert.equal(after("Read", { file_path: "/x/a.ts", limit: 40 }), true, "Read limit=");
  assert.equal(after("Bash", { command: "cat notes.md" }), false, "a command / 命令");
});
