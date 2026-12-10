// lang-guard's checks (the reply-language gate), moved from the contract test (P4: the contract test into TypeScript, 2026-10-29).
// The gate is called in the same process (its main, with stdout caught), not started as a child per payload. It reads
// MAYNAE_REPLY_LANG and MAYNAE_REPLY_LANG_OBSERVE on each call, so a check can switch them around the call.
// One check still starts it from outside, for the stdin / stdout mouth.
// The names are the contract test's names unchanged; the contract test runs this file and counts it as "TS の試験 test_gate_lang.ts: …".
// lang-guard（返事の言語の門）の検査。契約試験から移した（P4: 契約試験を TypeScript に、2026-10-29）。
// 門は入力ごとに子の process で起こさず、同じ process の中で呼ぶ（main を呼び、標準出力を拾う）。
// 門は MAYNAE_REPLY_LANG と MAYNAE_REPLY_LANG_OBSERVE を呼ぶたびに読むので、検査は呼ぶ前後で切り替えられる。
// 標準入力・標準出力の口のために、1 件だけ外から起こす。
// 名前は契約試験の名前のまま。契約試験はこの file を走らせ、「TS の試験 test_gate_lang.ts: …」として数える
//   英語の自動の知らせの直後に英語へ引きずられる癖を、機械で縛る（2026-09-30、オーナーの決め）。`MAYNAE_REPLY_LANG=ja` のときだけ働く
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

//   Start from a clean environment: no knob of the session that runs the tests leaks in / 試験を走らせる側の摘みを持ち込まない
for (const k of Object.keys(process.env)) if (/^(MAYNAE_|CLAUDE_)/.test(k) || k === "NODE_TEST_CONTEXT") delete process.env[k];

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
const GATE = join(PLUGIN, "hooks", "lang-guard.mts");

const wk = mkdtempSync(join(tmpdir(), "lg-wk-"));
process.env.MAYNAE_GUARD_LOG = join(wk, "g.jsonl");
process.env.MAYNAE_STATE_DIR = join(wk, "state");
process.env.XDG_STATE_HOME = wk;
process.env.CLAUDE_PLUGIN_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
process.env.MAYNAE_REPLY_LANG = "ja";
//   The gate's own notices are checked in Japanese, so their language is fixed too: GitHub's CI has no Japanese LANG and the notices
//   came out in English there (2026-12-03) / 門の知らせも日本語で確かめるので、文の言語も固定する（GitHub の CI には日本語の LANG が無く英語で出た）
process.env.MAYNAE_LANG = "ja";
//   **The count-only flag is left empty** (2026-09-30): with `MAYNAE_REPLY_LANG_OBSERVE=1` in the user's settings.json env, the test
//   inherited it and 4 checks of "stops" went red (on the local CI only; GitHub's CI has no such env)
//   **数えるだけの旗は空にしておく**（2026-09-30）。利用者が settings.json の env に `MAYNAE_REPLY_LANG_OBSERVE=1` を
//   置くと、試験がそれを受け継ぎ、「止める」を見る検査が 4 本赤くなった（手元の CI だけ。GitHub の CI には env が無い）
process.env.MAYNAE_REPLY_LANG_OBSERVE = "";
after(() => { rmSync(wk, { recursive: true, force: true }); });

const { main, observeKnob, headOf } = await import(GATE) as { main: (d: Record<string, unknown>) => void;
  observeKnob: (v: string | undefined, day: string, ver: string | null) => string; headOf: (t: string) => string };

/** Call the gate in this process with these env values for the call; whether it blocked
 *  この呼び出しの間だけ env をこの値にして、門をこの process で呼ぶ。止めたか */
