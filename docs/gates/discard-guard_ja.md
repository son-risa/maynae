# discard-guard

[English](discard-guard.md) · [門の一覧](README_ja.md)

## 守るもの
git の命令の中には、commit していない作業を、確かめもせず、何も表示せずに捨てるものがあります。後から「捨てた」と「最初から無かった」の区別が付きません。この門は、そうした命令が本当に何かを捨てるときに止めます。

## 動くとき
| 行事 | 道具 | 役 |
|---|---|---|
| PreToolUse | Bash | 判定 |

## 止める・知らせる条件
- 次の 4 つの形を探します: `git reset --hard`、`git checkout <道>`・`git checkout -- <道>`・`git restore <道>`、`git rm -f <道>`（file が残る `--cached` は除く）、`git clean -f`。`git -C <folder>` の形も読みます。
- 命令が走る前に、`git status --porcelain` で変更を数えます（変えた file と、追跡していない file）。捨てるものがあれば止め、名前を全部並べます（規則 `uncommitted`）。何も失わないなら通します（規則 `nothing`）。
- 道を指定した `checkout`・`restore`・`rm -f` は、その道だけを見ます。`*`・`?`・`[` の型は、殻と git が読むとおりに読みます。打った所から階層ごとに file に開くならその file、そこに合う物が無いか引用してあれば、git 自身が当てる物（下の階層も含む）です。型と `rm -f` では、追跡している file だけを数えます（追跡していない file に git は触れないため）。もう無い file や、合流で片方が消し、その後だれも直していない file への `rm -f` は、失う物が無いので通します。同じ命令に `git reset --hard` か `git clean -f` が在れば、木の全体を数えます。枝を切り替える・作る命令（`git checkout <枝>`・`-b`・`--orphan`・`--detach`）は捨てる命令とは見ません。
- git が読めないときは通します（規則 `unknown`）。
- `git stash`（後で取り戻せる）、`rm`、殻の展開（`$(…)`・変数）で組み立てた命令は止めません。

## 通る道
- 同じ命令に `allow DISCARD` と書けば通ります。書いたことは判定の記録に残ります（規則 `allow_discard`）。
- 先に退避する方が安全です。`git stash -u` で退避するか、`git diff > <file>` で取っておいてください。

## 設定
この門だけの設定はありません。

## 止めたときの文の例
> **未コミットの変更が 2件あり、この操作はそれを捨てます。**
>
>   出そうとしたもの: git reset --hard
>
> …**先に退避してください。**
>   git stash -u          → 捨てずに退避する（取り戻せる）
>
> **本当に捨てるなら、同じコマンドに `allow DISCARD` を書いてください。**

## 頼っている前提
- 打てる手: `P-PREDENY` PreToolUse に `deny` を返すと、道具の呼び出しは走る前に止まり、Claude は理由を読める。（コードの註による）
- 見える物: `P-TOOLINPUT` hook の入力には、走る前の Bash の命令の全文が文字列で載る（`tool_input.command`）。（コードの註による）
- 見える物: `P-CWD` hook の入力にはセッションの作業 folder（`cwd`）が載る。門は命令の中の `cd` をそこからたどる。（コードの註による）
- 見える物: `P-HOSTTOOLS` hook の中から `git` を走らせられ、命令が触る repo と同じものを読める。（コードの註による）
- 壊れたとき: `P-GATETIMEOUT` 10 秒で終わらない門は切られて通す側になる。切ったことは crash の行に書く。（コードの註による）
- 壊れたとき: `P-GATECRASH` 門が例外で落ちたら、通さずに止める（PreToolUse では deny、Stop では block）。（コードの註による）
- 体の仕組み: `P-SUBAGENTHOOKS` 子の体の道具の呼び出しも、主の会話と同じ PreToolUse の hook を通る。（確かめていない）

## 届かない所
- `rm` など file を消すほかの道具。見るのは git だけ。
- 殻の展開（`$(…)`・変数）で組み立てた命令。読めないので通す。
- 台本の中や、人の手で行う破棄。
- git が読めないとき。推測では止めず通す。

## 記録の置き場
- 判定の記録 `<state>/guard.jsonl`。規則は `uncommitted`（止めた。数と file の名前も書く）、`allow_discard`・`nothing`・`unknown`（通した）、`not_destructive`・`not_bash`（管轄外）。
