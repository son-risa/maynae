# review-recorder

[English](review-recorder.md) · [門の一覧](README_ja.md)

## 守るもの
コードの査読を始めるたびに、何を査読したかと木の指紋を、判定の記録に 1 行ずつ残します。「査読 0 件」と「記録していない」を見分けるためです。査読を止めることはありません。

## 動くとき
| 行事 | 道具 | 役 |
|---|---|---|
| PreToolUse | Agent | 数える |
| PreToolUse | Skill | 数える |
| UserPromptSubmit | — | 数える |

## 止める・知らせる条件
- ふだんは止めず、何も表示しません。
- 決めた綴りで査読を始めたとき、`review_recorded` と書きます:
  - `subagent_type` に `code-review` を含む Agent（大文字小文字は問いません）
  - Skill の `code-review`
  - 人の言葉の 1 行目が `/code-review`（引数があってもよい）のとき、または `<command-name>/code-review</command-name>` の札があるとき
- ほかに知っている綴りは `review_unnamed` と書きます: Skill の `ultrareview`・`/ultrareview` の命令・`MAYNAE_REVIEW_UNNAMED_AGENTS` に書いた Agent（既定は `peer` と `maynae:peer`）。
- 人の言葉は 1 行目だけを命令として読みます。コードの囲みの中の行は命令と読みません。
- 門そのものが落ちたときは、文を出して呼び出しを**止めます**。黙って落ちると、「査読 0 件」が「何も起きなかった」と読まれるからです。

## 通る道
- ふだんは止めないので、通す道は要りません。

## 設定
| 変数 | 既定 | 意味 |
|---|---|---|
| `MAYNAE_REVIEW_UNNAMED_AGENTS` | `peer,maynae:peer` | `review_unnamed` と数える Agent の型。コンマで区切ります。 |

## 止めたときの文の例
門が落ちたときだけ出します:
> **この層のフックが落ちた。** 数える層でも、落ちたら拒否する。
> **黙って死ぬと「審査0件」が「起きなかった」と読まれる。**

## 頼っている前提
- 見える物 — `P-AGENTTYPE`・`P-TOOLINPUT`: Agent の `tool_input.subagent_type` が体を、Skill の `tool_input.skill` がスキルを名指す。（確かめていない）
- 見える物 — `P-PROMPT`: UserPromptSubmit に `prompt` が載る。スラッシュの命令は `<command-name>/name</command-name>` か、素の `/name` の行で来る。（コードの註による）
- 見える物 — `P-HOSTTOOLS`: 作業の folder で `git` を走らせ、最上位と追跡中の file を得られる。（確かめていない）
- 壊れたとき — `P-GATECRASH`: 例外で落ちた門は閉じる: PreToolUse では拒否し、Stop・SubagentStop・UserPromptSubmit では止める。ほかの行事では通す。（コードの註による）
- 壊れたとき — `P-GATETIMEOUT`: 入口は門ごとに 10 秒で打ち切る。打ち切った門は通し、`timeout` と書く。（コードの註による）

## 届かない所
- 決めた綴り以外の名前で始めた査読（まったく数えない）。
- 人が自分でした査読や、別の道具・別のサービスでの査読。
- 査読が終わったか、何を見つけたか（数えるのは始まりだけ）。
- 言葉の 1 行目に無いスラッシュの命令。

## 記録の置き場
- 判定の記録 `<state>/guard.jsonl`。見つけた綴りごとに 1 行。`form`（例 `Agent:code-reviewer`・`Skill:code-review`・`slash:code-review`）・`target`（Agent の説明か Skill の引数。80 字まで）・`repo`（git の最上位の folder の名前）・`key`（追跡している file 全部の名前と中身から作る SHA-256。git が使えなければ空）を書きます。
