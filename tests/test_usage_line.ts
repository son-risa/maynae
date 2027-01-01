// The usage status line (packages/usage/usage-line.ts): read both windows, show one line, one row per session per minute, never fail.
// 使用率の status line（packages/usage/usage-line.ts）: 2 つの枠を読む・1 行を出す・1 つの会話で 1 分に 1 行・決して落ちない。
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeReset, hourlyLimit, hourlyNote, hourlySpend, label, latest, minuteKey, row, usageOf, withPace } from "../packages/usage/usage-line.ts";

const BIN = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code", "usage", "usage-line.ts");
const sample = {
  session_id: "S1", model: { id: "claude-opus-5-5" }, cost: { total_cost_usd: 1.25 },
  rate_limits: { five_hour: { used_percentage: 23.5, resets_at: 1738425600 }, seven_day: { used_percentage: 41.2, resets_at: 1738857600 } },
};

test("usage-line: 2 つの枠を読み、1 行に丸めた % を出す。7 日枠が欠けたら ―、5 時間枠が欠けたら出さない", () => {
  assert.equal(label(usageOf(sample), "ja"), "7日 41% · 5時間 24%");
  assert.equal(label(usageOf({ rate_limits: { seven_day: { used_percentage: 9 } } }), "ja"), "7日 9%");
  assert.equal(label(usageOf({ rate_limits: { five_hour: { used_percentage: 7 } } }), "ja"), "7日 ― · 5時間 7%");
  assert.equal(label(usageOf({}), "ja"), "7日 ―");
  //   形の違う値は読まない（文字列の % や null）
  assert.deepEqual(usageOf({ rate_limits: { five_hour: { used_percentage: "23" }, seven_day: null } }), { five: null, seven: null });
  //   0〜100 の外は % でない（欠けとみなす）。端の 0 と 100 は読む
  assert.deepEqual(usageOf({ rate_limits: { five_hour: { used_percentage: -1 }, seven_day: { used_percentage: 100.5 } } }), { five: null, seven: null });
  assert.equal(label(usageOf({ rate_limits: { five_hour: { used_percentage: 0 }, seven_day: { used_percentage: 100 } } }), "ja"), "7日 100% · 5時間 0%");
});

test("usage-line: 言語: MAYNAE_LANG・LANG で英語と日本語を選ぶ。既定は英語", () => {
  const u = usageOf(sample);
  assert.equal(label(u, "en"), "7d 41% · 5h 24%");
  assert.equal(label(u, "ja"), "7日 41% · 5時間 24%");
  const run = (env: Record<string, string>) => spawnSync(process.execPath, [BIN], {
    input: JSON.stringify({}), encoding: "utf8",
    env: { PATH: process.env.PATH ?? "", MAYNAE_STATE_DIR: "/dev/null/x", ...env } }).stdout;
  assert.equal(run({}), "7d ―\n");
  assert.equal(run({ LANG: "ja_JP.UTF-8" }), "7日 ―\n");
  assert.equal(run({ LANG: "ja_JP.UTF-8", MAYNAE_LANG: "en" }), "7d ―\n");
  assert.equal(spawnSync(process.execPath, [BIN], { input: "{x", encoding: "utf8", env: { PATH: process.env.PATH ?? "" } }).stdout, "usage ―\n");
});

test("usage-line: 台帳の行: 枠の % とリセットの時刻・会話・モデル・会話の費用。どちらの枠も無ければ行を作らない", () => {
  const now = new Date("2026-10-25T01:02:03Z");
  assert.deepEqual(row(sample, usageOf(sample), now, "host1"), {
    t: "2026-10-25T01:02:03.000Z", host: "host1", session: "S1", model: "claude-opus-5-5",
    five: 23.5, five_resets: 1738425600, seven: 41.2, seven_resets: 1738857600, session_cost_usd: 1.25, name: null,
  });
  assert.equal(row({ session_id: "S1" }, usageOf({}), now, "maynae"), null);
  //   片方の枠だけでも行を作る（5 時間枠のリセットの直後など）
  assert.equal(row({}, usageOf({ rate_limits: { seven_day: { used_percentage: 9 } } }), now, "h")?.seven, 9);
  assert.equal(row({}, usageOf({ rate_limits: { five_hour: { used_percentage: 7 } } }), now, "h")?.five, 7);
});

