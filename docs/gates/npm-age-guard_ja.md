# npm-age-guard

[English](npm-age-guard.md) · [門の一覧](README_ja.md)

## 守るもの
npm は、出てから決まった日数がたっていない版を断れます（`min-release-age`）。この門は、AI がこの待ちを自分で外したり、3 日より短くしたりするのを止めます。

## 動くとき
| 行事 | 道具 | 役 |
|---|---|---|
| PreToolUse | Bash | 判定 |

## 止める・知らせる条件
- 待ちを外す命令、短くする命令を止めます（規則 `npm_age_bypass`）。形は次のとおりです。
  - 環境変数の代入 `npm_config_min_release_age=V`・`npm_config_before=D`。命令の前に置いたもの、または `export`・`declare`・`typeset`・`readonly`・`local` の後ろに置いたもの。
  - `npm` と `npx` の `--min-release-age V`（`=V` も）と `--before D`。
  - `npm config set min-release-age V`・`npm config set before D`・`npm set …`、そして `npm config delete|rm|unset min-release-age|before`（`config` は `c`・`conf` でも同じ）。
- 3 日より短い待ちと、数でない待ちは「短くする」と数えます。`--before` の日付が 3 日前より新しいときと、日付が読めないときも「短くする」と数えます。
- `` `…` `` と `$(…)` の中、殻の `-c` と `<<<` の文字列、`eval`、殻に渡す heredoc の本文も読みます。`env`・`sudo`・`timeout`・`nohup` などの包む語は飛ばして読みます。
- 読めないほど深い入れ子は、それ自体を形として止めます。
- 次のものは見えません: 殻へ流し込む文字列（`echo … | bash`）、ほかの言語から起こす命令（`node -e`・`python3 -c`）、変数、alias、関数、一覧に無い包む語（`watch`・`corepack`）、ほかの道具（pnpm など）。`.npmrc` の書き換えは、この門ではなく [secret-guard](secret-guard_ja.md) が止めます。

## 通る道
- 人が、そのターンの自分の発言に `allow NPM` と書けば通ります。数えるのは人の言葉だけです。Claude の文、ほかのセッションから届いた文、自動の知らせの中の語は数えません。ターンの途中に送った発言も、記録での形（文字列か、塊の並びか）によらず数えます。通したことは判定の記録に残ります（規則 `allow_npm`）。
- 3 日たった版で足りるなら、その版を指定してください（例: `npm view <名前> time` で出た日を見る）。

## 設定
この門だけの設定はありません。3 日という下限はコードで決まっています。

## 止めたときの文の例
> **npm の 3 日待ち（min-release-age）を外す・短くする命令です。そのターンの利用者の一言が要ります。**
>
> 当たった形: `npm_config_min_release_age=0`
>
> …利用者が、そのターンの自分の発言に `allow NPM` と書けば通ります（判定の記録に残ります）。

## 頼っている前提
- 打てる手: `P-PREDENY` PreToolUse に `deny` を返すと、道具の呼び出しは走る前に止まり、Claude は理由を読める。（コードの註による）
- 見える物: `P-TOOLINPUT` hook の入力には、走る前の Bash の命令の全文が文字列で載る（`tool_input.command`）。（コードの註による）
- 見える物: `P-TRANSCRIPTPATH`・`P-TRANSCRIPTSHAPE` 会話の記録の file が読め、ターンの頭の行から人が書いたかが分かる（`origin` の種類が `human`）。（コードの註による）
- 壊れたとき: `P-GATETIMEOUT` 10 秒で終わらない門は切られて通す側になる。切ったことは crash の行に書く。（コードの註による）
- 壊れたとき: `P-GATECRASH` 門が例外で落ちたら、通さずに止める（PreToolUse では deny、Stop では block）。（コードの註による）
- 体の仕組み: `P-SUBAGENTHOOKS` 子の体の道具の呼び出しも、主の会話と同じ PreToolUse の hook を通る。（確かめていない）

## 届かない所
- 殻へ流し込む文字列（`echo … | bash`）。
- ほかの言語から起こす命令（`node -e`・`python3 -c` の中の `execSync`・`os.system`）。
- 殻の展開: 変数（`$FLAG`）・alias・関数・走らせてから旗を組み立てる台本。
- 一覧に無い包む命令（`watch`・`corepack`）と、語の途中の `\` の継続。
- ほかの道具（pnpm の `minimumReleaseAge`）と、人が手で npm の設定の file を書き換えること。
- MCP の道具と Write・Edit。門は Bash だけを見る。

## 記録の置き場
- 判定の記録 `<state>/guard.jsonl`。規則は `npm_age_bypass`（止めた。当たった形も書く）、`allow_npm`（人の一言で通した）、`not_npm_age`（管轄外。全体の数を知るために書く）。