let lastOut = "";   // what the last call wrote (a note is not a block) / 直前の呼び出しが書いたもの（知らせは block ではない）
function call(d: Record<string, unknown>, env: Record<string, string> = {}): boolean {
  const keep = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  let out = "";
  const write = process.stdout.write;
  process.stdout.write = ((s: string | Uint8Array) => { out += String(s); return true; }) as typeof process.stdout.write;
  try { main(d); } finally {
    process.stdout.write = write;
    for (const [k, v] of Object.entries(keep)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  lastOut = out;
  return out.includes("block");
}
const stop = (msg: string, env: Record<string, string> = {}) =>
  call({ hook_event_name: "Stop", stop_hook_active: false, session_id: "T-lg", last_assistant_message: msg }, env);

const EN = "This notice is about the review I already received, so there is nothing for me to do here. "
  + "I am waiting for the short CI of the fix to finish before opening the pull request.";
const JA = "この知らせは、もう受け取った査読についてのもので、対応は要りません。短い CI の終わりを待っています。".repeat(2);
const CODE = "結果です。\n```\n" + 'print("this is a long english line of code that should not count")\n'.repeat(5) + "```\n";

/** Put a transcript and call the gate. rows are (kind, text): user is the user's prompt, tool a tool's result. **One name per transcript**
 *  (the last Stop's place is kept per transcript). append=true adds to it to make the next turn
 *  会話の記録（transcript）を置いて門を呼ぶ。rows は (種類, 文)。user は利用者の発言、tool は道具の結果。
 *  **記録ごとに名前を分ける**（前の Stop の位置は、会話の記録ごとに持つ）。append で書き足して続きのターンを作る */
function turn(rows: [string, string][], last: string, name: string, append = false, env: Record<string, string> = {}): boolean {
  const t = join(wk, name + ".jsonl");
  const lines = rows.map(([k, txt]) => JSON.stringify(
    k === "user" ? { type: "user", message: { content: txt } }
      : k === "tool" ? { type: "user", message: { content: [{ type: "tool_result", content: txt }] } }
        : { type: "assistant", message: { content: [{ type: "text", text: txt }] } }) + "\n").join("");
  (append ? appendFileSync : writeFileSync)(t, lines, "utf-8");
  return call({ hook_event_name: "Stop", stop_hook_active: false, session_id: "T-lg", transcript_path: t, last_assistant_message: last }, env);
}

//   **"1" with no date counts only while the plugin version starts with 0.65** (UNDATED_LAST). This plugin is past it, so those checks run
//   the gate from a copy of the plugin tree whose plugin.json says 0.65.9 (the gate, lib/gate.mts and the message table; nothing else)
//   **日付の無い「1」は plugin の版が 0.65 で始まる間だけ数える**（UNDATED_LAST）。この plugin はその先の版なので、その検査は plugin.json が
//   0.65.9 の写しの木から門を起こす（写すのは門・lib/gate.mts・文の表だけ）
const OLD = join(wk, "plugin-0.65");
for (const [from, to] of [["hooks/lang-guard.mts", "hooks/lang-guard.mts"], ["hooks/lib/gate.mts", "hooks/lib/gate.mts"], ["data/gate_messages.json", "data/gate_messages.json"]]) {
  mkdirSync(dirname(join(OLD, to)), { recursive: true });
  copyFileSync(join(PLUGIN, from), join(OLD, to));
}
mkdirSync(join(OLD, ".claude-plugin"), { recursive: true });
writeFileSync(join(OLD, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "maynae", version: "0.65.9" }));
/** Run the 0.65.9 copy as a child with this payload and env; [blocked, what it printed] / 0.65.9 の写しを子で起こす。[止めたか, 刷った文] */
function old(d: Record<string, unknown>, env: Record<string, string>): [boolean, string] {
  const r = spawnSync("node", [join(OLD, "hooks", "lang-guard.mts")], { input: JSON.stringify(d), encoding: "utf-8", env: { ...process.env, ...env } });
  return [r.stdout.includes("block"), r.stdout];
}

//   **The last Stop's place is the boundary**: a session run by letters gets no user prompt. After the first Stop stopped English,
//   a second with only a letter's turn and Japanese added is not stopped (it does not keep stopping on old English)
//   **区切りは前の Stop の位置**: 便で動くセッションは利用者の発言が来ない。1 回目の Stop で英語を止めた後、
//   便のターン（isMeta の user）と日本語の文だけを書き足した 2 回目は止めない（古い英語で止め続けない）
test("返事の言語の門: **区切りは前の Stop の位置**（利用者の発言が来ない便のセッションで、古い英語で止め続けない。査読の指摘）", () => {
  const s1 = turn([["user", "進めてください"], ["assistant", EN]], EN, "relay");
  const s2 = turn([["assistant", JA]], JA, "relay", true);
  assert.ok(s1 && !s2, `1 回目=${s1} ／ 書き足した 2 回目=${s2}`);
});
//   **Short sentences are counted together over the turn** (each under 80 characters); **the count-only form** does not stop
//   **短い文はターンでまとめて数える**（1 本ずつは 80 文字未満）。**数えるだけの形**は止めない
test("返事の言語の門: **短い英語の文はターンでまとめて数え、数えるだけの形（OBSERVE）は止めない**", () => {
  const sh = turn([["user", "進めて"], ...Array<[string, string]>(4).fill(["assistant", "Next, I will check the record now."])], "Done.", "short");
  const ob = turn([["user", "進めて"], ["assistant", EN]], EN, "observe", false, { MAYNAE_REPLY_LANG_OBSERVE: "2099-12-31" });
  assert.ok(sh && !ob, `短い文の束=${sh} ／ 数えるだけ=${ob}`);
});
//   **The count-only knob has an end date** (2026-11-03): past the date it stops as usual and says so; "1" with no date counts only in
//   0.65 with a notice, and is read as expired from the next version. The rows keep the heads of the texts judged English
//   **数えるだけの摘みに期限**（2026-11-03）: 日付を過ぎたらふつうに止めて、そう書く。日付なしの「1」は 0.65 の間だけ数えるだけにして知らせ、
//   次の版からは期限切れと読む。判定の記録の行には、英語と判じた塊の頭を残す
test("返事の言語の門: **数えるだけの摘みは終わりの日付まで。過ぎたら止め、日付の無い「1」は 0.65 の間だけ知らせて通す。判定の記録に英語と判じた塊の頭を残す**", () => {
  const rows = () => readFileSync(process.env.MAYNAE_GUARD_LOG!, "utf-8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const past = turn([["user", "進めて"], ["assistant", EN]], EN, "knob-past", false, { MAYNAE_REPLY_LANG_OBSERVE: "2020-01-01" });
  const pastOut = lastOut;
  const ut = join(wk, "knob-undated.jsonl");
  writeFileSync(ut, [{ type: "user", message: { content: "進めて" } }, { type: "assistant", message: { content: [{ type: "text", text: EN }] } }]
    .map((x) => JSON.stringify(x) + "\n").join(""), "utf-8");
  const [und, undOut] = old({ hook_event_name: "Stop", stop_hook_active: false, session_id: "T-lg", transcript_path: ut, last_assistant_message: EN },
    { MAYNAE_REPLY_LANG_OBSERVE: "1" });
  const last = rows().filter((r) => r.hook === "lang-guard").slice(-2);
  assert.ok(past && pastOut.includes("2020-01-01"), `過ぎた日付=${past} ／ ${pastOut.slice(0, 120)}`);
  assert.ok(!und && undOut.includes("systemMessage") && undOut.includes("YYYY-MM-DD"), `日付なし=${und} ／ ${undOut.slice(0, 120)}`);
  assert.deepEqual(last.map((r) => [r.decision, r.rule]), [["deny", "english"], ["note", "english_observed"]]);
  assert.ok(last.every((r) => Array.isArray(r.heads) && r.heads[0] === EN.slice(0, 40)), JSON.stringify(last.map((r) => r.heads)));
  //   past 0.65 (this plugin), the same "1" is read as expired: it stops and says so / 0.65 の先（この plugin）では同じ「1」は期限切れ: 止めて、そう書く
  const now = turn([["user", "進めて"], ["assistant", EN]], EN, "knob-undated-now", false, { MAYNAE_REPLY_LANG_OBSERVE: "1" });
  assert.ok(now && lastOut.includes("block") && lastOut.includes("MAYNAE_REPLY_LANG_OBSERVE"), `この版の日付なし=${now} ／ ${lastOut.slice(0, 160)}`);
  assert.equal(observeKnob("1", "2026-11-03", "0.65.9"), "undated");
  assert.equal(observeKnob("1", "2026-11-03", "0.66.0"), "expired");
  assert.equal(observeKnob("1", "2026-11-03", null), "expired");
  assert.equal(observeKnob("2026-11-03", "2026-11-03", "0.66.0"), "on");
  assert.equal(observeKnob("2026-11-02", "2026-11-03", "0.66.0"), "expired");
  assert.equal(observeKnob(undefined, "2026-11-03", "0.65.0"), "off");
  assert.equal(observeKnob("1", "2026-11-03", "0.650.0"), "expired");   // the version is compared by its parts (#250 review) / 版は区切りごとに比べる
});
//   **The heads hide keys and keep the bundle of short texts** (#250 review): a head is not kept raw, and the short texts counted together
//   leave their own head
//   **頭は鍵を伏せ、短い文の束の頭も残す**（#250 の査読）: 頭を生で残さない。まとめて数えた短い文にも頭を残す
test("返事の言語の門: **判定の記録の頭は鍵や token を伏せ、まとめて数えた短い文の束にも頭を残す**", () => {
  const rows = () => readFileSync(process.env.MAYNAE_GUARD_LOG!, "utf-8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const KEY = "export ANTHROPIC_API_KEY=sk-ant-api03-AbCdEfGhIjKlMnOpQrSt and then I will run the release checks for this branch again.";
  turn([["user", "進めて"], ["assistant", KEY]], KEY, "head-key");
  const key = rows().filter((r) => r.hook === "lang-guard").at(-1);
  //   One short line carries an `=` value: the bundle's head must go through headOf too (0.65.1 review, medium 3)
  //   短い文の 1 つに `=` の値を入れる: 束の頭も headOf を通ること（0.65.1 の査読の中 3）
  turn([["user", "進めて"], ...Array<[string, string]>(3).fill(["assistant", "Next, I will check the record now."]),
    ["assistant", "Then set FOO=qwerty in the env."]], "Done.", "head-short");
  const sh = rows().filter((r) => r.hook === "lang-guard").at(-1);
  assert.ok(Array.isArray(key.heads) && key.heads.length === 1 && !JSON.stringify(key.heads).includes("sk-ant"), JSON.stringify(key.heads));
  assert.ok(Array.isArray(sh.heads) && sh.heads.some((h: string) => h.startsWith("Next, I will check the record now. /")), JSON.stringify(sh.heads));
  assert.ok(!JSON.stringify(sh.heads).includes("qwerty"), JSON.stringify(sh.heads));
});
//   **Each hiding rule on its own** (0.65.1 review, medium 2 and 3): every input below is hidden by one rule only, so taking any rule out
//   turns one line red / **伏せる決まりを 1 つずつ**（0.65.1 の査読の中 2・中 3）: 下の入力は、どれも 1 つの決まりだけで伏せる。
//   どの決まりを外しても、どれかの行が赤になる
test("返事の言語の門: **判定の記録の頭は、秘密の名前の後・字と数字の混ざった語・全角・16 字以上・`=` の値を、それぞれ伏せる**", () => {
  const cases: [string, string][] = [
    ["Please note the password: hunter is set", "hunter"],          // only the secret's name / 秘密の名前だけ
    ["Here is admin:SuperSecret99 for the box", "SuperSecret99"],     // only letters and digits mixed / 字と数字の混ざりだけ
    ["The code ＡＢＣＤＥＦＧＨ was sent", "ＡＢＣＤＥＦＧＨ"],           // only full width / 全角だけ
    ["Use AbCdEfGhIjKlMnOp as the label", "AbCdEfGhIjKlMnOp"],       // only the 16 run (no digit) / 16 字だけ（数字なし）
    ["Then export FOO=qwerty and go", "qwerty"],                     // only the `=` value / `=` の値だけ
  ];
  for (const [t, secret] of cases) assert.ok(!headOf(t).includes(secret), `${t} → ${headOf(t)}`);
  //   A second word after the name (0.65.1 second review, medium 2): two names in a row, and one word between the name and the value
  //   名前の後の 2 語目（0.65.1 の 2 回目の査読の中 2）: 名前が 2 つ並ぶ形と、名前と値の間に 1 語入る形
  for (const [t, secret] of [["Send Authorization: Bearer qwertyuiopasd now", "qwertyuiopasd"], ["I think the password is hunter ok", "hunter"]])
    assert.ok(!headOf(t).includes(secret), `${t} → ${headOf(t)}`);
  //   A lower-case passphrase of 16 or more is hidden too (the owner's decision 11-05: safety over readability) / 小文字だけの 16 字以上の合言葉も伏せる
  assert.ok(!headOf("Use correcthorsebatterystaple now").includes("correcthorse"), headOf("Use correcthorsebatterystaple now"));
  assert.ok(headOf("Then run the tests").startsWith("Then run the tests"), headOf("Then run the tests"));
});
//   **English in between counts too** (2026-09-30 measure: of the last 400, 122 were all English, mostly reports in between)
//   **合間の英語も数える**（2026-09-30 の実測: 直近 400 本のうち 122 本が英語ばかりで、ほとんど合間の報告だった）
test("返事の言語の門: **そのターンの合間の文が英語なら、最後の返事が日本語でも止める**（利用者の最後の発言より前の文は数えない）", () => {
  const mid = turn([["user", "進めてください"], ["assistant", EN], ["tool", "ok"], ["assistant", JA]], JA, "mid");
  const before = turn([["assistant", EN], ["user", "日本語で"], ["assistant", JA]], JA, "before");
  assert.ok(mid && !before, `合間が英語=${mid} ／ 前のターンが英語=${before}`);
});
test("返事の言語の門: **英語ばかりの返事は止め、日本語の返事は通す**", () => {
  const en = stop(EN), ja = stop(JA);
  assert.ok(en && !ja, `en=${en} ja=${ja}`);
});
//   **Chinese** (2026-11-18, the user's request through another machine's session): kanji count as Japanese, so a Simplified Chinese
//   text passed. The sentence is the real one seen there (between browser tools, 11-18)
//   **中国語**（2026-11-18、別の機械の会話を通した利用者の頼み）: 漢字を日本語に数えるので、簡体字の文が通っていた。文はそこで出た実物
const CN = "我在 6 个画面中统计了英文的数量，共 11 条，与前两次观察一致。";
test("返事の言語の門: **中国語の文は止め、仮名のある日本語・漢字だけの短い見出し・日本語の中の中国語の引用は通す**", () => {
  const cn = stop(CN);
  const why = lastOut;
  const ja = stop(JA);
  const heads = stop("## 本番\n\n済み\n\n| 仕事 | 状態 |\n|---|---|\n| 改名 | 済み |");
  const quoted = stop(`別の機械の会話で「${CN}」という文が出ました。日本語で書き直させます。`);
  const code = stop("結果です。\n```\n// 我在画面中统计了英文的数量与前两次观察一致\n```\n");
  assert.ok(cn && why.includes("中国語") && !ja && !heads && !quoted && !code,
    `中国語=${cn}（${why.slice(0, 60)}） ／ 日本語=${ja} ／ 見出し=${heads} ／ 引用=${quoted} ／ コードの中=${code}`);
});
test("返事の言語の門: **合間の短い中国語の文も、最後が日本語でもターンの終わりで止める。`allow LANG` と数えるだけの摘みでは止めない**", () => {
  const mid = turn([["user", "進めてください"], ["assistant", CN], ["tool", "ok"], ["assistant", JA]], JA, "cn-mid");
  const allowed = stop(CN + " allow LANG");
  const observed = stop(CN, { MAYNAE_REPLY_LANG_OBSERVE: "2999-12-31" });
  assert.ok(mid && !allowed && !observed, `合間=${mid} ／ allow=${allowed} ／ 数えるだけ=${observed}`);
});
//   Review of ac864779: a kanji-only Japanese table stopped, a sentence sliding from Japanese into Chinese passed, CN_MIN and the bundle of short
//   texts were not bound by any test, and the undated knob was silent for Chinese / ac864779 の査読: 漢字だけの日本語の表が止まり、日本語から中国語へ
//   滑る文が通り、CN_MIN と短い文の束はどの試験も縛っておらず、日付の無い摘みは中国語のとき黙っていた
test("返事の言語の門: **漢字だけの日本語の表・並び・報告は通し、日本語から中国語へ滑る文と、短い中国語の束は止める。CN_MIN は境目**", () => {
  const table = stop("| 項目 | 状態 |\n|---|---|\n| 契約試験 | 合格 |\n| 壊した形で確かめる試験 | 全件合格 |\n\n担当: 山田太郎、佐藤花子、鈴木一郎\n\n差分: 5 file、追加 106 行、削除 4 行。試験 18/18 合格。");
  const slide = stop("確認しました。接下来我将检查这些规则是否正确。");
  const bundle = turn([["user", "進めてください"], ["assistant", "好的，我来检查一下。"], ["tool", "ok"], ["assistant", "马上开始。"], ["tool", "ok"]], "完了しました。", "cn-bundle");
  //   one Chinese-only character (检) and no kana: 9 kanji pass, 10 stop / 中国語だけの字が 1 つで仮名が無い: 漢字 9 字は通り、10 字は止める
  const nine = stop("检査項目全件合格確");
  const ten = stop("检査項目全件合格確認");
  //   re-review of f7b2724b: Chinese with characters outside the first list passed, Traditional too / f7b2724b の再査読: 最初の一覧に無い字の中国語・繁体字が通った
  const more = ["已完成所有画面的英文数量记录。", "接下来我将截图并记录结果。", "我在六個畫面中統計了英文的數量，與前兩次觀察一致。"].map((m) => stop(m));
  assert.deepEqual(more, [true, true, true]);
  //   2026-11-18: the characters listed as examples between middle dots in brackets stopped a Japanese reply /
  //   2026-11-18: 括弧の中に中黒で並べた例の字で、日本語の返事が止まった
  const listed = stop("- **止める形**: 中国語でしか書かない字（这・们・统・计 など）が 2 字以上ある文は、仮名が混ざっていても止めます。");
  const listed2 = stop("繁体字の畫・數・兩・觀 も一覧に入れました。");
  assert.ok(!listed && !listed2, `例示=${listed} ／ 繁体字の例示=${listed2}`);
  assert.ok(!table && slide && bundle && !nine && ten, `表=${table} ／ 滑る=${slide} ／ 束=${bundle} ／ 9 字=${nine} ／ 10 字=${ten}`);
});
test("返事の言語の門: **日付の無い「1」の摘みは、中国語のときも知らせて通す**", () => {
  const [und, out] = old({ hook_event_name: "Stop", stop_hook_active: false, session_id: "T-lg", last_assistant_message: CN }, { MAYNAE_REPLY_LANG_OBSERVE: "1" });
  assert.ok(!und && out.includes("systemMessage") && out.includes("中国語") && out.includes("YYYY-MM-DD"), `日付なし=${und} ／ ${out.slice(0, 160)}`);
});
test("返事の言語の門: **道具の後、合間の文が中国語なら（短くても）止めずに知らせる**", () => {
  const t = join(wk, "cn-between.jsonl");
  writeFileSync(t, [JSON.stringify({ type: "user", message: { content: "進めてください" } }),
    JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: CN }] } }),
    JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", content: "ok" }] } })].join("\n") + "\n", "utf-8");
  call({ hook_event_name: "PostToolUse", session_id: "T-lg", tool_name: "Bash", transcript_path: t });
  assert.ok(lastOut.includes("中国語") && lastOut.includes("PostToolUse") && !lastOut.includes("block"), lastOut.slice(0, 160));
});
test("返事の言語の門: **コードの塊は数えない**（日本語の返事に英語のコードを貼っただけで止めない）", () => {
  assert.ok(!stop(CODE));
});
test("返事の言語の門: **`allow LANG` と書けば通す**（利用者が英語を頼んだとき）", () => {
  assert.ok(!stop(EN + " allow LANG"));
});
test("返事の言語の門: **返事が空なら見ない**（止めない）", () => {
  assert.ok(!stop(""));
});
test("返事の言語の門: **`MAYNAE_REPLY_LANG=ja` が無ければ働かず、短い返事は見ない**（配る物に言語を決め打ちしない）", () => {
  const off = stop(EN, { MAYNAE_REPLY_LANG: "" }), short = stop("OK, done.");
  assert.ok(!off && !short, `off=${off} short=${short}`);
});

