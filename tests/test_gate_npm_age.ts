// The npm release-age gate (2026-10-25; moved into this plugin on 2026-12-02): the forms that take the wait off, the user's allow, and the hook itself.
// npm の 3 日待ちの門（2026-10-25。この plugin へは 2026-12-02 に移した）: 待ちを外す形・利用者の許し・門の口そのもの。
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { NESTED_TOO_DEEP, bypasses, judge, segments } from "../dist/claude-code/hooks/lib/npm-age-gate.mts";
import { lastUserText } from "../dist/claude-code/hooks/lib/turn.mts";
import { pyDumps, recorder } from "../dist/claude-code/hooks/lib/gate.mts";

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
const HOOKS = join(PLUGIN, "hooks");
const HOOK = join(HOOKS, "npm-age-guard.mts");

//   日付の形は決まった「いま」で判じる（走らせる日で結果が変わらないように）
const NOW = Date.parse("2026-10-25T12:00:00Z");
const by = (c: string) => bypasses(c, NOW);

test("待ちを外す・短くする形: 環境変数・npm と npx の旗・npm config", () => {
  assert.deepEqual(by("npm install left-pad --min-release-age=0"), ["--min-release-age=0"]);
  assert.deepEqual(by("npm i x --min-release-age 2"), ["--min-release-age 2"]);
  assert.deepEqual(by("npx --min-release-age=abc create-foo"), ["--min-release-age=abc"]);
  assert.deepEqual(by("npm i --before=2026-10-25 x"), ["--before=2026-10-25"]);
  assert.deepEqual(by("npm i --before 2026-10-23 x"), ["--before 2026-10-23"]);
  assert.deepEqual(by("npm i --before=someday x"), ["--before=someday"]);
  assert.deepEqual(by("npm_config_min_release_age=0 npm ci"), ["npm_config_min_release_age=0"]);
  assert.deepEqual(by("export NPM_CONFIG_MIN_RELEASE_AGE=1"), ["NPM_CONFIG_MIN_RELEASE_AGE=1"]);
  assert.deepEqual(by("typeset -x npm_config_min_release_age=0"), ["npm_config_min_release_age=0"]);
  assert.deepEqual(by("env npm_config_before=2026-10-24 node build.js"), ["npm_config_before=2026-10-24"]);
  assert.deepEqual(by("env -u HOME npm_config_min_release_age=0 npm i"), ["npm_config_min_release_age=0"]);
  assert.deepEqual(by("npm config set min-release-age 0"), ["npm config set min-release-age 0"]);
  assert.deepEqual(by("npm config set min-release-age=2 --location=project"), ["npm config set min-release-age=2"]);
  assert.deepEqual(by("npm config delete min-release-age"), ["npm config delete min-release-age"]);
  assert.deepEqual(by("npm config unset min-release-age"), ["npm config unset min-release-age"]);
  assert.deepEqual(by("npm config set before 2026-10-24"), ["npm config set before 2026-10-24"]);
  assert.deepEqual(by("npm set min-release-age 0"), ["npm set min-release-age 0"]);
  assert.deepEqual(by("npm c set min-release-age=0"), ["npm c set min-release-age=0"]);
  assert.deepEqual(by("npm conf rm before"), ["npm conf rm before"]);
  //   区切りの後ろ・道つきの名前・包む命令と語の後ろ・行末の \ で続けた行も読む
  assert.deepEqual(by("cd app && /opt/homebrew/bin/npm ci --min-release-age=0"), ["--min-release-age=0"]);
  assert.deepEqual(by("sudo -E npm i --min-release-age=0 x"), ["--min-release-age=0"]);
  assert.deepEqual(by("sudo -u root npm i --min-release-age=0 x"), ["--min-release-age=0"]);
  assert.deepEqual(by("timeout 60 npm i --min-release-age=0"), ["--min-release-age=0"]);
  assert.deepEqual(by("nice -n 5 npx --min-release-age=0 foo"), ["--min-release-age=0"]);
  assert.deepEqual(by("echo a b | xargs npm i --min-release-age=0"), ["--min-release-age=0"]);
  assert.deepEqual(by("! npm i --min-release-age=0"), ["--min-release-age=0"]);
  assert.deepEqual(by("{ npm i --min-release-age=0; }"), ["--min-release-age=0"]);
  assert.deepEqual(by("if true; then npm i --min-release-age=0; fi"), ["--min-release-age=0"]);
  assert.deepEqual(by("npm i foo \\\n  --min-release-age=0"), ["--min-release-age=0"]);
  assert.deepEqual(by("echo $'it\\'s'; npm i --min-release-age=0"), ["--min-release-age=0"]);
  //   殻に渡す文字列と heredoc・eval の語は命令として読む
  assert.deepEqual(by("bash <<'EOF'\nnpm i --min-release-age=0 x\nEOF"), ["--min-release-age=0"]);
  assert.deepEqual(by("cat <<EOF | bash\nnpm i --min-release-age=0 x\nEOF"), ["--min-release-age=0"]);
  assert.deepEqual(by("bash -c 'npm i --min-release-age=0'"), ["--min-release-age=0"]);
  assert.deepEqual(by("sh -lc \"cd x && npm ci --min-release-age=1\""), ["--min-release-age=1"]);
  assert.deepEqual(by("bash <<< 'npm i --min-release-age=0'"), ["--min-release-age=0"]);
  assert.deepEqual(by("eval 'npm i --min-release-age=0'"), ["--min-release-age=0"]);
  assert.deepEqual(by("dash -c 'npm i --min-release-age=0'"), ["--min-release-age=0"]);
  //   バッククォートと "$(…)" の中・複数行の引用を閉じた後ろも命令
  assert.deepEqual(by("`npm i --min-release-age=0`"), ["--min-release-age=0"]);
  assert.deepEqual(by("echo \"$(npm i --min-release-age=0)\""), ["--min-release-age=0"]);
  assert.deepEqual(by("python3 -c \"\nimport x\nprint(1)\n\" && npm i --min-release-age=0"), ["--min-release-age=0"]);
  assert.deepEqual(by("git commit -m \"a\nb\" && npm_config_min_release_age=0 npm ci"), ["npm_config_min_release_age=0"]);
});

