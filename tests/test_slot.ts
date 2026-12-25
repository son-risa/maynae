// The slot for heavy runs (packages/slot/slot.ts): order, limits, dead tickets and the exit code.
// 重い走行の枠（packages/slot/slot.ts）: 順番・上限・死んだ札・終わりの rc。
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ageSec, heldBy, limits, mayStart, tickets, type Ticket } from "../packages/slot/slot.ts";

delete process.env.NODE_TEST_CONTEXT;
// A run under a live ticket (e.g. vicara's local CI) passes MAYNAE_SLOT_HELD; the children here must take their own tickets /
// 生きた札の下の走行（vicara の手元 CI など）は MAYNAE_SLOT_HELD を渡す。ここの子は自分の札を取らねばならない
delete process.env.MAYNAE_SLOT_HELD;
const SLOT = join(dirname(fileURLToPath(import.meta.url)), "..", "packages", "slot", "slot.ts");

function home(max: number | null): string {
  const d = mkdtempSync(join(tmpdir(), "slot-test-"));
  mkdirSync(join(d, "slots"));
  if (max !== null) writeFileSync(join(d, "slots.json"), JSON.stringify({ max, min_free_gb: 0 }));
  return d;
}

/** Run one held command: it writes its start and end times (ms) to log, holding the slot for ms / 枠を ms だけ握る命令。始めと終わりの時刻を書く */
function hold(d: string, tag: string, ms: number, weight = 1): Promise<number> {
  const log = join(d, "log");
  const body = `const f=require("fs");f.appendFileSync(${JSON.stringify(log)},"${tag} s "+Date.now()+"\\n");`
    + `setTimeout(()=>{f.appendFileSync(${JSON.stringify(log)},"${tag} e "+Date.now()+"\\n");process.exit(${tag === "x" ? 7 : 0})},${ms})`;
  return new Promise((res) => {
    const p = spawn(process.execPath, [SLOT, "run", "--name", tag, "--weight", String(weight), "--", process.execPath, "-e", body],
      { env: { ...process.env, MAYNAE_SLOT_DIR: join(d, "slots"), MAYNAE_SLOT_POLL_MS: "50" }, stdio: "ignore" });
    p.on("close", (c) => res(c ?? -1));
  });
}

function spans(d: string): Record<string, [number, number]> {
  const o: Record<string, [number, number]> = {};
  for (const l of readFileSync(join(d, "log"), "utf-8").trim().split("\n")) {
    const [t, k, v] = l.split(" ");
    (o[t] ||= [0, 0])[k === "s" ? 0 : 1] = Number(v);
  }
  return o;
}
const overlap = (a: [number, number], b: [number, number]): boolean => a[0] < b[1] && b[0] < a[1];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Wait until the slot folder holds n tickets (not a fixed sleep: under load a node start can take seconds) /
 *  置き場の札が n 枚になるまで待つ（決まった秒にしない: 負荷の下では node の起動に数秒かかる） */
async function tickets_(d: string, n: number): Promise<void> {
  const t0 = Date.now();
  while (readdirSync(join(d, "slots")).filter((f) => f.endsWith(".json")).length < n) {
    if (Date.now() - t0 > 20_000) throw new Error(`札が ${n} 枚にならない`);
    await sleep(20);
  }
}

