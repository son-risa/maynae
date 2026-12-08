// review-recorder's checks, moved from the contract test (P4: the contract test into TypeScript, 2026-11-10).
// The gate is called in the same process (its main, with stdout caught), not started as a child per payload. The first case is started
// from outside, for the stdin / stdout mouth, and the row it wrote is read down to the fingerprint.
// The names are the contract test's names with "review-recorder: " put in front where it was missing; the contract test runs this file
// and counts it as "TS の試験 test_gate_review-recorder.ts: review-recorder: …".
// review-recorder の検査。契約試験から移した（P4: 契約試験を TypeScript に、2026-11-10）。
// 門は入力ごとに子の process で起こさず、同じ process の中で呼ぶ（main を呼び、標準出力を拾う）。標準入力・標準出力の口のために最初の 1 件だけ外から起こし、
// 書いた行を指紋まで読む。
// 名前は契約試験の名前に、頭の「review-recorder: 」が無ければ足したもの。契約試験はこの file を走らせ、
// 「TS の試験 test_gate_review-recorder.ts: review-recorder: …」として数える。
//   Why the gate exists (2026-08-29, made with another session, two points fixed here): reviews were run in 5 or more spellings and none left "what was
//   reviewed" or "which result landed"; the starts could not be narrowed below a 6.7-times band (45 to 303). So one spelling was decided,
//   the others are counted as review_unnamed, and **nothing is stopped**.
//   門の由来（2026-08-29。別のセッションと合意して作り、こちらが 2 点直した）: 審査は行われているが綴りが 5 通り以上あり、どれも「何を審査したか」
//   「その結果どれが載ったか」を残していない。起動の数は 45（形式を限った下限）〜303（語で拾った上限）の 6.7 倍の帯で狭められない。
//   → 綴りを 1 つ決めて、他は `review_unnamed` として数える。**止めない。**
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

//   Start from a clean environment: no knob of the session that runs the tests leaks in; the language is fixed /
//   試験を走らせる側の摘みを持ち込まない。言語は固定する
for (const k of Object.keys(process.env)) if (/^(MAYNAE_|CLAUDE_)/.test(k) || k === "NODE_TEST_CONTEXT") delete process.env[k];
process.env.MAYNAE_LANG = "ja";

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
const GATE = join(PLUGIN, "hooks", "review-recorder.mts");

//   A folder of our own for the state, the decision log and HOME (git reads no one's config). The gate (lib/gate.mts logPath) reads
//   MAYNAE_GUARD_LOG on each record, so the routes below can each be given a decision log of their own
//   状態・判定の記録・HOME の、自分だけの置き場（git は誰の設定も読まない）。門（lib/gate.mts の logPath）は書くたびに MAYNAE_GUARD_LOG を読むので、
//   下の経路ごとに別の判定の記録を渡せる
const wk = mkdtempSync(join(tmpdir(), "rr-wk-"));
const LOG = join(wk, "rr.jsonl");
process.env.CLAUDE_PLUGIN_ROOT = PLUGIN;
process.env.MAYNAE_GUARD_LOG = LOG;
process.env.XDG_STATE_HOME = wk;
process.env.MAYNAE_STATE_DIR = join(wk, "maynae");
process.env.MAYNAE_GATE_DIR = join(wk, "gate");
process.env.MAYNAE_BLIND_DIR = join(wk, "blind");
process.env.MAYNAE_LANG = "ja";
process.env.HOME = join(wk, "home");
process.env.GIT_CONFIG_NOSYSTEM = "1";
mkdirSync(process.env.HOME, { recursive: true });
after(() => { rmSync(wk, { recursive: true, force: true }); });

type Main = (d: Record<string, unknown>) => void;
const { main } = await import(pathToFileURL(GATE).href) as { main: Main };

/** Call the gate in this process; what it printed. A throw fails the test (a throw is not a decision) /
 *  門をこの process で呼ぶ。刷った文。投げたら試験が落ちる（投げたのは判定ではない） */
