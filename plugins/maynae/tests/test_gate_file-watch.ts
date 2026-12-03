// file-watch's checks. The gate is called in this process (its main, with stdout caught) on a git repository made in a temporary folder.
// file-watch の検査。一時 folder に作った git の repo の上で、門をこの process の中で呼ぶ（main を呼び、標準出力を拾う）。
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

//   Start from a clean environment: no knob of the session that runs the tests leaks in / 試験を走らせる側の摘みを持ち込まない
for (const k of Object.keys(process.env)) if (/^(MAYNAE_|CLAUDE_)/.test(k) || k === "NODE_TEST_CONTEXT") delete process.env[k];
const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..");
const GATE = join(PLUGIN, "hooks", "file-watch.mts");

const wk = realpathSync(mkdtempSync(join(tmpdir(), "fw-wk-")));
const STATE = join(wk, "state");
const LOG = join(STATE, "guard.jsonl");
process.env.CLAUDE_PLUGIN_ROOT = PLUGIN;
process.env.MAYNAE_STATE_DIR = STATE;
process.env.MAYNAE_LANG = "en";
after(() => { rmSync(wk, { recursive: true, force: true }); });

type Main = (d: Record<string, unknown>) => void;
const { main } = await import(pathToFileURL(GATE).href) as { main: Main };

const LEDGER = "ledger/list.json";
const CFG = { file_watch: { files: [LEDGER], allow_word: "allow LEDGER" } };

function sh(cwd: string, ...args: string[]): string {
  const r = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}
let n = 0;
/** A repository with the ledger at "v1" committed; cfg null writes no settings / 台帳を「v1」で commit した repo。cfg が null なら設定を書かない */
function repo(cfg: unknown = CFG): string {
  const r = join(wk, `repo${++n}`);
  mkdirSync(join(r, "ledger"), { recursive: true });
  sh(r, "init", "-q", "-b", "main");
  sh(r, "config", "user.email", "t@example.com");
  sh(r, "config", "user.name", "t");
  sh(r, "config", "commit.gpgsign", "false");
  writeFileSync(join(r, LEDGER), "v1\n");
  if (cfg !== null) writeFileSync(join(r, "maynae.json"), JSON.stringify(cfg));
  sh(r, "add", "-A");
  sh(r, "commit", "-q", "-m", "v1");
  return r;
}
/** A transcript whose turn starts with the person's words, and (optionally) Claude's text after it / 人の言葉で始まるターンと、その後の Claude の文 */
function transcript(user: string, claude = ""): string {
  const p = join(wk, `t${++n}.jsonl`);
  const rows: unknown[] = [{ type: "user", origin: { kind: "human" }, message: { role: "user", content: user } }];
  if (claude) rows.push({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: claude }] } });
  writeFileSync(p, rows.map((x) => JSON.stringify(x)).join("\n") + "\n");
  return p;
}