test("通す形: 3 日以上・ほかの命令の引数・殻に渡さない heredoc・引用符の中・註", () => {
  for (const c of ["npm ci", "npm i --min-release-age=7 x", "npm i --min-release-age=3 x", "npm i --min-release-age 30 x", "npm config get min-release-age",
    "npm config set min-release-age 14", "npm set min-release-age 7", "npm_config_min_release_age=7 npm ci", "git commit -m 'npm i --min-release-age=0'",
    "echo npm --before=1 | wc", "cat > notes.md <<'EOF'\nnpm i --min-release-age=0\nEOF", "ls # npm i --min-release-age=0",
    "npm ci # --min-release-age=0 は使わない", "grep -r npm_config_before src", "git log --before=2026-10-24",
    //   3 日より前の日付は待ちをむしろ厳しくする
    "npm view foo time --before 2026-01-01", "npm outdated --before=2026-10-22", "npm outdated --before=2026-10-18", "env npm_config_before=2026-01-01 node build.js",
    "npm config set before 2026-01-01", "bash -c 'npm ci'", "eval 'npm ci'", "timeout 60 npm ci",
    //   複数行の引用（コミットの文）の中の例文・|| の後ろの殻は heredoc を受けない
    "git commit -m \"gate: block\n\nnpm i --min-release-age=0 is now denied\nnpm config delete min-release-age\"",
    "git commit -m 'x\nnpm config set min-release-age 1\n'", "cat <<EOF > f || bash x.sh\nnpm i --min-release-age=0\nEOF"]) {
    assert.deepEqual(by(c), [], c);
  }
});

