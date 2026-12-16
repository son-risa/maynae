// progress-note's checks, moved from the contract test (P4: the contract test into TypeScript, 2026-11-10). The old section: "progress-note
// — when asked how things are going, put in a note to answer in the shape of report-manners" (2026-10-20, the user: "this mechanism is very useful").
// The gate is called in the same process (its main, with stdout caught), not started as a child per payload. Two calls still start it from
// outside, for the stdin / stdout mouth: one prompt with a word (the printed text is read), and the broken payload (only the mouth can send it).
// The names are the contract test's names as they were (each already holds the gate's name "progress-note: "); the contract test runs this
// file and counts it as "TS の試験 test_gate_progress-note.ts: …". progress-guard's checks (which also call progress-note for the turn mark)
// stay in test_gate_progress.ts.
// progress-note の検査。契約試験から移した（P4: 契約試験を TypeScript に、2026-11-10）。旧い節は「progress-note —— 進み具合を聞かれたら、
// 報告の作法の形で返すよう差し込む」（2026-10-20、利用者「このしくみは非常に有益です」）。
// 門は入力ごとに子の process で起こさず、同じ process の中で呼ぶ（main を呼び、標準出力を拾う）。標準入力・標準出力の口のために 2 件だけ外から起こす:
// 語のある文 1 つ（刷った文面まで読む）と、壊れた入力（口からしか入れられない）。
// 名前は契約試験の名前のまま（どれも門の名「progress-note: 」を既に含む）。契約試験はこの file を走らせ、「TS の試験 test_gate_progress-note.ts: …」
// として数える。progress-guard の検査（ターンの印のために progress-note も呼ぶ）は test_gate_progress.ts に残る。
//   UserPromptSubmit: when the text the user typed has a word asking how things are going or the same request, put in how to answer as a note.
//   **It never stops.** Pasted text, system-reminder and task-notification blocks are taken out; a slash command is judged by its arguments
//   UserPromptSubmit で、利用者が打った文に進み具合を聞く語か同じ頼みの語が在れば、返し方を注記で差し込む。**決して止めない**。
//   貼り付けた文・system-reminder・task-notification の塊は外し、slash command は命令の名前を外した引数だけを見る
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
const GATE = join(PLUGIN, "hooks", "progress-note.mts");

//   A folder of our own for the state, the decision log and HOME. The gate reads MAYNAE_STATE_DIR, MAYNAE_GUARD_LOG and MAYNAE_LANG from the
//   environment on each call (lib/gate.mts: stateDir, logPath, lang), so each call below gets a fresh state and decision log under it
//   状態・判定の記録・HOME の、自分だけの置き場。門は MAYNAE_STATE_DIR・MAYNAE_GUARD_LOG・MAYNAE_LANG を呼ぶたびに環境変数から読む（lib/gate.mts の
//   stateDir・logPath・lang）ので、下の呼び出しは毎回この下に新しい状態と判定の記録を置く
const wk = mkdtempSync(join(tmpdir(), "pn-wk-"));
process.env.CLAUDE_PLUGIN_ROOT = PLUGIN;
process.env.XDG_STATE_HOME = wk;
process.env.MAYNAE_STATE_DIR = join(wk, "st");
process.env.MAYNAE_GUARD_LOG = join(wk, "g.jsonl");
process.env.MAYNAE_LANG = "ja";
process.env.HOME = join(wk, "home");
mkdirSync(process.env.HOME, { recursive: true });
after(() => { rmSync(wk, { recursive: true, force: true }); });

type Main = (d: Record<string, unknown>) => void;
const { main } = await import(pathToFileURL(GATE).href) as { main: Main };

