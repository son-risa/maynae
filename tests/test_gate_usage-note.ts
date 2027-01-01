// usage-note: tells the agent the 7-day usage once when it is first known, at 80% and 90%, and when the pace will run out. Never stops.
// The gate is called in the same process (its main, with stdout caught); the last check goes through the entry and the status line.
// usage-note: 7 日枠の使用率を、初めて分かったとき・80%・90%・今のペースだと尽きるときに 1 回ずつエージェントに知らせる。決して止めない。
// 門は同じ process の中で呼ぶ（main を呼び、標準出力を拾う）。最後の検査は入口と status line を通す。
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

//   Start from a clean environment: no knob of the session that runs the tests leaks in / 試験を走らせる側の摘みを持ち込まない
for (const k of Object.keys(process.env)) if (/^(MAYNAE_|CLAUDE_)/.test(k) || k === "NODE_TEST_CONTEXT") delete process.env[k];

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
const wk = mkdtempSync(join(tmpdir(), "un-wk-"));
after(() => { rmSync(wk, { recursive: true, force: true }); });
process.env.CLAUDE_PLUGIN_ROOT = PLUGIN;
process.env.MAYNAE_LANG = "ja";

const { main } = await import(pathToFileURL(join(PLUGIN, "hooks", "usage-note.mts")).href) as { main: (d: Record<string, unknown>) => void };

const NOW = Date.parse("2027-01-06T00:00:00Z");
const HOUR = 3600_000;
const RESETS = (NOW + 51 * HOUR) / 1000;   // 2 days 3 hours ahead / 2 日 3 時間先
type Row = Record<string, unknown>;

