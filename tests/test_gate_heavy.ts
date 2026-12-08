// heavy-guard's checks (2026-11-25): no heavy build or test on a nearly full disk, and no second cargo build or test at once.
// The gate's parts are called in this process; two checks start the gate from outside for the stdin / stdout mouth and the decision log row.
// heavy-guard の検査（2026-11-25）: 空きの少ないときの重い build・試験と、cargo の 2 本目を止める。
// 門の部品はこの process の中で呼ぶ。2 件だけ外から起こし、標準入力・標準出力の口と判定の記録の行を見る。
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
const GATE = join(PLUGIN, "hooks", "heavy-guard.mts");

const wk = mkdtempSync(join(tmpdir(), "hg-wk-"));
process.env.CLAUDE_PLUGIN_ROOT = PLUGIN;
process.env.XDG_STATE_HOME = wk;
process.env.MAYNAE_STATE_DIR = join(wk, "state");
process.env.MAYNAE_GUARD_LOG = join(wk, "g.jsonl");
process.env.MAYNAE_GATE_DIR = join(wk, "gate");
process.env.MAYNAE_LANG = "ja";
delete process.env.MAYNAE_HEAVY_MIN_FREE_GB;
const CWD = join(wk, "repo");
mkdirSync(CWD, { recursive: true });
after(() => { rmSync(wk, { recursive: true, force: true }); });

type H = { what: string; cargo: boolean };
const g = await import(pathToFileURL(GATE).href) as {
  heavyIn(cmd: string): H[];
  decide(hs: H[], seen: { free: number | null; running: boolean | null; min: number }): { decision: string; rule: string; unseen: string[] };
  freeGb(folder: string): number | null;
  freeOf(folder: string): number | null;
  minFree(env: Record<string, string | undefined>): number;
  RUNNING_RE: string;
  cargoRunning(re?: string): string | null;
};
const wrong = (cases: [string, string][]) =>
  cases.filter(([c, want]) => g.heavyIn(c).map((h) => h.what).join(",") !== want).map(([c, want]) => `${c} → ${g.heavyIn(c).map((h) => h.what).join(",") || "(なし)"}（期待 ${want || "(なし)"}）`);

test("**heavy-guard: 重い命令を見つける（cargo・node --test・npm・pnpm・yarn・bun・npx tsc・flutter build・xcodebuild・docker build・tamarin-prover・pytest・pip install）**", () => {
  assert.deepEqual(wrong([
    ["cargo test", "cargo test"],
    ["cargo +nightly build --release", "cargo build"],
    ["cargo clippy -- -D warnings", "cargo clippy"],
    ["cargo mutants", "cargo mutants"],
    ["node --test tests/a.ts", "node --test"],
    ["npm ci", "npm ci"],
    ["npm install left-pad", "npm install"],
    ["npm run build", "npm run build"],
    ["npm run test:unit", "npm run test:unit"],
    ["pnpm install", "pnpm install"],
    ["pnpm run build", "pnpm run build"],
    ["yarn", "yarn"],
    ["yarn test", "yarn test"],
    ["bun install", "bun install"],
    ["bun test", "bun test"],
    ["npx tsc --noEmit", "npx tsc"],
    ["flutter build ios", "flutter build"],
    ["xcodebuild -scheme App build", "xcodebuild"],
    ["docker build -t x .", "docker build"],
    ["docker buildx build .", "docker buildx build"],
    ["tamarin-prover --prove x.spthy", "tamarin-prover"],
    ["pytest -q", "pytest"],
    ["python3 -m pytest tests", "python3 -m pytest"],
    ["pip install requests", "pip install"],
    ["python -m pip install -r req.txt", "python -m pip install"],
    ["npm run test-unit", "npm run test-unit"],
    ["cargo --manifest-path x/Cargo.toml test", "cargo test"],
    ["cargo -C sub build", "cargo build"],
    ["cargo nextest run", "cargo nextest"],
  ]), []);
});

test("**heavy-guard: 同じ道具の軽い命令とほかの命令は重いと読まない（cargo fmt・npm view・pip list・git・echo の中の語）**", () => {
  assert.deepEqual(wrong([
    ["cargo fmt", ""],
    ["cargo --version", ""],
    ["npm view react time", ""],
    ["npm run lint", ""],
    ["pnpm list", ""],
    ["yarn why left-pad", ""],
    ["npx prettier .", ""],
    ["flutter doctor", ""],
    ["docker ps", ""],
    ["pip list", ""],
    ["python3 -c 'print(1)'", ""],
    ["node script.mts", ""],
    ["git status", ""],
    ["echo cargo test", ""],
    ["grep -r 'npm install' docs", ""],
    ["cargo build --help", ""],
    ["pytest --version", ""],
    ["node script.mts --test", ""],
    ["git commit -m \"cargo test\"", ""],
  ]), []);
});

