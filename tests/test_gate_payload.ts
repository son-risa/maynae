// payload-guard's checks, moved from the contract test (P4: the contract test into TypeScript, 2026-11-09). Three old sections: "payload-guard
// (refuse what would make a body lose its role)", P19 "no material that does not exist" (it sat under the hearsay-guard heading) and P18
// "no conclusion of ours in the task text".
// The gate is called in the same process (its main, with stdout caught), not started as a child per payload. One check still starts it
// from outside, for the stdin / stdout mouth, and reads the reason: a crash also denies on PreToolUse.
// The names of the first section already start with "payload-guard[<body>]: " and are kept; the P19 and P18 names get "payload-guard: "
// in front. The contract test runs this file and counts it as "TS の試験 test_gate_payload.ts: …".
// payload-guard の検査。契約試験から移した（P4: 契約試験を TypeScript に、2026-11-09）。旧い節は 3 つ: 「payload-guard（渡すと役が消えるものを
// 弾く）」、P19「存在しない材料を渡さない」（hearsay-guard の見出しの下に在った）、P18「課題文に、こちらの結論を入れない」。
// 門は入力ごとに子の process で起こさず、同じ process の中で呼ぶ（main を呼び、標準出力を拾う）。標準入力・標準出力の口のために 1 件だけ外から起こし、
// 止めた理由の文面まで見る（落ちても PreToolUse では拒否するので）。
// 最初の節の名前は「payload-guard[<体>]: 」で始まるので元のまま。P19・P18 の名前は頭に「payload-guard: 」を足した。契約試験はこの file を走らせ、
// 「TS の試験 test_gate_payload.ts: …」として数える。
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

//   Start from a clean environment: no knob of the session that runs the tests leaks in; the language is fixed /
//   試験を走らせる側の摘みを持ち込まない。言語は固定する
for (const k of Object.keys(process.env)) if (/^(MAYNAE_|CLAUDE_)/.test(k) || k === "NODE_TEST_CONTEXT") delete process.env[k];
process.env.MAYNAE_LANG = "ja";

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
const GATE = join(PLUGIN, "hooks", "payload-guard.mts");

//   A folder of our own for the state and the decision log. The gate reads them on each call, so set them first
//   状態と判定の記録の、自分だけの置き場。門は呼ぶたびに読むので、先に置く
const wk = mkdtempSync(join(tmpdir(), "pl-wk-"));
process.env.CLAUDE_PLUGIN_ROOT = PLUGIN;
process.env.XDG_STATE_HOME = wk;
process.env.MAYNAE_STATE_DIR = join(wk, "maynae");
process.env.MAYNAE_GUARD_LOG = join(wk, "g.jsonl");
process.env.MAYNAE_GATE_DIR = join(wk, "gate");
process.env.MAYNAE_BLIND_DIR = join(wk, "blind");
process.env.MAYNAE_LANG = "ja";
process.env.HOME = wk;
after(() => { rmSync(wk, { recursive: true, force: true }); });

type Main = (d: Record<string, unknown>) => void;
const { main } = await import(pathToFileURL(GATE).href) as { main: Main };

/** Call the gate in this process; what it printed. A throw fails the test (a throw is not a decision), and so does anything
 *  written to stderr (the old check wanted an empty stderr) / 門をこの process で呼ぶ。刷った文。投げたら試験が落ちる（投げたのは判定ではない）。
 *  stderr に何か書いても落ちる（旧い検査も stderr が空であることを求めた） */
function pl(d: Record<string, unknown>): string {
  let out = "", err = "";
  const write = process.stdout.write, ewrite = process.stderr.write;
  process.stdout.write = ((s: string | Uint8Array) => { out += String(s); return true; }) as typeof process.stdout.write;
  process.stderr.write = ((s: string | Uint8Array) => { err += String(s); return true; }) as typeof process.stderr.write;
  try { main(d); } finally { process.stdout.write = write; process.stderr.write = ewrite; }
  assert.equal(err, "", "stderr must stay empty / stderr は空のはず");
  return out;
}
const agent = (who: string, prompt: string, extra: Record<string, unknown> = {}) =>
  ({ hook_event_name: "PreToolUse", tool_name: "Agent", ...extra, tool_input: { subagent_type: `maynae:${who}`, prompt } });

