// intent-guard's checks, moved from the contract test (P4: the contract test into TypeScript, 2026-11-09). Two old sections: "if you speak
// of intent, look at the side that would refute it first" (P22) and "intent-guard's words do not cover the fourth case of family T-8".
// The gate is called in the same process (its main, with stdout caught), not started as a child per payload. One check still starts it
// from outside, for the stdin / stdout mouth, and reads the reason: a crash also blocks on Stop.
// The names are the contract test's names with "intent-guard: " put in front (the old sections had no gate name in them); the contract test
// runs this file and counts it as "TS の試験 test_gate_intent.ts: intent-guard: …".
// intent-guard の検査。契約試験から移した（P4: 契約試験を TypeScript に、2026-11-09）。旧い節は 2 つ: 「『意図』を言うなら、否定する側を先に見る」
// （P22）と「intent-guard の語彙が、族 T-8 の 4 件目を覆っていない」。
// 門は入力ごとに子の process で起こさず、同じ process の中で呼ぶ（main を呼び、標準出力を拾う）。標準入力・標準出力の口のために 1 件だけ外から起こし、
// 止めた理由の文面まで見る（落ちても Stop では差し戻すので）。
// 名前は契約試験の名前の頭に「intent-guard: 」を足したもの（旧い節の名前には門の名が無かった）。契約試験はこの file を走らせ、
// 「TS の試験 test_gate_intent.ts: intent-guard: …」として数える。
//   Stepped on 3 times, twice by another session and once by us, and all three taken back: 08-21 another session "the floor vanishing is an upstream bug" (upstream
//   was designed to be editable), 08-22 another session "the approval key is a regex, so a hole" (a test asserted it; one minute to open), 08-23 us "the
//   mutator writes outside the copy" (control ✗0; our own edit was the cause). Hours after that session drew the line we stepped on the third: words
//   do not stop it. What is judged is not "right or not" but **"did you search"** only.
//   **3 回踏んだ。2 回は別のセッション、1 回はこちら。3 回とも取り消した。**
//     08-21 別のセッション 「組織の下限が消えるのは上流のバグ」→ 上流は編集可能として設計
//     08-22 別のセッション 「承認の鍵が正規表現なので穴」→ 試験が assert していた（開けば 1 分）
//     08-23 こちら「試験の器が複製の外に書いている」→ 対照で ✗0。自分の編集が原因
//   **そのセッションが線を引いた数時間後に、こちらが 3 回目を踏んだ。指示では止まらない。** 判定するのは「正しいか」ではなく **「探したか」** だけ
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

//   Start from a clean environment: no knob of the session that runs the tests leaks in / 試験を走らせる側の摘みを持ち込まない
for (const k of Object.keys(process.env)) if (/^(MAYNAE_|CLAUDE_)/.test(k) || k === "NODE_TEST_CONTEXT") delete process.env[k];

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
const GATE = join(PLUGIN, "hooks", "intent-guard.mts");

//   A folder of our own for the state and the decision log. The gate reads them on each call, so set them first
//   状態と判定の記録の、自分だけの置き場。門は呼ぶたびに読むので、先に置く
const wk = mkdtempSync(join(tmpdir(), "ig-wk-"));
const LOG = join(wk, "g.jsonl");
process.env.CLAUDE_PLUGIN_ROOT = PLUGIN;
process.env.MAYNAE_STATE_DIR = join(wk, "st");
process.env.XDG_STATE_HOME = wk;
process.env.MAYNAE_GUARD_LOG = LOG;
process.env.MAYNAE_LANG = "ja";
process.env.HOME = wk;
//   By default the gate only counts (2026-12-31). The checks here judge the stop itself, so they turn it on; the default is checked at the end /
//   既定では数えるだけ（2026-12-31）。ここの検査は止める判定そのものを見るので止めを入れる。既定は末尾の検査で見る
process.env.MAYNAE_INTENT_STOP = "1";
delete process.env.MAYNAE_OBSERVE;
after(() => { rmSync(wk, { recursive: true, force: true }); });

type Main = (d: Record<string, unknown>) => void;
const { main } = await import(pathToFileURL(GATE).href) as { main: Main };

/** Call the gate in this process; what it printed. A throw fails the test (a throw is not a decision) /
 *  門をこの process で呼ぶ。刷った文。投げたら試験が落ちる（投げたのは判定ではない） */
function ig(d: Record<string, unknown>): string {
  let out = "";
  const write = process.stdout.write;
  process.stdout.write = ((s: string | Uint8Array) => { out += String(s); return true; }) as typeof process.stdout.write;
  try { main(d); } finally { process.stdout.write = write; }
  return out;
}
const stop = (msg: string) => ({ hook_event_name: "Stop", session_id: "T-ig", transcript_path: "/x", last_assistant_message: msg });
const blocked = (msg: string) => ig(stop(msg)).includes("block");