test("**heavy-guard: 包む命令（timeout・nice・env・代入・xargs）・つないだ命令・殻の -c・eval・ループと if の中・コマンド置換・find -exec の後ろも読む**", () => {
  assert.deepEqual(wrong([
    ["timeout 600 cargo test", "cargo test"],
    ["nice -n 10 cargo build", "cargo build"],
    ["RUST_LOG=debug cargo test", "cargo test"],
    ["env -u FOO npm test", "npm test"],
    ["cd sub && cargo test 2>&1 | tail -5", "cargo test"],
    ["git pull; npm ci", "npm ci"],
    ["bash -c 'cargo test'", "cargo test"],
    ["eval 'npm install'", "npm install"],
    ["cargo test > /tmp/out.txt", "cargo test"],
    ["for c in a b; do cargo test -p $c; done", "cargo test"],
    ["if ! cargo test; then echo x; fi", "cargo test"],
    ["[ -d x ] && { cargo build; }", "cargo build"],
    ["echo $(cargo test)", "cargo test"],
    ["echo `npm ci`", "npm ci"],
    ["xargs -n1 cargo test", "cargo test"],
    ["find . -execdir cargo test \;", "cargo test"],
  ]), []);
});

test("**heavy-guard: 判定。空きが下限より少なければ止める（low_disk）、cargo が走っていれば次の cargo を止める（cargo_running）。見えなかったことでは止めず note**", () => {
  const cargo: H[] = [{ what: "cargo test", cargo: true }];
  const npm: H[] = [{ what: "npm ci", cargo: false }];
  const got = (hs: H[], free: number | null, running: boolean | null, min = 10) => { const r = g.decide(hs, { free, running, min }); return `${r.decision}/${r.rule}${r.unseen.length ? ":" + r.unseen.join("+") : ""}`; };
  assert.deepEqual([
    got([], 1, true),
    got(npm, 9.9, false),
    got(npm, 10, false),
    got(npm, 50, true),
    got(cargo, 50, true),
    got(cargo, 50, false),
    got(cargo, 5, false),
    got(cargo, 50, null),
    got(npm, null, false),
    got(npm, 1, false, 0),
    got(npm, null, false, 0),
  ], [
    "skip/not_heavy",
    "deny/low_disk",
    "pass/heavy_ok",
    "pass/heavy_ok",
    "deny/cargo_running",
    "pass/heavy_ok",
    "deny/low_disk",
    "note/unseen:pgrep",
    "note/unseen:free_space",
    "pass/heavy_ok",
    "pass/heavy_ok",
  ]);
});

test("**heavy-guard: 下限は MAYNAE_HEAVY_MIN_FREE_GB（既定 10・0 で見ない・読めない値は既定）。空きは作業中の folder のディスクで量り、無い folder は在る親で量る**", () => {
  assert.deepEqual([g.minFree({}), g.minFree({ MAYNAE_HEAVY_MIN_FREE_GB: "0" }), g.minFree({ MAYNAE_HEAVY_MIN_FREE_GB: "25" }), g.minFree({ MAYNAE_HEAVY_MIN_FREE_GB: "x" }), g.minFree({ MAYNAE_HEAVY_MIN_FREE_GB: "-3" })], [10, 0, 25, 10, 10]);
  const a = g.freeOf(CWD), b = g.freeOf(join(CWD, "no", "such"));
  assert.ok(typeof a === "number" && a > 0 && typeof b === "number" && Math.abs(a - b) < 1 && (g.freeGb(CWD) ?? 1e9) <= a + 0.01, JSON.stringify([a, b, g.freeGb(CWD)]));
});

test("**heavy-guard: 走っている cargo を探す形は、cargo の build・試験の命令行に当たり、cargo fmt や名前の一部には当たらない**", () => {
  const re = new RegExp(g.RUNNING_RE, "u");
  const want: [string, boolean][] = [
    ["cargo test --workspace", true], ["/opt/x/.cargo/bin/cargo build", true], ["cargo +nightly test", true],
    ["cargo fmt", false], ["cargo-watch test", false], ["mycargo test", false],
  ];
  assert.deepEqual(want.filter(([s, w]) => re.test(s) !== w).map(([s]) => s), []);
});