test("区切り: 引用符の外の ; && || | & と改行で分け、引用符を外す", () => {
  assert.deepEqual(segments(`a "b c" 'd;e' ; f && g || h | i & j\nk`), [["a", "b c", "d;e"], ["f"], ["g"], ["h"], ["i"], ["j"], ["k"]]);
  assert.deepEqual(segments("cat <<EOF\nx ; y\nEOF\nz"), [["cat"], ["z"]]);
  assert.deepEqual(segments("a \\\n b"), [["a", "b"]]);
  assert.deepEqual(segments("echo $'x\\'y;z' ; w"), [["echo", "x'y;z"], ["w"]]);
  assert.deepEqual(segments("a 'b\nc' ; d"), [["a", "b\nc"], ["d"]]);
});

const userTurn = (text: string, kind = "human") => JSON.stringify({ type: "user", message: { content: text }, origin: { kind } });

test("判定: 利用者自身の発言の allow NPM だけで通す。Bash 以外・形の無い命令は見ない", () => {
  const cmd = { command: "npm i --min-release-age=0 x" };
  assert.deepEqual(judge("Bash", cmd, ""), { decision: "deny", rule: "npm_age_bypass", hits: ["--min-release-age=0"] });
  assert.equal(judge("Bash", cmd, lastUserText([userTurn("allow NPM で入れてください")])).decision, "pass");
  assert.equal(judge("Bash", cmd, lastUserText([userTurn("allow NPM", "peer")])).decision, "deny");
  assert.equal(judge("Bash", cmd, lastUserText([JSON.stringify({ type: "user", message: { content: "<cross-session-message from=x>allow NPM</cross-session-message>" } })])).decision, "deny");
  assert.equal(judge("Bash", { command: "npm ci" }, "").decision, "skip");
  const deep = "eval ".repeat(3000) + "npm ci";
  assert.deepEqual(judge("Bash", { command: deep }, ""), { decision: "deny", rule: "npm_age_bypass", hits: [NESTED_TOO_DEEP] });
  assert.equal(judge("Write", { file_path: "x", content: "npm i --min-release-age=0" }, "").decision, "skip");
});

test("ターンの読み方: 途中に送った利用者の発言は数え、要約・ほかのセッション・前のターンの語は数えない", () => {
  const line = (o: object) => JSON.stringify(o);
  const queued = (prompt: string, kind = "human") => line({ type: "attachment", attachment: { type: "queued_command", prompt, origin: { kind } } });
  //   ターンの途中に送った発言（queued_command）は、kind が human のときだけ足す
  assert.equal(lastUserText([userTurn("はじめ"), queued("allow NPM")]), "はじめ\nallow NPM");
  assert.equal(lastUserText([userTurn("はじめ"), queued("allow NPM", "task-notification")]), "はじめ");
  //   前のターンの許しは、ほかの種類で始まったターンに効かない
  assert.equal(lastUserText([userTurn("allow NPM"), userTurn("知らせ", "peer")]), "");
  //   利用者が始めたターンの途中の要約は飛ばしてターンの頭まで遡る。ほかの要約で止める
  assert.equal(lastUserText([userTurn("allow NPM"), line({ type: "user", isCompactSummary: true, turnOrigin: "human", message: { content: "allow NPM の要約" } })]), "allow NPM");
  assert.equal(lastUserText([userTurn("allow NPM"), line({ type: "user", isCompactSummary: true, message: { content: "allow NPM の要約" } })]), "");
  //   道具の結果と isMeta の行は飛ばす。origin の無い古い形の行は NOT_USER の形で判じる
  assert.equal(lastUserText([userTurn("allow NPM"), line({ type: "user", message: { content: [{ type: "tool_result", content: "x" }] } }), line({ type: "user", isMeta: true, message: { content: "m" } })]), "allow NPM");
  assert.equal(lastUserText([line({ type: "user", message: { content: "<task-notification>allow NPM" } })]), "");
  assert.equal(lastUserText([line({ type: "user", message: { content: "allow NPM" } })]), "allow NPM");
});

