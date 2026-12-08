// bell-guard's checks, moved from the contract test (P4: the contract test into TypeScript, 2026-10-29).
// The gate is called in the same process (its main, with stdout caught), not started as a child per payload.
// It reads the letters' folder (HANDOFF_DIR) once, when loaded, so each folder gets its own copy of the module (the same file, a query added).
// Two checks still start it from outside: the stdin / stdout mouth, and closing on a crash (run() does that, not main).
// The names are the contract test's names with "bell-guard: " put in front (the old section had no gate name in them); the contract test
// runs this file and counts it as "TS の試験 test_gate_bell.ts: bell-guard: …".
// bell-guard の検査。契約試験から移した（P4: 契約試験を TypeScript に、2026-10-29）。
// 門は入力ごとに子の process で起こさず、同じ process の中で呼ぶ（main を呼び、標準出力を拾う）。
// 門は便の置き場（HANDOFF_DIR）を読み込みの時に 1 回だけ読むので、置き場ごとに別の module として読み込む（同じ file に query を付ける）。
// 2 件は外から起こす: 標準入力・標準出力の口と、落ちたときに閉じること（閉じるのは run() で、main ではない）。
// 名前は契約試験の名前の頭に「bell-guard: 」を足したもの（旧い節の名前には門の名が無かった）。契約試験はこの file を走らせ、「TS の試験 test_gate_bell.ts: bell-guard: …」として数える
//   3 セッションは中身を SendMessage 本文で送っていた（SendMessage 74 通・呼び鈴 0 通、2026-08-22）。**会話は消える。便は残る。**
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

//   Start from a clean environment: no knob of the session that runs the tests leaks in / 試験を走らせる側の摘みを持ち込まない
for (const k of Object.keys(process.env)) if (/^(MAYNAE_|CLAUDE_)/.test(k) || k === "NODE_TEST_CONTEXT") delete process.env[k];

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
const GATE = join(PLUGIN, "hooks", "bell-guard.mts");

//   A folder of our own for the letters and the state. The gate reads the state folder on each call, the letters' folder when loaded
//   便と状態の、自分だけの置き場。門は状態の置き場を呼ぶたびに、便の置き場を読み込みの時に読む
const wk = mkdtempSync(join(tmpdir(), "bg-wk-"));
const HD = join(wk, "handoff");
mkdirSync(HD);
const LETTER = join(HD, "2026-08-22-skill-to-peer-x.md");
writeFileSync(LETTER, "# 見本\n\n本文\n\n**おわり**\n", "utf-8");
const TAIL = [...readFileSync(LETTER, "utf-8").replace(/\s+/gu, "")].slice(-60).join("");
const LOG = join(wk, "state", "guard.jsonl");
process.env.CLAUDE_PLUGIN_ROOT = PLUGIN;
process.env.MAYNAE_STATE_DIR = join(wk, "state");
delete process.env.MAYNAE_GUARD_LOG;
//   A stand-in letter tool, so the stopping text carries the commands (the checks below tell a judgment from a crash by "handoff.mts" in it)
//   便の器の代わり。止めた文に命令の行が入る（下の検査は、文の中の「handoff.mts」で判定と落ちたときを見分ける）
const TOOL = join(wk, "tools", "handoff.mts");
mkdirSync(dirname(TOOL), { recursive: true });
writeFileSync(TOOL, "// stand-in / 代わり\n");
process.env.MAYNAE_HANDOFF_TOOL = TOOL;
after(() => { rmSync(wk, { recursive: true, force: true }); });

type Main = (d: Record<string, unknown>) => void;
const mains = new Map<string, Main>();
/** The gate's main, loaded with this letters' folder / この便の置き場で読み込んだ門の main */
async function gateFor(dir: string): Promise<Main> {
  if (!mains.has(dir)) {
    process.env.HANDOFF_DIR = dir;
    mains.set(dir, (await import(`${pathToFileURL(GATE).href}?dir=${encodeURIComponent(dir)}`) as { main: Main }).main);
  }
  return mains.get(dir)!;
}

