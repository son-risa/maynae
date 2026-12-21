// The decision log's deny rows carry what was stopped, masked (2026-12-20: 227 denies a day could not be sorted into false alarms or not).
// For Bash only the command's shape is kept, never an argument's value (owner's decision, 2026-12-20).
// Secret-looking values in this file are put together from pieces, so the file itself holds none.
// 判定の記録の deny の行に、止めた中身を伏せて載せる（2026-12-20: 1 日 227 件の deny を誤検知かどうかに分けられなかった）。
// Bash は命令の形だけを残し、引数の値は残さない（オーナーの決め、2026-12-20）。
// 秘密らしい値は、この file に字のまま書かず断片から組み立てる。
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

for (const k of Object.keys(process.env)) if (/^(MAYNAE_|CLAUDE_)/.test(k) || k === "NODE_TEST_CONTEXT") delete process.env[k];
const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
type Row = Record<string, unknown>;
type Check = (t: string) => boolean;
const lib = await import(pathToFileURL(join(PLUGIN, "hooks", "lib", "gate.mts")).href) as {
  recorder: (hook: string, decisions: readonly string[], rules: readonly string[]) => (d: Row, decision: string, rule: string, extra?: Row) => void;
  runOn: (hook: string, main: (d: Row) => void | Promise<void>, d: Row) => Promise<void>;
  useState: (s: unknown) => unknown;
  useOutput: (f: (v: unknown) => void) => (v: unknown) => void;
  scrub: (s: string, isSecret: Check) => string | null;
  useSecretCheck: (f: Check | null) => void;
  SHAPE_WORDS: ReadonlySet<string>;
  loadSecretCheck: () => Promise<Check | null>;
  HIDDEN: string;
  INPUT_CHARS: number;
};

/** Run a gate that records `decision` on payload `d` and return the rows written / `decision` を書く門を `d` で走らせ、書いた行を返す */
async function rows(d: Row, decision = "deny"): Promise<Row[]> {
  const got: Row[] = [];
  const mem = { log: (r: Row) => { got.push(r); } };
  const old = lib.useState(mem);
  const oldOut = lib.useOutput(() => {});
  try {
    const rec = lib.recorder("t-gate", ["deny", "pass"], ["r"]);
    await lib.runOn("t-gate", (p) => rec(p, decision, "r"), d);
  } finally { lib.useState(old); lib.useOutput(oldOut); }
  return got;
}
const bash = (command: string): Row => ({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } });
const one = async (d: Row): Promise<Row> => {
  const [r] = await rows(d);
  assert.ok(r, "行がある");
  return r;
};

test("deny の行に input が入る（Bash は命令の形）", async () => {
  const r = await one(bash("git push origin main"));
  assert.equal(r.decision, "deny");
  assert.equal(r.input, "git push");
});

test("pass の行には input を入れない", async () => {
  const [r] = await rows(bash("git push origin main"), "pass");
  assert.equal(r.decision, "pass");
  assert.equal("input" in r, false);
});

test("Bash 以外は道具の名と file の道だけで、書く中身は載せない", async () => {
  const w = await one({ tool_name: "Write", tool_input: { file_path: "/tmp/a.txt", content: "【却下】" } });
  assert.equal(w.input, "Write /tmp/a.txt");
  const e = await one({ tool_name: "Edit", tool_input: { file_path: "/tmp/b.txt", old_string: "x", new_string: "【却下】" } });
  assert.equal(e.input, "Edit /tmp/b.txt");
  assert.ok(!JSON.stringify([w, e]).includes("却下"));
  const g = await one({ tool_name: "Grep", tool_input: { pattern: "needle", path: "/tmp/c" } });
  assert.equal(g.input, "Grep /tmp/c");
  const f = await one({ tool_name: "WebFetch", tool_input: { url: "https://example.com/" } });
  assert.equal(f.input, "WebFetch");
});

test("道具の無いイベントの deny には input を載せない", async () => {
  const [r] = await rows({ hook_event_name: "Stop" });
  assert.equal("input" in r, false);
});