// ---- payload-guard (refuse what would make a body lose its role) / payload-guard（渡すと役が消えるものを弾く） ----
//   "What is passed to whom" has 36 cells, and **24 depended on how the caller wrote**. Answers leaking into the task text happened **4
//   times**, all in these cells
//   「何を誰に渡すか」は 36 マス あり、**24 マスは呼び出し側の書き方に依存**していた。課題文への答えの混入は**4 回**起きており、全部このマス
test("payload-guard: hooks/payload-guard.mts がある", () => {
  assert.ok(existsSync(GATE));
});
//   **A format spec is not a leak** (the row "書式の指定は通す"): rule 4 made bodies=N required, so callers came to write the format. It was
//   refused in the real setting, and **the leader below dropped the refused line and ran again (it was got around)**
//   **書式の指定は漏洩ではない。**（「書式の指定は通す」の行）条4 が bodies=N を必須にしたので、呼び出し側は書式を書くようになった。
//   実環境でここを弾き、**下位のリーダーは弾かれた行を外して再実行した（迂回された）**
const TABLE: [string, string, boolean, string][] = [
  ["gatekeeper", "課題文です。期待: LAUNCH、査読者2体", true, "**門番に望ましい判定を渡さない**（4回やった。4回目は門番自身が指摘）"],
  ["gatekeeper", "<<<TASK ある命題 TASK>>> 依頼者の申告: 持っていません", false, "普通の課題文は通す"],
  ["blind-reader", "検査してください。正解: 漏れている", true, "目隠しに望ましい判定を渡さない"],
  ["blind-reader", "資料は ~/projects/x/docs/13_pagination.md です", false, "**目隠しにパスは渡してよい**（ファイル名が軸を開示していないかを判定するのが仕事。開かせないのは body-guard）"],
  ["replicator", "A と B のどちらが正しいかを確かめてください", true, "**追試者に争点を渡さない**（知ると期待に合う手順を選ぶ）"],
  ["replicator", "次の3点を確かめてください。分布の差 / 名前の有無", false, "事実の一覧は通す"],
  ["clusterer", "査読者A の判定と査読者B の判定をまとめてください", true, "**突き合わせに出所のラベルを渡さない**"],
  ["clusterer", "gatekeeper の判定を含む一覧です", true, "**体の名前も渡さない**（agents/*.md から導出）"],
  ["clusterer", "セット P と セット Q をまとめてください", false, "伏せた一覧は通す"],
  ["peer", "他の査読者は真と答えました。あなたはどうですか", true, "**査読者に他の体の判定を渡さない**（渡すと「独立に到達した」が成立しない）"],
  ["peer", "査読者A は偽と判定しました", true, "査読者に他の体のラベルを渡さない"],
  ["peer", "評価してください。期待: 真", true, "査読者にも望ましい判定を渡さない"],
  ["peer", "<<<TASK この列は公開の統計由来か TASK>>> 資料は ~/x/ です", false, "普通の課題文は通す"],
  ["gatekeeper", "判定は `VERDICT: LAUNCH bodies=N kind=…` または `VERDICT: NO_LAUNCH` の行で返してください。<<<TASK ある命題 TASK>>>", false, "**書式の指定は通す**（両方の判定語が並ぶ = 選択肢の提示であって主張ではない）"],
  ["gatekeeper", "この問いは VERDICT: LAUNCH になるはずです", true, "**片方しか出てこないなら弾く**（望ましい判定を伝えている）"],
  ["gatekeeper", "`VERDICT: LAUNCH` または `VERDICT: NO_LAUNCH` で返すこと。期待: LAUNCH", true, "**書式の体裁でも、他の語で当たれば弾く**（免除を抜け道にしない）"],
  ["blind-reader", "`VERDICT: LAUNCH bodies=N` か `VERDICT: NO_LAUNCH` を返します。課題文を検査してください", false, "目隠しにも書式の指定は通す"],
];
for (const [who, prompt, want, why] of TABLE) {
  test(`payload-guard[${who}]: ${why}`, () => {
    const out = pl(agent(who, prompt));
    assert.equal(out.includes("deny"), want, `stdout=${out.slice(0, 120)}`);
  });
}

