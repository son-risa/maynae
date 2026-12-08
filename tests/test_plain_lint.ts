// The plain-writing checker (bin/plain-lint.mjs): each check finds its form, and leaves the forms it must not report.
// 分かりやすさの点検器（bin/plain-lint.mjs）: どの点検も自分の形を見つけ、当ててはいけない形は当てない。
//   node --test tests/test_plain_lint.ts   (Node 22.18 or later: type stripping)
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
// @ts-ignore: a plain JavaScript module without type declarations ／ 型の宣言の無い素の JavaScript
import { plainLint, proseLen, proseWords, mediumOf } from "../dist/claude-code/bin/plain-lint.mjs";

const BIN = join(import.meta.dirname, "..", "dist", "claude-code", "bin", "plain-lint.mjs");
type F = { rule: string; line: number; match: string };
const rules = (t: string, opts = {}) => (plainLint(t, opts).findings as F[]).map((f) => f.rule);
const ids = (t: string, opts = {}) => [...new Set(rules(t, opts))].sort();

test("undefined internal names: hit, except with a parenthetical, paths, file names, env vars and code blocks", () => {
  assert.deepEqual(rules("操作 `app.feature.flag` も残る"), ["internal_id"]);
  assert.deepEqual(rules("`app.feature.flag`（AI の役のオン・オフ）も残る"), [], "a parenthetical right after");
  assert.deepEqual(rules("道は `src/lib/plain-lint.mjs`"), [], "a path");
  assert.deepEqual(rules("`test_plain_lint.ts` を走らせる"), [], "a file name");
  assert.deepEqual(rules("`XDG_STATE_HOME` を設定する"), [], "an environment variable");
  assert.deepEqual(rules("```\n`a.b_c` は例\n```"), [], "inside a code block");
});

test("internal numbers and abbreviations: hit on first use, skip well-known names, code spans and a parenthetical", () => {
  assert.deepEqual(rules("票 TKT-42 で決めた"), ["internal_number"]);
  assert.deepEqual(rules("票 TKT-42（受付の締め切りの件）で決めた"), [], "a parenthetical right after");
  assert.deepEqual(rules("文字コードは UTF-8、ハッシュは SHA-256"), [], "well-known names of the same shape");
  assert.deepEqual(rules("ABCTKT-42 は語の途中"), [], "not inside a word");
  assert.deepEqual(rules("`TKT-42` はコード片"), [], "inside a code span");
  assert.deepEqual(rules("CI が通りました"), ["undefined_abbrev"]);
  assert.deepEqual(rules("CI（自動の試験）が通りました。次も CI を回す"), [], "defined on first use, not reported again");
  assert.deepEqual(rules("PC と PDF を送ります"), [], "well-known abbreviations");
  assert.deepEqual(rules("The ETL job ran. The ETL job ran again."), ["undefined_abbrev"], "once per document");
  assert.deepEqual(rules("Set `MAYNAE_LANG` or LC_ALL"), [], "env vars are not abbreviations");
});

test("long sentences: count each sentence and table cell; English splits at '. '; paths, URLs and hashes do not count", () => {
  assert.deepEqual(rules("あ".repeat(121)), ["long_sentence"]);
  assert.deepEqual(rules("あ".repeat(120)), []);
  assert.deepEqual(rules(`| ${"あ".repeat(100)} | ${"い".repeat(100)} |`), [], "a table cell is its own sentence");
  const en = Array.from({ length: 4 }, () => "This sentence is short enough to read at once").join(". ") + ".";
  assert.deepEqual(rules(en), [], "four English sentences are not one");
  //   English is measured in words, not characters / 英語は字でなく語で測る
  const words = (n: number) => Array.from({ length: n }, (_, k) => "word" + k).join(" ");
  assert.deepEqual(rules(words(35)), [], "35 English words pass, though far over 120 characters");
  assert.deepEqual(rules(words(36)), ["long_sentence_words"]);
  assert.deepEqual(rules("あ".repeat(115) + " word"), [], "a sentence with Japanese is still measured in characters");
  assert.deepEqual(rules("あ " + words(40)), ["long_sentence"], "Japanese plus many English words: characters, over 120");
  assert.equal(proseWords("see https://example.com/a/b and 7bce878 now"), 3);
  assert.equal(proseLen("道は /opt/tools/plain/src/lib/check.mjs です"), [..."道は  です"].length);
  assert.equal(proseLen("https://example.com/a/b/c と 7bce878"), [..."と"].length);
});