test("鍵の値らしい物があれば input は丸ごと伏せる", async () => {
  const key = ["gh", "p_"].join("") + "A1b2C3d4E5f6G7h8I9j0";
  const r = await one({ tool_name: "Read", tool_input: { file_path: `/tmp/${key}.txt` } });
  assert.equal(r.input, lib.HIDDEN);
  assert.ok(!JSON.stringify(r).includes(key));
  const b = await one(bash(`curl -H "x: ${key}" https://example.com`));
  assert.equal(b.input, "curl");
});

test("秘密の file の名の語は伏せ、ほかの語は残す", async () => {
  const name = "." + ["e", "nv"].join("");
  const w = await one({ tool_name: "Write", tool_input: { file_path: "/tmp/x/" + name, content: "a" } });
  assert.equal(w.input, `Write ${lib.HIDDEN}`);
  const g = await one({ tool_name: "Grep", tool_input: { path: "/tmp/my " + name } });
  assert.equal(g.input, `Grep /tmp/my ${lib.HIDDEN}`);
  const b = await one(bash(`cat ${name} | wc -l`));
  assert.equal(b.input, "cat | wc");
});

test("家の道は ~ になる（macOS と Linux）", async () => {
  const mac = "/" + ["Us", "ers"].join("") + "/someone/projects/x";
  const linux = "/" + ["ho", "me"].join("") + "/someone/y";
  assert.equal((await one({ tool_name: "Read", tool_input: { file_path: mac } })).input, "Read ~/projects/x");
  assert.equal((await one({ tool_name: "Grep", tool_input: { path: linux } })).input, "Grep ~/y");
  //   The home folder is put after scrub: a secret file's name under it stays hidden / 家の道は scrub の後。その下の秘密の file の名は伏せたまま
  const env = "." + ["e", "nv"].join("");
  assert.equal((await one({ tool_name: "Read", tool_input: { file_path: `${linux} ${env}` } })).input, `Read ~/y ${lib.HIDDEN}`);
  //   root's home on Linux and macOS, but not a folder that only ends in root / root の家（Linux と macOS）。名の終わりが root なだけの folder は残す
  assert.equal((await one({ tool_name: "Read", tool_input: { file_path: "/root/a.ts" } })).input, "Read ~/a.ts");
  assert.equal((await one({ tool_name: "Read", tool_input: { file_path: "/var/root/a.ts" } })).input, "Read ~/a.ts");
  assert.equal((await one({ tool_name: "Read", tool_input: { file_path: "/srv/root/a.ts" } })).input, "Read /srv/root/a.ts");
  //   The own home as written, even with a space in the name / 自分の家は字のまま。名に空白があっても
  const own = homedir();
  assert.equal((await one({ tool_name: "Read", tool_input: { file_path: own + "/a.ts" } })).input, "Read ~/a.ts");
  //   Only up to a "/": the own name with more letters is another user's home, and a root folder under a home is not root's home /
  //   / までだけ。自分の名に字が続けば別の人の家。家の下の root という folder は root の家ではない
  assert.equal((await one({ tool_name: "Read", tool_input: { file_path: own + "ki/a.ts" } })).input, own.startsWith("/" + ["Us", "ers"].join("") + "/") || own.startsWith("/" + ["ho", "me"].join("") + "/") ? "Read ~/a.ts" : `Read ${own}ki/a.ts`);
  assert.equal((await one({ tool_name: "Read", tool_input: { file_path: linux + "/root/a.ts" } })).input, "Read ~/y/root/a.ts");
  assert.equal((await one({ tool_name: "Read", tool_input: { file_path: "/private/var/root/a.ts" } })).input, "Read ~/a.ts");
  //   Bash keeps no path at all / Bash は道そのものを残さない
  assert.equal((await one(bash(`ls ${mac} ${linux}`))).input, "ls");
});