test("slot: **slots.json が無ければ同時に 1 本**: 2 本目は 1 本目が終わってから始まる", async () => {
  const d = home(null);
  try {
    const a = hold(d, "a", 1500);
    await tickets_(d, 1);
    await Promise.all([a, hold(d, "b", 100)]);
    const s = spans(d);
    assert.equal(overlap(s.a, s.b), false, JSON.stringify(s));
    assert.ok(s.b[0] >= s.a[1], JSON.stringify(s));
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("slot: **max 2 なら 2 本が重なって走り、3 本目は待つ**", async () => {
  const d = home(2);
  try {
    const a = hold(d, "a", 3000);
    await tickets_(d, 1);
    const b = hold(d, "b", 3000);
    await tickets_(d, 2);
    await Promise.all([a, b, hold(d, "c", 100)]);
    const s = spans(d);
    assert.equal(overlap(s.a, s.b), true, JSON.stringify(s));
    assert.ok(s.c[0] >= Math.min(s.a[1], s.b[1]), JSON.stringify(s));
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("slot: **重さを数える**: max 2 で重さ 2 の走行の横では、重さ 1 も待つ", async () => {
  const d = home(2);
  try {
    const a = hold(d, "a", 1500, 2);
    await tickets_(d, 1);
    await Promise.all([a, hold(d, "b", 100, 1)]);
    const s = spans(d);
    assert.equal(overlap(s.a, s.b), false, JSON.stringify(s));
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("slot: **過程の消えた札は数えず片づける**（殺された走行が枠を握り続けない）", async () => {
  const d = home(null);
  try {
    //   A pid far above any real one on this machine / この機械の本物より遥かに大きい pid
    const dead = { pid: 2 ** 30, host: hostname(), name: "dead", weight: 1, made: 1, cwd: "/" };
    writeFileSync(join(d, "slots", "1-dead.json"), JSON.stringify(dead));
    assert.equal(heldBy({ ...dead, file: "" }), false);   // first: a run that waits on it would never end / 先に見る。待つ走行は終わらない
    const t0 = Date.now();
    assert.equal(await hold(d, "a", 50), 0);
    assert.ok(Date.now() - t0 < 5000);
    assert.deepEqual(readdirSync(join(d, "slots")), []);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

//   PID 1 always runs and started long after these tickets say / PID 1 はいつも居て、札の言う時刻よりずっと後に始まっている
const REUSED = { pid: 1, host: hostname(), name: "reused", weight: 1, made: Date.now() - 10 * 365 * 86400_000, cwd: "/" };

test("slot: **札より後に始まった過程は持ち主と数えない**（番号の使い回し。強制終了や再起動で残った札が、枠を握り続けない）", async () => {
  const d = home(null);
  try {
    const f = join(d, "slots", "1-1.json");
    writeFileSync(f, JSON.stringify({ ...REUSED, made: Date.now() }));
    assert.equal(tickets(join(d, "slots")).length, 1, "札より前から居る過程の札は残す");
    writeFileSync(f, JSON.stringify(REUSED));
    assert.deepEqual(tickets(join(d, "slots")), []);
    assert.deepEqual(readdirSync(join(d, "slots")), [], "片づける");
    const t: Ticket = { ...REUSED, file: f };
    assert.equal(heldBy(t, () => null), true, "始まりが読めなければ、持っていると数える");
    assert.equal(heldBy({ ...t, made: Date.now() - 600_000 }, () => 490), true, "2 分までのずれは使い回しと読まない（Linux で時計が進んだ）");
    assert.equal(heldBy({ ...t, made: Date.now() - 600_000 }, () => 470), false);
    const age = ageSec(process.pid);
    assert.ok(age !== null && Math.abs(age - process.uptime()) < 5, `自分の始まりが読める: ${age}`);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("slot: **ps の答えが遅れても、生きた走行の札は消さない**（時刻は ps の前に読む）", () => {
  const real = Date.now;
  const t: Ticket = { ...REUSED, file: "", made: real() - 60_000 };
  try {
    //   The answer (60 s) comes back ten minutes later (a stalled machine, or sleep) / 答え（60 秒）が 10 分遅れて届く（詰まった機械・スリープ）
    assert.equal(heldBy(t, () => { Date.now = () => real() + 600_000; return 60; }), true);
  } finally { Date.now = real; }
});

test("slot: **先祖の札の番号が使い回しなら、自分の札を取る**（枠の外で走らない）", async () => {
  const d = home(null);
  try {
    const held = join(d, "old.json");
    writeFileSync(held, JSON.stringify(REUSED));
    process.env.MAYNAE_SLOT_HELD = held;
    const a = hold(d, "a", 300);
    await Promise.race([tickets_(d, 1), a.then(() => { throw new Error("札を取らずに走った"); })]);
    assert.equal(await a, 0);
  } finally { delete process.env.MAYNAE_SLOT_HELD; rmSync(d, { recursive: true, force: true }); }
});

test("slot: **終わりの rc は命令のもの**、終われば札は残らない", async () => {
  const d = home(null);
  try {
    assert.equal(await hold(d, "x", 30), 7);
    assert.deepEqual(readdirSync(join(d, "slots")), []);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("slot: **入れ子の走行は 2 枚目の札を取らない**（上限 1 で外の札が中を永久に待たせない）", async () => {
  const d = home(null);
  try {
    const log = join(d, "log");
    const env = { ...process.env, MAYNAE_SLOT_DIR: join(d, "slots"), MAYNAE_SLOT_POLL_MS: "50" };
    delete env.MAYNAE_SLOT_HELD;
    const body = `require("fs").writeFileSync(${JSON.stringify(log)},String(require("fs").readdirSync(${JSON.stringify(join(d, "slots"))}).length))`;
    const t0 = Date.now();
    const rc = await new Promise<number>((res) => {
      const p = spawn(process.execPath, [SLOT, "run", "--name", "outer", "--", process.execPath, SLOT, "run", "--name", "inner", "--",
        process.execPath, "-e", body], { env, stdio: "ignore" });
      const kill = setTimeout(() => p.kill("SIGKILL"), 8000);
      p.on("close", (c) => { clearTimeout(kill); res(c ?? -1); });
    });
    assert.equal(rc, 0, `rc=${rc}（8 秒で殺したなら中が待ち続けた）`);
    assert.ok(Date.now() - t0 < 8000);
    assert.equal(readFileSync(log, "utf-8"), "1", "中が走った時の札は外の 1 枚だけ");
    assert.deepEqual(readdirSync(join(d, "slots")), []);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("slot: mayStart: 前が空なら max より重くても走る／前があれば記憶の空きも見る", () => {
  const t = (file: string, weight: number, made: number): Ticket => ({ file, pid: 1, host: "h", name: file, weight, made, cwd: "/" });
  const a = t("a", 1, 1), b = t("b", 3, 2);
  assert.equal(mayStart([b], b, { max: 2, min_free_gb: 0 }, null), true);
  assert.equal(mayStart([a, b], b, { max: 5, min_free_gb: 4 }, 2), false);
  assert.equal(mayStart([a, b], b, { max: 5, min_free_gb: 4 }, 8), true);
  assert.equal(mayStart([a, b], b, { max: 5, min_free_gb: 4 }, null), true);
});

test("slot: limits: 壊れた・小さすぎる slots.json は既定（1 本）に戻る", () => {
  const d = home(null);
  try {
    assert.deepEqual(limits(join(d, "slots")), { max: 1, min_free_gb: 0 });
    writeFileSync(join(d, "slots.json"), "{");
    assert.deepEqual(limits(join(d, "slots")), { max: 1, min_free_gb: 0 });
    writeFileSync(join(d, "slots.json"), JSON.stringify({ max: 0, min_free_gb: -1 }));
    assert.deepEqual(limits(join(d, "slots")), { max: 1, min_free_gb: 0 });
    assert.deepEqual(tickets(join(d, "nothing")), []);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