test("usage-line: 会話の名（session_name）を台帳の行に 1 行・40 字までで残す。無いか形が違えば null で、行は残す", () => {
  const name = (session_name: unknown) => row({ ...sample, session_name }, usageOf(sample), new Date("2026-12-27T01:02:03Z"), "h")?.name;
  assert.equal(name("vicara"), "vicara");
  assert.equal(name(" a\u001b[31m\n b\t"), "a [31m b");
  assert.equal(name("あ".repeat(41)), "あ".repeat(40));
  assert.deepEqual([name(undefined), name(""), name("\n"), name(7)], [null, null, null, null]);
});

test("usage-line: 分の鍵は会話と分で決まる（同じ分の 2 回目は書かない）", () => {
  assert.equal(minuteKey("S1", new Date("2026-10-25T01:02:59Z")), minuteKey("S1", new Date("2026-10-25T01:02:00Z")));
  assert.notEqual(minuteKey("S1", new Date("2026-10-25T01:02:00Z")), minuteKey("S1", new Date("2026-10-25T01:03:00Z")));
  assert.notEqual(minuteKey("S1", new Date("2026-10-25T01:02:00Z")), minuteKey("S2", new Date("2026-10-25T01:02:00Z")));
});

test("usage-line: 入口: 1 行を出し、同じ会話の同じ分は 1 行だけ足す。別の会話は別の行", () => {
  const st = mkdtempSync(join(tmpdir(), "usage-line-"));
  try {
    //   時計を固定する（分や日付の境目をまたいで偽の赤にならない）
    const run = (input: string) => spawnSync(process.execPath, [BIN], { input, encoding: "utf8", env: { ...process.env, MAYNAE_LANG: "ja", MAYNAE_STATE_DIR: st, MAYNAE_USAGE_NOW: "2026-10-25T01:02:03Z" } });
    const a = run(JSON.stringify(sample));
    assert.equal(a.status, 0);
    assert.equal(a.stdout, "7日 41% · 5時間 24%\n");
    run(JSON.stringify(sample));
    run(JSON.stringify({ ...sample, session_id: "S2" }));
    const files = readdirSync(join(st, "usage")).filter((n) => n.startsWith("rate-"));
    assert.equal(files.length, 1);
    const rows = readFileSync(join(st, "usage", files[0]), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.deepEqual(rows.map((r) => r.session), ["S1", "S2"]);
  } finally { rmSync(st, { recursive: true, force: true }); }
});

test("usage-line: 入口: 1 分の帳簿が壊れていても（null・配列）行を足す", () => {
  for (const bad of ["null", "[1]"]) {
    const st = mkdtempSync(join(tmpdir(), "usage-line-"));
    try {
      mkdirSync(join(st, "usage"));
      writeFileSync(join(st, "usage", "last-minute.json"), bad);
      const r = spawnSync(process.execPath, [BIN], { input: JSON.stringify(sample), encoding: "utf8", env: { ...process.env, MAYNAE_LANG: "ja", MAYNAE_STATE_DIR: st, MAYNAE_USAGE_NOW: "2026-10-25T01:02:03Z" } });
      assert.equal(r.status, 0);
      assert.equal(readFileSync(join(st, "usage", "rate-2026-10-25.jsonl"), "utf8").trim().split("\n").length, 1, bad);
    } finally { rmSync(st, { recursive: true, force: true }); }
  }
});

test("usage-line: 入口: 決して落ちない（壊れた入力・枠の無い入力・書けない置き場でも 1 行を出して 0 で終わる）", () => {
  const st = mkdtempSync(join(tmpdir(), "usage-line-"));
  try {
    const run = (input: string, dir: string) => spawnSync(process.execPath, [BIN], { input, encoding: "utf8", env: { ...process.env, MAYNAE_LANG: "ja", MAYNAE_STATE_DIR: dir } });
    const broken = run("{not json", st);
    assert.equal(broken.status, 0);
    assert.equal(broken.stdout, "使用率 ―\n");
    const none = run(JSON.stringify({ session_id: "S1" }), st);
    assert.equal(none.stdout, "7日 ―\n");
    assert.deepEqual(readdirSync(st), []);                         // 枠が無ければ何も書かない
    const unwritable = run(JSON.stringify(sample), "/dev/null/x");  // 置き場を作れない
    assert.equal(unwritable.status, 0);
    assert.equal(unwritable.stdout, "7日 41% · 5時間 24%\n");
  } finally { rmSync(st, { recursive: true, force: true }); }
});

//   ---- The one shared latest value / 全部の会話で使う最新の値 ----
test("usage-line: 最新の値: 前の行から費用が増えた会話の値だけを採る。止まっている会話・初めて見る会話・費用や 7 日枠の無い入力は採らない", () => {
  const r = (cost: number | null, seven: number | null = 15) => ({ t: "2026-12-24T03:00:00Z", session: "S1", seven, seven_resets: 9, session_cost_usd: cost });
  const rows = [{ t: "2026-12-24T02:59:00Z", session: "S1", session_cost_usd: 3 }, { t: "2026-12-24T02:00:00Z", session: "S1", session_cost_usd: 1 },
    { t: "2026-12-24T02:59:30Z", session: "S2", session_cost_usd: 0 }, null];
  assert.deepEqual(latest(rows, r(4)), { t: "2026-12-24T03:00:00Z", seven: 15, seven_resets: 9, session: "S1" });
  assert.equal(latest(rows, r(3)), null);         // 止まっている会話
  assert.equal(latest([], r(4)), null);           // 初めて見る会話
  assert.equal(latest(rows, r(null)), null);
  assert.equal(latest(rows, r(4, null)), null);
});

test("usage-line: 入口: 最新の値の file は、動いた会話が置き換え、止まっている会話の古い値では戻らない", () => {
  const st = mkdtempSync(join(tmpdir(), "usage-line-"));
  try {
    const run = (session: string, cost: number, pct: number, now: string) => spawnSync(process.execPath, [BIN], {
      input: JSON.stringify({ session_id: session, cost: { total_cost_usd: cost }, rate_limits: { seven_day: { used_percentage: pct, resets_at: 1798210800 } } }),
      encoding: "utf8", env: { ...process.env, MAYNAE_LANG: "ja", MAYNAE_STATE_DIR: st, MAYNAE_USAGE_NOW: now } });
    run("idle", 5, 10, "2026-12-24T03:00:00Z");
    run("busy", 1, 14, "2026-12-24T03:01:00Z");
    assert.equal(readdirSync(join(st, "usage")).includes("latest.json"), false);
    run("busy", 2, 15, "2026-12-24T03:02:00Z");
    run("idle", 5, 10, "2026-12-24T03:10:00Z");
    const got = JSON.parse(readFileSync(join(st, "usage", "latest.json"), "utf8"));
    assert.deepEqual([got.t, got.seven, got.seven_resets, got.session], ["2026-12-24T03:02:00.000Z", 15, 1798210800, "busy"]);
    assert.equal(got.projected, Math.round((15 * 7) / (7 - (1798210800 - Date.parse("2026-12-24T03:02:00Z") / 1000) / 86400)));
    assert.deepEqual(readdirSync(join(st, "usage")).filter((n) => n.endsWith(".tmp")), []);
    //   A new file put in place has another inode; a file written over keeps its own (a gate could then read it half written) /
    //   置き換えた file は inode が替わる。同じ file への上書きは替わらない（書きかけを門が読みうる）
    const before = statSync(join(st, "usage", "latest.json")).ino;
    run("busy", 3, 16, "2026-12-24T03:20:00Z");
    assert.equal(JSON.parse(readFileSync(join(st, "usage", "latest.json"), "utf8")).seven, 16);
    assert.notEqual(statSync(join(st, "usage", "latest.json")).ino, before);
  } finally { rmSync(st, { recursive: true, force: true }); }
});

const END = Date.parse("2027-01-09T00:00:00Z");
const day = (n: number) => new Date(END - (7 - n) * 86400_000).toISOString();
const v = (n: number, seven: number) => ({ t: day(n), seven, seven_resets: END / 1000, session: "S1" });

test("usage-line: ペース: 今までのペースを枠のリセットの時刻まで延ばす。始めの 1 日は出さない", () => {
  assert.equal(withPace(v(3.5, 40), null).projected, 80);
  assert.equal(withPace(v(0.9, 20), null).projected, null);
  assert.equal(withPace(v(1, 20), null).projected, 140);
});

test("usage-line: ペース: 無料リセットで下がったら、そこを起点に数え直す。次の枠では枠の始めに戻る", () => {
  const a = withPace(v(4, 84), withPace(v(3.9, 84), null));
  const b = withPace(v(5, 2), a);
  assert.deepEqual([b.projected, (b.from as { t: string }).t], [null, day(5)]);
  assert.equal(withPace(v(6, 12), b).projected, 22);
  const next = withPace({ ...v(9, 20), seven_resets: END / 1000 + 7 * 86400 }, b);
  assert.equal(next.projected, 70);
});

test("usage-line: 入口: 無料リセットの後 1 時間は、リセットの前に始まった返事の古い高い値では戻らず、下がりを 1 回だけ数える", () => {
  const st = mkdtempSync(join(tmpdir(), "usage-line-"));
  try {
    const run = (session: string, cost: number, pct: number, now: string) => spawnSync(process.execPath, [BIN], {
      input: JSON.stringify({ session_id: session, cost: { total_cost_usd: cost }, rate_limits: { seven_day: { used_percentage: pct, resets_at: END / 1000 } } }),
      encoding: "utf8", env: { ...process.env, MAYNAE_LANG: "ja", MAYNAE_STATE_DIR: st, MAYNAE_USAGE_NOW: now } });
    const kept = () => { const x = JSON.parse(readFileSync(join(st, "usage", "latest.json"), "utf8")); return [x.seven, x.from.t]; };
    run("A", 1, 96, "2027-01-06T00:10:00Z"); run("B", 1, 96, "2027-01-06T00:10:00Z");
    run("A", 2, 96, "2027-01-06T00:12:00Z"); run("A", 3, 0, "2027-01-06T00:21:00Z");
    assert.deepEqual(kept(), [0, "2027-01-06T00:21:00.000Z"]);
    run("B", 2, 96, "2027-01-06T00:25:00Z");
    assert.deepEqual(kept(), [0, "2027-01-06T00:21:00.000Z"]);
    run("A", 4, 1, "2027-01-06T00:26:00Z");
    assert.deepEqual(kept(), [1, "2027-01-06T00:21:00.000Z"]);
  } finally { rmSync(st, { recursive: true, force: true }); }
});

test("usage-line: 古い値の見分け: 下がりの後 1 時間の内で、同じ枠の 5 ポイント以上高い値だけ。枠の始め・別の枠・少しの増えは採る", () => {
  const fell = withPace(v(5, 2), withPace(v(4, 84), null));
  const MIN = 1 / 1440;
  assert.equal(beforeReset(v(5 + 30 * MIN, 84), fell), true);
  assert.equal(beforeReset(v(5 + 30 * MIN, 7), fell), true);
  assert.equal(beforeReset(v(5 + 30 * MIN, 6), fell), false);
  assert.equal(beforeReset(v(5 + 61 * MIN, 84), fell), false);
  assert.equal(beforeReset({ ...v(5 + 30 * MIN, 84), seven_resets: END / 1000 + 86400 }, fell), false);
  assert.equal(beforeReset(v(30 * MIN, 9), withPace(v(10 * MIN, 1), null)), false);
  assert.equal(beforeReset(v(5, 84), null), false);
});

test("usage-line: ペース: 最大 2 倍の期間が終わった後の時間は、2 倍に数える（これから延ばす分も、過ぎた分も）", () => {
  const until = Date.parse(day(4));
  assert.equal(withPace(v(2, 20), null, until).projected, 100);   // 残り 2 日 ＋ 3 日 × 2 = 8 日ぶん
  assert.equal(withPace(v(5, 60), null, until).projected, 100);   // 過ぎた 4 日 ＋ 1 日 × 2 = 6 日ぶんで 60、残りは 4 日ぶん
});

test("usage-line: /usage を勧める理由: 週の始め・足りなくなる見込み・80% 超え。同じ枠の同じ理由は最初の時刻のまま、次の枠で数え直す", () => {
  const a = withPace(v(0.1, 1), null);
  assert.deepEqual(a.suggest_usage, { week_start: day(0.1) });
  const b = withPace(v(3, 60), a);
  assert.deepEqual(b.suggest_usage, { week_start: day(0.1), pace: day(3) });
  const c = withPace(v(4, 81), b);
  assert.deepEqual(c.suggest_usage, { week_start: day(0.1), pace: day(3), over80: day(4) });
  assert.deepEqual(withPace({ ...v(7.1, 1), seven_resets: END / 1000 + 7 * 86400 }, c).suggest_usage, { week_start: day(7.1) });
});

//   ---- The hour's spend over the limit / 1 時間の額が目安を超えたら ----
const at = (iso: string, cost: number, session = "S1") => ({ t: iso, session, session_cost_usd: cost });

test("usage-line: 1 時間の額: 1 時間前以前の最新の行を基点に、今の額との差。古い行が無ければこの 1 時間の最初の行", () => {
  const now = new Date("2026-10-25T10:00:00Z");
  const rows = [at("2026-10-25T08:00:00Z", 1), at("2026-10-25T08:59:00Z", 3), at("2026-10-25T09:00:00Z", 4), at("2026-10-25T09:30:00Z", 9)];
  assert.equal(hourlySpend(rows, "S1", 15, now), 11);                    // 基点は 09:00 の 4（ちょうど 1 時間前も基点に入る）
  assert.equal(hourlySpend(rows.slice(1), "S1", 15, now), 11);
  assert.equal(hourlySpend([at("2026-10-25T09:40:00Z", 2), at("2026-10-25T09:20:00Z", 1)], "S1", 5, now), 4); // 若い会話: この 1 時間の最初の行
  //   ほかの会話・壊れた行・先の時刻の行は数えない
  assert.equal(hourlySpend([at("2026-10-25T09:00:00Z", 0, "S2"), null, { t: "x", session: "S1", session_cost_usd: 0 },
    { t: "2026-10-25T09:00:00Z", session: "S1", session_cost_usd: "0" }, at("2026-10-25T10:30:00Z", 0), at("2026-10-25T09:10:00Z", 2)], "S1", 5, now), 3);
  //   分からない: 行が無い・会話が無い・額が無い・額が減った
  assert.equal(hourlySpend([], "S1", 5, now), null);
  assert.equal(hourlySpend(rows, null, 5, now), null);
  assert.equal(hourlySpend(rows, "S1", null, now), null);
  assert.equal(hourlySpend(rows, "S1", 3, now), null);
  //   先の時刻の行（時計が戻った後など）は基点にしない
  assert.equal(hourlySpend([at("2026-10-25T10:30:00Z", 0)], "S1", 15, now), null);
});

test("usage-line: 1 時間の額の知らせ: 目安を超えたときだけ足す。目安は MAYNAE_USAGE_HOURLY_USD（正の数）、既定 10", () => {
  assert.equal(hourlyNote(12.34, 10, "ja"), " · この1時間 $12.3（目安 $10 超え）");
  assert.equal(hourlyNote(12.34, 10, "en"), " · last hour $12.3 (over $10)");
  assert.equal(hourlyNote(10, 10, "ja"), "");
  assert.equal(hourlyNote(null, 10, "ja"), "");
  assert.equal(hourlyLimit({}), 10);
  assert.equal(hourlyLimit({ MAYNAE_USAGE_HOURLY_USD: "5" }), 5);
  for (const bad of ["0", "-3", "x", ""]) assert.equal(hourlyLimit({ MAYNAE_USAGE_HOURLY_USD: bad }), 10, bad);
});

test("usage-line: 入口: この会話がこの 1 時間に目安を超えたら行に添える。昨日（UTC）の行も読む", () => {
  const st = mkdtempSync(join(tmpdir(), "usage-line-"));
  try {
    mkdirSync(join(st, "usage"));
    writeFileSync(join(st, "usage", "rate-2026-10-24.jsonl"), JSON.stringify(at("2026-10-24T23:50:00Z", 0.25)) + "\n{broken\n");
    const run = (cost: number, env: Record<string, string> = {}) => spawnSync(process.execPath, [BIN], {
      input: JSON.stringify({ ...sample, cost: { total_cost_usd: cost } }), encoding: "utf8",
      env: { ...process.env, MAYNAE_LANG: "ja", MAYNAE_STATE_DIR: st, MAYNAE_USAGE_NOW: "2026-10-25T00:40:00Z", ...env } }).stdout;
    assert.equal(run(12.75), "7日 41% · 5時間 24% · この1時間 $12.5（目安 $10 超え）\n");
    assert.equal(run(5), "7日 41% · 5時間 24%\n");
    assert.equal(run(5, { MAYNAE_USAGE_HOURLY_USD: "4" }), "7日 41% · 5時間 24% · この1時間 $4.8（目安 $4 超え）\n");
  } finally { rmSync(st, { recursive: true, force: true }); }
});