/** Call the gate in this process; what it printed / 門をこの process で呼ぶ。刷った文 */
function call(main: Main, d: Record<string, unknown>): string {
  let out = "";
  const write = process.stdout.write;
  process.stdout.write = ((s: string | Uint8Array) => { out += String(s); return true; }) as typeof process.stdout.write;
  try { main(d); } finally { process.stdout.write = write; }
  return out;
}
const payload = (message: unknown) => ({ hook_event_name: "PreToolUse", tool_name: "SendMessage", session_id: "T-bg", tool_input: { message } });
//   HANDOFF_DIR is set again before each call too, so a gate that one day reads it per call still sees this call's folder
//   呼ぶ前にも毎回 HANDOFF_DIR を合わせる（門がいつか呼ぶたびに読む形になっても、この呼び出しの置き場を読む）
const bell = async (msg: unknown, dir = HD) => {
  const main = await gateFor(dir);
  process.env.HANDOFF_DIR = dir;
  return call(main, payload(msg));
};

test("bell-guard: **短い呼び鈴は通す**（既定 800字未満）", async () => {
  assert.ok(!(await bell("x".repeat(120))).includes("deny"));
});
test("bell-guard: **長い中身を、置き場を示さずに送ったら止める**", async () => {
  assert.ok((await bell("あ".repeat(1500))).includes("deny"));
});
test("bell-guard: **便の尾が在れば、長くても通す**（尾は便を読まないと書けない）", async () => {
  assert.ok(!(await bell("あ".repeat(1500) + TAIL)).includes("deny"));
});
//   The letter tool the stopping text points to is a real, absolute path (2026-10-03: in another work tree an in-repo path did not
//   exist, and the instructions could not be followed). MAYNAE_HANDOFF_TOOL names it, relative to the plugin folder or absolute. When it
//   is not set, or names no file, the text leaves the commands out (this plugin ships no letter tool); the rest of the text is the same
//   止めた文が案内する便の器は、実際の絶対の道（2026-10-03、別の作業木では repo の中の道が在らず、案内どおりに組み立てられなかった）。
//   MAYNAE_HANDOFF_TOOL で指す（plugin の置き場からの道か、絶対の道）。設定が無い・指す file が無いときは命令の行を出さない
//   （この plugin は便の器を配らない）。ほかの文は同じ
const reason = async (): Promise<string> => {
  try { return JSON.parse(await bell("あ".repeat(1500))).hookSpecificOutput.permissionDecisionReason; } catch { return ""; }
};
const shown = async (): Promise<string[]> =>
  [...new Set([...(await reason()).matchAll(/node (\S+handoff\.mts) /gu)].map((m) => m[1]))].sort();