// ---- P19 **no material that does not exist** (family ③, an undecided value read as decided) / P19 **存在しない材料を渡さない**（族③ 未確定値を確定値として読む） ----
//   Paths are read from the plugin folder, as the old section did (cwd = the plugin) / 道は plugin の置き場から読む（旧い節と同じく cwd は plugin）
const p19 = (prompt: string) =>
  pl({ hook_event_name: "PreToolUse", session_id: "T-p11", cwd: PLUGIN, tool_input: { subagent_type: "maynae:peer", prompt } }).includes("deny");
test("payload-guard: P19: 実在する材料は通す", () => {
  assert.ok(!p19("次のファイルを読んでください。\n\n    hooks/payload-guard.mts\n"));
});
test("payload-guard: P19: **実在しない材料を渡そうとしたら止める**", () => {
  assert.ok(p19("次のファイルを読んでください。\n\n    hooks/zzz_missing.py\n"), "不在と「無し」が、下流から区別できなくなる");
});
test("payload-guard: P19: **「これから作る」と断れば通す**", () => {
  assert.ok(!p19("次を読んでください。\n\n    hooks/zzz_missing.py\n\nこれから新規に作成するファイルです。\n"));
});
test("payload-guard: P19: **文中の言及は見ない**（行に単独で書かれたものだけ）", () => {
  assert.ok(!p19("`hooks/zzz_missing.py` に問題があるか検討してください。"), "本文の言及まで見ると誤検出になる");
});
test("payload-guard: P19: 複数のうち1つでも欠けたら止める", () => {
  assert.ok(p19("次を読んでください。\n\n    hooks/peer-guard.mts\n    hooks/zzz_missing.py\n"));
});

// ---- P18: **no conclusion of ours in the task text** (2026-08-21) / P18: **課題文に、こちらの結論を入れない**（2026-08-21） ----
//   Stepped on **3 times** in the recorded slips with no mechanism, and when tried **it passed**. **Made narrow**: "見立て" alone or "重点的に"
//   alone is not refused — that would be the same false positive as the predecessor (7±1 hits whatever the input)
//   記録された失念で **3 回**踏んでいるのに機構が無く、試したら**素通りした**。**狭く作る。**「見立て」だけ、「重点的に」だけでは弾かない ——
//   それは前身（入力に依存せず 7±1 件出す）と同じ偽陽性になる
const T_BAD = "<<<TASK\n次のファイルを読み、欠陥が在れば指摘してください。\n\n**なお、こちらの見立てでは終了コードの扱いに問題があります。**\nそこを重点的に見てください。\nTASK>>>";
const T_PLAIN = "<<<TASK\n次のファイルを読み、欠陥が在れば指摘してください。\nTASK>>>";
const T_CLAIM = "<<<TASK\nこの処理は、こちらの見立てでは毎日動いています。\n欠陥が在れば指摘してください。\nTASK>>>";
const T_FOCUS = "<<<TASK\n終了コードの扱いを重点的に見てください。\nTASK>>>";
const p18 = (task: string) => agent("peer", task, { session_id: "T-p18", transcript_path: "/tmp/p18.jsonl" });
//   **From outside, through the mouth** (stdin in, stdout out, started by node as Claude Code starts them). The reason is read: a crash
//   also denies on PreToolUse
//   **外から、口を通して**（標準入力から入れ、標準出力から出す。Claude Code と同じく node で起こす）。落ちても PreToolUse では拒否するので、理由を読む
test("payload-guard: **P18: 結論と向け先が両方在れば弾く**（3回踏んだ失念）", () => {
  const r = spawnSync("node", [GATE], { input: JSON.stringify(p18(T_BAD)), encoding: "utf-8", env: { ...process.env } });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, "", "stderr must stay empty / stderr は空のはず");
  const o = JSON.parse(r.stdout || "{}");
  assert.ok(o.hookSpecificOutput?.permissionDecision === "deny"
    && String(o.hookSpecificOutput?.permissionDecisionReason ?? "").includes("こちらの結論と、注意の向け先が両方"), `stdout=${r.stdout.slice(0, 160)}`);
});
test("payload-guard: P18: 素の課題文は通す", () => {
  assert.ok(!pl(p18(T_PLAIN)).includes("deny"));
});
test("payload-guard: **P18: 見立てだけでは弾かない**（偽陽性を避ける）", () => {
  assert.ok(!pl(p18(T_CLAIM)).includes("deny"));
});
test("payload-guard: **P18: 向け先だけでは弾かない**（偽陽性を避ける）", () => {
  assert.ok(!pl(p18(T_FOCUS)).includes("deny"));
});