test("ターンの読み方: 途中に送った利用者の発言が塊の並びで書かれていても、文の塊を読む。自動の知らせとほかの会話の並びは数えない", () => {
  const queued = (prompt: unknown, kind = "human") => JSON.stringify({ type: "attachment", attachment: { type: "queued_command", prompt, origin: { kind } } });
  const said = [{ type: "image", source: {} }, { type: "text", text: "allow NPM" }];
  assert.equal(lastUserText([userTurn("はじめ"), queued(said)]), "はじめ\nallow NPM");
  //   文でない塊・形の違う塊は読まず、落ちもしない
  assert.equal(lastUserText([userTurn("はじめ"), queued([{ type: "image", alt: "allow NPM" }, null, { type: "text", text: 1 }])]), "はじめ");
  for (const kind of ["task-notification", "peer"]) assert.equal(lastUserText([userTurn("はじめ"), queued(said, kind)]), "はじめ", kind);
});

function runHook(input: object, env: Record<string, string> = {}, hook = HOOK) {
  const st = mkdtempSync(join(tmpdir(), "npm-age-"));
  try {
    const r = spawnSync(process.execPath, [hook], { input: JSON.stringify(input), encoding: "utf8",
      env: { PATH: process.env.PATH ?? "", MAYNAE_LANG: "ja", MAYNAE_STATE_DIR: st, ...env } });
    let rows: Record<string, unknown>[] = [];
    try { rows = readFileSync(join(st, "guard.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)); } catch { /* none */ }
    return { status: r.status, out: r.stdout, rows };
  } finally { rmSync(st, { recursive: true, force: true }); }
}
const bash = (command: string, extra: object = {}) => ({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command }, session_id: "S1", transcript_path: "/nonexistent", ...extra });

test("門の口: 止める文を表から出し、判定の記録に Python の門と同じ形の行を残す。ほかの命令は skip", () => {
  const r = runHook(bash("npm i --min-release-age=0 x"));
  assert.equal(r.status, 0);
  const o = JSON.parse(r.out);
  assert.equal(o.hookSpecificOutput.permissionDecision, "deny");
  assert.match(o.hookSpecificOutput.permissionDecisionReason, /npm の 3 日待ち.*\n\n当たった形: --min-release-age=0/s);
  assert.match(o.hookSpecificOutput.permissionDecisionReason, /allow NPM/);
  assert.deepEqual([r.rows[0].hook, r.rows[0].decision, r.rows[0].rule, r.rows[0].hits, r.rows[0].observe], ["npm-age-guard", "deny", "npm_age_bypass", ["--min-release-age=0"], false]);
  assert.equal(runHook(bash("npm i --min-release-age=0 x"), { MAYNAE_LANG: "en" }).out.includes("3-day release wait"), true);
  const skip = runHook(bash("ls -la"));
  assert.equal(skip.out, "");
  assert.deepEqual([skip.rows[0].decision, skip.rows[0].rule], ["skip", "not_npm_age"]);
  //   判定の記録の区切りは Python の json.dumps と同じ（字で探す読み手のため）
  assert.equal(pyDumps({ a: 1, b: ["x", null], c: { d: true } }), '{"a": 1, "b": ["x", null], "c": {"d": true}}');
});

test("門の口: 利用者の許しで通す（記録の末尾から読む）", () => {
  const st = mkdtempSync(join(tmpdir(), "npm-age-tr-"));
  try {
    const tp = join(st, "t.jsonl");
    writeFileSync(tp, userTurn("allow NPM") + "\n");
    const r = runHook(bash("npm i --min-release-age=0 x", { transcript_path: tp }));
    assert.equal(r.out, "");
    assert.deepEqual([r.rows[0].decision, r.rows[0].rule], ["pass", "allow_npm"]);
  } finally { rmSync(st, { recursive: true, force: true }); }
});

test("門の口: symlink 越しの道でも走る。判定が落ちたら閉じる", () => {
  const st = mkdtempSync(join(tmpdir(), "npm-age-core-"));
  try {
    //   入れた plugin の置き場を模す: hooks と data を写し、symlink 越しの道で起こす（tmpdir() が symlink の下かは TMPDIR 次第なので、自分で作る）
    const plugin = join(st, "plugin");
    mkdirSync(plugin, { recursive: true });
    cpSync(HOOKS, join(plugin, "hooks"), { recursive: true });
    cpSync(join(PLUGIN, "data"), join(plugin, "data"), { recursive: true });
    symlinkSync(plugin, join(st, "via-link"));
    const linked = runHook(bash("npm i --min-release-age=0 x"), {}, join(st, "via-link", "hooks", "npm-age-guard.mts"));
    assert.equal(JSON.parse(linked.out).hookSpecificOutput.permissionDecision, "deny");
    assert.deepEqual([linked.rows[0].decision, linked.rows[0].rule], ["deny", "npm_age_bypass"]);
    //   判定の file が壊れている: 落ちたら閉じる
    writeFileSync(join(plugin, "hooks", "lib", "npm-age-gate.mts"), "throw new Error('boom');\n");
    const crash = runHook(bash("npm ci"), {}, join(plugin, "hooks", "npm-age-guard.mts"));
    assert.equal(JSON.parse(crash.out).hookSpecificOutput.permissionDecision, "deny");
    assert.match(JSON.parse(crash.out).hookSpecificOutput.permissionDecisionReason, /npm-age-guard: Error: boom/);
    assert.deepEqual([crash.rows[0].decision, crash.rows[0].rule], ["crash", "hook_crashed"]);
  } finally { rmSync(st, { recursive: true, force: true }); }
});

test("振り分け役: registry の .mts の門を node で起こし、止めた理由を返す", () => {
  const st = mkdtempSync(join(tmpdir(), "npm-age-dispatch-"));
  try {
    const r = spawnSync("node", [join(HOOKS, "dispatch.mts")], { input: JSON.stringify(bash("npm ci --min-release-age=0", { cwd: st })), encoding: "utf8",
      env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", MAYNAE_LANG: "ja", MAYNAE_STATE_DIR: st, CLAUDE_PROJECT_DIR: st } });
    assert.equal(r.status, 0);
    //   An empty answer means no gate stopped; say so before parsing (2026-11-07, review) / 空の返事は門が止めなかったこと。読む前にそう言う
    assert.ok(r.stdout.trim(), "the entry returned nothing: npm-age-guard did not stop / 受け口が何も返さない: npm-age-guard が止めなかった");
    const o = JSON.parse(r.stdout);
    assert.equal(o.hookSpecificOutput.permissionDecision, "deny");
    assert.match(o.hookSpecificOutput.permissionDecisionReason, /当たった形: --min-release-age=0/);
    const rows = readFileSync(join(st, "guard.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.ok(rows.some((x) => x.hook === "dispatch" && x.decision === "deny" && JSON.stringify(x.by).includes("npm-age-guard.mts")));
  } finally { rmSync(st, { recursive: true, force: true }); }
});

test("判定の記録の書き手: 予約語の extra は x_ を付けて残し（捨てない・上書きさせない）、宣言に無い綴りは decision_undeclared", () => {
  const d = mkdtempSync(join(tmpdir(), "gate-rec-"));
  const log = join(d, "g.jsonl");
  const before = process.env.MAYNAE_GUARD_LOG;
  process.env.MAYNAE_GUARD_LOG = log;
  try {
    const rec = recorder("t-gate", ["pass"], ["ok", "undeclared"]);
    rec({ hook_event_name: "Stop", session_id: "S" }, "pass", "ok", { at: "x", hook: "y", n: 1 });
    rec({ hook_event_name: "Stop", session_id: "S" }, "deny", "ok");
    const rows = readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(rows[0].hook, "t-gate");
    assert.notEqual(rows[0].at, "x");
    assert.equal(rows[0].x_at, "x");
    assert.equal(rows[0].x_hook, "y");
    assert.equal(rows[0].n, 1);
    assert.equal(rows[1].decision, "decision_undeclared");
    assert.equal(rows[1].undeclared, "deny");
  } finally {
    if (before === undefined) delete process.env.MAYNAE_GUARD_LOG; else process.env.MAYNAE_GUARD_LOG = before;
    rmSync(d, { recursive: true, force: true });
  }
});
