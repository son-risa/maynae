# progress-note

[English](progress-note.md) · [門の一覧](README_ja.md)

## 守るもの
人が進み具合を聞いたとき、スキル `report-manners` の形で答えるよう Claude に一言伝えます。何も止めません。

## 動くとき
| 行事 | 道具 | 役 |
|---|---|---|
| UserPromptSubmit | — | 数える |

## 止める・知らせる条件
- 知らせます（`noted`）: 人が打った文に、`進捗`・`進み具合`・`何分`・`進めてください`・`合流まで` のどれかがあるとき。門は Claude 向けの一言（additionalContext）を足します。語は日本語だけです。英語で「how is it going?」と聞いても当たりません。
- 読むのは人が打った文だけです。貼り付けた文・システムの知らせ・作業の知らせは先に外します。slash command なら、命令の名前の後ろの引数だけを読みます。
- 知らせます（`plans_noted`、または `noted` に `plans` の数）: 打った文が、どれだけかかるか・短く速くする方法を聞いていて（`進捗`・`進み具合`・`何分`・`何時間`・`何日`・`短く`・`半分`・`速く`・`早く`・`見積`・`how long`・`shorter`・`faster`・`estimate`）、repo が計画の file に計画を並べているとき。一言に、計画ごとの決めの節（全部で 1,500 字まで）を入れ、見積もりや案をその決めから始めるよう頼みます。この語では報告の形は求めません。
- 計画の file は `.maynae/plans.json`（または `MAYNAE_PLANS_FILES` の名前）で、作業の folder から repo の根まで上って探します: `{"plans": [{"name": "P4", "source": "docs/plan.md", "decisions": "## 決め"}]}`。`source` は `~/` で始めてよく、相対なら計画の file が見つかった folder から読みます。節は `decisions` と同じ行から、同じかより上の段の次の見出しの前までです。計画の file が読めない・見出しが無いときは一言にそう書き、止めません。
- 毎ターン、語があったかどうかを「ターンの印」に書きます。Stop の門 [progress-guard](progress-guard_ja.md) がこの印を読みます。

## 通る道
止めないので、通る道は要りません。

## 設定
| 変数 | 既定 | 意味 |
|---|---|---|
| `MAYNAE_BRAND` | `maynae` | 一言の頭に出す名前。 |
| `MAYNAE_PLANS_FILES` | — | ほかの計画の file の名前。カンマ区切り、folder からの相対（`..` は捨てる）。 |

## 止めたときの文の例（差し込む一言）
> maynae progress-note: 利用者が進み具合を聞いたか、進めている作業と同じことを頼みました。skill の report-manners の形で返してください。1 行目は「進めています。いまは○○を待っています（あと約 N 分）」。続けて、仕事ごとに 状態・残り分数・根拠（1 行）の表を付けます。…

## 頼っている前提
- 見える物 `P-PROMPT`: UserPromptSubmit の `prompt` に人の文が載る。貼り付けた文・システムの知らせ・作業の知らせは、それぞれのタグに入る。（コードの註による）
- 打てる手 `P-ADDCONTEXT`: hook の `additionalContext` は、次の文の前にモデルに届く。（確かめていない）

## 届かない所
- 英語の問いや、日本語の 5 語以外の言い方の問い。
- 貼り付けた文の中の問い、ほかの会話や知らせからの問い（わざと外す）。

## 記録の置き場
- 判定の記録 `<state>/guard.jsonl`。枝: `noted`・`no_words`・`note_failed`（確かめが落ちた。何も出さない）。
- ターンの印 `<state>/progress-note/<会話・記録・agent の id>.json`（`{"asked": …, "word": …}`）。毎ターン書き直します。