test("bell-guard: **止めた文が案内する便の器は絶対の道**。MAYNAE_HANDOFF_TOOL で指す（plugin の置き場からの道か、絶対の道）", async () => {
  try {
    const abs = await shown();
    assert.ok(abs.length === 1 && abs[0] === TOOL && isAbsolute(abs[0]) && existsSync(abs[0]) && statSync(abs[0]).isFile(), JSON.stringify(abs));
    const rel = join(wk, "plug", "tools", "handoff.mts");
    mkdirSync(dirname(rel), { recursive: true });
    writeFileSync(rel, "// stand-in / 代わり\n");
    process.env.MAYNAE_HANDOFF_TOOL = relative(PLUGIN, rel);
    assert.ok(!isAbsolute(process.env.MAYNAE_HANDOFF_TOOL));
    assert.deepEqual(await shown(), [rel], "relative to the plugin folder / plugin の置き場から");
  } finally { process.env.MAYNAE_HANDOFF_TOOL = TOOL; }
});
test("bell-guard: **便の器の設定が無い・指す file が無いなら、命令の行を出さずに止める**（ほかの文は同じ）", async () => {
  try {
    const full = await reason();
    for (const v of [undefined, join(wk, "tools", "missing.mts")]) {
      if (v === undefined) delete process.env.MAYNAE_HANDOFF_TOOL; else process.env.MAYNAE_HANDOFF_TOOL = v;
      const bare = await reason();
      assert.ok(bare.length > 0 && !bare.includes("handoff") && !bare.includes("```"), `${String(v)}: ${bare.slice(0, 200)}`);
      //   The judgment is the same: the opening line and the passing rule stay / 判定は同じ: 頭の行と、通る決まりは残る
      assert.equal(bare.split("\n")[0], full.split("\n")[0]);
      assert.ok(full.includes("```") && full.includes(TOOL), full.slice(0, 200));
    }
  } finally { process.env.MAYNAE_HANDOFF_TOOL = TOOL; }
});
test("bell-guard: 799字は通す（境目）", async () => {
  assert.ok(!(await bell("x".repeat(799))).includes("deny"));
});
test("bell-guard: 800字は止める（境目）", async () => {
  assert.ok((await bell("x".repeat(800))).includes("deny"));
});
test("bell-guard: **便の置き場が無ければ通す**（判定できないので止めない）", async () => {
  assert.ok(!(await bell("あ".repeat(1500), join(wk, "nope"))).includes("deny"));
});
//   **One letter that is not UTF-8 does not crash it** (2026-10-03, stepped on twice on another machine). A crash closes, and every SendMessage stops.
//   The deny text alone shows "crashed" and "judged" alike, so the decision log's rule tells them apart
//   **UTF-8 として読めない便が 1 通あっても落ちない**（2026-10-03、別の機械で 2 回踏んだ）。落ちると閉じる側に倒れ、SendMessage が全部止まる。
//   deny の文面だけでは「落ちた」と「判定した」が同じ顔なので、判定の記録の rule で区別する（hook_crashed が無く、尾で通した／便なしで止めた が在ること）
test("bell-guard: **UTF-8 として読めない便が混じっても落ちない**（読める便の尾では通し、尾が無ければ判定で止める）", async () => {
  const bu = join(wk, "handoff-undecodable");
  mkdirSync(bu);
  copyFileSync(LETTER, join(bu, "2026-08-22-skill-to-peer-x.md"));
  writeFileSync(join(bu, "2026-09-30-x-to-y-broken.md"), Buffer.from([0x23, 0x20, 0xe3, 0x81, 0x20, 0x82, 0x81, 0xff, 0x0a]));
  const at = existsSync(LOG) ? readFileSync(LOG, "utf-8").split("\n").filter(Boolean).length : 0;
  const passed = !(await bell("あ".repeat(1500) + TAIL, bu)).includes("deny");
  const denied = (await bell("あ".repeat(1500), bu)).includes("deny");
  const rules = readFileSync(LOG, "utf-8").split("\n").filter(Boolean).slice(at).map((l) => { try { return JSON.parse(l).rule; } catch { return null; } });
  assert.ok(passed && denied && !rules.includes("hook_crashed"), `通した=${passed} 止めた=${denied} rule=${rules}`);
});
test("bell-guard: **決まり文句（文字列でない本文）は素通し**", async () => {
  assert.ok(!(await bell({ type: "x" })).includes("deny"));
});
//   **Bind what the way of writing decides, in the gate moved to TS** (2026-10-28, bell-guard into TS; review middle 1, light 3, light 4).
//   Characters are counted by code point (in UTF-16 units, 500 emoji become 1000 and stop)
//   **TS に移した門で、書き方で決まる所を縛る**（2026-10-28、bell-guard を TS に。査読の中 1・軽 3・軽 4）
//   字数は符号位置で数える（UTF-16 の単位だと、絵文字 500 字が 1000 字になって止まる）
test("bell-guard: **字数は符号位置で数える**: 絵文字 500 字は 800 字未満として通す", async () => {
  assert.ok(!(await bell("\u{1F600}".repeat(500))).includes("deny"));
});
//   A letter that is not UTF-8 counts as "none" (counted as a letter with a replacement-character tail, it stops when only such letters exist)
//   UTF-8 として読めない便は「無い」と数える（置換文字の尾を持つ便として数えると、読めない便しか無いときに止まる）
test("bell-guard: **UTF-8 として読めない便しか無ければ、便が無いとして通す**", async () => {
  const bx = join(wk, "handoff-only-broken");
  mkdirSync(bx);
  writeFileSync(join(bx, "x.md"), Buffer.from([0x23, 0x20, 0xe3, 0x81, 0x20, 0xff, 0x0a]));
  assert.ok(!(await bell("あ".repeat(1500), bx)).includes("deny"));
});