//   **Between tools, noted without stopping** (2026-11-03, the owner's decision (a) and (b)): the Stop alone came too late in a long turn,
//   and the descriptions of tools were not read at all
//   **道具の合間は、止めずに知らせる**（2026-11-03、オーナーの決め (a)(b)）。長いターンでは Stop だけでは遅く、道具の説明は読んでいなかった
const desc = (description: unknown, env: Record<string, string> = {}): string => {
  call({ hook_event_name: "PreToolUse", session_id: "T-lg", tool_name: "Bash", tool_input: { command: "ls", description } }, env);
  return lastOut;
};
test("返事の言語の門: **道具の説明が英語なら、道具の前に止めずに知らせる**（日本語・短い・無い説明と、門が切れているときは何も出さない）", () => {
  const en = desc("Check whether the night inspection is running"), ja = desc("夜の点検が走っているかを見る");
  const short = desc("List files"), none = desc(undefined), off = desc("Check whether the night inspection is running", { MAYNAE_REPLY_LANG: "" });
  const told = en.includes("additionalContext") && en.includes("PreToolUse") && !en.includes("block");
  assert.ok(told && !ja && !short && !none && !off, `en=${en.slice(0, 120)} ja=${ja} short=${short} none=${none} off=${off}`);
});
test("返事の言語の門: **道具の後、前に見た後の合間の文が英語なら知らせ、見た所は 2 度知らせない。ターンの終わりはこれまでどおり止める**", () => {
  const t = join(wk, "between.jsonl");
  const after = (rows: [string, string][]): string => {
    appendFileSync(t, rows.map(([k, txt]) => JSON.stringify(k === "tool"
      ? { type: "user", message: { content: [{ type: "tool_result", content: txt }] } }
      : { type: "assistant", message: { content: [{ type: "text", text: txt }] } }) + "\n").join(""), "utf-8");
    call({ hook_event_name: "PostToolUse", session_id: "T-lg", tool_name: "Bash", transcript_path: t });
    return lastOut;
  };
  writeFileSync(t, JSON.stringify({ type: "user", message: { content: "進めてください" } }) + "\n", "utf-8");
  const en = after([["assistant", EN], ["tool", "ok"]]);
  const again = after([["tool", "ok"]]);
  const ja = after([["assistant", JA], ["tool", "ok"]]);
  const end = call({ hook_event_name: "Stop", stop_hook_active: false, session_id: "T-lg", transcript_path: t, last_assistant_message: JA });
  const told = en.includes("additionalContext") && en.includes("PostToolUse") && !en.includes("block");
  assert.ok(told && !again && !ja && end, `英語=${en.slice(0, 120)} ／ 2 度目=${again} ／ 日本語=${ja} ／ 終わり=${end}`);
});
//   2026-12-06, the user: "it keeps turning English". The note after a tool was not enough, so the next tool is stopped once /
//   2026-12-06、利用者「ちょくちょく英語になる」。道具の後の知らせだけでは足りず、次の道具を 1 回止める
test("返事の言語の門: **合間の文が英語なら、次の道具を 1 回だけ止め、2 回目は通す**（子の体の道具・日本語・allow LANG では止めず、ターンの終わりの後へ持ち越さない）", () => {
  const mk = (name: string) => {
    const t = join(wk, name + ".jsonl");
    writeFileSync(t, JSON.stringify({ type: "user", message: { content: "進めてください" } }) + "\n", "utf-8");
    const write = (rows: [string, string][]) => appendFileSync(t, rows.map(([k, txt]) => JSON.stringify(k === "tool"
      ? { type: "user", message: { content: [{ type: "tool_result", content: txt }] } }
      : { type: "assistant", message: { content: [{ type: "text", text: txt }] } }) + "\n").join(""), "utf-8");
    const post = (rows: [string, string][]) => { write(rows); call({ hook_event_name: "PostToolUse", session_id: "T-lg", tool_name: "Bash", transcript_path: t }); };
    const pre = (extra: Record<string, unknown> = {}): boolean => {
      call({ hook_event_name: "PreToolUse", session_id: "T-lg", tool_name: "Bash", transcript_path: t, tool_input: { command: "ls" }, ...extra });
      return lastOut.includes('"permissionDecision":"deny"');
    };
    const stop = (msg: string) => { write([["assistant", msg]]); call({ hook_event_name: "Stop", stop_hook_active: false, session_id: "T-lg", transcript_path: t, last_assistant_message: msg }); };
    return { post, pre, stop };
  };
  const a = mk("held");
  a.post([["assistant", EN], ["tool", "ok"]]);
  const first = a.pre(), second = a.pre();
  const b = mk("held-ja");
  b.post([["assistant", JA], ["tool", "ok"]]);
  const ja = b.pre();
  const c = mk("held-allow");
  c.post([["assistant", EN + " allow LANG"], ["tool", "ok"]]);
  const allow = c.pre();
  const e = mk("held-agent");
  e.post([["assistant", EN], ["tool", "ok"]]);
  const sub = e.pre({ agent_id: "a1" }), parent = e.pre();
  const f = mk("held-stop");
  f.post([["assistant", EN], ["tool", "ok"]]);
  f.stop(JA);
  const nextTurn = f.pre();
  assert.ok(first && !second, `1 回目=${first} ／ 2 回目=${second}`);
  assert.ok(!ja && !allow, `日本語=${ja} ／ allow LANG=${allow}`);
  assert.ok(!sub && parent, `子の体=${sub} ／ その後の親=${parent}`);
  assert.ok(!nextTurn, `ターンの終わりの後=${nextTurn}`);
});