/** Call the gate; what it printed / 門を呼ぶ。刷った文 */
function call(d: Record<string, unknown>): string {
  let out = "";
  const write = process.stdout.write;
  process.stdout.write = ((s: string | Uint8Array) => { out += String(s); return true; }) as typeof process.stdout.write;
  try { main(d); } finally { process.stdout.write = write; }
  return out;
}
/** One session in one repository / 1 つの repo の 1 つのセッション */
function session(cwd: string, tr = transcript("please go on")) {
  const sid = `S${++n}`;
  let k = 0;
  const base = { session_id: sid, cwd, transcript_path: tr };
  return {
    sid,
    /** A tool call: before, the change, after. Returns the after's output / 道具 1 回: 前・変更・後。後の出力を返す */
    tool(change: () => void, tool = "Bash"): string {
      const id = `tu${++k}`;
      const pre = call({ ...base, hook_event_name: "PreToolUse", tool_name: tool, tool_use_id: id, tool_input: { command: "x" } });
      assert.equal(pre, "", "the before never prints / 前は何も刷らない");
      change();
      return call({ ...base, hook_event_name: "PostToolUse", tool_name: tool, tool_use_id: id, tool_input: { command: "x" } });
    },
    prompt: () => call({ ...base, hook_event_name: "UserPromptSubmit", prompt: "go" }),
    stop: (active = false) => call({ ...base, hook_event_name: "Stop", stop_hook_active: active }),
  };
}
const blocked = (out: string): boolean => out.includes('"decision":"block"');
const put = (r: string, s: string) => writeFileSync(join(r, LEDGER), s);
const rows = (sid: string): { decision: string; rule: string }[] =>
  (existsSync(LOG) ? readFileSync(LOG, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []).filter((x) => x.session === sid);

test("file-watch: **設定が無い repo では何もしない**（書き換えても通す）", () => {
  const r = repo(null);
  const s = session(r);
  assert.ok(!blocked(s.tool(() => put(r, "v2\n"))));
  assert.ok(!blocked(s.stop()));
  assert.ok(rows(s.sid).every((x) => x.decision !== "deny"));
});

test("file-watch: **名指しした file を道具の間に変えたら止める**（file の名と許す語を文に書く）", () => {
  const r = repo();
  const s = session(r);
  const out = s.tool(() => put(r, "v2\n"));
  assert.ok(blocked(out), out);
  assert.ok(out.includes(LEDGER) && out.includes("allow LEDGER"), out);
  assert.ok(rows(s.sid).some((x) => x.decision === "deny" && x.rule === "unwatched_change"));
});

test("file-watch: **戻せば通る**（次の道具で戻した・返事の終わりも止めない）", () => {
  const r = repo();
  const s = session(r);
  assert.ok(blocked(s.tool(() => put(r, "v2\n"))));
  assert.ok(!blocked(s.tool(() => put(r, "v1\n"))));
  assert.ok(rows(s.sid).some((x) => x.decision === "pass" && x.rule === "restored"));
  assert.ok(!blocked(s.stop()));
});

test("file-watch: **利用者の言葉の許す語で通る**", () => {
  const r = repo();
  const s = session(r, transcript("the list is out of date; allow LEDGER"));
  assert.ok(!blocked(s.tool(() => put(r, "v2\n"))));
  assert.ok(rows(s.sid).some((x) => x.decision === "pass" && x.rule === "user_allowed"));
  assert.ok(!blocked(s.stop()));
});

test("file-watch: **AI の文に許す語があっても通らない**（語の一部に含む形も数えない）", () => {
  const r = repo();
  const s = session(r, transcript("update the docs", "I will write allow LEDGER here"));
  assert.ok(blocked(s.tool(() => put(r, "v2\n"))));
  const r2 = repo();
  const s2 = session(r2, transcript("disallow LEDGERS please"));
  assert.ok(blocked(s2.tool(() => put(r2, "v2\n"))));
});

test("file-watch: **前の版への checkout は通る**（その道具の中で新しく commit した中身は止める）", () => {
  const r = repo();
  put(r, "v2\n");
  sh(r, "commit", "-q", "-am", "v2");
  const s = session(r);
  assert.ok(!blocked(s.tool(() => sh(r, "checkout", "-q", "HEAD~1"))), "checkout of the older version / 前の版の checkout");
  assert.ok(rows(s.sid).some((x) => x.decision === "pass" && x.rule === "git_moved"));
  //   A content that was never in the history, committed inside the tool, does not pass / 履歴に無かった中身を道具の中で commit しても通らない
  sh(r, "checkout", "-q", "main");
  const s2 = session(r);
  assert.ok(blocked(s2.tool(() => { put(r, "v3\n"); sh(r, "commit", "-q", "-am", "v3"); })));
});

test("file-watch: **Stop で戻っていない file を 1 回止め、再入では止めない**", () => {
  const r = repo();
  const s = session(r);
  assert.ok(blocked(s.tool(() => put(r, "v2\n"))));
  const out = s.stop();
  assert.ok(blocked(out) && out.includes(LEDGER), out);
  assert.ok(!blocked(s.stop(true)));
  assert.ok(rows(s.sid).some((x) => x.decision === "note" && x.rule === "stop_reentry"));
  //   Still waiting: the next turn's Stop stops again, until it is put back / まだ待つ: 次のターンの Stop も、戻すまで止める
  s.prompt();
  assert.ok(blocked(s.stop()));
  put(r, "v1\n");
  assert.ok(!blocked(s.stop()));
});

test("file-watch: **Stop は道具の外の変化も見る**（ターンの間の変化は人の手として受け取る）", () => {
  const r = repo();
  const s = session(r);
  s.prompt();
  put(r, "v2\n");                        // a background command writes it / 後ろで走る命令が書く
  assert.ok(blocked(s.stop()));
  put(r, "v1\n");
  s.stop();
  put(r, "v9\n");                        // the person's hand between turns / ターンの間の人の手
  s.prompt();
  assert.ok(!blocked(s.stop()));
});

test("file-watch: **読むだけの道具は見ない**（控えも比べもしない）", () => {
  const r = repo();
  const s = session(r);
  assert.ok(!blocked(s.tool(() => put(r, "v2\n"), "Read")));
  const dir = join(STATE, "file-watch", s.sid);
  assert.ok(!existsSync(dir) || !readdirSync(dir).some((f) => f.startsWith("snap-")));
  assert.ok(rows(s.sid).every((x) => x.rule === "not_applicable"));
});

test("file-watch: **設定 file 自身も見張る**（一覧から名前を消す書き換えも止める）", () => {
  const r = repo();
  const s = session(r);
  assert.ok(blocked(s.tool(() => writeFileSync(join(r, "maynae.json"), JSON.stringify({ file_watch: { files: [] } })))));
});
