// token-advice's checks, moved from the contract test (P4: the contract test into TypeScript, 2026-11-10). The old section:
// "token-advice — notices to save tokens" (2026-10-19, the day the recommended setting became auto-compact at 200K).
//   ア: at SessionStart (startup, resume, compact) read the auto-compact setting; only when there is none or it is over 300000, print the
//       recommended value and how to write it. The setting is not changed
//   イ: at Stop, the context size from the usage of the last assistant line; over 250000, one notice per stage. **It never stops**
// The gate is called in the same process (its main, with stdout caught), not started as a child per payload. It reads the environment
// (HOME, the setting, the state folder, the decision log) on each call, so each case sets them just before the call and puts them back after.
// Three cases are still started from outside, through the stdin / stdout mouth: the first case of the first check (the notice's wording is
// read), a broken payload (only the mouth parses stdin) and a folder it runs in that is gone (process.cwd() of a process of its own).
// The names are the contract test's names as they were (they already start with "token-advice: " inside the bold, as progress-guard's);
// the contract test runs this file and counts it as "TS の試験 test_gate_token-advice.ts: …".
// token-advice の検査。契約試験から移した（P4: 契約試験を TypeScript に、2026-11-10）。旧い節は「token-advice —— トークンを減らすための知らせ」
// （2026-10-19、自動圧縮を 20 万で起こす設定を推奨にした日）。
//   ア: SessionStart（startup・resume・compact）で自動圧縮の設定を読み、無いか 300000 を超えるときだけ推奨の値と書き方を出す。設定は変えない
//   イ: Stop で最後の assistant の usage から文脈の大きさを出し、250000 を超えたら段ごとに 1 回知らせる。**決して止めない**
// 門は入力ごとに子の process で起こさず、同じ process の中で呼ぶ（main を呼び、標準出力を拾う）。門は環境（HOME・設定・状態の置き場・判定の記録）を
// 呼ぶたびに読むので、件ごとに呼ぶ直前に置き、呼んだ後に戻す。外から口（標準入力・標準出力）を通して起こすのは 3 つ: 最初の検査の最初の件
// （知らせの文面を読む）、壊れた入力（標準入力を読むのは口だけ）、走る場所の folder が消えた件（自分の process の process.cwd()）。
// 名前は契約試験の名前のまま（progress-guard と同じく、太字の中が「token-advice: 」で始まっている）。契約試験はこの file を走らせ、
// 「TS の試験 test_gate_token-advice.ts: …」として数える。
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
const GATE = join(PLUGIN, "hooks", "token-advice.mts");
const ENV_KEY = "CLAUDE_CODE_AUTO_COMPACT_WINDOW";

//   A folder of our own for the state, the decision log and HOME. The setting is the test's, not this machine's
//   状態・判定の記録・HOME の、自分だけの置き場。自動圧縮の設定は、手元の機械の値でなく試験の値で
const wk = mkdtempSync(join(tmpdir(), "ta-wk-"));
process.env.CLAUDE_PLUGIN_ROOT = PLUGIN;
process.env.XDG_STATE_HOME = wk;
process.env.MAYNAE_STATE_DIR = join(wk, "state");
process.env.MAYNAE_GUARD_LOG = join(wk, "g.jsonl");
process.env.MAYNAE_GATE_DIR = join(wk, "gate");
process.env.MAYNAE_LANG = "ja";
process.env.HOME = join(wk, "home");
delete process.env[ENV_KEY];
mkdirSync(process.env.HOME, { recursive: true });
after(() => { rmSync(wk, { recursive: true, force: true }); });

type Main = (d: Record<string, unknown>) => void;
const { main } = await import(pathToFileURL(GATE).href) as { main: Main };

type Env = Record<string, string | undefined>;