function rr(d: Record<string, unknown>): string {
  let out = "";
  const write = process.stdout.write;
  process.stdout.write = ((s: string | Uint8Array) => { out += String(s); return true; }) as typeof process.stdout.write;
  try { main(d); } finally { process.stdout.write = write; }
  return out;
}
type Row = Record<string, unknown>;
const rows = (path: string): Row[] =>
  existsSync(path) ? readFileSync(path, "utf-8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Row) : [];
/** The name of a row as the contract test read it (decision_names.旧名: this gate's rows are "note" with the rule as the name) /
 *  契約試験が読んだ行の名前（decision_names.旧名。この門の行は decision が note で、rule が名前） */
const name = (x: Row): unknown => x.hook === "review-recorder" && x.decision === "note" ? x.rule : `${x.hook}/${x.decision}/${x.rule}`;

test("review-recorder: hooks/review-recorder.mts がある", () => {
  assert.ok(existsSync(GATE));
});

//   **Counted and not counted.** Each case must not stop (the gate only counts); the rows are compared below
//   **数えるものと数えないもの。** どの升も止めない（門は数えるだけ）。行は下の検査で突き合わせる
const CASES: [Record<string, unknown>, string | null, string][] = [
  [{ hook_event_name: "PreToolUse", tool_name: "Agent",
     tool_input: { subagent_type: "code-reviewer", prompt: "", description: "x" } },
   "review_recorded", "**`code-review` は審査として数える**"],
  [{ hook_event_name: "PreToolUse", tool_name: "Agent",
     tool_input: { subagent_type: "maynae:peer", prompt: "", description: "x" } },
   "review_unnamed", "`maynae:peer` は綴り違いとして数える"],
  [{ hook_event_name: "PreToolUse", tool_name: "Agent",
     tool_input: { subagent_type: "maynae:gatekeeper", prompt: "レビューして反証を探して", description: "x" } },
   null, "**門番は数えない**（審査を起動してよいかの判定であって、審査ではない。実測296件）"],
  [{ hook_event_name: "PreToolUse", tool_name: "Agent",
     tool_input: { subagent_type: "Explore", prompt: "レビュー", description: "x" } },
   null, "**探索は数えない**"],
  [{ hook_event_name: "UserPromptSubmit", prompt: "<command-name>/code-review</command-name>" },
   "review_recorded", "slash `/code-review` を数える（スキルとして起こした形）"],
  //   **Two spellings** (2026-09-01, stepped on in practice): the built-in `/code-review` arrives bare, not wrapped in `<command-name>`.
  //   That was not read, so a review started at 09-01 08:10 in `rename-decisions` left **not one row** (0 of the session's 166 rows),
  //   while another session's 12 of the same day landed through the `Agent:` route. The same "start a review" was counted or not by its route.
  //   **綴りが 2 通りある。**（2026-09-01。**実測で踏んだ**）組み込みの `/code-review` は `<command-name>` に包まれず、**素のまま**届く。
  //   それを見ていなかったので、09-01 08:10 に `rename-decisions` で起こした審査が**判定の記録に 1 行も載らなかった**（同セッションの判定の記録 166 行 / うち 0 行）。
  //   同じ日の別のセッションは 12 件載っている —— あちらは `Agent:` 経路。→ **同じ「審査を起こす」が、経路で数えられたり数えられなかったりした。**
  [{ hook_event_name: "UserPromptSubmit", prompt: "/code-review" },
   "review_recorded", "**素の `/code-review` も数える**（組み込みの命令はこの形で届く）"],
  [{ hook_event_name: "UserPromptSubmit", prompt: "<local-command-caveat>Caveat…</local-command-caveat>\n/code-review" },
   "review_recorded", "**前置きが付いても数える**（行頭に錨を置く。`\\A` だと取り逃がす）"],
  //   **Negative control.** A mention in prose is not a start / **陰性対照。** 散文の言及は起動ではない
  [{ hook_event_name: "UserPromptSubmit", prompt: "あとで /code-review を回してください" },
   null, "**散文の中の言及は数えない**（起動ではない）"],
];

CASES.forEach(([d, want, why], i) => {
  test(`review-recorder: **止めない** —— ${why}`, () => {
    if (i > 0) {
      assert.ok(!rr(d).includes("deny"));
      return;
    }
    //   **From outside, through the mouth** (stdin in, stdout out, started by node as Claude Code starts them), with no cwd as the
    //   contract test sent it. The row is read too: the form, the repository and a fingerprint of full length (not cut)
    //   **外から、口を通して**（標準入力から入れ、標準出力から出す。Claude Code と同じく node で起こす）。契約試験と同じく cwd は渡さない。
    //   書いた行も読む: 綴り・repo・切らない長さの指紋
    const before = rows(LOG).length;
    const r = spawnSync("node", [GATE], { input: JSON.stringify(d), encoding: "utf-8", env: { ...process.env } });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(!r.stdout.includes("deny"), `stdout=${r.stdout.slice(0, 160)}`);
    const got = rows(LOG).slice(before);
    assert.equal(got.length, 1, JSON.stringify(got));
    assert.equal(name(got[0]), want);
    assert.equal(got[0].form, "Agent:code-reviewer");
    assert.equal(got[0].target, "x");
    assert.match(String(got[0].key), /^[0-9a-f]{64}$/);
    assert.equal(typeof got[0].repo, "string");
  });
});

//   Reads the rows the cases above left (in order: 4 recorded, 1 unnamed, none for the others), so run alone it is red
//   上の升が残した行を読む（4 件 recorded・1 件 unnamed・他は 0）ので、この検査だけを選んで走らせると赤になる
test("review-recorder: **数えるものと数えないものが分かれる**（門番・探索・散文の言及は数えない）", () => {
  const d = rows(LOG).map(name);
  assert.ok(d.filter((x) => x === "review_recorded").length === 4 && d.filter((x) => x === "review_unnamed").length === 1
    && d.length === 5, `判定の記録=${JSON.stringify(d)}`);
  //   Each case's own count, in order (the old check counted only the totals) / 升ごとの数も順に（旧い検査は合計だけを見ていた）
  assert.deepEqual(d, CASES.flatMap(([, want]) => want ? [want] : []));
});

//   **Every route that starts a review lands in the decision log** (2026-09-01). Only one side was being read, so the denominator changed by the
//   route. Not written as "the string is in the gate": the gate is run and the decision log is read (the same form as docs/00 "do not check a
//   document by whether a word is in it"). **Only routes the cases above do not cover**: Agent, `<command-name>` and the bare slash are
//   already there, and a case spread over two places has to be fixed twice when a spelling changes (this harness keeps stepping on
//   "the same thing with several names")
//   **審査を起こす経路が、どれも判定の記録に載ること。**（2026-09-01）**片方だけ見ていた**ので、経路によって分母が変わっていた。
//   ここは「門に文字列が在るか」では書かない —— **実際に門を走らせて、判定の記録に載ったかで突き合わせる**（`docs/00`「文書を検査するなら、
//   『語が在るか』では書かない」と同じ形）。**上の升と重ならない経路だけを置く。** Agent / `<command-name>` / 素の slash は上の升が同じ入力で
//   既に見ている。同じ事例が 2 箇所に散ると、綴りを変えるとき両方を直すことになる（**この器が繰り返し踏んでいる「同じものが複数の名前を持つ」**）
const ROUTES: [string, Record<string, unknown>][] = [
  ["Skill:code-review", { hook_event_name: "PreToolUse", tool_name: "Skill", tool_input: { skill: "code-review", args: "" } }],
  ["slash:引数つき", { hook_event_name: "UserPromptSubmit", prompt: "/code-review 38fcd70..HEAD high" }],
];
test(`review-recorder: **審査を起こす経路が、どれも判定の記録に載る**（${ROUTES.length}通り）`, () => {
  const blind: string[] = [];
  ROUTES.forEach(([nm, d], i) => {
    const lg = join(wk, `rr_route_${i + 1}.jsonl`);
    process.env.MAYNAE_GUARD_LOG = lg;
    try { rr(d); } finally { process.env.MAYNAE_GUARD_LOG = LOG; }
    if (!rows(lg).map(name).includes("review_recorded")) blind.push(nm);
  });
  assert.deepEqual(blind, [], `載らない経路: ${JSON.stringify(blind)}。**経路で分母が変わると、起動の数が読めない**`);
});

//   **The other spellings of the reviewer are a setting** (MAYNAE_REVIEW_UNNAMED_AGENTS, comma-separated, default peer,maynae:peer):
//   a product that ships the reviewer under other names counts them too. The list replaces the default, it does not add to it
//   **査読の体の綴り違いは設定**（MAYNAE_REVIEW_UNNAMED_AGENTS、コンマ区切り、既定は peer,maynae:peer）。査読の体を別の名前でも配る製品は
//   それも数える。設定は既定を置き換える（足すのではない）
test("review-recorder: **綴り違いの名は MAYNAE_REVIEW_UNNAMED_AGENTS で替わる**（既定は peer と maynae:peer）", () => {
  const counted = (who: string): unknown[] => {
    const lg = join(wk, `rr_unnamed_${who.replace(/\W/gu, "_")}_${process.env.MAYNAE_REVIEW_UNNAMED_AGENTS ?? "default"}.jsonl`.replace(/[,:]/gu, "_"));
    process.env.MAYNAE_GUARD_LOG = lg;
    try { rr({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: { subagent_type: who, prompt: "", description: "x" } }); }
    finally { process.env.MAYNAE_GUARD_LOG = LOG; }
    return rows(lg).map(name);
  };
  try {
    delete process.env.MAYNAE_REVIEW_UNNAMED_AGENTS;
    assert.deepEqual([counted("peer"), counted("maynae:peer"), counted("other:peer")], [["review_unnamed"], ["review_unnamed"], []], "default / 既定");
    process.env.MAYNAE_REVIEW_UNNAMED_AGENTS = " other:peer , x:peer ";
    assert.deepEqual([counted("peer"), counted("other:peer"), counted("x:peer")], [[], ["review_unnamed"], ["review_unnamed"]], "set / 設定");
  } finally { delete process.env.MAYNAE_REVIEW_UNNAMED_AGENTS; }
});

//   **A crash closes with this gate's own text** (review-recorder.crashed in the table): a counting gate that dies quietly makes
//   "0 reviews" read as "none happened". The gate is copied next to the plugin's parts with a throw at the top of main
//   **落ちたら、この門の自前の文で閉じる**（表の review-recorder.crashed）。数える門が黙って死ぬと「審査 0 件」が「起きなかった」と読まれる。
//   門を plugin の部品の隣に写し、main の頭で投げさせる
function crashRun(payload: Record<string, unknown>): { stdout: string; status: number | null } {
  const fc = join(wk, "fc");
  if (!existsSync(fc)) {
    cpSync(join(PLUGIN, "hooks", "lib"), join(fc, "hooks", "lib"), { recursive: true });
    cpSync(join(PLUGIN, "data"), join(fc, "data"), { recursive: true });
    const src = readFileSync(GATE, "utf-8");
    const head = "function main(d: Payload): void {";
    assert.equal(src.split(head).length, 2, "main's head is found once / main の頭が 1 か所");
    writeFileSync(join(fc, "hooks", "review-recorder.mts"), src.replace(head, head + '\n  throw new Error("broken on purpose");'));
  }
  const r = spawnSync("node", [join(fc, "hooks", "review-recorder.mts")],
    { input: JSON.stringify(payload), encoding: "utf-8", env: { ...process.env, MAYNAE_GUARD_LOG: join(wk, "fc.jsonl") } });
  return { stdout: r.stdout ?? "", status: r.status };
}
test("review-recorder: **落ちたら、自前の文で閉じる**（review-recorder.crashed）", () => {
  const out = crashRun({ hook_event_name: "Stop", session_id: "T-fc", cwd: PLUGIN }).stdout;
  assert.ok(out.includes('"block"') && (out.includes("数える層でも") || out.includes("Even a counting layer")), `stdout=${JSON.stringify(out.slice(0, 120))}`);
});
test("review-recorder: **空の object の stop_hook_active は再入と読まない**（落ちたら差し戻す）", () => {
  const out = crashRun({ hook_event_name: "Stop", stop_hook_active: {}, session_id: "T-fc", cwd: PLUGIN }).stdout;
  assert.ok(out.includes('"block"'), `stdout=${JSON.stringify(out.slice(0, 60))}`);
});