const rows = (): Record<string, unknown>[] => existsSync(process.env.MAYNAE_GUARD_LOG as string)
  ? readFileSync(process.env.MAYNAE_GUARD_LOG as string, "utf-8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>) : [];
const start = (cmd: string, env: Record<string, string>) => spawnSync(process.execPath, [GATE], {
  input: JSON.stringify({ hook_event_name: "PreToolUse", session_id: "T-hg", cwd: CWD, tool_name: "Bash", tool_input: { command: cmd }, transcript_path: "/dev/null" }),
  encoding: "utf-8", env: { ...process.env, ...env },
});

test("**heavy-guard: 門を外から起こすと、空きが下限より少ないとき止めた理由の文を返し、判定の記録に low_disk と空きの GB を書く**", () => {
  const r = start("npm ci", { MAYNAE_HEAVY_MIN_FREE_GB: "1000000" });
  const out = JSON.parse(r.stdout || "{}") as { hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string } };
  const row = rows().find((x) => x.hook === "heavy-guard" && x.rule === "low_disk");
  assert.ok(out.hookSpecificOutput?.permissionDecision === "deny" && (out.hookSpecificOutput.permissionDecisionReason ?? "").includes("ディスクの空き")
    && row?.decision === "deny" && typeof row?.free_gb === "number", JSON.stringify({ out, rows: rows(), err: r.stderr.slice(-300) }));
});

test("**heavy-guard: 空きが足りれば通し（何も出さない）、判定の記録に heavy_ok。重くない命令は skip**", () => {
  const before = rows().length;
  const r1 = start("npm ci", { MAYNAE_HEAVY_MIN_FREE_GB: "0" });
  const r2 = start("git status", {});
  const add = rows().slice(before).filter((x) => x.hook === "heavy-guard").map((x) => `${x.decision}/${x.rule}`);
  assert.ok(r1.stdout.trim() === "" && r2.stdout.trim() === "" && add.join(",") === "pass/heavy_ok,skip/not_heavy", JSON.stringify({ add, o1: r1.stdout, o2: r2.stdout, e: r1.stderr.slice(-300) }));
});

//   A fake running cargo: a sleep whose command line reads "cargo test" (bash's exec -a) / 偽の走っている cargo: 命令行が「cargo test」と読める sleep（bash の exec -a）
const fakeCargo = () => spawn("bash", ["-c", 'exec -a "cargo test --hg-fake" sleep 30'], { stdio: "ignore" });
const waitFor = (f: () => boolean) => { for (let i = 0; i < 50 && !f(); i++) spawnSync("sleep", ["0.1"]); };

test("**heavy-guard: cargo が走っていれば pgrep で見つけてその命令行を返し、門を外から起こすと次の cargo を止めて判定の記録に cargo_running と走っているものを書く。1 つの命令で裏に回した cargo 2 本も止める**", () => {
  const p = fakeCargo();
  try {
    waitFor(() => (g.cargoRunning() ?? "").includes("hg-fake"));
    const seen = g.cargoRunning() ?? "";
    const r = start("cargo build", { MAYNAE_HEAVY_MIN_FREE_GB: "0" });
    const out = JSON.parse(r.stdout || "{}") as { hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string } };
    const row = rows().reverse().find((x) => x.hook === "heavy-guard" && x.rule === "cargo_running");
    assert.ok(seen.includes("cargo test") && out.hookSpecificOutput?.permissionDecision === "deny"
      && (out.hookSpecificOutput.permissionDecisionReason ?? "").includes("hg-fake") && String(row?.running ?? "").includes("hg-fake"),
      JSON.stringify({ seen, out, row, err: r.stderr.slice(-300) }));
  } finally { p.kill("SIGKILL"); }
  const r2 = start("cargo test -p a & cargo test -p b; wait", { MAYNAE_HEAVY_MIN_FREE_GB: "0" });
  assert.ok((JSON.parse(r2.stdout || "{}") as { hookSpecificOutput?: { permissionDecision?: string } }).hookSpecificOutput?.permissionDecision === "deny", r2.stdout + r2.stderr.slice(-300));
});

test("**heavy-guard: pgrep が失敗して終わったとき（形が読めない・0 と 1 以外）は、走っていないと読まず null（見えなかった）を返す**", () => {
  assert.equal(g.cargoRunning("("), null);
  assert.equal(g.cargoRunning("^no-such-process-hg-[0-9]{40}$"), "");
});

test("**heavy-guard: pgrep が無くて cargo が走っているか見えないときは、止めずに通し、判定の記録に note と見えなかったもの（pgrep）を書く**", () => {
  //   PATH holds only node's dir, so spawnSync("pgrep") fails / PATH を node の dir だけにすると pgrep を起こせない
  const r = start("cargo build", { MAYNAE_HEAVY_MIN_FREE_GB: "0", PATH: dirname(process.execPath) });
  const row = rows().reverse().find((x) => x.hook === "heavy-guard" && x.rule === "unseen");
  assert.ok(r.stdout.trim() === "" && row?.decision === "note" && JSON.stringify(row?.unseen) === JSON.stringify(["pgrep"]), JSON.stringify({ out: r.stdout, row, err: r.stderr.slice(-300) }));
});