test(`input は ${lib.INPUT_CHARS} 字で切り、鍵の値を途中で切った欠片を残さない`, async () => {
  const r = await one({ tool_name: "Grep", tool_input: { path: "a ".repeat(400) } });
  assert.ok(Array.from(r.input as string).length <= lib.INPUT_CHARS, String((r.input as string).length));
  assert.ok((r.input as string).endsWith("…"));
  //   A key straddling the cut ("Grep " is 5 characters, so the key starts at 491): the cut falls back to the word's start /
  //   切れ目をまたぐ鍵（「Grep 」が 5 字なので鍵は 491 字目から）: 語の頭まで戻して切るので、欠片も書かない
  const key = ["gh", "p_"].join("") + "K".repeat(30);
  const pad = "b".repeat(lib.INPUT_CHARS - 15);
  const s = await one({ tool_name: "Grep", tool_input: { path: `${pad} ${key} tail` } });
  assert.ok(!(s.input as string).includes(key.slice(0, 6)), s.input as string);
  assert.ok(Array.from(s.input as string).length <= lib.INPUT_CHARS);
});

test("scrub は compact-note と同じ振る舞い（伏せた語と null）", () => {
  const no = () => false;
  assert.equal(lib.scrub("plain words", no), "plain words");
  assert.equal(lib.scrub("a b", (t) => t === "b"), `a ${lib.HIDDEN}`);
  assert.equal(lib.scrub(["sk", "-"].join("") + "x".repeat(20), no), null);
  //   The home folder stays: compact-note's notes are as before / 家の道は変えない（compact-note の便は前と同じ）
  const home = "/" + ["Us", "ers"].join("") + "/someone/p";
  assert.equal(lib.scrub(home, no), home);
});

test("Bash は段ごとの名・最初のサブコマンド・印だけを残す", async () => {
  const cases: [string, string][] = [
    ["git push origin main", "git push"],
    ["git -C /tmp/r status", "git ?"],
    ["npm run build && node dist/x.js --flag v", "npm run && node"],
    ["/opt/tool/bin/rg needle src | head -n 5 > /tmp/out.txt", "rg | head >"],
    ["python3 -c 'print(1)'", "python3 -c"],
    ["cat <<'EOF' > /tmp/f\nhello there\nEOF\nwc -l /tmp/f", "cat << > ; wc"],
    ["FOO=bar BAZ=qux make all; echo done", "make ; echo"],
    ["grep x <<< \"some words\"", "grep <<<"],
    ["(cd /tmp && ls)", "cd && ls"],
    ["frobnicate --all", "?"],
  ];
  for (const [cmd, want] of cases) assert.equal((await one(bash(cmd))).input, want, cmd);
  assert.equal((await one(bash("echo 'open"))).input, lib.HIDDEN, "読めない命令");
  const long = await one(bash(Array.from({ length: 200 }, (_, i) => `true${i}`).join(" | ")));
  assert.ok(Array.from(long.input as string).length <= lib.INPUT_CHARS);
  assert.ok((long.input as string).endsWith("…"));
  for (const w of (long.input as string).split(" ")) assert.ok(lib.SHAPE_WORDS.has(w), w);
});

