# secret-guard

[English](secret-guard.md) · [門の一覧](README_ja.md)

## 守るもの
秘密の値を会話に入れてはいけません。file への書き込みは戻せますが、読み取りは値が会話の記録に残り、戻せません。この門は、秘密の file の中身を読む・刷る・写す・送る操作を止めます。

## 動くとき
| 行事 | 道具 | 役 |
|---|---|---|
| PreToolUse | Bash・Read・Write・Edit・NotebookEdit・Glob・Grep | 判定 |

## 止める・知らせる条件
- **名前で見分ける秘密の file:** `.env` と `.env.<名前>`、`.npmrc`、`.netrc`、`.pypirc`、`id_rsa`・`id_dsa`・`id_ecdsa`・`id_ed25519`、`*.pem`・`*.p12`・`*.pfx`・`*.jks`・`*.keystore`、`secrets.json|yaml|yml|txt|env`（`secret.…` も）、`.aws/credentials`、`.docker/config.json`、サービスアカウントの JSON、資格情報の file らしい名前の file。
- **通す file:** 公開鍵と雛形。`.pub`・`.example`・`.sample`・`.template`・`.dist`。
- **file の道具**（Read・Write・Edit・NotebookEdit）: 道が秘密の file なら止めます。**Grep**: 道や glob が秘密の file を選ぶなら止めます。ただし、名前か数だけを出す形は通します。探す語は値ではないので通します。**Glob** は名前を並べるだけなので通します。
- **Bash:** 秘密の file が引数・入力（`<`）・宛先（`>`）になっていれば止めます。値を出さないと分かっている形は通します（例: `ls`・`stat`・`wc`・`test`。`echo`・`printf` は宛先だけを見ます）。言語の処理系に渡す台本（`-c`・`-e`）が秘密の file を名指していれば止めます。
- **命令の中の glob**（`cat ./.en*`）: 殻と同じに広げ、当たった中に秘密の file があれば止めます。文書かパッチのための glob（`docs/*.md` のように `.md`・`.patch` で終わる形）は、英数字・`_`・`-` だけの名で、credential(s) の語を `-` でつないで持つ `.md`・`.patch` の file（`deploy-credentials.md`）に当たっても通します。止めたままの物: 語を持つほかの名（`credentials.md`・`credentials_prod.md`・`credentials copy.md`・`prod-credentials.json.md`）、その名のフォルダの中（`cd` で入った形も）、ほかの秘密の名、拡張子を絞らない glob（`docs/*`）、glob を使わずに名指した file。
- **フォルダ全体の探し**（`grep -r`・`-R`、`rg` なら `--hidden`・`-uu`）: 探すフォルダの下に秘密の file があり、`--exclude`・`--include`（`rg -g`）で外れておらず、かつ探す語が秘密を探す語（password・token・key・credential・auth・`DB_` など）なら止めます。名前か数だけを出す形（`-l`・`-c`）は通します。止めたときの文で探しの絞り方を知らせます。
- **鍵束:** macOS の鍵束にある Claude Code 自身のサインインの項目を名指す命令と、しまった合言葉を出す `git credential fill`・helper の `get` を止めます。
- 確かに読めない命令は、命令全体に当てて判じます。
- 名前を書く、file を並べる、名前を探す語にする、のは通します。
- 限界: 名前しか見ないので、`notes.txt` の中の鍵は止めません。環境変数（`echo $TOKEN`）も見ません。

## 通る道
- 利用者がそのターンの自分の発言に `allow SECRET` と書けば通ります。通したことは記録に残ります（規則 `allow_secret`）。ターンの途中に送った発言も、記録での形（文字列か、塊の並びか）によらず数えます。命令の中・Claude の文・ほかのセッションの便・自動の知らせにある語は数えません（2026-12-08 までは命令の中の語で通りました）。
- `.env` のような file の鍵の名前だけを見るなら、`cut -s -d= -f1 <file>` を使います。`-s` を足せば通る命令なら、止めたときの文でそう知らせます。

## 設定
この門だけの設定はありません。`curl` の語を手元の file と読むかを決めるために、curl の設定の file（`.curlrc`）を読みます。

## 止めたときの文の例
> **秘密が入っている場所を触ろうとしている。**
>
>   当たった形: `.env`
>   対象:      cat ./.env
>
> **読むだけでも止めます。** 書き込みは戻せますが、**読み取りは値が会話の記録に入り、戻せません。** …
>
> **本当に要るなら、なぜ要るかを利用者に伝えてください。**利用者がそのターンの自分の発言に `allow SECRET` と書けば通り

## 頼っている前提
- 打てる手: `P-PREDENY` PreToolUse に `deny` を返すと、道具の呼び出しは走る前に止まり、Claude は理由を読める。（コードの註による）
- 見える物: `P-TOOLINPUT` hook の入力には、走る前の Bash の命令の全文が文字列で載る（`tool_input.command`）。（コードの註による）
- 見える物: `P-TOOLINPUT` file の道具は、触る道を入力に載せる（`file_path`・`path`・`glob`・`notebook_path`）。（コードの註による）
- 壊れたとき: `P-GATETIMEOUT` 10 秒で終わらない門は切られて通す側になる。切ったことは crash の行に書く。（コードの註による）
- 壊れたとき: `P-GATECRASH` 門が例外で落ちたら、通さずに止める（PreToolUse では deny、Stop では block）。（コードの註による）
- 体の仕組み: `P-SUBAGENTHOOKS` 子の体の道具の呼び出しも、主の会話と同じ PreToolUse の hook を通る。（確かめていない）

## 届かない所
- ふつうの名前の file の中の秘密（`notes.txt` の中の鍵）。分かるのは名前だけ。
- 秘密を探さない語でのフォルダの探し（`grep -rn localhost .` は `DB_HOST=localhost` の行を出しうる）。空振りを少なく保つために通す。8 段より深い所と、最初の 20,000 項目より後は探さない。
- 空白の直後の裸の名前の一部の形（`cat credentials`・`vim secrets.json`）。形は道らしい書き方を探す。
- 環境変数（`echo $TOKEN`）と、ほかの命令の出力に出る秘密。
- 台本の中や、命令が起こした program が読む file、MCP の道具、人の手。
- Claude Code 自身のサインイン以外の鍵束の項目。

## 記録の置き場
- 判定の記録 `<state>/guard.jsonl`。規則は `secret`（止めた。当たった語も書く）、`allow_secret`・`ok`（通した）、`no_target`・`not_applicable`（管轄外）。
