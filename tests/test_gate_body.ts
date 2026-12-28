// body-guard's checks, moved from the contract test (P4: the contract test into TypeScript, 2026-11-11). The old checks were spread over
// four places: the section "body-guard (bind how each body uses its tools)" with "record the calls let through", "B. run each branch once"
// (`~` as typed, history and teams, the glob that excludes the home folder, bodies outside the namespace), "a body past 250,000 tokens of
// context" and "the blind reader's name is matched whole".
// Left in the contract test: rule 8 (peer-guard reads the rows body-guard writes; the check needs both gates), and the checks on the state
// folder (`body-context/<agent_id>.done` read as someone else's mark, and the static check that reads every agent_id and `_bc_call` id in
// the contract test and the TS tests; the helper below keeps the name `_bc_call` so that check still finds its ids).
// The gate is called in the same process (its main, with stdout caught), not started as a child per payload. One check still starts it
// from outside, for the stdin / stdout mouth, and reads the reason so that a crash closing is not taken for the gate's decision.
// Names that already hold "body-guard" are kept; the others get "body-guard: " in front. The contract test runs this file and counts it as
// "TS の試験 test_gate_body.ts: body-guard: …".
// body-guard の検査。契約試験から移した（P4: 契約試験を TypeScript に、2026-11-11）。旧い検査は 4 か所に散っていた:「body-guard（体ごとに、
// 道具の使い方を縛る）」の節と「通した呼び出しも記録する」・「B. 枝を1本ずつ通す」（`~` のまま・history と teams・家全体を除く glob・名前空間の外の体）・
// 「文脈が 25 万を超えた体」・「目隠しの照合は完全一致」。
// 契約試験に残したもの: 条8（peer-guard が body-guard の書いた行を読む。2 つの門が要る）と、状態の置き場の検査（`body-context/<agent_id>.done` を
// 他人の印と読む腕と、契約試験と TS の試験の agent_id・`_bc_call` の id を全数読む静的検査。下の手伝いは `_bc_call` の名を保ち、その検査が id を拾えるようにした）。
// 門は入力ごとに子の process で起こさず、同じ process の中で呼ぶ（main を呼び、標準出力を拾う）。標準入力・標準出力の口のために 1 件だけ外から起こし、
// 落ちたときの閉じ方を門の判定と取り違えないよう、止めた理由の文面まで見る。
// 名前にもとから「body-guard」があるものは元のまま、ほかは頭に「body-guard: 」を足した。契約試験はこの file を走らせ、
// 「TS の試験 test_gate_body.ts: body-guard: …」として数える。
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

//   Start from a clean environment: no knob of the session that runs the tests leaks in; the language is fixed /
//   試験を走らせる側の摘みを持ち込まない。言語は固定する
for (const k of Object.keys(process.env)) if (/^(MAYNAE_|CLAUDE_)/.test(k) || k === "NODE_TEST_CONTEXT") delete process.env[k];
process.env.MAYNAE_LANG = "ja";

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
const GATE = join(PLUGIN, "hooks", "body-guard.mts");

//   A folder of our own for the state and the decision log. The gate reads them on each call, so set them first; a check that needs its own
//   decision log or state folder sets it around the call and puts it back
//   状態・判定の記録の、自分だけの置き場。門は呼ぶたびに読むので、先に置く。自分の判定の記録・置き場が要る検査は、呼ぶ前後で置き換えて戻す
const wk = mkdtempSync(join(tmpdir(), "bg-wk-"));
process.env.CLAUDE_PLUGIN_ROOT = PLUGIN;
process.env.XDG_STATE_HOME = wk;
process.env.MAYNAE_STATE_DIR = join(wk, "maynae");
process.env.MAYNAE_GUARD_LOG = join(wk, "g.jsonl");
process.env.MAYNAE_GATE_DIR = join(wk, "gate");
process.env.MAYNAE_LANG = "ja";
after(() => { rmSync(wk, { recursive: true, force: true }); });

type Main = (d: Record<string, unknown>) => void;
const { main } = await import(pathToFileURL(GATE).href) as { main: Main };
const MSG = JSON.parse(readFileSync(join(PLUGIN, "data", "gate_messages.json"), "utf-8")) as Record<string, { ja: string }>;
const HOME = process.env.HOME ?? homedir();