//   #250 review: the place read between tools (a subagent's tool, the last Stop, allow LANG, short texts)
//   #250 の査読: 道具の合間に読む位置（子の体の道具・前の Stop・allow LANG・短い文）
test("返事の言語の門: **道具の後の知らせは、子の体の道具では読まず、前の Stop より前を読まず、`allow LANG` で消え、短い文は次と合わせて読む**", () => {
  const mk = (name: string): ((rows: [string, string][], extra?: Record<string, unknown>) => string) => {
    const t = join(wk, name + ".jsonl");
    writeFileSync(t, JSON.stringify({ type: "user", message: { content: "進めてください" } }) + "\n", "utf-8");
    return (rows, extra = {}) => {
      appendFileSync(t, rows.map(([k, txt]) => JSON.stringify(k === "tool"
        ? { type: "user", message: { content: [{ type: "tool_result", content: txt }] } }
        : { type: "assistant", message: { content: [{ type: "text", text: txt }] } }) + "\n").join(""), "utf-8");
      if (extra.stop) call({ hook_event_name: "Stop", stop_hook_active: false, session_id: "T-lg", transcript_path: t, last_assistant_message: rows.at(-1)![1] });
      else call({ hook_event_name: "PostToolUse", session_id: "T-lg", tool_name: "Bash", transcript_path: t, ...extra });
      return extra.stop ? "" : lastOut;
    };
  };
  const ag = mk("mid-agent");
  const sub = ag([["assistant", EN], ["tool", "ok"]], { agent_id: "a1" });
  const parent = ag([["tool", "ok"]]);
  const st = mk("mid-stop");
  st([["assistant", EN]], { stop: true });
  const afterStop = st([["tool", "ok"]]);
  const al = mk("mid-allow");
  const allow = al([["assistant", EN + " allow LANG"], ["tool", "ok"]]);
  const sh = mk("mid-short");
  const s1 = sh([["assistant", "Let me read the file first."], ["tool", "ok"]]);
  const s2 = sh([["assistant", "Now I will check the decision log rows."], ["tool", "ok"]]);
  assert.ok(!sub && parent.includes("additionalContext"), `体=${sub} ／ 親=${parent.slice(0, 80)}`);
  assert.ok(!afterStop && !allow, `前の Stop の後=${afterStop} ／ allow LANG=${allow}`);
  assert.ok(!s1 && s2.includes("additionalContext"), `短い 1 本目=${s1} ／ 2 本目と合わせて=${s2.slice(0, 80)}`);
});

//   **From outside, through the mouth** (stdin in, stdout out, started by node as Claude Code starts it)
//   **外から、口を通して**（標準入力から入れ、標準出力から出す。Claude Code と同じく node で起こす）
test("返事の言語の門: 外から起こしても（標準入力・標準出力の口）、英語ばかりの返事を止める", () => {
  const r = spawnSync("node", [GATE], {
    input: JSON.stringify({ hook_event_name: "Stop", stop_hook_active: false, session_id: "T-lgo", last_assistant_message: EN }),
    encoding: "utf-8", env: { ...process.env },
  });
  assert.equal(r.status, 0, r.stderr);
  //   A crash also blocks on Stop, so look at the reason too: it names the language rule, not a crash
  //   落ちても Stop では block を出すので、理由も見る（落ちた文ではなく、言語の決まりの文）
  let why = "";
  try { const o = JSON.parse(r.stdout); why = o.decision === "block" ? String(o.reason ?? "") : ""; } catch { /* empty / 空 */ }
  assert.ok(why && !/Error|crash|落ち/u.test(why), `stdout=${r.stdout.slice(0, 160)}`);
});
