# transcript-guard

[English](transcript-guard.md) · [門の一覧](README_ja.md)

## 守るもの
AI が会話の記録（`~/.claude/projects` の下の `.jsonl` の file）に書くのを止めます。門は、人の一言（`allow NPM` など）を会話の記録から読みます。AI がそこに行を書くと、その行が人の一言として通ってしまいます。

## 動くとき
| 行事 | 道具 | 役 |
|---|---|---|
| PreToolUse | Bash・Write・Edit・NotebookEdit | 判定 |

## 止める・知らせる条件
記録の置き場は `~/.claude/projects`・`$CLAUDE_CONFIG_DIR/projects`・この会話の記録の folder です。リンクの先の実の道も数えます。
- 止めます（`transcript_write`）: 置き場の中の `.jsonl` に Write・Edit・NotebookEdit で書くとき。
- 記録に書く Bash の命令を止めます。たとえば:
  - そこへの書き出し（`>`・`>>`）や `tee`。そこに対する `sed -i`・`perl -i`・`truncate`・`rm`・`unlink`・`shred`・`dd of=`。
  - 記録の `mv`、外から置き場の中への `mv`。置き場の中への `cp`・`install`・`ln`・`rsync`・`ditto`・`scp`。
  - そこへの `sort -o`・`curl -o`・`wget -O`。置き場の中への `tar -C`・`unzip -d`。そこへの `find … -delete`・`-exec`。
  - python・node・perl・ruby などの 1 行のコードで、置き場の名を書き、書き込みの関数を呼ぶもの。
  `bash -c`・`eval`・`xargs`・包みの語（`sudo`・`env`・`timeout` など）・`<(…)` の中も読みます。読めない命令は、置き場の名があり書き込みに見えれば止めます。
- 通すもの: 読むだけの呼び出し（`cat`・`grep`・`tail`、置き場の外への写し、読むためだけに開くコード）、`-exec`・`-execdir` が全部、読むだけの道具（`stat`・`ls`・`grep`・`wc`・`cat`・`head`・`tail`）を走らせ、`-delete`・`-ok`・`-fprint`・`-fls` の無い `find`（命令のどこかに、`$HOME/` 以外の `$X`・`$(…)`・`{a,b}` のような殻にしか開けない語か `xargs` があれば通しません）、`memory/` の下の file（一重引用の置き換えか削除の式 1 つの `sed -i ''` で、書く先が全部 `.md` の名なら、式の中に `[` や `*` があっても通します）、置き場の中で会話の folder ごと名前を変える `mv`。
- 見えないもの: `$HOME` 以外の変数に入れた道、記録に書く台本の file（`python3 x.py`）。

## 通る道
通す語はありません。会話の記録を書くのは Claude Code だけです。

## 設定
この門だけの設定はありません。置き場を探すために `CLAUDE_CONFIG_DIR` を読みます。

## 止めたときの文の例
> **会話の記録（~/.claude/projects の .jsonl）に書く呼び出しです。**
>
> 当たった所: tee /…/.claude/projects/…/x.jsonl
>
> 記録を書くのは Claude Code だけです。…通す語はありません。

## 頼っている前提
- 体の仕組み `P-TRANSCRIPTWRITER`: 会話の記録（`~/.claude/projects` か `$CLAUDE_CONFIG_DIR/projects` の下）を書くのは Claude Code だけ。ほかの門は人の `allow` の語をそこから読む。（コードの註による）
- 打てる手 `P-PREDENY`: PreToolUse で deny を返すと、道具は走らず、理由が Claude に渡る。（確かめていない）
- 壊れたとき `P-GATECRASH`: 門そのものが落ちたら、共通の走らせ役が閉じる。通さずに deny か block を返す。（コードの註による）

## 届かない所
- `$HOME` 以外の変数に入れた道。
- 記録に書く台本の file（`python3 x.py`）。
- MCP の道具・ほかのプログラム・人の手。
- 4 段より深い入れ子の命令は、置き場か `.jsonl` の名があるときだけ止める。

## 記録の置き場
- 判定の記録 `<state>/guard.jsonl`。枝: `transcript_write`（止めた。当たった語も残す）、`not_transcript`（見なかった）。