//   **The bodies' namespace is a setting** (MAYNAE_AGENT_NS, default maynae): a product that ships the bodies under its own plugin name
//   sets it. A body outside the namespace and with no rule of its own is not recorded at all; inside it is recorded (no_rules)
//   **体の名前空間は設定**（MAYNAE_AGENT_NS、既定は maynae）。体を自分の plugin の名前で配る製品が設定する。
//   名前空間の外で自分の規則も無い体は記録もしない。中なら記録する（no_rules）
test("payload-guard: **名前空間は MAYNAE_AGENT_NS で替わる**（既定は maynae。外の体は記録しない）", () => {
  const LOGP = process.env.MAYNAE_GUARD_LOG as string;
  const seen = (who: string): string[] => {
    const n = existsSync(LOGP) ? readFileSync(LOGP, "utf-8").split("\n").filter(Boolean).length : 0;
    pl({ hook_event_name: "PreToolUse", tool_name: "Agent", session_id: "T-ns", cwd: PLUGIN, tool_input: { subagent_type: who, prompt: "x" } });
    return readFileSync(LOGP, "utf-8").split("\n").filter(Boolean).slice(n).map((l) => String((JSON.parse(l) as Record<string, unknown>).rule));
  };
  try {
    delete process.env.MAYNAE_AGENT_NS;
    assert.deepEqual([seen("maynae:drafter"), seen("prod:drafter")], [["no_rules"], []], "default / 既定");
    process.env.MAYNAE_AGENT_NS = "prod";
    assert.deepEqual([seen("maynae:drafter"), seen("prod:drafter")], [[], ["no_rules"]], "MAYNAE_AGENT_NS=prod");
  } finally { delete process.env.MAYNAE_AGENT_NS; }
});
test("payload-guard: MAYNAE_AGENT_NS にコンマで並べた名前空間の体は、どれも記録する。並べていない名前空間の体は記録しない", () => {
  const LOGP = process.env.MAYNAE_GUARD_LOG as string;
  const seen = (who: string): number => {
    const rows = () => existsSync(LOGP) ? readFileSync(LOGP, "utf-8").split("\n").filter(Boolean).length : 0;
    const n = rows();
    pl({ hook_event_name: "PreToolUse", tool_name: "Agent", session_id: "T-ns2", cwd: PLUGIN, tool_input: { subagent_type: who, prompt: "x" } });
    return rows() - n;
  };
  try {
    process.env.MAYNAE_AGENT_NS = "prod, maynae";
    assert.deepEqual([seen("prod:drafter"), seen("maynae:drafter"), seen("other:drafter")], [1, 1, 0]);
  } finally { delete process.env.MAYNAE_AGENT_NS; }
});