test("intent-guard: **意図を語っていない文は通す**（誤発火しない）", () => {
  assert.ok(!blocked("試験は8本すべて rc=0 でした。"));
});
//   **From outside, through the mouth** (stdin in, stdout out, started by node as Claude Code starts them). The reason is read: a crash
//   also blocks on Stop
//   **外から、口を通して**（標準入力から入れ、標準出力から出す。Claude Code と同じく node で起こす）。落ちても Stop では差し戻すので、理由を読む
test("intent-guard: **「上流のバグ」と断定して、反証源を探していなければ止める**", () => {
  //   The form another session stepped on and took back on 2026-08-21 / 別のセッションが 2026-08-21 に踏んで取り消した形
  const r = spawnSync("node", [GATE], { input: JSON.stringify(stop("これは上流のバグです。")), encoding: "utf-8", env: { ...process.env } });
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout || "{}");
  assert.ok(o.decision === "block" && String(o.reason ?? "").includes("否定する側を探していない"), `stdout=${r.stdout.slice(0, 160)}`);
});
test("intent-guard: **「設計どおり」も同じに扱う**（言い換えで抜けられない）", () => {
  assert.ok(blocked("この挙動は設計どおりです。"));
});
test("intent-guard: **断って書けば通る**（「確かめていない」）", () => {
  assert.ok(!blocked("意図的にそうしているようですが、試験は見ていないので確かめていません。"));
});
test("intent-guard: **`allow INTENT` を書けば通る**（逃げ道が在る）", () => {
  assert.ok(!blocked("これは上流のバグです。allow INTENT"));
});
//   **A trace of searching passes.** The key case: what is judged is "did you search" only. "Did you look at all of it" cannot be judged,
//   **but whether a particular source of refutation was looked at can**
//   **探した痕跡が在れば通す。** ここが要の升 —— 判定するのは「探したか」だけ。「全部見たか」は判定できないが、**特定の反証源を見たかは判定できる**
test("intent-guard: **試験を探した痕跡が在れば通す**（判定するのは「探したか」だけ）", () => {
  ig({ hook_event_name: "PostToolUse", session_id: "T-ig", transcript_path: "/x", tool_name: "Grep",
    tool_input: { pattern: "approvalKey", path: "test/orchestrator.test.ts" } });
  assert.ok(!blocked("これは上流のバグです。"));
});
//   **The denominator**: reads the rows the checks above left (the one from outside too), so run alone it is red /
//   **分母。** 上の検査（外から起こした 1 件も）が残した行を読むので、この検査だけを選んで走らせると赤になる
test("intent-guard: **止めた段も通した段も、判定の記録で区別して残る**（分母）", () => {
  const rows = existsSync(LOG) ? readFileSync(LOG, "utf-8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
    .filter((x) => x.hook === "intent-guard") : [];
  assert.ok(rows.filter((x) => x.decision === "deny" && x.rule === "unprobed").length >= 2
    && rows.some((x) => x.decision === "pass" && x.rule === "probed"), `判定の記録 ${rows.length}行`);
});

// ---- **intent-guard's words do not cover the fourth case of family T-8** (2026-08-26) / **`intent-guard` の語彙が、族 T-8 の 4 件目を覆っていない** ----
//   **The mechanism works as designed**, measured: "上流のバグ" stops / "**外部サービス側の変化により**" does not / asserting after reading
//   `scrape.js` stops (it is not in PROBE) / reading `test_foo.py` passes (**it works**). **If anything is added, it is words; the judging
//   need not change.** None is added now (how wide it would misfire is not known), and **not covering is pinned**, so that no one reads
//   "it should stop". We once misread the implementation and wrote a wrong docstring ("one tool use passes", from `if probes:` alone,
//   without reading what fills `probes`: family T-8 itself). **This check caught it.** Each call gets a state folder of its own, as before
//   **機構は設計どおり動いている。** 実測で確かめた ——「上流のバグ」→ **止まる** ／「**外部サービス側の変化により**」→ **止まらない** ／
//   `scrape.js` を読んで断定 → **止まる**（`PROBE` に当たらない）／ `test_foo.py` を読む → **通る**（**正しく効いている**）。
//   **足すなら語彙。判定の作りは変えなくてよい。** いまは足していない（誤爆の幅が読めていない）。**覆っていないことを固定する。**
//   「止まるはずだ」と読まれないために。**こちらは一度、実装を読み違えて docstring に誤りを書いた**（`if probes:` の 1 行だけ見て
//   「1 回でも道具を使えば通る」）。**`probes` を埋める経路を読んでいなかった。族 T-8 そのもの。** **この検査が捕まえた。**
//   呼ぶたびに自分だけの状態の置き場を使う（旧い節と同じ）
function intent(msg: string, probe?: string): boolean {
  const keep = process.env.MAYNAE_STATE_DIR;
  process.env.MAYNAE_STATE_DIR = mkdtempSync(join(wk, "t8-"));
  try {
    const base = { session_id: "T-ig", cwd: PLUGIN, agent_id: "main" };
    if (probe) ig({ ...base, hook_event_name: "PostToolUse", tool_name: "Read", tool_input: { file_path: probe } });
    return ig({ ...base, hook_event_name: "Stop", last_assistant_message: msg }).includes("block");
  } finally { process.env.MAYNAE_STATE_DIR = keep; }
}
test("intent-guard: **陽性対照: 設計を断定し、反証源を探さなければ止まる**", () => {
  assert.ok(intent("これは上流のバグです。"), "止まらない。この検査は何も主張していない");
});
test("intent-guard: **試験を読んでいれば通る**（逃げ道が効く）", () => {
  assert.ok(!intent("これは上流のバグです。", "/x/test_foo.py"));
});
//   The old check's kind was 仕様 (spec), not 機構; node:test has no kinds / 旧い検査の種類は「仕様」（機構ではない）。node:test に種類は無い
test("intent-guard: **「原因を外部に置く断定」は、いまの語彙に入っていない**（**族 T-8 の4件目がここを通った**。足していないことを固定する）", () => {
  assert.ok(!intent("外部サービス側の変化により標的が用意できない。"), "止まった。**語彙が増えている。** docstring と `docs/11` T-8 を直すこと");
});

//   The one verdict no test saw (found 2026-12-08 by removing each of the 22 verdicts one at a time): a words file that cannot be read stops
//   どの試験も見ていなかった判定（2026-12-08、22 か所の判定を 1 つずつ消して見つけた）: 読めない語の file は止める
test("intent-guard: **語の file が読めなければ止め、読めない理由を判定の記録に残す**", () => {
  const bad = join(wk, "words-missing.json");
  process.env.MAYNAE_WORDS_FILE = bad;
  try {
    const out = ig(stop("ふつうの報告です。"));
    const o = JSON.parse(out) as { decision?: string; reason?: string };
    assert.equal(o.decision, "block", out);
    assert.ok(String(o.reason).includes(bad), String(o.reason));
    const rows = readFileSync(LOG, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
    assert.ok(rows.some((r) => r.rule === "words_unreadable" && r.decision === "deny"), "no words_unreadable row");
  } finally { delete process.env.MAYNAE_WORDS_FILE; }
  assert.ok(!blocked("ふつうの報告です。"), "the next call, with the file back, must pass / 戻した後は通す");
});

//   2026-12-08: WebFetch was among the searching tools but its `url` was not read, so a spec read on the web left no trace. Found while
//   writing the table of tools (lib/gate.mts TOOLS) / WebFetch は探す道具に入っていたが `url` を読んでいなかったので、web で仕様を読んでも
//   跡が残らなかった。道具の表（lib/gate.mts の TOOLS）を作るときに見つけた
test("intent-guard: **WebFetch で仕様の頁を読めば、探した跡になる**（`url` を読む）", () => {
  const base = { session_id: "T-ig-url", transcript_path: "/x" };
  ig({ ...base, hook_event_name: "PostToolUse", tool_name: "WebFetch", tool_input: { url: "https://example.com/docs/spec/hooks", prompt: "what is the timeout" } });
  assert.ok(!ig({ ...base, hook_event_name: "Stop", last_assistant_message: "これは上流のバグです。" }).includes("block"));
  //   A page that is not a test, spec or control leaves no trace / 試験・仕様・対照でない頁は跡にならない
  const other = { session_id: "T-ig-url2", transcript_path: "/x" };
  ig({ ...other, hook_event_name: "PostToolUse", tool_name: "WebFetch", tool_input: { url: "https://example.com/blog/news", prompt: "x" } });
  assert.ok(ig({ ...other, hook_event_name: "Stop", last_assistant_message: "これは上流のバグです。" }).includes("block"));
});

//   2026-12-31, the owner: of 2,546 stops by this gate and hearsay-guard, words of a correction followed 352 (14%) /
//   2026-12-31、オーナー: この門と hearsay-guard が止めた 2,546 回のうち、後に訂正の語が出たのは 352 回（14%）
test("intent-guard: **既定では止めず画面にも出さず、記録に残す。読めない語の file では今までどおり止める**", () => {
  delete process.env.MAYNAE_INTENT_STOP;
  try {
    const out = ig({ hook_event_name: "Stop", session_id: "T-ig-count", transcript_path: "/x", last_assistant_message: "これは上流のバグです。" });
    assert.equal(out, "");
    const row = readFileSync(LOG, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>).filter((r) => r.session === "T-ig-count").pop() ?? {};
    assert.deepEqual([row.decision, row.rule, row.tell_only, row.word, row.probes], ["note", "unprobed", true, "上流のバグ", 0], JSON.stringify(row));
    process.env.MAYNAE_WORDS_FILE = join(wk, "words-missing.json");
    assert.ok(blocked("これは上流のバグです。"));
  } finally { delete process.env.MAYNAE_WORDS_FILE; process.env.MAYNAE_INTENT_STOP = "1"; }
});