/** Call the gate in this process, with env set for the call only; what it printed. A throw fails the test (a throw is not a decision) /
 *  門をこの process で呼ぶ（env はこの呼び出しの間だけ置く）。刷った文。投げたら試験が落ちる（投げたのは判定ではない） */
function call(d: Record<string, unknown>, env: Record<string, string> = {}): string {
  const old = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  let out = "";
  const write = process.stdout.write;
  process.stdout.write = ((s: string | Uint8Array) => { out += String(s); return true; }) as typeof process.stdout.write;
  try { main(d); } finally {
    process.stdout.write = write;
    for (const [k, v] of Object.entries(old)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  return out;
}
/** The reason of a deny, or null when the output is not a deny / 拒否の理由。拒否でなければ null */
function denied(out: string): string | null {
  for (const l of out.split("\n").filter((x) => x.trim())) {
    const h = (JSON.parse(l) as { hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string } }).hookSpecificOutput;
    if (h?.permissionDecision === "deny") return String(h.permissionDecisionReason ?? "");
  }
  return null;
}
/** Run f once, inside the first test that asks (a throw then fails that test by name, not the whole file) /
 *  f を 1 回だけ、最初に求めた試験の中で走らせる（投げたらその試験が名前つきで落ちる。file ごと落ちない） */
function once<T>(f: () => T): () => T {
  let v: { x: T } | undefined;
  return () => (v ??= { x: f() }).x;
}
type Row = Record<string, unknown>;
const rowsOf = (log: string): Row[] =>
  existsSync(log) ? readFileSync(log, "utf-8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Row) : [];
/** A row of this gate with this decision and rule / この門の、この決定と規則の行 */
const isRow = (r: Row, decision: string, rule: string) => r.hook === "body-guard" && r.decision === decision && r.rule === rule;

/** One PreToolUse call of a body (the old bg). agent_id null = the main thread / 体の PreToolUse を 1 回（旧い bg）。agent_id が null なら main */
function bg(tool: string, agent: string, ti: Record<string, unknown>, agentId: string | null = "a1"): string {
  const d: Record<string, unknown> = { hook_event_name: "PreToolUse", tool_name: tool, agent_type: agent, tool_input: ti };
  if (agentId) d.agent_id = agentId;
  return call(d);
}

// ---- body-guard (bind how each body uses its tools) / body-guard（体ごとに、道具の使い方を縛る） ----
//   `tools:` only decides which tools a body has, not what it points them at. PreToolUse fires for subagents too and carries agent_type
//   (measured). The kinds of deny are told apart by the reason's text: a deny alone would also be a crash closing
//   `tools:` は「どの道具を持つか」しか決められない。**何に向けて使うかは決められない。** PreToolUse は subagent の道具呼び出しにも発火し、
//   agent_type が付く（実測）。止めた種類は理由の文で見分ける（deny だけでは、落ちて閉じたのと区別が付かない）
test("body-guard: hooks/body-guard.mts がある", () => {
  assert.ok(existsSync(GATE));
});

const TRANSCRIPT = MSG["body-guard.transcript"].ja.split("\n")[0];   // the first line, before the target / 対象より前の 1 行目
for (const [tool, agent, ti, want, why] of [
  ["Read", "maynae:gatekeeper", { file_path: "/tmp/x/NOTES.md" }, null, "成果物は読める（段2 の検索に要る）"],
  ["Read", "maynae:gatekeeper", { file_path: join(HOME, ".claude/projects/a/b.jsonl") }, TRANSCRIPT, "**会話履歴は読ませない**（絶対パス）"],
  ["Glob", "maynae:replicator", { pattern: "~/.claude/projects/**/*.jsonl" }, TRANSCRIPT, "**会話履歴は読ませない**（~ の形）"],
  ["Bash", "maynae:replicator", { command: "wc -l ~/.claude/projects/*/*.jsonl" }, TRANSCRIPT,
    "**Bash 越しでも止める**（expanduser は先頭しか展開しない。試験で踏んだ）"],
  ["Bash", "maynae:replicator", { command: "wc -l data.csv" }, null, "普通の集計は通す"],
  ["Read", "maynae:blind-reader", { file_path: "/tmp/a.txt" }, MSG["body-guard.blind"].ja, "**目隠しの読み手は、道具を1つも使えない**"],
  ["Glob", "maynae:blind-reader", { pattern: "*" }, MSG["body-guard.blind"].ja, "目隠しの読み手は、何を使おうとしても止める"],
  ["Read", "other:blind-reader", { file_path: "/tmp/a.txt" }, null, "名前空間の外の同じ名前の体は縛らない（別の plugin の体）"],
  ["Read", "maynae:drafter", { file_path: "/tmp/a.txt" }, MSG["body-guard.drafter"].ja,
    "**下書きの読み手も、道具を1つも使えない**（材料は課題文に埋め込む。G4-4）"],
  ["Read", "general-purpose", { file_path: join(HOME, ".claude/projects/a.jsonl") }, null, "**構成外の体は縛らない**"],
] as [string, string, Record<string, unknown>, string | null, string][]) {
  test(`body-guard: ${why}`, () => {
    const out = bg(tool, agent, ti);
    const r = denied(out);
    if (want === null) assert.equal(r, null, `stdout=${out.slice(0, 100)}`);
    else assert.ok(r !== null && r.includes(want), `stdout=${out.slice(0, 100)}`);
  });
}
test("body-guard: **下書きの読み手を止める文は、下書きの読み手の文**（目隠しの読み手の文を出さない）", () => {
  const out = bg("Read", "maynae:drafter", { file_path: "/tmp/a.txt" });
  const r = denied(out);
  assert.ok(r === MSG["body-guard.drafter"].ja && !r.includes("目隠し"), `stdout=${out.slice(0, 120)}`);
});
test("body-guard: 口から起こしても、目隠しの読み手を目隠しの文で止める（標準入力・標準出力の口）", () => {
  const r = spawnSync("node", [GATE], { encoding: "utf-8", env: { ...process.env }, input: JSON.stringify(
    { hook_event_name: "PreToolUse", agent_id: "a1", agent_type: "maynae:blind-reader", tool_name: "Read", tool_input: { file_path: "/tmp/a.txt" } }) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(denied(r.stdout), MSG["body-guard.blind"].ja, `stdout=${r.stdout.slice(0, 160)}`);
});

//   **Do not bind the main thread.** The type definition says: "Use this field (not agent_type) to distinguish subagent calls from
//   main-thread calls." agent_type is also set on the main of a session started with `--agent <name>`
//   **main thread を縛らない。** 型定義に明記がある。`agent_type` は `--agent <名前>` で始めたセッションの main にも付くので、
//   それだけで判定すると **main の道具呼び出しを拒否してしまう**
for (const [tool, agent, ti, why] of [
  ["Read", "maynae:blind-reader", { file_path: "/tmp/a.txt" }, "目隠しの型でも、**main なら縛らない**"],
  ["Read", "maynae:gatekeeper", { file_path: join(HOME, ".claude/projects/a.jsonl") }, "会話履歴でも、**main なら縛らない**"],
] as [string, string, Record<string, unknown>, string][]) {
  test(`body-guard: ${why}`, () => {
    const out = bg(tool, agent, ti, null);
    assert.equal(out, "", `agent_id が無いのに刷った: ${out.slice(0, 100)}`);
  });
}

// ---- **Record the calls let through too** / **通した呼び出しも記録する** ----
//   A body reports "did not read the conversation", "where it searched", "how many observations". There was nothing to check them against
//   (rows were written only on a deny)
//   体は「会話履歴は読まなかった」「探した範囲」「観測回数」を自己申告する。**どれも照合する材料が無かった**（拒否したときしか書いていなかった）
{
  const blog = join(wk, "trace.jsonl");
  const rows = once(() => {
    call({ hook_event_name: "PreToolUse", agent_id: "a1", agent_type: "maynae:replicator", tool_name: "Grep",
      tool_input: { pattern: "FAIL", path: "materials/" } }, { MAYNAE_GUARD_LOG: blog });
    return rowsOf(blog).filter((r) => isRow(r, "pass", "tool_ok"));
  });
  test("body-guard: **通した呼び出しを記録する**", () => {
    assert.ok(rows().length > 0, "拒否だけ記録していると、申告と突き合わせる材料が無い");
  });
  //   **Two bodies of the same type (two reviewers) cannot be told apart by agent_type** / **同じ型が2体走ると、agent_type だけでは区別できない**
  test("body-guard: 記録に **agent_id** がある", () => {
    assert.equal(rows().at(-1)?.agent_id, "a1", `${JSON.stringify(rows().at(-1))}。同じ型が2体走ると、どちらの記録か分からない`);
  });
  //   **Both the search word and the place** are needed; one alone cannot be checked against "where it searched"
  //   **検索語と場所の両方**が要る。片方だと「探した範囲」を照合できない
  test("body-guard: 記録に **検索語と場所の両方**がある", () => {
    const tgt = String(rows().at(-1)?.target ?? "");
    assert.ok(tgt.includes("FAIL") && tgt.includes("materials/"), `target=${tgt}。片方だと「探した範囲」を照合できない`);
  });
}

// ---- B. **Run each branch once** / **枝を1本ずつ通す** ----
//   An input that hits only after `~` is expanded (a Glob pattern `~/...`) / `~` を展開しないと当たらない入力（Glob の pattern が `~/...`）
test("body-guard: **`~` のままの入力も止める**（展開の枝）", () => {
  const out = call({ hook_event_name: "PreToolUse", agent_id: "b1", agent_type: "maynae:peer", tool_name: "Glob",
    tool_input: { pattern: "~/.claude/projects/**/*.jsonl" } });
  assert.ok(denied(out)?.includes(TRANSCRIPT), "expanduser の枝を落としても緑だった（壊した形 2）");
});
//   The conversation records: **not only projects** / 会話履歴の対象。**projects 以外**も止める
for (const [t, why] of [["~/.claude/history.jsonl", "history.jsonl"], ["~/.claude/teams/x/config.json", "teams"]]) {
  test(`body-guard: **${why} も止める**（projects だけではない）`, () => {
    const out = call({ hook_event_name: "PreToolUse", agent_id: "b1", agent_type: "maynae:peer", tool_name: "Read", tool_input: { file_path: t } });
    assert.ok(denied(out)?.includes(t), "対象を1つに減らしても緑だった（壊した形 19）");
  });
}
//   **Stop the glob that excludes, and teach where to search in the message** (2026-10-22: one product's gatekeeper sent `path: ~` with
//   `glob: !**/.claude/projects/**` 96 times; the message only said "do not read")
//   **除く glob でも止め、止める文で探し方を教える**（2026-10-22。ある製品の門番が `path: ~`・`glob: !**/.claude/projects/**` を 96 回出し直した。止める文が「読むな」だけだった）
test("body-guard: **家全体を除く glob で探しても止め、止める文でリポジトリと `~/handoff` を名指せと教える**", () => {
  const out = call({ hook_event_name: "PreToolUse", agent_id: "b1", agent_type: "maynae:gatekeeper", tool_name: "Grep",
    tool_input: { pattern: "abc", path: HOME, glob: "!**/.claude/projects/**" } });
  const r = denied(out);
  assert.ok(r !== null && r.includes(TRANSCRIPT) && r.includes("~/handoff"), `出力=${out.slice(0, 120)}。教えないと門番は同じ形を出し直す（96 回）`);
});
//   **A body outside the namespace that touches the records is counted, not stopped** (2026-08-26; pointed out by another session: 42/42 went down
//   as `body_not_ours`). `deny_blind` is right only inside the namespace; `deny_transcript` must hold for every body, and was a hole
//   **名前空間の外の体が、会話の記録に触ったら数える。止めない**（2026-08-26。**指摘は別のセッション。実測 42/42 が `body_not_ours` で降りていた**）。
//   `deny_blind` は名前空間の中で正しい。`deny_transcript` は**どの体でも読ませてはいけない** → **穴だった**
{
  const lg = join(wk, "ns.jsonl");
  const got = once(() => ({ out: call({ hook_event_name: "PreToolUse", agent_id: "b9", agent_type: "general-purpose", tool_name: "Bash",
    tool_input: { command: "grep x ~/.claude/projects/a.jsonl" } }, { MAYNAE_GUARD_LOG: lg }), rows: rowsOf(lg) }));
  test("body-guard: **名前空間の外は、会話の記録でも止めない**（数えるだけ）", () => {
    assert.equal(denied(got().out), null, "止める形にすると、記録の分析に使う体が巻き添えになる");
  });
  test("body-guard: **名前空間の外が会話の記録に触ったら、判定の記録に残す**", () => {
    const { rows } = got();
    assert.ok(rows.some((r) => isRow(r, "pass", "transcript_unbound") && String(r.target).includes(".claude/projects")),
      `残った行=${JSON.stringify(rows.map((r) => [r.decision, r.rule]))}。残さないと「起きていない」と区別が付かない（族 I-23）`);
  });
}
//   Outside the namespace, **an ordinary read leaves no row** (no false positive) / 名前空間の外でも、**ふつうの読みでは残さない**（偽陽性を出さない）
{
  const lg = join(wk, "ns2.jsonl");
  const got = once(() => {
    call({ hook_event_name: "PreToolUse", agent_id: "b9", agent_type: "general-purpose", tool_name: "Read",
      tool_input: { file_path: "README.md" } }, { MAYNAE_GUARD_LOG: lg });
    const rows = rowsOf(lg);
    return { rows, said: JSON.stringify(rows.map((r) => [r.decision, r.rule])) };
  });
  test("body-guard: **外の体のふつうの読みは、判定の記録に残さない**（偽陽性）", () => {
    const { rows, said } = got();
    assert.ok(!rows.some((r) => r.rule === "transcript_unbound"), `残った行=${said}。対象の照合を外すと、全部の呼び出しが残る`);
  });
  test("body-guard: **外の体でも、降りたことは判定の記録に残す**（分母）", () => {
    const { rows, said } = got();
    assert.ok(rows.some((r) => isRow(r, "skip", "not_ours")), `残った行=${said}`);
  });
}

// ---- **A body past 250,000 tokens of context is stopped once to write a letter** / **文脈が 25 万を超えた体は、1 回だけ止めて便に書かせる** ----
//   (2026-10-25, token inventory candidate 2, the user's plan A; from 150,000 on 11-01.) The body's record sits next to main's:
//   `<session>/subagents/agent-<agent_id>.jsonl`. Bodies outside the namespace are bound too
//   （2026-10-25、トークンの棚卸しの候補 2。利用者の案ア。11-01 に 15 万から）体の記録は main の記録の隣の `<session>/subagents/agent-<agent_id>.jsonl`。
//   名前空間の外の体にも当てる
{
  const bcDir = mkdtempSync(join(tmpdir(), "maynae-bodyctx-"));
  mkdirSync(join(bcDir, "T-bc", "subagents"), { recursive: true });
  after(() => { rmSync(bcDir, { recursive: true, force: true }); });
  const bcWhy: Record<string, unknown[]> = {};
  /** Call body-guard once for body aid, with its record's last reply at `tokens` of context: [output, the rules of its rows]. tail = the
   *  size (bytes) of a user line after the last reply. The reasons it could not read go to bcWhy[aid]. **Named `_bc_call` on purpose**:
   *  the contract test's static check reads the ids passed to `_bc_call(` in the TS tests /
   *  体 aid の記録の最後の応答の文脈を tokens にして、body-guard を 1 回呼ぶ。[出力, 判定の記録の規則の並び]。tail は最後の応答の後に置く user の行の
   *  大きさ（バイト）。読めなかった理由は bcWhy[aid] に。**名は `_bc_call` のままにする**: 契約試験の静的検査が TS の試験の `_bc_call(` の id を読む */
  function _bc_call(aid: string, tokens: number | null = null, at = "general-purpose", st = "st", tail = 0): [string, string[]] {
    if (tokens !== null) {
      const tp = join(bcDir, "T-bc", "subagents", `agent-${aid}.jsonl`);
      mkdirSync(dirname(tp), { recursive: true });   // with '../c5' too, the record is put where the path leads (reading it would deny: the negative control) / '../c5' でも記録を道の先に置く
      writeFileSync(tp, JSON.stringify({ message: { role: "assistant", usage: { input_tokens: 10, cache_read_input_tokens: tokens - 110,
        cache_creation_input_tokens: 100 } } }) + "\n" + JSON.stringify({ type: "user", message: { content: "z".repeat(Math.max(1, tail)) } }) + "\n");
    }
    const lg = join(bcDir, aid.replace(/\W/gu, "_") + ".jsonl");
    const out = call({ hook_event_name: "PreToolUse", session_id: "T-bc", agent_id: aid, agent_type: at, tool_name: "Read",
      tool_input: { file_path: "README.md" }, transcript_path: join(bcDir, "T-bc.jsonl") },
    { MAYNAE_GUARD_LOG: lg, MAYNAE_STATE_DIR: join(bcDir, st) });
    const rows = rowsOf(lg);
    bcWhy[aid] = rows.filter((x) => x.rule === "context_unread").map((x) => x.why);
    return [out, rows.map((x) => String(x.rule))];
  }
  const FULL = "この体の文脈が";   // the head of body-guard.context_full / 止める文の頭

  test("**body-guard: 文脈が 250000 を超えた体は、次の呼び出しを 1 回だけ止めて便に書かせ、2 回目からは通す**（名前空間の内外とも）", () => {
    const bc1 = _bc_call("c1", 260_000);
    const bc2 = _bc_call("c1");
    const bcIn = _bc_call("c2", 260_000, "maynae:peer");
    const r1 = denied(bc1[0]);
    assert.ok(r1 !== null && r1.includes(FULL) && r1.includes("260000") && r1.includes("~/handoff") && bc1[1].includes("context_full")
      && denied(bc2[0]) === null && denied(bcIn[0])?.includes(FULL),
    `1 回目=${bc1[0].slice(0, 120)} ${bc1[1]} ／ 2 回目=${bc2[0].slice(0, 80)} ／ 中の体=${bcIn[0].slice(0, 80)}`);
  });
  const low = once(() => [
    _bc_call("c3", 250_000),
    _bc_call("c4"),                                  // no record of the body / 体の記録が無い
    _bc_call("../c5", 400_000),                      // an id that cannot make a path is not read / 道を作れない番号は読まない
  ]);
  test("**body-guard: 文脈が 250000 以下・体の記録が無い・番号が道の形でないときは止めない**", () => {
    const [bcSmall, bcNone, bcBad] = low();
    assert.ok([bcSmall, bcNone, bcBad].every(([o]) => denied(o) === null),
      `25 万ちょうど=${bcSmall[0].slice(0, 80)} ／ 記録なし=${bcNone[0].slice(0, 80)} ／ 道の形=${bcBad[0].slice(0, 80)}`);
  });
  test("**body-guard: 1 回止めた印を書けないときは止めず、判定の記録に残す**（止めると 2 回目も止まり、便を書けなくなる）", () => {
    writeFileSync(join(bcDir, "blocked"), "");        // a file where the marks go, so a mark cannot be written / 印の置き場に file を置き、印を書けなくする
    const bcUnw = _bc_call("c6", 400_000, "general-purpose", "blocked");
    assert.ok(denied(bcUnw[0]) === null && bcUnw[1].includes("context_unread"), `出力=${bcUnw[0].slice(0, 80)} 判定の記録=${bcUnw[1]}`);
  });
  test("**body-guard: 体の記録を読めないときは、理由を判定の記録に残す**（記録の置き場が変わって門が黙って効かなくなったのを「0 件」と区別する）", () => {
    low();
    assert.deepEqual([bcWhy["c4"], bcWhy["../c5"]], [["no_file"], ["bad_id"]]);
  });
  test("**body-guard: 最後の応答の後に大きな道具の結果の行が在っても、読み直して止める**", () => {
    //   a line after the last reply, larger than the first read from the end / 末尾から読む 1 回目の量より大きい行
    const bcTail = _bc_call("c7", 300_000, "general-purpose", "st", 300_000);
    assert.ok(denied(bcTail[0])?.includes(FULL) && bcTail[1].includes("context_full"), `出力=${bcTail[0].slice(0, 80)} 判定の記録=${bcTail[1]}`);
  });
  test("**body-guard: 道具を使えない体（目隠しの読み手）には、便を書けと言わない**（目隠しの規則がそのまま判定する）", () => {
    const bcBlind = _bc_call("c8", 400_000, "maynae:blind-reader");
    const r = denied(bcBlind[0]);
    assert.ok(!bcBlind[1].includes("context_full") && r === MSG["body-guard.blind"].ja && !r.includes("~/handoff") && bcBlind[1].includes("blind"),
      `出力=${bcBlind[0].slice(0, 80)} 判定の記録=${bcBlind[1]}`);
  });
  test("**body-guard: 体の記録を読む途中で例外が出ても止めず、判定の記録に残す**（落ちて閉じると体の仕事が全部止まる）", () => {
    mkdirSync(join(bcDir, "T-bc", "subagents", "agent-c9.jsonl"));   // the record's place is a folder (reading it throws) / 記録の置き場が directory（読むと例外）
    const bcDir9 = _bc_call("c9");
    assert.ok(denied(bcDir9[0]) === null && bcDir9[1].includes("context_unread") && String(bcWhy["c9"]).includes("Error"),
      `出力=${bcDir9[0].slice(0, 80)} 理由=${bcWhy["c9"]}`);
  });
}

//   The blind reader's name is **matched whole**: a near name is not caught / 目隠しの照合は**完全一致**。近い名前を巻き込まない
test("body-guard: **名前の照合は完全一致**（`blind-reader-2` を巻き込まない）", () => {
  const out = call({ hook_event_name: "PreToolUse", agent_id: "b2", agent_type: "maynae:blind-reader-2", tool_name: "Read",
    tool_input: { file_path: "/tmp/a.txt" } });
  assert.equal(denied(out), null, "部分一致にしても緑だった（壊した形 27）");
});

//   **The bodies' namespace is a setting** (MAYNAE_AGENT_NS, default maynae): the blind reader of the set namespace is bound, the same
//   name under another namespace is not / **体の名前空間は設定**（MAYNAE_AGENT_NS、既定は maynae）。設定した名前空間の目隠しの読み手は縛り、
//   別の名前空間の同じ名前は縛らない
test("body-guard: **名前空間は MAYNAE_AGENT_NS で替わる**（既定は maynae）", () => {
  const read = (who: string, env: Record<string, string> = {}) =>
    call({ hook_event_name: "PreToolUse", agent_id: "ns1", agent_type: who, tool_name: "Read", tool_input: { file_path: "/tmp/a.txt" } }, env);
  assert.equal(denied(read("maynae:blind-reader")), MSG["body-guard.blind"].ja);
  assert.ok(!read("prod:blind-reader").includes("deny"));
  assert.equal(denied(read("prod:blind-reader", { MAYNAE_AGENT_NS: "prod" })), MSG["body-guard.blind"].ja);
  assert.ok(!read("maynae:blind-reader", { MAYNAE_AGENT_NS: "prod" }).includes("deny"));
});

//   Two plugins that ship the same bodies, side by side: every listed name is bound, no other is. A value with no name in it is the
//   default, not "nobody" / 同じ体を配る 2 つの plugin を並べて使うとき: 書いた名は全部縛り、ほかは縛らない。名の無い値は既定と同じ（「誰も縛らない」ではない）
test("body-guard: MAYNAE_AGENT_NS にコンマで並べた名前空間の体を、どれも縛る。名の無い値は既定と同じ", () => {
  const read = (who: string, set: string) => denied(call({ hook_event_name: "PreToolUse", agent_id: "ns2", agent_type: who, tool_name: "Read",
    tool_input: { file_path: "/tmp/a.txt" } }, { MAYNAE_AGENT_NS: set })) === MSG["body-guard.blind"].ja;
  const three = (set: string) => ["prod", "maynae", "other"].map((n) => read(`${n}:blind-reader`, set));
  assert.deepEqual(["prod,maynae", " maynae: , prod: ,", ",", " "].map(three),
    [[true, true, false], [true, true, false], [false, true, false], [false, true, false]]);
});