test("writer's history and questions without choices", () => {
  assert.deepEqual(rules("前回の説明には誤りがありました。"), ["writer_history"]);
  assert.deepEqual(rules("第 3 版で直した"), ["writer_history"]);
  assert.deepEqual(rules("第 2.1 版で直した"), ["writer_history"]);
  assert.deepEqual(rules("前回お送りした資料から改訂しました。"), ["writer_history"]);
  assert.deepEqual(rules("受信箱の同期は、前回のあとに新着が無ければ止まる。"), [], "the previous run of a system");
  assert.deepEqual(rules("この件について、ご判断ください。"), ["unanswerable"]);
  assert.deepEqual(rules("公開の日をどうしますか？"), ["unanswerable"]);
  assert.deepEqual(rules("(a) 出す (b) 出さない\nおすすめは (a) です。\nどちらにするか、ご判断ください。"), [], "choices nearby");
  assert.deepEqual(rules("案 A と案 B があります。いかがでしょうか。"), [], "named options nearby");
});

test("wording that shifts the meaning: nominalized verbs, machines that notice, 効く in a verdict", () => {
  assert.deepEqual(rules("門の確かめを通る。"), ["nominalized_verb"]);
  assert.deepEqual(rules("入るたびの確かめを思わせない。"), ["nominalized_verb"]);
  assert.deepEqual(rules("書類の見直しを行ってから送る。"), ["nominalized_verb"]);
  assert.deepEqual(rules("「門の確かめを通る」でなく、誰が何をするかを書く。"), [], "quoted in 「」");
  assert.deepEqual(rules("試験がその誤りに気づいて失敗する。"), ["machine_notices"]);
  assert.deepEqual(rules("読み手が誤りに気づく。"), [], "a person may notice");
  assert.deepEqual(rules("試験の文に「気づく」を使わない。"), [], "quoted in 「」");
  assert.deepEqual(rules("判定の欄は効く／効かないで答える。"), ["kiku_verdict"]);
  assert.deepEqual(rules("この薬はよく効く。"), [], "not a verdict sentence");
});

test("checks for a medium: only with --medium; Markdown, symbols, line length, a mail's subject and closing", () => {
  const md = "**お元気ですか**\n- 先日は→ありがとう";
  assert.deepEqual(ids(md), [], "no medium, no medium checks");
  assert.deepEqual(ids(md, { medium: "handwritten" }), ["markdown", "symbol"]);
  assert.deepEqual(ids(md, { medium: "word" }), ["markdown"], "Word does not check symbols");
  assert.deepEqual(ids("あ".repeat(41), { medium: "handwritten" }), ["line_len"]);
  assert.deepEqual(ids("あ".repeat(40), { medium: "handwritten" }), []);
  assert.deepEqual(ids("お世話になります。\n本文です。", { medium: "mail" }), ["mail_closing", "mail_subject"]);
  assert.deepEqual(ids("件名: ご案内\nお世話になります。\nよろしくお願いします。", { medium: "mail" }), []);
  assert.deepEqual(ids("Subject: Notice\nHello.\nBest regards,", { medium: "mail" }), []);
  assert.equal(mediumOf("メール"), "mail");
  assert.equal(mediumOf("手書き"), "handwritten");
  assert.equal(mediumOf("fax"), null);
});

test("coverage: prose lines with no Japanese are counted; table rules, URLs and code blocks are not", () => {
  const r = plainLint("日本語の行\nAn English line\n|---|---|\nhttps://example.com/x\n```\ncode line\n```\n");
  assert.equal(r.noJapanese, 1);
  assert.equal(r.read, 4);
});

test("the entry: reads files, prints one line per finding, exit code 0; no file or an unknown medium is 2", () => {
  const dir = mkdtempSync(join(tmpdir(), "plain-lint-"));
  try {
    const p = join(dir, "d.md");
    writeFileSync(p, "前回の説明\n試験が気づく。\n");
    const r = spawnSync(process.execPath, [BIN, "--json", p], { encoding: "utf-8" });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout).map((x: F) => [x.line, x.rule]), [[1, "writer_history"], [2, "machine_notices"]]);
    const m = spawnSync(process.execPath, [BIN, "--json", "--medium=mail", p], { encoding: "utf-8" });
    assert.equal(m.status, 0, m.stderr);
    assert.ok(JSON.parse(m.stdout).some((x: F) => x.rule === "mail_subject"));
    const text = spawnSync(process.execPath, [BIN, p], { encoding: "utf-8", env: { ...process.env, MAYNAE_LANG: "en" } });
    assert.match(text.stdout, /2 candidates in 1 file/);
    const none = spawnSync(process.execPath, [BIN], { encoding: "utf-8" });
    assert.equal(none.status, 2, "no file: usage and 2");
    const bad = spawnSync(process.execPath, [BIN, "--medium", "fax", p], { encoding: "utf-8" });
    assert.equal(bad.status, 2, "unknown medium: 2");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
