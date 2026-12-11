# compact-note

[English](compact-note.md) · [門の一覧](README_ja.md)

## 守るもの
会話の圧縮は、会話をまとめの文に置き換えます。そのとき細かいことが消えます。この門は、圧縮の前に仕事の状態を書き置きに残し、圧縮の後に Claude に読み直させます。何も止めません。

## 動くとき
| 行事 | 道具 | 役 |
|---|---|---|
| PreCompact | — | 数える |
| SessionStart | — | 数える |

## 止める・知らせる条件
- PreCompact で書き置きを書きます（`wrote`）。中身は、時刻・きっかけ・作業の folder・git の枝と HEAD の頭・触れた引き継ぎの文書（`~/handoff/*.md` か `HANDOFF_DIR` の folder）5 件まで・最近書いた file（Write・Edit・NotebookEdit）20 件まで・人自身の最近の発言 10 件まで（1 件 600 字まで）です。書けなくても、圧縮は止めません（`write_failed`）。
- repo が計画の file に計画を並べていれば（[progress-note](progress-note_ja.md) を参照）、計画ごとの決めの節（1 つ 600 字まで）も書き置きに載せます。圧縮の後の 2,000 字の切りで落ちないよう、引き継ぎの文書の前、頭の近くに置きます。
- 写すのは人自身の言葉だけです。道具の結果・システムの知らせ・作業の知らせ・ほかの会話からの便り・命令の出力・圧縮のまとめは外します。
- 機密は写しません。[secret-guard](secret-guard_ja.md) が機密と見る名前は伏せます。鍵の値らしい形（`sk-…`・`ghp_…`・`AKIA…`・秘密鍵の頭の行・`token=…` など）を含む発言は丸ごと落とします。機密の判定を読み込めないときは、発言も道も写しません。
- 圧縮の後の SessionStart（`source` が `compact`）で知らせます（`injected`）。書き置きを 2,000 字までに切り、全文の道を添えて Claude に渡します。ほかの起動では何もしません。

## 通る道
止めないので、通る道は要りません。

## 設定
| 変数 | 既定 | 意味 |
|---|---|---|
| `HANDOFF_DIR` | `~/handoff` | 引き継ぎの文書の置き場。ここの文書に触れたら書き置きに載せます。 |

## 止めたときの文の例（知らせ）
> **会話が圧縮されました。圧縮の前に書いた便を読み直してください。**全文はここ: `<state>/compact/<会話の id>.md`

（「便」は書き置きのことです。）

## 頼っている前提
- 時機 `P-COMPACT`: PreCompact は、まとめが会話を置き換える前に動く。その後に `source: compact` の SessionStart が動く。（コードの註による）
- 時機 `P-SESSIONSOURCE`: SessionStart には `source`（`startup`・`resume`・`compact`）が載る。（コードの註による）
- 見える物 `P-TRANSCRIPTSHAPE`・`P-TRANSCRIPTWRITER`: 会話の記録では、人自身の言葉でない行に印がある（`isMeta`・`isSidechain`・`isCompactSummary`・`toolUseResult`・`origin`）か、決まったタグで始まる。（コードの註による）
- 打てる手 `P-ADDCONTEXT`: hook の `additionalContext` は、次の文の前にモデルに届く。（確かめていない）
- 壊れたとき `P-GATETIMEOUT`: 入口は門 1 本に約 10 秒を与える。だから門は会話の記録を後ろから 8 MB までしか読まない。（コードの註による）

## 届かない所
- Bash や MCP の道具で書いた file。載せるのは Write・Edit・NotebookEdit の呼び出しだけ。
- `~/handoff` や `HANDOFF_DIR` の外の引き継ぎの文書。
- 記録の後ろ 8 MB より前の発言と、subagent の仕事。

## 記録の置き場
- 書き置き: `<state>/compact/<会話の id>.md`（圧縮のたびに書き直します）。
- 判定の記録 `<state>/guard.jsonl`。枝: `wrote`・`write_failed`・`injected`・`no_note`・`not_compact`。記録には数だけを残し、言葉は残しません。
