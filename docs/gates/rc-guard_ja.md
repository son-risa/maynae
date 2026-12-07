# rc-guard

[English](rc-guard.md) · [門の一覧](README_ja.md)

## 守るもの
失敗が成功に見えるのを防ぎます。`| head`・`| tail`・`| grep` で終わるパイプの後ろでは、`$?` は最後の道具の終了値です。測りたい道具の値ではありません。

## 動くとき
| 行事 | 道具 | 役 |
|---|---|---|
| PreToolUse | Bash | 判定 |
| Stop | — | 登録はあります。ただし門は PreToolUse の Bash だけを判じます。Stop では `skip` を記録して何もしません |

## 止める・知らせる条件
- 止めます（`after_pipe`）: 命令が `$?` を読み、その直前の段のパイプが切る・絞る道具で終わるとき。数える道具は `head`・`tail`・`grep`・`egrep`・`fgrep`・`rg`・`ag`・`sed`・`awk`・`gawk`・`mawk`・`nawk`・`cut`・`sort`・`uniq`・`wc`・`tee`・`tr`・`jq`・`xargs`・`column`・`fold`・`nl`・`fmt`・`less`・`more`・`cat`・`paste`・`comm`・`rev`・`tac`・`sponge`・`ghead`・`gtail`・`gsed`・`ggrep`・`zgrep` です。前に付いた包みの語（`command`・`env`・`sudo`・`timeout`・`nice` など）は飛ばして読みます。だから `| command grep` も数えます。最後の段が読めないときも止めます。
- macOS だけで止めます（`missing_flag`）: `pgrep -c` を既定値で覆っているとき（`2>/dev/null || echo 0` や `| xargs echo`）。macOS の `pgrep` には `-c` が無いので、いつも 0 が出ます。
- 止めないもの: パイプの最後が測りたい道具そのもののとき（`printf … | node gate.mts; echo rc=$?`）。引用符の中の `|`。データを書き出すだけの heredoc の本文（`cat > f <<'EOF'`）。

## 通る道
- 命令のどこかに `${PIPESTATUS[0]}` か `set -o pipefail` を書きます。門は通し、`escaped` と記録します。
- または、パイプを使いません。出力を file に書き、その file を読みます。
- この門に `allow` の語はありません。

## 設定
この門だけの設定はありません。

## 止めたときの文の例
> **パイプの後ろで `$?` を読んでいる。**
>
> `$?` は**パイプラインの最後の要素**の終了値を返す。`| head` `| tail` `| grep` を挟むと、**測っている当の道具の rc は消える。**
> …
> **次のどれかにすること。** `${PIPESTATUS[0]}` で先頭の rc を取る／`set -o pipefail` を先に置く／出力をファイルに落としてから読む

## 頼っている前提
- 打てる手 `P-PREDENY`: PreToolUse で deny を返すと、道具は走らず、理由が Claude に渡る。（確かめていない）
- 壊れたとき `P-GATECRASH`: 門そのものが落ちたら、共通の走らせ役が閉じる。通さずに deny か block を返す。（コードの註による）

## 届かない所
- パイプの後ろで `$?` を読む台本の file（`./check.sh`）。門は命令の行しか読まない。
- 別の、後の Bash の呼び出しで読む `$?`。
- データを書き出すだけの heredoc の本文（`cat > f <<'EOF'`）。わざと見ない。
- `pgrep -c` の確かめは macOS だけで動く。
- MCP の道具や、命令を走らせるほかの道具。

## 記録の置き場
- 判定の記録 `<state>/guard.jsonl`。枝: `after_pipe`・`missing_flag`（止めた）、`escaped`・`ok`（通した）、`no_question`・`not_applicable`（見なかった）。