/** Run fn with env set (undefined removes the key), then put the environment back / env を置いて fn を走らせ、環境を戻す */
function withEnv<T>(env: Env, fn: () => T): T {
  const old: Env = {};
  for (const [k, v] of Object.entries(env)) {
    old[k] = process.env[k];
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  try { return fn(); } finally {
    for (const [k, v] of Object.entries(old)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
}

/** Call the gate in this process; what it printed. A throw fails the test (a throw is not a decision) /
 *  門をこの process で呼ぶ。刷った文。投げたら試験が落ちる（投げたのは判定ではない） */
function call(d: Record<string, unknown>): string {
  let out = "";
  const write = process.stdout.write;
  process.stdout.write = ((s: string | Uint8Array) => { out += String(s); return true; }) as typeof process.stdout.write;
  try { main(d); } finally { process.stdout.write = write; }
  return out;
}

/** Start the gate from outside, through the mouth, with env laid over this process's / 外から口を通して起こす（env はこの process の環境に重ねる） */
function mouth(input: string, env: Env, args: string[] = [GATE], cmd = "node") {
  const e: NodeJS.ProcessEnv = { ...process.env };
  for (const [k, v] of Object.entries(env)) if (v === undefined) delete e[k]; else e[k] = v;
  return spawnSync(cmd, args, { input, encoding: "utf-8", env: e, timeout: 60_000 });
}

const decisionLog = (p: string): Record<string, unknown>[] =>
  existsSync(p) ? readFileSync(p, "utf-8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
const rulesOf = (p: string): unknown[] => decisionLog(p).filter((x) => x.hook === "token-advice").map((x) => x.rule);

// ---- ア: the setting check at SessionStart / SessionStart の設定の確かめ ----------------------------------------------------

type Start = [unknown, unknown[]];

/** Run token-advice once at SessionStart. files is {relative path: text} (home/… or cwd/…). [the output JSON or null, the decision log's rules].
 *  cwd left out is the case's cwd folder; given (5 too) it is sent as it is. mouth starts it from outside /
 *  token-advice を SessionStart で 1 回走らせる。files は {相対の道: 中身の文}（home/… か cwd/…）。(出力の JSON か null, 判定の記録の rule)。
 *  cwd を省けば件の cwd の folder、渡せば（5 も）そのまま送る。mouth なら外から起こす */
function taStart(o: { source?: string; envVal?: string; files?: Record<string, string>; cwd?: unknown; mouth?: boolean } = {}): Start {
  const w = mkdtempSync(join(wk, "start-"));
  for (const [rel, txt] of Object.entries(o.files ?? {})) {
    const p = join(w, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, txt, "utf-8");
  }
  mkdirSync(join(w, "cwd"), { recursive: true });
  const log = join(w, "g.jsonl");
  const env: Env = { HOME: join(w, "home"), MAYNAE_STATE_DIR: join(w, "st"), MAYNAE_GUARD_LOG: log, [ENV_KEY]: o.envVal };
  const d = { hook_event_name: "SessionStart", source: o.source ?? "startup", session_id: "T-token",
    cwd: "cwd" in o ? o.cwd : join(w, "cwd") };
  let out: string;
  if (o.mouth) {
    const r = mouth(JSON.stringify(d), env);
    assert.equal(r.status, 0, r.stderr);
    out = r.stdout;
  } else {
    out = withEnv(env, () => call(d));
  }
  const rules = rulesOf(log);
  rmSync(w, { recursive: true, force: true });
  const ls = out.split("\n").filter((l) => l.trim());
  return [ls.length === 1 ? JSON.parse(ls[0]) : ls.length === 0 ? null : { _many: ls }, rules];
}

/** Whether the recommendation went out both for the user and for the model, with the recommended value, the two lines of how to write
 *  it and the value where it came from / 推奨の知らせが、利用者向けとモデル向けの両方に、推奨の値と書き方 2 行と出所の値を添えて出ているか */
function advised(o: unknown, valueText: string): boolean {
  if (typeof o !== "object" || o === null || Array.isArray(o)) return false;
  const x = o as { systemMessage?: string; hookSpecificOutput?: { additionalContext?: string; hookEventName?: string } };
  const sm = x.systemMessage || "";
  const ac = x.hookSpecificOutput?.additionalContext || "";
  return sm.includes('"autoCompactWindow": 300000,') && sm.includes('"env": {"CLAUDE_CODE_AUTO_COMPACT_WINDOW": "300000"}')
    && sm.includes(valueText) && ac.includes(valueText) && ac.includes("300000")
    && x.hookSpecificOutput?.hookEventName === "SessionStart";
}

test("**token-advice: 起動時に自動圧縮の設定が無いか 300000 を超えるときだけ、推奨の値と settings.json の書き方を、利用者向けの知らせとモデル向けの注記の両方で出す**（起動と再開。効く値は環境変数が先）", () => {
  //   The first case goes through the mouth (stdin in, stdout out), so the wording is read as Claude Code reads it
  //   最初の件は口を通す（標準入力から入れ、標準出力から出す）。Claude Code が読むのと同じ形で文面を読む
  const none = taStart({ mouth: true });
  const big = taStart({ envVal: "500000" });
  const res = taStart({ source: "resume", envVal: "500000" });
  //   The value that counts is the environment's first (a small value in the home settings.json does not win over a large one there)
  //   効く値は環境変数が先（家の settings.json に小さい値があっても、環境変数の大きい値で勧める）
  const order = taStart({ envVal: "400000", files: { "home/.claude/settings.json": '{"autoCompactWindow": 100000}' } });
  const msg = `無い=${JSON.stringify(none)} ／ 大きい=${JSON.stringify(big).slice(0, 160)} ／ 再開=${JSON.stringify(res[1])} ／ 環境変数が先=${JSON.stringify(order[1])}`;
  assert.ok(advised(none[0], "設定が無く"), msg);
  assert.deepEqual(none[1], ["advised"], msg);
  assert.ok(advised(big[0], "500000"), msg);
  assert.deepEqual(big[1], ["advised"], msg);
  assert.ok(advised(res[0], "500000"), msg);
  assert.deepEqual(res[1], ["advised"], msg);
  assert.ok(advised(order[0], "400000"), msg);
  assert.deepEqual(order[1], ["advised"], msg);
});

//   The head of the notices names the product: maynae by default, MAYNAE_BRAND for a product that takes the gate in
//   知らせの頭は製品の名前: 既定は maynae、門を取り込む製品は MAYNAE_BRAND で自分の名前にする
test("token-advice: 知らせの頭は製品の名前（既定は maynae、MAYNAE_BRAND で差し替える）", () => {
  const heads = (o: unknown): [string, string] => {
    const x = o as { systemMessage?: string; hookSpecificOutput?: { additionalContext?: string } } | null;
    return [(x?.systemMessage ?? "").slice(0, 30), (x?.hookSpecificOutput?.additionalContext ?? "").slice(0, 30)];
  };
  const [def] = taStart();
  const [named] = withEnv({ MAYNAE_BRAND: "acme" }, () => taStart());
  const [ds, dc] = heads(def), [ns, nc] = heads(named);
  assert.ok(ds.startsWith("**maynae token-advice:") && dc.startsWith("maynae token-advice:"), `${ds} ／ ${dc}`);
  assert.ok(ns.startsWith("**acme token-advice:") && nc.startsWith("acme token-advice:"), `${ns} ／ ${nc}`);
});

test("**token-advice: 自動圧縮の設定が 300000 以下なら何も出さない**（環境変数・家と cwd の settings.json・settings.local.json の autoCompactWindow と env のどれでも。読めない file は飛ばす）", () => {
  const ok: Record<string, Start> = {
    env: taStart({ envVal: "300000" }),
    home: taStart({ files: { "home/.claude/settings.json": '{"autoCompactWindow": 300000}' } }),
    "cwd-env": taStart({ files: { "cwd/.claude/settings.json": '{"env": {"CLAUDE_CODE_AUTO_COMPACT_WINDOW": "150000"}}' } }),
    //   A file that cannot be read is skipped (judged by the cwd value after the broken local)
    //   読めない file は飛ばす（壊れた local の次の cwd の値で判じる）
    "broken-local": taStart({ files: { "cwd/.claude/settings.local.json": "{not json",
      "cwd/.claude/settings.json": '{"autoCompactWindow": 180000}' } }),
    local: taStart({ files: { "cwd/.claude/settings.local.json": '{"autoCompactWindow": 190000}',
      "home/.claude/settings.json": '{"autoCompactWindow": 900000}' } }),
  };
  const bad = Object.fromEntries(Object.entries(ok).filter(([, v]) => !(v[0] === null && JSON.stringify(v[1]) === '["setting_ok"]')));
  assert.deepEqual(bad, {}, `食い違い（出力, 判定の記録）: ${JSON.stringify(bad)}`);
});

test("**token-advice: 起動・再開でない SessionStart では、設定を確かめず何も出さない**", () => {
  for (const s of ["clear", "other"]) assert.deepEqual(taStart({ source: s }), [null, ["not_start"]], s);
});

//   It checks after a compact too (2026-10-21, the user: "often"). No setting is recommended; at most 300000 prints nothing
//   圧縮の後も確かめる（2026-10-21、利用者「頻繁に」）。設定が無ければ勧め、300000 以下なら何も出さない
test("**token-advice: 圧縮の後（compact）の SessionStart でも自動圧縮の設定を確かめ、無いか 300000 を超えるときだけ勧める**", () => {
  const none = taStart({ source: "compact" });
  const big = taStart({ source: "compact", envVal: "500000" });
  const ok = taStart({ source: "compact", envVal: "300000" });
  const msg = `無い=${JSON.stringify(none[1])} ／ 大きい=${JSON.stringify(big[1])} ／ 推奨以下=${JSON.stringify(ok)}`;
  assert.ok(advised(none[0], "設定が無く") && advised(big[0], "500000"), msg);
  assert.deepEqual(none[1], ["advised"], msg);
  assert.deepEqual(big[1], ["advised"], msg);
  assert.deepEqual(ok, [null, ["setting_ok"]], msg);
});

//   A failed check prints nothing and is left in the decision log (made to fail with a cwd that is not a string: the reach test's branch
//   setting_failed) / 確かめが落ちても何も出さず、判定の記録に残す（入力の cwd が文字列でない形で落とす。到達の試験の枝 setting_failed）
test("**token-advice: 起動時の確かめが落ちても何も出さず、落ちたことを判定の記録に残す**", () => {
  assert.deepEqual(taStart({ cwd: 5 }), [null, ["setting_failed"]]);
});

// ---- イ: the context size notice at Stop / Stop の文脈の大きさの知らせ ----------------------------------------------------

/** A usage line. With cache, most of it is in cache_read (so the three fields are checked to be added) /
 *  usage の行。cache なら大半を cache_read に置く（3 つの欄を足すことを確かめる） */
function usage(n: number, cache = true): string {
  const u = cache ? { input_tokens: 10, cache_read_input_tokens: n - 15, cache_creation_input_tokens: 5 }
    : { input_tokens: n, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  return JSON.stringify({ type: "assistant", message: { role: "assistant", usage: u, content: [{ type: "text", text: "x" }] } });
}

const TAW = join(wk, "stop");
mkdirSync(TAW, { recursive: true });
const STOP_LOG = join(TAW, "g.jsonl");
const stopEnv: Env = { HOME: join(TAW, "home"), MAYNAE_STATE_DIR: join(TAW, "st"), MAYNAE_GUARD_LOG: STOP_LOG, [ENV_KEY]: undefined };

type Stop = { status: number | null; stdout: string; rule: unknown };

/** Run Stop once on a conversation whose transcript ends with usages (oldest first). Long user lines go before them, past the size read
 *  from the end. raw starts it from outside with that stdin. [the result, the decision log's last rule] /
 *  記録の末尾が usages（古い順）の会話で Stop を 1 回走らせる。前に長い利用者の行を置き、末尾から読む大きさを越えさせる。
 *  raw なら外から、その標準入力で起こす。(結果, 判定の記録の最後の rule) */
function taStop(usages: string[], sid = "T-tokstop", o: { extra?: Record<string, unknown>; env?: Env; raw?: string } = {}): Stop {
  const tp = join(TAW, sid + ".jsonl");
  let body = usage(999_000) + "\n";                               // the old large line at the head is not read (only the last line counts) / 頭の古い大きな行は読まない（最後の行だけを見る）
  body += (JSON.stringify({ type: "user", message: { content: "y".repeat(2000) } }) + "\n").repeat(300);
  for (const u of usages) body += u + "\n" + JSON.stringify({ type: "user", message: { content: "z" } }) + "\n";
  writeFileSync(tp, body, "utf-8");
  const d = { hook_event_name: "Stop", session_id: sid, transcript_path: tp, cwd: TAW, ...(o.extra ?? {}) };
  const env = { ...stopEnv, ...(o.env ?? {}) };
  let status: number | null = 0, stdout: string;
  if (o.raw !== undefined) {
    const r = mouth(o.raw, env);
    status = r.status;
    stdout = r.stdout;
  } else {
    stdout = withEnv(env, () => call(d));
  }
  const rows = rulesOf(STOP_LOG);
  return { status, stdout, rule: rows.length ? rows[rows.length - 1] : null };
}

const sysMsg = (r: Stop): string => {
  try { return String(JSON.parse(r.stdout).systemMessage || ""); } catch { return ""; }
};

test("**token-advice: 文脈の大きさが 250000 以下なら知らせない**", () => {
  const small = [taStop([usage(100_000), usage(250_000)], "T-small"), taStop([usage(249_000, false)], "T-small")];
  for (const r of small) assert.ok(!r.stdout.trim() && r.rule === "context_small", JSON.stringify(small.map((x) => [x.stdout.slice(0, 80), x.rule])));
});

//   The first (260K) is noticed → the same stage (340K) is not → the next stage (360K) is. Each is the value of the last assistant line
//   1 回目（26 万）は知らせる → 同じ段（34 万）は出さない → 次の段（36 万）で出す。どれも最後の assistant の行の値
test("**token-advice: 文脈が 250000 を超えたら利用者向けの知らせを 1 回出し、同じ段は 2 回目に出さず、次の段でまた出す**（最後の assistant の行の usage の 3 つの欄の和）", () => {
  const s1 = taStop([usage(100_000), usage(260_000)], "T-steps");
  const s2 = taStop([usage(340_000)], "T-steps");
  const s3 = taStop([usage(360_000)], "T-steps");
  const msg = `1 回目=${s1.stdout.slice(0, 100)} ${s1.rule} ／ 同じ段=${s2.stdout.slice(0, 80)} ${s2.rule} ／ 次の段=${s3.stdout.slice(0, 100)} ${s3.rule}`;
  assert.ok(sysMsg(s1).includes("約 26 万トークン") && sysMsg(s1).includes("/compact") && s1.rule === "context_noted", msg);
  assert.ok(!s2.stdout.trim() && s2.rule === "context_seen", msg);
  assert.ok(sysMsg(s3).includes("約 36 万トークン") && s3.rule === "context_noted", msg);
});

//   A word is added to the context notice when there is no setting or it is over the recommended value, none when it is set
//   (2026-10-21, the user: "often") / 文脈の知らせに、自動圧縮の設定が無いか推奨より大きければ一言添え、設定があれば添えない（2026-10-21、利用者「頻繁に」）
test("**token-advice: 文脈の知らせに、自動圧縮の設定が無いか 300000 を超えるときだけ推奨の値を一言添える**（設定があれば添えない）", () => {
  const hint = '"autoCompactWindow": 300000';
  const set: Record<string, Stop> = {
    none: taStop([usage(260_000)], "T-set1"),
    big: taStop([usage(260_000)], "T-set2", { env: { [ENV_KEY]: "500000" } }),
    ok: taStop([usage(260_000)], "T-set3", { env: { [ENV_KEY]: "300000" } }),
  };
  const msg = JSON.stringify(Object.fromEntries(Object.entries(set).map(([k, r]) => [k, [sysMsg(r).slice(-90), r.rule]])));
  assert.ok(sysMsg(set.none).includes(hint) && sysMsg(set.big).includes(hint), msg);
  assert.ok(sysMsg(set.ok).includes("約 26 万トークン") && !sysMsg(set.ok).includes(hint), msg);
  assert.ok(Object.values(set).every((r) => r.rule === "context_noted"), msg);
});

//   **It never stops**: re-entry, no transcript, a broken payload and a stage file that cannot be written print no block
//   **決して止めない**: 再入・記録が無い・入力が壊れている・段の記録を書けない回も、block を出さない
test("**token-advice: Stop では決して止めない**（再入・記録が無い・入力が壊れている・段の記録を書けない回も、block を出さない。落ちたら何も出さない）", () => {
  const blockdir = join(TAW, "blocked");
  writeFileSync(blockdir, "");                                    // a file on the state folder's path, so the stage file cannot be written / 置き場の道に file を置いて、段の記録を書けなくする
  const never: Record<string, Stop> = {
    reentry: taStop([usage(400_000, false)], "T-never1", { extra: { stop_hook_active: true } }),
    "no-transcript": taStop([], "T-never2", { extra: { transcript_path: "/nonexistent/t.jsonl" } }),
    //   A broken payload is read only by the mouth, so this case is started from outside / 壊れた入力を読むのは口だけなので、この件は外から起こす
    raw: taStop([], "T-never3", { raw: "{not json" }),
    unwritable: taStop([usage(400_000, false)], "T-never4", { env: { MAYNAE_STATE_DIR: blockdir } }),
  };
  const bad = Object.fromEntries(Object.entries(never)
    .filter(([, r]) => r.status !== 0 || r.stdout.includes("block") || r.stdout.includes('"decision"'))
    .map(([k, r]) => [k, [r.status, r.stdout.slice(0, 80), r.rule]]));
  const msg = `止めた回: ${JSON.stringify(bad)} ／ 書けない回の判定の記録=${never.unwritable.rule} ／ 再入=${never.reentry.stdout.slice(0, 80)}`;
  assert.deepEqual(bad, {}, msg);
  assert.equal(never.unwritable.rule, "context_failed", msg);
  assert.equal(never["no-transcript"].rule, "no_usage", msg);
  assert.equal(never.unwritable.stdout.trim(), "", msg);
  assert.ok(sysMsg(never.reentry).includes("約 40 万トークン"), msg);
});

//   No cwd in the payload and the folder it runs in gone: it still does not stop (2026-10-28, review of the day it moved to TS, medium 1.
//   The folder it runs in is read only inside the try that uses it; read at the head, the close-on-crash turned Stop into a block).
//   Started from outside: the folder is the child's own, removed after cd and before node starts
//   入力に cwd が無く、走る場所の folder が消えていても止めない（2026-10-28、TS に移した日の査読の中 1。
//     走る場所は使う try の中でだけ読む。頭で読むと、落ちたら閉じる仕掛けが Stop を block にした）。
//     外から起こす: 走る場所は子の process のもので、cd の後・node が起きる前に消す
test("**token-advice: 入力に cwd が無く走る場所が消えていても、Stop で止めない**（走る場所は使う所でだけ読み、落ちても何も出さない）", () => {
  const gone: Record<string, [number | null, string, unknown]> = {};
  for (const ev of ["Stop", "PreToolUse"]) {
    const gd = mkdtempSync(join(TAW, "gone-"));
    const tp = join(TAW, "T-gone.jsonl");
    writeFileSync(tp, usage(400_000, false) + "\n", "utf-8");
    const r = mouth(JSON.stringify({ hook_event_name: ev, session_id: "T-gone", transcript_path: tp }), stopEnv,
      ["-c", 'cd "$1" && rmdir "$1" && exec node "$2"', "sh", gd, GATE], "sh");
    const rules = rulesOf(STOP_LOG);
    gone[ev] = [r.status, r.stdout.trim().slice(0, 80), rules[rules.length - 1]];
  }
  assert.deepEqual(gone, { Stop: [0, "", "context_failed"], PreToolUse: [0, "", "not_applicable"] });
});
