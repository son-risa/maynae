// compact-note's checks, moved from the contract test (P4: the contract test into TypeScript, 2026-11-10). The old section was
// "compact-note: write a letter before compaction and have it read again after" (2026-10-19, the day automatic compaction at 200k was set).
// The gate is called in the same process (its main is async, so it is awaited, with stdout caught), not started as a child per payload.
// One check still starts it from outside, for the stdin / stdout mouth: input that is not JSON never reaches main, so only the mouth can
// show that a broken input does not stop the compaction either.
// The two checks of the dispatcher at the end of the old section (notes and notices from several gates bundled into one JSON) stay in the
// contract test: they are the dispatcher's, across gates, not this gate's.
// The names are the contract test's names with "compact-note: " put in front; the contract test runs this file and counts it as
// "TS の試験 test_gate_compact-note.ts: compact-note: …".
// compact-note の検査。契約試験から移した（P4: 契約試験を TypeScript に、2026-11-10）。旧い節は「compact-note —— 圧縮の前に便を書き、圧縮の後に
// 読み直させる」（2026-10-19、自動圧縮を 20 万で起こす設定を入れた日）。
// 門は入力ごとに子の process で起こさず、同じ process の中で呼ぶ（main は async なので await し、標準出力を拾う）。標準入力・標準出力の口のために
// 1 件だけ外から起こす: JSON でない入力は main まで届かないので、壊れた入力でも圧縮を止めないことは口からしか見えない。
// 旧い節の末尾にある受け口の検査 2 件（複数の門の注記・知らせを 1 つの JSON に束ねる）は契約試験に残した。門をまたぐ受け口の検査で、この門のものではない。
// 名前は契約試験の名前の頭に「compact-note: 」を足したもの。契約試験はこの file を走らせ、「TS の試験 test_gate_compact-note.ts: compact-note: …」として数える。
//   PreCompact writes `<state>/compact/<session_id>.md`; SessionStart (source=compact) puts it out as a note within 2,000 characters.
//   **No failure stops the compaction** (PreCompact prints nothing). Only the user's own words count; secrets are masked or dropped.
//   PreCompact で `<状態の置き場>/compact/<session_id>.md` を書き、SessionStart（source=compact）で 2,000 字以内の注記として出す。
//   **どんな失敗でも圧縮を止めない**（PreCompact で何も出さない）。利用者自身の発言だけを数え、機密は伏せるか落とす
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
const GATE = join(PLUGIN, "hooks", "compact-note.mts");

//   A folder of our own for the state, the decision log and HOME. The gate reads the env on each call (stateDir, the decision log, HANDOFF_DIR, HOME),
//   so each case below sets its own state and decision log before calling
//   状態・判定の記録・HOME の、自分だけの置き場。門は env を呼ぶたびに読む（状態の置き場・判定の記録・HANDOFF_DIR・HOME）ので、下の場合ごとに
//   自分の置き場と判定の記録を置いてから呼ぶ
const wk = mkdtempSync(join(tmpdir(), "cpn-wk-"));
process.env.CLAUDE_PLUGIN_ROOT = PLUGIN;
process.env.XDG_STATE_HOME = wk;
process.env.MAYNAE_STATE_DIR = join(wk, "state");
process.env.MAYNAE_GUARD_LOG = join(wk, "g.jsonl");
process.env.MAYNAE_GATE_DIR = join(wk, "gate");
process.env.MAYNAE_LANG = "ja";
process.env.HOME = join(wk, "home");
mkdirSync(process.env.HOME, { recursive: true });
after(() => { rmSync(wk, { recursive: true, force: true }); });

type Main = (d: Record<string, unknown>) => Promise<void>;
const { main } = await import(pathToFileURL(GATE).href) as { main: Main };

/** Call the gate in this process; what it printed. A throw fails the test (the gate must never throw) /
 *  門をこの process で呼ぶ。刷った文。投げたら試験が落ちる（門は投げてはならない） */