//   **A subagent's report to its parent passes** (2026-11-25, the blind judgment of 61 stops: 12 of the 19 false stops were a subagent writing
//   to team-lead; the report is also its final result and reaches the parent). Only agent_id together with the parent's name: the main thread
//   writing to team-lead, and a subagent writing to another session, keep the rule (the deny text names handoff.mts: judged, not crashed)
//   **子の体から親への報告は通す**（2026-11-25、止めた 61 件の目隠しの判定: 空振り 19 件のうち 12 件が子の体から team-lead へ。報告は子の体の
//   結果としても親に届く）。agent_id と親の名の両方があるときだけ: 親のスレッドから team-lead へ、子の体から別のセッションへは規則を当てる
//   （止めた文に handoff.mts が入る: 落ちたのではなく判定した）
const lastRule = (): string => {
  const rows = readFileSync(LOG, "utf-8").split("\n").filter(Boolean);
  try { return JSON.parse(rows[rows.length - 1]).rule; } catch { return ""; }
};
const send = async (extra: Record<string, unknown>, to: string, msg: string, dir = HD) => {
  const main = await gateFor(dir);
  process.env.HANDOFF_DIR = dir;
  return call(main, { ...payload(msg), ...extra, tool_input: { to, message: msg } });
};
test("bell-guard: **子の体から親（team-lead・main）への長い報告は通す**", async () => {
  const a = await send({ agent_id: "a1" }, "team-lead", "あ".repeat(1500));
  const ra = lastRule();
  const b = await send({ agent_id: "a1" }, "main", "あ".repeat(1500));
  const rb = lastRule();
  assert.ok(a === "" && b === "" && ra === "to_parent" && rb === "to_parent", `${a.slice(0, 80)} ${ra} / ${b.slice(0, 80)} ${rb}`);
});
test("bell-guard: **親のスレッド（agent_id 無し）から team-lead への長い中身は止める**", async () => {
  const r = await send({}, "team-lead", "あ".repeat(1500));
  assert.ok(r.includes('"deny"') && r.includes("handoff.mts"), r.slice(0, 200));
});
test("bell-guard: **子の体から別のセッション（bridge:）への長い中身は止める**", async () => {
  const r = await send({ agent_id: "a1" }, "bridge:session_x", "あ".repeat(1500));
  assert.ok(r.includes('"deny"') && r.includes("handoff.mts"), r.slice(0, 200));
});

//   **A tail read loosely passes, for a letter the body names** (2026-11-25, the same judgment: 2 false stops pasted the letter's last line
//   only, or lost "**" and "`" of the tail). Spaces, markdown marks and full / half width are not looked at; the tail is the 60 characters
//   or the last lines up to 20 characters. A bare name, a name of no letter, and a proof under 20 characters keep stopping
//   **本文が名を書いた便なら、ゆるく読んだ尾で通す**（2026-11-25、同じ判定: 空振り 2 件は便の最後の行だけを貼った・尾の "**" と "`" が落ちた）。
//   空白・markdown の記号・全角半角は見ない。尾は 60 字か、20 字に届くまでの最後の行。名だけ・無い便の名・20 字に足りない証しは止め続ける
const HL = join(wk, "handoff-loose");
mkdirSync(HL);
writeFileSync(join(HL, "2026-11-20-x-to-y-loose-a.md"),
  "# 見本 A\n\n本文の一行目。ここは尾に入らないくらい前にある。\n前の行は六十字の尾に入る長さで、最後の行だけを貼ると尾に足りない。\n最後の行は、二十字を超える長さの文で終わる。\n", "utf-8");
writeFileSync(join(HL, "2026-11-20-x-to-y-loose-b.md"),
  "# 見本 B\n\n本文の一行目。ここは尾に入らないくらい前にある。\n\n**`data.json` を 1 byte も変えていません。写しも作っていません**\n**元の表と鍵には触れていません**\n", "utf-8");
writeFileSync(join(HL, "2026-11-20-x-to-y-loose-c.md"),
  "# 見本 C\n\n本文の一行目。ここは尾に入らないくらい前にある。前の行は六十字の尾に入る長さ。\nＡＢＣの結果は１２３件で、すべて確かめ終えました。\n", "utf-8");
