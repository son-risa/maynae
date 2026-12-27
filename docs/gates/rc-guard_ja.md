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
- zsh では止めます（`zsh_pipestatus`）: 命令が bash の名 `${PIPESTATUS[0]}` を読むとき。zsh では空になり、終了値が消えます。知らせに zsh の名 `${pipestatus[1]}` を書きます。殻は `CLAUDE_CODE_SHELL`、無ければ `SHELL` から読みます。見るのは zsh が展開する字だけです。引用付きの heredoc の本文・単引用・注釈・`\$` と逃がした字は見ません。だから `bash -c '… ${PIPESTATUS[0]}'` は通ります。zsh の名も並べて読む命令（`${PIPESTATUS[0]}${pipestatus[1]}`）も、どちらの殻でも正しく出るので通ります。
- macOS だけで止めます（`missing_flag`）: `pgrep -c` を既定値で覆っているとき（`2>/dev/null || echo 0` や `| xargs echo`）。macOS の `pgrep` には `-c` が無いので、いつも 0 が出ます。
- 止めないもの: パイプの最後が測りたい道具そのもののとき（`printf … | node gate.mts; echo rc=$?`）。引用符の中の `|`。データを書き出すだけの heredoc の本文（`cat > f <<'EOF'`）。

## 通る道
- 命令のどこかに、zsh なら `${pipestatus[1]}`、bash なら `${PIPESTATUS[0]}`、または `set -o pipefail` を書きます。門は通し、`escaped` と記録します。
- または、パイプを使いません。出力を file に書き、その file を読みます。
- この門に `allow` の語はありません。

## 設定
この門だけの設定はありません。

## 止めたときの文の例
> **パイプの後ろで `$?` を読んでいる。**
>
> `$?` は**パイプラインの最後の要素**の終了値を返す。`| head` `| tail` `| grep` を挟むと、**測っている当の道具の rc は消える。**
> …
> **次のどれかにすること。** `${pipestatus[1]}`（bash では `${PIPESTATUS[0]}`）で先頭の rc を取る／`set -o pipefail` を先に置く／出力をファイルに落としてから読む

## 頼っている前提
- 打てる手 `P-PREDENY`: PreToolUse で deny を返すと、道具は走らず、理由が Claude に渡る。（確かめていない）
- 壊れたとき `P-GATECRASH`: 門そのものが落ちたら、共通の走らせ役が閉じる。通さずに deny か block を返す。（コードの註による）

## 届かない所
- パイプの後ろで `$?` を読む台本の file（`./check.sh`）。門は命令の行しか読まない。
- zsh の `${PIPESTATUS[0]}` のうち、門が引用を追わない形（バッククォート・終わりの語を引用しない heredoc・`case`・`${…}` の中の引用符・`$'…'`（`grep 'x$'` のように `$'` で終わる正規表現も）・`(` `)` `&` `|` のすぐ後ろの注釈）に、単引用か `#` が混ざる命令。zsh がその名を読むと言い切れないので通す。
- zsh が別の名で起こす台本（`./check`）。中の `${PIPESTATUS[0]}` は読まない。
- 別の、後の Bash の呼び出しで読む `$?`。
- データを書き出すだけの heredoc の本文（`cat > f <<'EOF'`）。わざと見ない。
- `pgrep -c` の確かめは macOS だけで動く。
- MCP の道具や、命令を走らせるほかの道具。

## 記録の置き場
- 判定の記録 `<state>/guard.jsonl`。枝: `after_pipe`・`zsh_pipestatus`・`missing_flag`（止めた）、`escaped`・`ok`（通した）、`no_question`・`not_applicable`（見なかった）。