async function call(d: Record<string, unknown>): Promise<string> {
  let out = "";
  const write = process.stdout.write;
  process.stdout.write = ((s: string | Uint8Array) => { out += String(s); return true; }) as typeof process.stdout.write;
  try { await main(d); } finally { process.stdout.write = write; }
  return out;
}

const userRow = (t: string, origin: string | null = "human", kw: Record<string, unknown> = {}) =>
  JSON.stringify({ type: "user", message: { role: "user", content: t }, ...(origin === null ? {} : { origin: { kind: origin } }), ...kw });
const toolRow = (name: string, input: Record<string, unknown>) =>
  JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id: "x", name, input }] } });

let seq = 0;
/** A folder of its own for one case, with the state, the decision log and HANDOFF_DIR set in the env /
 *  1 つの場合のための置き場。状態・判定の記録・HANDOFF_DIR を env に置く */
function place(stateDir?: string): string {
  const w = join(wk, `c${seq++}`);
  mkdirSync(w, { recursive: true });
  process.env.MAYNAE_STATE_DIR = stateDir ?? join(w, "st");
  process.env.MAYNAE_GUARD_LOG = join(w, "g.jsonl");
  process.env.HANDOFF_DIR = join(w, "handoff");
  return w;
}
const decisionLog = (w: string): Record<string, unknown>[] => {
  const p = join(w, "g.jsonl");
  return existsSync(p) ? readFileSync(p, "utf-8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
    .filter((x) => x.hook === "compact-note") : [];
};

/** Run PreCompact once: (what it printed, the letter, the decision log rows) / PreCompact を 1 回走らせる。(刷った文, 便の文, 判定の記録の行) */
async function pre(rows: string[], extra: Record<string, unknown> = {}, stateDir?: string) {
  const w = place(stateDir);
  const tp = join(w, "t.jsonl");
  writeFileSync(tp, rows.join("\n") + "\n");
  const out = await call({ hook_event_name: "PreCompact", session_id: "T-compact", cwd: w, transcript_path: tp, trigger: "auto", ...extra });
  const np = join(w, "st", "compact", "T-compact.md");
  return { out, body: existsSync(np) ? readFileSync(np, "utf-8") : "", rows: decisionLog(w) };
}

const cps = (s: string) => Array.from(s).length;

test("**compact-note: 圧縮の前に、利用者自身の発言だけを新しい順に便へ書く**（道具の結果・自動の知らせ・ほかのセッション・フックや命令の出力・要約は数えない）", async () => {
  const r = await pre([
    userRow("一つ目の頼み: 便を読んで続けて"),
    userRow("<task-notification>\n<task-id>b1</task-id>裏の走行が終わった</task-notification>", "task-notification"),
    userRow("Another Claude session sent a message: ほかのセッションの頼み", "peer", { isMeta: true }),
    JSON.stringify({ type: "user", toolUseResult: { stdout: "道具の結果の文" },
      message: { role: "user", content: [{ type: "tool_result", tool_use_id: "x", content: "道具の結果の文" }] } }),
    userRow("<local-command-stdout>命令の出力の文</local-command-stdout>", null),
    userRow("Stop hook feedback: フックの指摘の文", null, { isMeta: true }),
    userRow("This session is being continued from a previous conversation. 要約の文", null, { isCompactSummary: true }),
    userRow("<cross-session-message from=\"x\">便の呼び鈴の文</cross-session-message>", "human"),
    userRow("二つ目の頼み: 査読は浅く<system-reminder>添えられた知らせの文</system-reminder>"),
  ]);
  const ng = ["裏の走行が終わった", "ほかのセッションの頼み", "道具の結果の文", "命令の出力の文", "フックの指摘の文",
    "要約の文", "便の呼び鈴の文", "添えられた知らせの文"].filter((s) => r.body.includes(s));
  const msg = `出力=${JSON.stringify(r.out.slice(0, 80))} ／ 数えてしまった文=${ng} ／ 判定の記録=${r.rows.map((x) => x.rule)} ／ 便=${r.body.slice(0, 200)}`;
  assert.ok(!r.out.trim() && r.body.includes("一つ目の頼み") && r.body.includes("二つ目の頼み: 査読は浅く") && ng.length === 0
    && r.body.indexOf("二つ目の頼み") < r.body.indexOf("一つ目の頼み")
    && JSON.stringify(r.rows.map((x) => x.rule)) === JSON.stringify(["wrote"]) && r.body.includes("trigger: auto"), msg);
});

test("**compact-note: 利用者の発言は直近の 10 件まで**（古い方から落とす）", async () => {
  const r = await pre([userRow("最古の頼み"), ...Array.from({ length: 12 }, (_, i) => userRow(`頼み${String(i).padStart(2, "0")}番`))]);
  const seen = Array.from({ length: 12 }, (_, i) => i).filter((i) => r.body.includes(`頼み${String(i).padStart(2, "0")}番`));
  assert.deepEqual(seen, [2, 3, 4, 5, 6, 7, 8, 9, 10, 11], `写した番号=${seen}`);
  assert.ok(!r.body.includes("最古の頼み"));
});

test("**compact-note: 利用者の発言は 1 件 600 字で切る**（切ったことを … で示す）", async () => {
  const r = await pre([userRow("長い頼み" + "あ".repeat(700))]);
  const line = r.body.split("\n").find((l) => l.startsWith("長い頼み")) ?? "";
  //   Counted in code points, as Python's len() / Python の len() と同じく符号位置で数える
  assert.ok(cps(line) === 601 && line.endsWith("…"), `行の字数=${cps(line)}`);
});

test("**compact-note: 機密を写さない**（secret-guard の名前の形は伏せ、鍵の値らしい形が入った発言は落とす）", async () => {
  const key = "id_" + "rsa";   // so the test file itself does not write a secret's name / 試験の file そのものが秘密の名前の形を書かないように組み立てる
  const r = await pre([
    userRow("鍵は sk-ant-api03-AbCdEfGhIjKlMnOpQrStUv です"),
    userRow(`cat ~/.ssh/${key} の中を見て`),
    userRow("ふつうの頼み"),
    //   Paths written go through the masking too (review C1): a secret's path is not put in, an ordinary one is
    //   書いた道も伏せる側に通す（査読 C1）。秘密の名前の道は載せず、ふつうの道は載せる
    toolRow("Write", { file_path: `/w/.ssh/${key}`, content: "x" }),
    toolRow("Write", { file_path: "/w/ok.py", content: "x" }),
  ]);
  assert.ok(!r.body.includes("sk-ant-api03") && !r.body.includes(key) && r.body.includes("〔伏せた〕 の中を見て")
    && r.body.includes("/w/ok.py") && r.body.includes("ふつうの頼み") && r.body.includes("1 件は写していません")
    && JSON.stringify(r.rows.map((x) => x.dropped)) === "[1]",
    `便の末尾=${JSON.stringify(r.body.slice(-200))} ／ 判定の記録=${JSON.stringify(r.rows.map((x) => [x.users, x.dropped]))}`);
});

test("**compact-note: 直近に書いた道は 20 件まで、触れた便は 5 件まで**（Write・Edit・NotebookEdit の道。読んだだけの道と glob は数えない）", async () => {
  const tools = [
    ...Array.from({ length: 22 }, (_, i) => toolRow("Write", { file_path: `/w/a${String(i).padStart(2, "0")}.py`, content: "x" })),
    toolRow("Edit", { file_path: "/w/edited.md", old_string: "a", new_string: "b" }),
    toolRow("NotebookEdit", { notebook_path: "/w/nb.ipynb", new_source: "x" }),
    toolRow("Read", { file_path: "/w/only-read.py" }),
    ...Array.from({ length: 7 }, (_, i) => toolRow("Bash", { command: `cat ~/handoff/2026-10-19-便${i}.md` })),
    toolRow("Bash", { command: "ls ~/handoff/*.md" }),
  ];
  const r = await pre(tools);
  //   `~/` is the HOME of this test (the gate reads HOME on each call, as Python's expanduser) /
  //   `~/` はこの試験の HOME（門は Python の expanduser と同じく、呼ぶたびに HOME を読む）
  const hd = process.env.HOME!.replace(/\/+$/u, "") + "/handoff/";
  const paths = r.body.split("\n").filter((l) => l.startsWith("- /")).map((l) => l.slice(2));
  const edits = paths.filter((p) => p.startsWith("/w/"));
  const letters = paths.filter((p) => p.startsWith(hd));
  assert.ok(edits[0] === "/w/nb.ipynb" && edits[1] === "/w/edited.md" && edits.length === 20 && !r.body.includes("/w/only-read.py")
    && letters.length === 5 && letters[0].endsWith("便6.md") && !letters.join("").includes("*"),
    `書いた道=${edits.slice(0, 3)}…（${edits.length} 件）／ 便=${letters}`);
});

//   **No failure stops the compaction**: no transcript, input that is not JSON, a state folder that cannot be written. The broken input
//   never reaches main, so that one goes through the mouth (started by node, stdin in, stdout out, as Claude Code starts it)
//   **どんな失敗でも圧縮を止めない**: 会話の記録が無い・入力が JSON でない・置き場に書けない。壊れた入力は main まで届かないので、
//   その 1 件は口を通す（Claude Code と同じく node で起こし、標準入力から入れ、標準出力から出す）
test("**compact-note: どんな失敗でも圧縮を止めない**（記録が無い・入力が壊れている・置き場に書けない回も、出力は空で rc 0）", async () => {
  const e1 = await pre([], { transcript_path: "/nonexistent/t.jsonl" });
  const w2 = place();
  const e2 = spawnSync("node", [GATE], { input: "{not json", encoding: "utf-8", env: { ...process.env }, timeout: 60_000 });
  const block = join(wk, `block${seq++}`);
  mkdirSync(block);
  writeFileSync(join(block, "st"), "");   // a file put at the state folder's path, so it cannot be written / 置き場の道に file を置いて、書けなくする
  const e3 = await pre([userRow("頼み")], {}, join(block, "st"));
  const msg = `rc(e2)=${e2.status} stderr=${String(e2.stderr).slice(0, 120)} ／ 出力=${JSON.stringify([e1.out, e2.stdout, e3.out].map((s) => String(s).slice(0, 60)))}`
    + ` ／ 書けない回の判定の記録=${e3.rows.map((x) => x.rule)} ／ 口の回の置き場=${w2}`;
  assert.ok(e2.status === 0 && [e1.out, e2.stdout, e3.out].every((s) => !String(s ?? "").trim())
    && e1.body.includes("会話の記録を読めませんでした") && JSON.stringify(e3.rows.map((x) => x.rule)) === JSON.stringify(["write_failed"]), msg);
});

//   **After compaction**: the letter within 2,000 characters, with the path of the full text. Other sources: nothing
//   **圧縮の後**: 便を 2,000 字以内で出し、全文の道を添える。ほかの source では何もしない
async function start(source: string, body: string | null) {
  const w = place();
  const np = join(w, "st", "compact", "T-compact.md");
  if (body !== null) {
    mkdirSync(dirname(np), { recursive: true });
    writeFileSync(np, body);
  }
  const out = await call({ hook_event_name: "SessionStart", source, session_id: "T-compact", cwd: w });
  const ls = out.split("\n").filter((l) => l.trim());
  const o = ls.length === 1 ? JSON.parse(ls[0]) : {};
  return { ctx: String(o.hookSpecificOutput?.additionalContext ?? ""), n: ls.length, rules: decisionLog(w).map((x) => x.rule), np };
}

test("**compact-note: 圧縮の後に、便を 2,000 字以内の注記で出し、全文の道を添える**", async () => {
  const s = await start("compact", "# 便\n\n短い中身\n");
  const l = await start("compact", "# 便\n\n" + "長い中身の行\n".repeat(600));
  assert.ok(s.ctx.includes("短い中身") && s.ctx.includes(s.np) && l.n === 1 && cps(l.ctx) <= 2000 && l.ctx.includes("長い中身の行")
    && l.ctx.trimEnd().endsWith("に）") && JSON.stringify(l.rules) === JSON.stringify(["injected"]),
    `短い=${JSON.stringify(s.ctx.slice(0, 120))} ／ 長いの字数=${cps(l.ctx)} ／ 末尾=${JSON.stringify(l.ctx.slice(-60))} ／ 判定の記録=${l.rules}`);
});

test("**compact-note: 圧縮の後でなければ何も出さず、便が無ければ寝る**", async () => {
  const st = await start("startup", "# 便\n\n短い中身\n");
  const none = await start("compact", null);
  assert.ok(st.n === 0 && JSON.stringify(st.rules) === JSON.stringify(["not_compact"])
    && none.n === 0 && JSON.stringify(none.rules) === JSON.stringify(["no_note"]),
    `startup の出力行=${st.n} 判定の記録=${st.rules} ／ 便なしの出力行=${none.n} 判定の記録=${none.rules}`);
});

//   **A letter whose bytes are not UTF-8 is a crash** (as Python's strict text mode was), not a letter read with replacement characters.
//   Since the state store (step 1, port 3) the strict reading lives in lib/gate.mts state().read(); the gate's run() closes on the throw
//   **UTF-8 でない字の便は落ちる**（Python の厳しい text mode と同じ）。置き換えの字で読んだ便にしない。状態の置き場（段 1、口 3）からは、
//   厳しく読むのは lib/gate.mts の state().read()。投げたものは門の run() が閉じる
test("**compact-note: 圧縮の後の便が UTF-8 でなければ、置き換えの字で読まずに落ちる**", async () => {
  const w = place();
  const np = join(w, "st", "compact", "T-compact.md");
  mkdirSync(dirname(np), { recursive: true });
  writeFileSync(np, Buffer.from([0x23, 0x20, 0xe4, 0xbe, 0xbf, 0xff, 0xfe, 0x0a]));
  await assert.rejects(call({ hook_event_name: "SessionStart", source: "compact", session_id: "T-compact", cwd: w }), TypeError);
});

test("compact-note: 計画の file に並べた正本の決めの節を、便の頭の近く（触れた便の前）に載せる（2026-12-11）", async () => {
  const w = place();
  mkdirSync(join(w, ".git")); mkdirSync(join(w, ".maynae"));
  writeFileSync(join(w, "plan.md"), "# P4\n\n## 決め\n- 査読は 1 巡\n\n## 段\n- 段 3 の文\n");
  writeFileSync(join(w, ".maynae", "plans.json"), JSON.stringify({ plans: [{ name: "P4", source: "plan.md", decisions: "## 決め" }] }));
  const tp = join(w, "t.jsonl"); writeFileSync(tp, userRow("頼み") + "\n");
  await call({ hook_event_name: "PreCompact", session_id: "T-compact", cwd: w, transcript_path: tp, trigger: "auto" });
  const body = readFileSync(join(w, "st", "compact", "T-compact.md"), "utf-8");
  assert.ok(body.includes("査読は 1 巡") && !body.includes("段 3 の文"), body);
  assert.ok(body.indexOf("査読は 1 巡") < body.indexOf("## 触れた便"), body);
  assert.equal(decisionLog(w).at(-1)?.plans, 1);
});

test("compact-note: 計画の file が壊れていても便は書き、読めなかったことを書く（陰性対照）", async () => {
  const w = place();
  mkdirSync(join(w, ".git")); mkdirSync(join(w, ".maynae"));
  writeFileSync(join(w, ".maynae", "plans.json"), "{not json");
  const tp = join(w, "t.jsonl"); writeFileSync(tp, userRow("頼み") + "\n");
  await call({ hook_event_name: "PreCompact", session_id: "T-compact", cwd: w, transcript_path: tp, trigger: "auto" });
  const body = readFileSync(join(w, "st", "compact", "T-compact.md"), "utf-8");
  assert.ok(body.includes("計画の file を読めませんでした"), body);
  assert.equal(decisionLog(w).at(-1)?.rule, "wrote");
});