writeFileSync(join(HL, "2026-11-20-x-to-y-loose-d.md"), "# 小\n\n**おわり**\n", "utf-8");
const BODY = "あ".repeat(900);
const loose = async (msg: string) => {
  const out = await bell(msg, HL);
  return { out, rule: lastRule() };
};
test("bell-guard: **便の名と、便の最後の行だけを貼れば通す**（60 字の尾に足りなくても）", async () => {
  const r = await loose(`${BODY}\n便: ~/handoff/2026-11-20-x-to-y-loose-a.md\n尾: 最後の行は、二十字を超える長さの文で終わる。`);
  assert.ok(r.out === "" && r.rule === "tail_loose", `${r.out.slice(0, 80)} ${r.rule}`);
});
test("bell-guard: **貼った尾から markdown の記号（太字とコードの印）が落ちても通す**", async () => {
  const r = await loose(`${BODY}\n便: 2026-11-20-x-to-y-loose-b.md\n尾: data.json を 1 byte も変えていません。写しも作っていません 元の表と鍵には触れていません`);
  assert.ok(r.out === "" && r.rule === "tail_loose", `${r.out.slice(0, 80)} ${r.rule}`);
});
test("bell-guard: **全角と半角の違いは見ない**（便は全角、貼った尾は半角）", async () => {
  const r = await loose(`${BODY}\n便: 2026-11-20-x-to-y-loose-c.md\n尾: ABCの結果は123件で、すべて確かめ終えました。`);
  assert.ok(r.out === "" && r.rule === "tail_loose", `${r.out.slice(0, 80)} ${r.rule}`);
});
test("bell-guard: **便の名だけで尾が無ければ止める**", async () => {
  const r = await loose(`${BODY}\n便: ~/handoff/2026-11-20-x-to-y-loose-a.md`);
  assert.ok(r.out.includes('"deny"') && r.out.includes("handoff.mts"), r.out.slice(0, 200));
});
test("bell-guard: **無い便の名では、在る便の最後の行を貼っても止める**", async () => {
  const r = await loose(`${BODY}\n便: ~/handoff/2026-11-20-x-to-y-loose-z.md\n尾: 最後の行は、二十字を超える長さの文で終わる。`);
  assert.ok(r.out.includes('"deny"') && r.out.includes("handoff.mts"), r.out.slice(0, 200));
});
test("bell-guard: **20 字に足りない尾は、便の全部でもゆるくは通さない**", async () => {
  const r = await loose(`${BODY}\n便: 2026-11-20-x-to-y-loose-d.md\n尾: 小 おわり`);
  assert.ok(r.out.includes('"deny"') && r.out.includes("handoff.mts"), r.out.slice(0, 200));
});