let n = 0;
/** A fresh state folder, and the ways to use it / 新しい状態の置き場と、その使い方 */
function fresh() {
  const dir = join(wk, `s${++n}`);
  mkdirSync(join(dir, "usage"), { recursive: true });
  process.env.MAYNAE_STATE_DIR = dir;
  process.env.MAYNAE_GUARD_LOG = join(dir, "g.jsonl");
  process.env.MAYNAE_USAGE_NOW = new Date(NOW).toISOString();
  return {
    dir,
    latest: (v: Row | string) => {
      writeFileSync(join(dir, "usage", "latest.json"), typeof v === "string" ? v : JSON.stringify({
        t: new Date(NOW - HOUR).toISOString(), seven: 5, seven_resets: RESETS, session: "x", projected: null,
        from: { t: "2027-01-02T00:00:00.000Z", seven: 0 }, ...v,
      }));
    },
    /** What the gate told the model ("" when nothing) / 門がモデルに知らせた文（無ければ ""） */
    say: (d: Row = {}): string => {
      let out = "";
      const write = process.stdout.write;
      process.stdout.write = ((s: string | Uint8Array) => { out += String(s); return true; }) as typeof process.stdout.write;
      try { main({ hook_event_name: "PostToolUse", session_id: "s1", tool_name: "Bash", ...d }); } finally { process.stdout.write = write; }
      if (!out) return "";
      const o = JSON.parse(out) as { hookSpecificOutput: { hookEventName: string; additionalContext: string } };
      assert.deepEqual(Object.keys(o), ["hookSpecificOutput"]);
      assert.equal(o.hookSpecificOutput.hookEventName, d.hook_event_name ?? "PostToolUse");
      return o.hookSpecificOutput.additionalContext;
    },
    rows: (): Row[] => existsSync(join(dir, "g.jsonl"))
      ? readFileSync(join(dir, "g.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Row) : [],
  };
}

test("usage-note: 会話で使用率が初めて分かったとき、いまの % とリセットまでの時間を 1 回だけ知らせる（道具の後でも、人の発言でも）", () => {
  for (const event of ["PostToolUse", "UserPromptSubmit"]) {
    const s = fresh();
    assert.equal(s.say({ hook_event_name: event }), "", "値がまだ無い");
    s.latest({ seven: 5.9 });
    assert.equal(s.say({ hook_event_name: event }), "maynae usage-note: 7 日枠の使用率はいま 5% です。リセットまで 2 日 3 時間。");
    assert.equal(s.say({ hook_event_name: event }), "", "2 回目");
    assert.match(s.say({ hook_event_name: event, session_id: "s2" }), /いま 5%/u, "別の会話");
  }
});

test("usage-note: 80% と 90% に届いたとき、それぞれ 1 回ずつ知らせ、残りで終えられるかを見るよう添える", () => {
  const s = fresh();
  s.latest({ seven: 79.9 });
  const first = s.say();
  assert.ok(first.includes("いま 79%") && !first.includes("残りで終えられる"), first);
  s.latest({ seven: 80 });
  assert.match(s.say(), /いま 80%[^]*残りで終えられる仕事か/u);
  s.latest({ seven: 89 });
  assert.equal(s.say(), "");
  s.latest({ seven: 90 });
  assert.match(s.say(), /いま 90%[^]*残りで終えられる仕事か/u);
  s.latest({ seven: 99 });
  assert.equal(s.say(), "");
  assert.deepEqual(s.rows().map((r) => r.told), [["known"], ["80"], ["90"]]);
});

test("usage-note: 今のペースだとリセットの前に尽きる見込み（100% 超え）を 1 回だけ知らせる。ちょうど 100% では知らせない", () => {
  const s = fresh();
  s.latest({ seven: 30, projected: 100 });
  assert.ok(!s.say().includes("見込み"));
  assert.equal(s.say(), "");
  s.latest({ seven: 31, projected: 101 });
  assert.match(s.say(), /101% になる見込み[^]*残りで終えられる仕事か/u);
  s.latest({ seven: 32, projected: 120 });
  assert.equal(s.say(), "");
});

test("usage-note: 同時に来た物は 1 つの知らせにまとめ、知らせるたびに時刻・使用率・どれを知らせたかを判定の記録に 1 行残す", () => {
  const s = fresh();
  s.latest({ seven: 92.5, projected: 130 });
  const note = s.say();
  assert.equal(note.split("\n").length, 3, note);
  s.say();
  const rows = s.rows();
  assert.equal(rows.length, 1, JSON.stringify(rows));
  const { hook, decision, rule, told, seven, projected, at } = rows[0];
  assert.deepEqual({ hook, decision, rule, told, seven, projected },
    { hook: "usage-note", decision: "note", rule: "usage_told", told: ["known", "80", "90", "pace"], seven: 92.5, projected: 130 });
  assert.ok(Number.isFinite(Date.parse(String(at))), String(at));
});

test("usage-note: 次の枠と、無料リセットで起点が替わった後は、同じ会話にもう 1 回知らせる", () => {
  const s = fresh();
  s.latest({ seven: 81 });
  assert.match(s.say(), /81%/u);
  s.latest({ seven: 82, from: { t: "2027-01-05T00:00:00.000Z", seven: 10 } });
  assert.match(s.say(), /82%/u);
  s.latest({ seven: 3, seven_resets: RESETS + 7 * 86400 });
  assert.match(s.say(), /いま 3%/u);
});

test("usage-note: 枠が終わった・値が 6 時間より古い・形が違う・壊れているときは黙り、値が無かったことを会話ごとに 1 行だけ残す", () => {
  const s = fresh();
  for (const v of [
    { seven_resets: NOW / 1000 }, { t: new Date(NOW - 6 * HOUR).toISOString() }, { t: "x" },
    { seven: null }, { seven: "50" }, { seven_resets: null }, "{", "null", "[]", "3",
  ]) {
    s.latest(v as Row);
    assert.equal(s.say(), "", JSON.stringify(v));
  }
  assert.deepEqual(readdirSync(join(s.dir, "usage-note")), ["s1-unknown"], "知らせた印は無い");
  assert.deepEqual(s.rows().map((r) => [r.decision, r.rule]), [["note", "usage_unknown"]]);
  s.latest({ t: new Date(NOW - 6 * HOUR + 1).toISOString() });
  assert.match(s.say(), /いま 5%/u, "6 時間に 1 ミリ秒足りない");
});

test("usage-note: 子の体・人が返事を読まない走行（claude -p）・ほかの行事では何もせず、印も残さない", () => {
  const s = fresh();
  s.latest({ seven: 95 });
  assert.equal(s.say({ agent_id: "a1" }), "");
  assert.equal(s.say({ hook_event_name: "Stop" }), "");
  process.env.CLAUDE_CODE_ENTRYPOINT = "sdk-cli";
  try { assert.equal(s.say(), ""); } finally { delete process.env.CLAUDE_CODE_ENTRYPOINT; }
  assert.ok(!existsSync(join(s.dir, "usage-note")));
  assert.match(s.say(), /いま 95%/u);
});

test("usage-note: 印を書けない置き場では止めも知らせもせず、落ちたことを判定の記録に残す", () => {
  const s = fresh();
  s.latest({ seven: 95 });
  writeFileSync(join(s.dir, "usage-note"), "");   // the marks' folder cannot be made / 印の folder を作れない
  assert.equal(s.say(), "");
  assert.deepEqual(s.rows().map((r) => [r.decision, r.rule]), [["crash", "note_failed"]]);
});

test("usage-note: status line が書いた値を、入口を通した道具の後のフックが知らせる（組み立てた plugin の中で）", () => {
  const s = fresh();
  const env = { ...process.env, MAYNAE_GATE_DIR: join(s.dir, "gate"), HOME: s.dir };
  const line = (cost: number, at: number) => spawnSync(process.execPath, [join(PLUGIN, "usage", "usage-line.ts")], {
    encoding: "utf8", env: { ...env, MAYNAE_USAGE_NOW: new Date(at).toISOString() },
    input: JSON.stringify({ session_id: "s1", cost: { total_cost_usd: cost }, rate_limits: { seven_day: { used_percentage: 7, resets_at: RESETS } } }),
  });
  const hook = () => spawnSync(process.execPath, [join(PLUGIN, "hooks", "dispatch.mts"), "PostToolUse"], {
    encoding: "utf8", env, input: JSON.stringify({ hook_event_name: "PostToolUse", session_id: "s1", tool_name: "Bash", tool_input: { command: "true" }, tool_response: { stdout: "" }, cwd: s.dir }),
  });
  assert.equal(line(1, NOW - 2 * 60_000).stdout, "7日 7%\n");
  assert.ok(!hook().stdout.includes("usage-note"), "1 行目だけでは、動いた会話か分からない");
  assert.equal(line(2, NOW - 60_000).status, 0);
  const r = hook();
  assert.ok(r.status === 0 && r.stdout.includes("maynae usage-note: 7 日枠の使用率はいま 7% です。"), r.stdout + r.stderr);
  assert.equal(readdirSync(join(s.dir, "usage-note")).length, 2, "値が無かった印と、知らせた印が 1 つずつ");
  assert.ok(hook().stdout.includes("usage-note") === false, "2 回目の道具の後は黙る");
});
