# cut-note

[English](cut-note.md) · [門の一覧](README_ja.md)

## 守るもの
出力を切ったとき（`| head`・`| tail`・`| sed -n`）や、探し方が一部の file を飛ばすとき、何を見せて何を見ていないかを 1 行添えます。そうすれば Claude は「見せていない」を「無い」と取り違えません。何も止めません。

## 動くとき
| 行事 | 道具 | 役 |
|---|---|---|
| PreToolUse | Bash | 書き換える |
| PostToolUse | Bash | 添える（失敗した呼び出しの後も） |
| PostToolUse | Grep・Glob | 添える（失敗した呼び出しの後も） |

## 止める・知らせる条件
- 書き換えます（`rewrote`）: Bash の命令の最後が、単純な `head -N`・`head -n N`・`tail -N`・`tail -n N`・`sed -n 'A,Bp'` のとき。命令は同じに走ります。出力を一時の file に（20 MB まで）ため、同じ切り方で見せ、1 行添えます。終了値は前と同じく切る道具の値です。
  - **権限の形が `bypassPermissions` のときだけです。** ほかの形では、包んだ命令に Claude Code が許しを求めてしまいます。だから門は書き換えず（`not_bypass`）、結果の後に一言添えます。
  - 左の側に `&&`・`||`・`;`・`&`・heredoc・逆引用符・改行・閉じていない引用符・待ち続ける命令（`tail -f`・`docker logs -f`・`ping`・`watch`・`top` など）があるときは書き換えません。
- ほかの切り方には、結果の後に一言添えます（`noted`）: `head -c`・`cut -c`・`grep -m N`、長い命令の途中の切り方。命令が 1 つで `head -n N` か `tail -n N` で終わり、出力が N 行に届いたら「切られています」と書きます。届かなければ「切られている可能性があります」と書きます。
- 探した範囲を添えます（`searched`）:
  - Grep: 探した folder、glob や type の絞り、当たった file の数と見せた数。`.gitignore` で除かれた file は探していないことも書きます。
  - Glob: 当たった数と見せた数。
  - Bash の `grep -r`: Claude Code の殻の写し（shell snapshot）が `grep` を ugrep に置き換えているとき。`.gitignore` で除かれた file・binary・`.git` は探していないと書きます。
  - `-u`・`-uu`・`-uuu`・`--no-ignore` の無い `rg`: 除かれた file・隠し file・binary は探していないと書きます。
- どの一言も、最後にスキル `research-manners` を指します。

## 通る道
止めないので、通る道は要りません。

## 設定
| 変数 | 既定 | 意味 |
|---|---|---|
| `MAYNAE_SHELL_SNAPSHOTS` | `~/.claude/shell-snapshots` | Claude Code の殻の写しの置き場。`grep` が ugrep に置き換わっているかを見るために読みます。 |

## 止めたときの文の例（添える一言）
> [全体 57 行のうち 1〜5 行目を表示。6〜57 行目は見ていません]

> [この結果は `tail -8` で切られている可能性があります。全体の行数は数えていません。切った先は見ていません] ［「無い」「全部」「確かめた」と書く前の作法は、スキル research-manners］

## 頼っている前提
- 打てる手 `P-REWRITE`: PreToolUse の `updatedInput` は、走る命令を置き換える。（確かめていない）
- 体の仕組み `P-PERMMODE`: 入力に `permission_mode` が載る。`bypassPermissions` 以外の形では、包んだ `{ … ; }` の命令を Claude Code が走らせる前に許しを求める（`-p` では断る）。（コードの註による）
- 見える物 `P-TOOLRESPONSE`: Bash の PostToolUse には、出力が `tool_response.stdout` として載る。（確かめていない）
- 時機 `P-FAILEVENT`: 失敗した道具の呼び出しは別の後の行事になり、入口がそれを PostToolUse として渡す。（コードの註による）
- 見える物 `P-TOOLRESPONSE`: Grep の結果には `numFiles`・`totalFiles`・`appliedLimit` が、Glob の結果には `numFiles`・`totalMatches`・`truncated`・`countIsComplete` が載る。（確かめていない）
- 体の仕組み `P-SHELL-SNAPSHOT-UGREP`: Claude Code は殻の写しを `~/.claude/shell-snapshots` に置く。そこで `grep` を、除かれた file を飛ばす ugrep の関数に置き換えることがある。（コードの註による）
- 打てる手 `P-ADDCONTEXT`: hook の `additionalContext` は、次の文の前にモデルに届く。（確かめていない）

## 届かない所
- 台本の file の中の切り方、ほかの道具の切り方（`awk 'NR<5'`、プログラム自身の上限）。
- `limit`・`offset` を付けた Read と、MCP の道具。
- `bypassPermissions` 以外の形では書き換えず、一言を添えるだけ。

## 記録の置き場
- 判定の記録 `<state>/guard.jsonl`。枝: `rewrote`・`noted`・`searched`（添えた）、`not_cut`・`not_bypass`・`not_applicable`（見なかった）。失敗した呼び出しは、その行事の名前のまま記録します。
