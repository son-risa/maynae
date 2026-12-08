# 試験と確かめ

[English](../en/tests.md)

試験は `plugins/maynae/tests/` に 29 本あります。node の試験の仕組みだけで動き、何も入れません。

## 走らせる

```
env -u NODE_TEST_CONTEXT node --test plugins/maynae/tests/*.ts
```

- `NODE_TEST_CONTEXT` を外すのは、試験の中で起こした `node --test` が外側に報告して、中の試験が落ちても終了値 0 になるのを防ぐためです。
- 門の文は言語の設定で変わります。`LANG=C LC_ALL=C` を付けて、もう一度走らせると、英語の側も確かめられます。
- GitHub では、PR のたびと `main` への push のたびに同じ命令が走ります（`.github/workflows/test.yml`）。

## 何を確かめているか

| 種類 | 試験 | 確かめること |
|---|---|---|
| 門ごと | `test_gate_<門>.ts`（22 本） | 止めるべき形で止め、通すべき形で通すこと。止めたときの文と、監査ログの行。 |
| 入口と配線 | `test_smoke.ts` | `registry.json` の script が全部在ること。受け口が素の文を注記に包むこと。cut-note の書き換え。list-guard と送る道具。 |
| 体 | `test_agents.ts` | 5 体が在り名前が file と同じこと。門番が `VERDICT:` の行を出すこと。 |
| 門の文 | `test_gate_messages.ts` | 門が呼ぶ文の鍵が、日本語と英語の組で表に在ること。差し込む名前が合っていること。この試験自身も、壊した表で赤になること。 |
| 語の file | `test_repo_words.ts` | repo ごとの語の file の読み方。読めない file はターンの終わりで止めること。 |
| 要件の表 | `test_requirements_data.ts` | 仕組みの表が配線から作った物と同じこと。どの門にも判定の行があること。表が名指す前提・判定・門・file が全部在ること。 |
| 点検器 | `test_plain_lint.ts` | 点検がそれぞれ当たること。当たらない形。 |
| 文書の対応表 | `test_doc_sources.ts` | 載った頁に en と ja が揃い、載っていない頁が無く、引いた道が在ること。ずれの道具が頁の後の commit だけを並べること。 |

## 陰性対照

止める試験だけでは、門が何でも止める形に壊れても緑のままです。なので、止める試験の隣に**同じ形で通るはずの試験**（陰性対照）を置きます。

- list-guard: 一覧に在るものは通し、同じ書き込みで一覧に無いものは止める（`test_smoke.ts` の L1）。
- plain-lint: 当たらない形を並べた試験。
- secret-guard: 人の発言にある許しの語では通り、命令の中・AI の文・自動の知らせ・前のターンにある語では通らない。

門を直したときは、直した箇所を元に戻すと、狙いの試験が赤になることも確かめます。

## 表の確かめ

[要件の表](requirements.md)は、手で書いた表と配線から作る表の 2 種類です。`test_requirements_data.ts` が、表どうし・表と門の頁・表と file の食い違いを試験のたびに見ます。表の行番号は書いたときに読んだ所で、試験は行番号までは確かめません。

## 頁と code のずれ

この `site/` の頁は、`site/doc-sources.json` に「どの頁が、どの code を説明しているか」を書いています。`node site/doc-drift.mjs` は、頁を最後に直した後に、その code に入った commit を並べます。頁を直す候補を探すための道具で、試験ではありません。