//   **Review of the loose reading** (2026-11-26). High: a closing line many letters share is no proof of reading the named one (over 400
//   letters in ~/handoff end with the same line), so the last lines count only when no other letter ends the same way. Middle: the
//   60-character tail with its marks lost passes on its own (the last lines are longer than the paste). Low: the name stands alone
//   (…-24 is not …-241), INDEX.md is not a letter, and a name that is empty when read loosely names nothing
//   **ゆるい読みの査読**（2026-11-26）。高: 多くの便が同じ結びの行で終わる（~/handoff の 400 本超）ので、その行は名を書いた便を読んだ証しにならない。
//   最後の行は、ほかの便の末尾と一致しないときだけ使う。中: 記号の落ちた 60 字の尾だけで通る（最後の行は貼った分より長い）。
//   低: 名は区切られていること（…-24 は …-241 でない）、INDEX.md は便でない、ゆるく読んで空になる名は何も名指さない
const CLOSING = "以上、確かめたことと確かめていないことは本文に書きました。";
writeFileSync(join(HL, "2026-11-20-x-to-y-same-1.md"), `# 一\n\n一つ目の便の本文。ここは尾に入らないくらい前にある。前の行も六十字の尾に入る長さ。\n${CLOSING}\n`, "utf-8");
writeFileSync(join(HL, "2026-11-20-x-to-y-same-2.md"), `# 二\n\n二つ目の便の本文で、一つ目とは違うことを書いた。前の行も六十字の尾に入る長さ。\n${CLOSING}\n`, "utf-8");
const LONG = "**本文の最後の段落は六十字を超える長さで、`code` の印と **太字** を中に含み、尾を貼るときに記号が落ちやすい形にした。`end` で終わる**";
writeFileSync(join(HL, "2026-11-20-x-to-y-long-g.md"), `# 見本 G\n\n${LONG}\n`, "utf-8");
writeFileSync(join(HL, "2026-11-20-x-to-y-n-24.md"), "# 見本 24\n\n二十四番の便の最後の行は、ほかのどの便とも違う文で終わる。\n", "utf-8");
writeFileSync(join(HL, "INDEX.md"), "# 索引\n\n索引の最後の行は、ほかのどの便とも違う文で終わっている。\n", "utf-8");
writeFileSync(join(HL, "**.md"), "# 記号だけの名\n\n記号だけの名の便の最後の行は、ほかのどの便とも違う。\n", "utf-8");
test("bell-guard: **ほかの便と同じ結びの行は、名を書いた便の尾にならない**（決まり文句で終わる便 2 本）", async () => {
  const a = await loose(`${BODY}\n便: 2026-11-20-x-to-y-same-1.md\n尾: ${CLOSING}`);
  const b = await loose(`${BODY}\n便: 2026-11-20-x-to-y-same-2.md\n尾: ${CLOSING}`);
  assert.ok([a, b].every((r) => r.out.includes('"deny"') && r.out.includes("handoff.mts")), `${a.out.slice(0, 120)} / ${b.out.slice(0, 120)}`);
});
test("bell-guard: **60 字の尾は、記号が落ちても通す**（最後の行は貼った分より長い）", async () => {
  const tail = [...LONG.replace(/\s+/gu, "")].slice(-60).join("").replace(/[*`]/gu, "");
  const r = await loose(`${BODY}\n便: 2026-11-20-x-to-y-long-g.md\n尾: ${tail}`);
  assert.ok(r.out === "" && r.rule === "tail_loose", `${r.out.slice(0, 80)} ${r.rule}`);
});
test("bell-guard: **便の名は区切られていること**（…-24 の便の尾を …-241 の名で貼っても止める）", async () => {
  const r = await loose(`${BODY}\n便: 2026-11-20-x-to-y-n-241.md\n尾: 二十四番の便の最後の行は、ほかのどの便とも違う文で終わる。`);
  assert.ok(r.out.includes('"deny"') && r.out.includes("handoff.mts"), r.out.slice(0, 200));
});
test("bell-guard: **INDEX.md は便として扱わない**", async () => {
  const r = await loose(`${BODY}\n便: INDEX.md\n尾: 索引の最後の行は、ほかのどの便とも違う文で終わっている。`);
  assert.ok(r.out.includes('"deny"') && r.out.includes("handoff.mts"), r.out.slice(0, 200));
});
test("bell-guard: **ゆるく読んで空になる名の便は、名を書いたことにならない**", async () => {
  const r = await loose(`${BODY}\n**注** 尾: 記号だけの名の便の最後の行は、ほかのどの便とも違う。`);
  assert.ok(r.out.includes('"deny"') && r.out.includes("handoff.mts"), r.out.slice(0, 200));
});

//   **Started from outside**: closing on a crash is run()'s work, not main's, so it is seen through the mouth.
//   A tool_input that is not an object crashes and closes (read as empty, it would pass an input that was closed)
//   **外から起こす**: 落ちたときに閉じるのは run() の仕事で main ではないので、口を通して見る。
//   tool_input が object でなければ落ちて閉じる（空として読むと、閉じていた入力を通す）
const outside = (d: Record<string, unknown>) =>
  spawnSync("node", [GATE], { input: JSON.stringify(d), encoding: "utf-8", env: { ...process.env, HANDOFF_DIR: HD } });
test("bell-guard: **tool_input が object でなければ、落ちて閉じる**", () => {
  const r = outside({ hook_event_name: "PreToolUse", tool_name: "SendMessage", tool_input: "x".repeat(900) });
  assert.ok(r.stdout.includes('"deny"') && r.stdout.includes("AttributeError"), r.stdout.slice(0, 200));
});
test("bell-guard: 外から起こしても（標準入力・標準出力の口）、置き場を示さない長い中身を止める", () => {
  const r = outside(payload("あ".repeat(1500)));
  assert.equal(r.status, 0, r.stderr);
  //   The reason names handoff.mts: a crash also denies, so "deny" alone would not tell the gate from the crash closing
  //   理由に handoff.mts が入る: 落ちても deny を出すので、deny だけでは門の判定と落ちたときの閉じ方を見分けられない
  assert.ok(r.stdout.includes('"deny"') && r.stdout.includes("handoff.mts") && !r.stdout.includes("AttributeError"), r.stdout.slice(0, 200));
});

//   **Leave the denominator**: passed / passed by a tail / stopped, told apart in the decision log. It reads the rows the checks above left,
//   so run alone it is red
//   **分母を残す**: 通した／尾で通した／止めた を判定の記録で区別する。上の検査が残した行を読むので、この検査だけを選んで走らせると赤になる
test("bell-guard: **通した／尾で通した／止めた を、判定の記録で区別して残す**（分母）", () => {
  const ks = new Set(readFileSync(LOG, "utf-8").split("\n").filter(Boolean).map((l) => {
    try { const x = JSON.parse(l); return x.hook === "bell-guard" ? `${x.decision}/${x.rule}` : ""; } catch { return ""; }
  }));
  assert.ok(["pass/ok", "pass/tail", "pass/tail_loose", "pass/to_parent", "deny/no_letter"].every((k) => ks.has(k)), [...ks].sort().join(", "));
});