type Row = Record<string, unknown>;
const rowsOf = (log: string): Row[] =>
  existsSync(log) ? readFileSync(log, "utf-8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Row) : [];

/** The old `_pn_run`'s result: what it printed, what it threw (null when nothing; stands for the old return code), the note's text and the
 *  decision log's last rule / 旧い `_pn_run` の結果: 刷った文・投げたもの（無ければ null。旧い終了値の代わり）・注記の文・判定の記録の最後の rule */
type Res = { out: string; threw: unknown; ac: string; rule: string | null };

/** The old `_pn_run`'s note: additionalContext when stdout is one JSON, else "" / 旧い `_pn_run` の注記。標準出力が JSON なら additionalContext、でなければ空 */
function acOf(out: string): string {
  try {
    return String(JSON.parse(out)?.hookSpecificOutput?.additionalContext ?? "");
  } catch { return ""; }
}

/** The old `_pn_run`'s payload / 旧い `_pn_run` の入力 */
function payload(w: string, prompt: unknown, event: string): Row {
  const pl: Row = { hook_event_name: event, session_id: "T-progress", cwd: w };
  if (prompt !== undefined) pl.prompt = prompt;
  return pl;
}

/** Run progress-note once in this process, with a fresh state and decision log (and extra env) / progress-note をこの process で 1 回呼ぶ。状態と判定の記録は新しく（env を足せる） */
function pn(prompt?: unknown, event = "UserPromptSubmit", env: Record<string, string> = {}): Res {
  const w = mkdtempSync(join(wk, "c-"));
  const log = join(w, "g.jsonl");
  const set = { MAYNAE_STATE_DIR: join(w, "st"), MAYNAE_GUARD_LOG: log, ...env };
  const saved: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(set)) { saved[k] = process.env[k]; process.env[k] = v; }
  let out = "", threw: unknown = null;
  const write = process.stdout.write;
  process.stdout.write = ((s: string | Uint8Array) => { out += String(s); return true; }) as typeof process.stdout.write;
  try { main(payload(w, prompt, event)); } catch (e) { threw = e; } finally {
    process.stdout.write = write;
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  const rows = rowsOf(log).filter((x) => x.hook === "progress-note");
  rmSync(w, { recursive: true, force: true });
  return { out, threw, ac: acOf(out), rule: rows.length ? String(rows[rows.length - 1].rule) : null };
}

/** **From outside, through the mouth** (stdin in, stdout out, started by node as Claude Code starts them). raw is sent as it is /
 *  **外から、口を通して**（標準入力から入れ、標準出力から出す。Claude Code と同じく node で起こす）。raw があればそのまま送る */
function pnMouth(prompt?: unknown, raw?: string): Res & { status: number | null } {
  const w = mkdtempSync(join(wk, "m-"));
  const log = join(w, "g.jsonl");
  const r = spawnSync("node", [GATE], {
    input: raw ?? JSON.stringify(payload(w, prompt, "UserPromptSubmit")), encoding: "utf-8", timeout: 60_000,
    env: { ...process.env, MAYNAE_STATE_DIR: join(w, "st"), MAYNAE_GUARD_LOG: log },
  });
  const rows = rowsOf(log).filter((x) => x.hook === "progress-note");
  rmSync(w, { recursive: true, force: true });
  return { out: r.stdout ?? "", threw: r.status === 0 ? null : r.stderr, ac: acOf(r.stdout ?? ""), rule: rows.length ? String(rows[rows.length - 1].rule) : null, status: r.status };
}

test("**progress-note: 利用者が打った文に進み具合を聞く語か同じ頼みの語が在れば、報告の作法の形（1 行目と残り分数の表）で返すよう注記を差し込む**（slash command は引数で判じる）", () => {
  //   The first one goes through the mouth; the rest are called in this process / 1 つ目は口を通す。残りはこの process で呼ぶ
  const hit: Record<string, Res> = { "進捗は？": pnMouth("進捗は？") };
  for (const p of ["後何分で合流しますか？", "合流まで進めてください", "進み具合を教えて", "/loop 合流まで進めてください"]) hit[p] = pn(p);
  const bad = Object.entries(hit)
    .filter(([, r]) => !(r.threw === null && r.ac.includes("report-manners") && r.ac.includes("進めています。いまは○○を待っています（あと約 N 分）")
      && r.ac.includes("止まっていました。理由は○○です") && r.ac.includes("いま実施している作業はありません")
      && r.ac.includes("残り分数")) || r.rule !== "noted")
    .map(([p, r]) => `${p}: ${r.out.slice(0, 80)} ${r.rule} ${r.threw ?? ""}`);
  assert.deepEqual(bad, [], "差し込まなかった");
});

test("**progress-note: 利用者が打った文に語が無ければ何も出さない**（貼り付けた文・system-reminder・task-notification の中の語と、引数の無い slash command は数えない）", () => {
  const bad = ["ありがとうございます", "/loop", '<pasted_content id="a">進捗は？</pasted_content> を読んで',
    "<system-reminder>あと何分</system-reminder>了解", "<task-notification>合流まで進めてください</task-notification>"]
    .map((p) => [p, pn(p)] as const)
    .filter(([, r]) => r.threw !== null || r.out.trim() || r.rule !== "no_words")
    .map(([p, r]) => `${p}: ${r.out.slice(0, 80)} ${r.rule} ${r.threw ?? ""}`);
  assert.deepEqual(bad, [], "出した");
});

//   **It never stops**: another event, a broken payload, a prompt that is not a string, a decision log it cannot write — none prints a block
//   **決して止めない**: 行事が違う・入力が壊れている・prompt が文字列でない・判定の記録を書けない回も、block を出さない
test("**progress-note: 決して止めない**（行事が違う・入力が壊れている・prompt が文字列でない・判定の記録を書けない回も、block を出さない。落ちたら何も出さず判定の記録に残す）", () => {
  //   A file where the decision log's folder should be, so the decision log cannot be written / 判定の記録の置き場の folder の所に file を置き、判定の記録を書けなくする
  const blockdir = join(wk, "blocked");
  writeFileSync(blockdir, "");
  const never: Record<string, Res> = {
    stop: pn("進捗は？", "Stop"),
    raw: pnMouth(undefined, "{not json"),   // only the mouth can send a broken payload / 壊れた入力は口からしか入れられない
    "not-str": pn(5),
    unwritable: pn("進捗は？", "UserPromptSubmit", { MAYNAE_GUARD_LOG: join(blockdir, "g.jsonl") }),
  };
  const bad = Object.entries(never)
    .filter(([, r]) => r.threw !== null || r.out.includes("block") || r.out.includes('"decision"'))
    .map(([k, r]) => `${k}: ${String(r.threw ?? "")} ${r.out.slice(0, 80)} ${r.rule}`);
  assert.deepEqual(bad, [], "止めた回");
  assert.equal(never.stop.rule, "not_applicable", "Stop の判定の記録の rule");
  assert.equal(never.stop.out.trim(), "", "Stop で何か出した");
  assert.equal(never["not-str"].rule, "note_failed", "文字列でない prompt の判定の記録の rule");
  assert.equal(never["not-str"].out.trim(), "", "文字列でない prompt で何か出した");
  assert.ok(never.unwritable.ac.includes("report-manners"), `判定の記録を書けない回に注記を出さなかった: ${never.unwritable.out.slice(0, 80)}`);
});

//   The plans' decisions (2026-12-11): a repository lists its plans in .maynae/plans.json; a word asking how long or how to shorten puts
//   the decisions section in. The report form is asked only for the progress words (WORDS), not for "shorter"
//   計画の決め（2026-12-11）: repo は計画を .maynae/plans.json に並べる。どれだけかかるか・短くする方法を聞く語で、決めの節を差し込む。
//   報告の形を求めるのは進み具合の語（WORDS）だけで、「短く」では求めない
function planRepo(plans: unknown, doc?: string, name = ".maynae/plans.json"): string {
  const w = mkdtempSync(join(wk, "p-"));
  mkdirSync(join(w, ".git"), { recursive: true });
  mkdirSync(dirname(join(w, name)), { recursive: true });
  if (doc !== undefined) writeFileSync(join(w, "plan.md"), doc);
  writeFileSync(join(w, name), typeof plans === "string" ? plans : JSON.stringify(plans));
  return w;
}
function pnAt(cwd: string, prompt: string, env: Record<string, string> = {}): Res {
  const log = join(cwd, "g.jsonl");
  const set = { MAYNAE_STATE_DIR: join(cwd, "st"), MAYNAE_GUARD_LOG: log, ...env };
  const saved: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(set)) { saved[k] = process.env[k]; process.env[k] = v; }
  let out = "", threw: unknown = null;
  const write = process.stdout.write;
  process.stdout.write = ((s: string | Uint8Array) => { out += String(s); return true; }) as typeof process.stdout.write;
  try { main({ hook_event_name: "UserPromptSubmit", session_id: "T-plans", cwd: join(cwd, "sub"), prompt }); } catch (e) { threw = e; } finally {
    process.stdout.write = write;
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  const rows = rowsOf(log).filter((x) => x.hook === "progress-note");
  return { out, threw, ac: acOf(out), rule: rows.length ? String(rows[rows.length - 1].rule) : null };
}
const DOC = "# P4\n\n## 決め\n- 査読は 1 巡\n- 下書きは drafter\n\n## 段\n- 段 3 の文\n";

test("progress-note: 「短く」と聞かれたら、計画の正本の決めの節だけを差し込み、報告の形は求めない（plans_noted）", () => {
  const w = planRepo({ plans: [{ name: "P4", source: "plan.md", decisions: "## 決め" }] }, DOC);
  const r = pnAt(w, "もっと短くできませんか");
  assert.equal(r.threw, null); assert.equal(r.rule, "plans_noted");
  assert.ok(r.ac.includes("査読は 1 巡") && r.ac.includes("下書きは drafter"), r.ac);
  assert.ok(!r.ac.includes("段 3 の文"), "the next heading of the same level ends the section / 同じ段の次の見出しで節が終わる");
  assert.ok(!r.ac.includes("report-manners"), r.ac);
});

test("progress-note: 進み具合を聞かれたら、報告の形と計画の決めの両方を差し込む（noted と plans の数）", () => {
  const w = planRepo({ plans: [{ name: "P4", source: "plan.md", decisions: "## 決め" }] }, DOC);
  const r = pnAt(w, "進捗は？");
  assert.equal(r.rule, "noted"); assert.ok(r.ac.includes("report-manners") && r.ac.includes("査読は 1 巡"), r.ac);
  const row = rowsOf(join(w, "g.jsonl")).filter((x) => x.hook === "progress-note").at(-1) ?? {};
  assert.equal(row.plans, 1);
});

test("progress-note: 計画の file が無い repo で「短く」と聞かれても何も出さない（陰性対照、no_words）", () => {
  const w = mkdtempSync(join(wk, "np-")); mkdirSync(join(w, ".git"));
  const r = pnAt(w, "もっと短くできませんか");
  assert.equal(r.rule, "no_words"); assert.equal(r.out, "");
});

test("progress-note: MAYNAE_PLANS_FILES の名前の計画の file も読み、~/ の source は HOME から読む", () => {
  writeFileSync(join(process.env.HOME as string, "plan-home.md"), DOC);
  const w = planRepo({ plans: [{ name: "P4", source: "~/plan-home.md", decisions: "## 決め" }] }, undefined, ".other/plans.json");
  assert.equal(pnAt(w, "あと何時間？").rule, "no_words", "not listed: not read / 名前に無ければ読まない");
  const r = pnAt(w, "あと何時間？", { MAYNAE_PLANS_FILES: ".other/plans.json" });
  assert.equal(r.rule, "plans_noted"); assert.ok(r.ac.includes("下書きは drafter"), r.ac);
});

test("progress-note: 壊れた計画の file・見出しの無い正本は、止めずに一言で知らせる", () => {
  const bad = pnAt(planRepo("{not json"), "短くしたい");
  assert.equal(bad.rule, "plans_noted"); assert.ok(bad.ac.includes("計画の file を読めませんでした"), bad.ac);
  const nohead = pnAt(planRepo({ plans: [{ name: "P4", source: "plan.md", decisions: "## 無い見出し" }] }, DOC), "短くしたい");
  assert.equal(nohead.rule, "plans_noted"); assert.ok(nohead.ac.includes('no line "## 無い見出し"'), nohead.ac);
});