test("断片から組み立てた秘密の値は、Bash の input に出ない", async () => {
  const jwt = ["ey", "J"].join("") + "hbGciOiJIUzI1NiJ9" + "." + ["ey", "J"].join("") + "zdWIiOiIxIn0" + "." + "c2lnbmF0dXJlMTIz";
  const pass = "Zq9" + "Wv8Xu7Yt6";
  const aws = ["AWS_SECRET", "_ACCESS_KEY"].join("") + "=" + pass;
  const google = ["AI", "za"].join("") + "SyA1b2C3d4E5f6G7h8I9j0kLmNoPq";
  const key = ["gh", "p_"].join("") + "A1b2C3d4E5f6G7h8I9j0";
  //   Lower-case-only values: they look like names and subcommands, so only the closed vocabulary keeps them out /
  //   小文字だけの値: 名やサブコマンドに似るので、閉じた語彙でしか外せない
  const low = ["hunter", "pass", "word"].join("");
  const low2 = ["quiet", "river", "stone"].join("");
  const cmds = [
    `/tmp/${key} run`,
    `curl -H "Authorization: Bearer ${jwt}" https://example.com/api`,
    `git clone https://someone:${pass}@example.com/r.git`,
    `${aws} git status`,
    `mysql -u root --password ${pass} -p${pass} db`,
    `curl "https://example.com/v1?key=${google}"`,
    `python3 -c "import os; k='${pass}'"`,
    `cat <<EOF | sh\nexport T=${pass}\nEOF`,
    `echo ${low}`,
    `${low} ${low2}`,
    `git ${low}`,
    `cat <<\\EOF\n${low2} ${low}\nEOF\necho done`,
    `cat <<'END-OF-${low}'\n${low2}\nEND-OF-${low}`,
    `curl \\\n  -u ${low}:${low2} \\\n  https://example.com`,
    `mysql -p${low} -e "select 1"`,
  ];
  for (const cmd of cmds) {
    const r = await one(bash(cmd));
    const row = JSON.stringify(r);
    for (const v of [jwt, pass, google, key, "someone", low, low2]) assert.ok(!row.includes(v), `${cmd} → ${String(r.input)}`);
    //   Every word is a listed name, "?" or a mark / 出る語は全部、一覧の名か「?」か印
    for (const w of (r.input as string).split(" ")) assert.ok(lib.SHAPE_WORDS.has(w), `${cmd} → ${w}`);
  }
  assert.equal((await one(bash(cmds[0]))).input, "?");
  assert.equal((await one(bash(cmds[3]))).input, "git status");
  assert.equal((await one(bash(cmds[9]))).input, "?");
  assert.equal((await one(bash(cmds[10]))).input, "git ?");
  assert.equal((await one(bash(cmds[11]))).input, "cat << ; echo");
});

test("secret-guard が入口でも門は終わり、deny の行に伏せた input が載る", () => {
  //   From outside, as Claude Code starts a gate: runOn() must not import the secret-guard still being evaluated (2026-12-20: the
  //   top-level await never settled, rc 13) / 外から、Claude Code と同じく門を起こす。runOn() が評価中の secret-guard を import しない
  //   （2026-12-20: トップレベルの await が終わらず rc 13）
  const dir = mkdtempSync(join(tmpdir(), "gate-log-"));
  try {
    const key = "/var/x/." + ["ss", "h"].join("") + "/id_ed25519";
    const r = spawnSync("node", [join(PLUGIN, "hooks", "secret-guard.mts")], {
      input: JSON.stringify({ hook_event_name: "PreToolUse", session_id: "s", tool_name: "Read", tool_input: { file_path: key } }),
      encoding: "utf-8", timeout: 20000, env: { ...process.env, MAYNAE_STATE_DIR: dir } });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(JSON.parse(r.stdout || "{}").hookSpecificOutput?.permissionDecision, "deny", r.stdout.slice(0, 160));
    const rows = readFileSync(join(dir, "guard.jsonl"), "utf-8").trim().split("\n").map((l) => JSON.parse(l) as Row);
    const deny = rows.filter((x) => x.hook === "secret-guard" && x.decision === "deny");
    assert.equal(deny.length, 1, JSON.stringify(rows).slice(0, 300));
    assert.equal(deny[0].input, `Read ${lib.HIDDEN}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("伏せる器が読めないとき、Bash は命令の形、ほかの道具は〔伏せた〕だけ", async () => {
  const prev = await lib.loadSecretCheck();
  lib.useSecretCheck(null);
  try {
    assert.equal((await one({ tool_name: "Read", tool_input: { file_path: "/tmp/a.txt" } })).input, lib.HIDDEN);
    assert.equal((await one(bash("git status"))).input, "git status");
  } finally { lib.useSecretCheck(prev); }
});
