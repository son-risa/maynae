# discard-guard

[English](discard-guard.md) · [門の一覧](README_ja.md)

## 守るもの
git の命令の中には、commit していない作業を、確かめもせず、何も表示せずに捨てるものがあります。後から「捨てた」と「最初から無かった」の区別が付きません。この門は、そうした命令が本当に何かを捨てるときに止めます。

## 動くとき
| 行事 | 道具 | 役 |
|---|---|---|
| PreToolUse | Bash | 判定 |

## 止める・知らせる条件
- 次の 4 つの形を探します: `git reset --hard`、`git checkout <道>`・`git checkout -- <道>`・`git restore <道>`、`git rm -f <道>`（file が残る `--cached` は除く）、`git clean -f`。
- 命令が走る前に、`git status --porcelain` で変更を数えます（変えた file と、追跡していない file）。捨てるものがあれば止め、名前を全部並べます（規則 `uncommitted`）。何も失わないなら通します（規則 `nothing`）。
- 道を指定した `checkout`・`restore`・`rm -f` は、その道だけを見ます。`*`・`?`・`[` の型は、殻と git が読むとおりに読みます。打った所から階層ごとに file に開くならその file、そこに合う物が無いか引用してあれば、git 自身が当てる物（下の階層も含む）です。型と `rm -f` では、追跡している file だけを数えます（追跡していない file に git は触れないため）。別の commit を指した `checkout`・`restore` では、上書きされる追跡していない file（その commit に同じ名が別の中身で在る物。無視される file も含む）も数えます。そうした file が 2,000 を越えると中身は比べず、全部を数えます。型を使わずに名指しした、`git status` にその名で出る追跡外の file は、中身を比べずに数えます。その commit では file の所に、手元では folder が在る形は、見落とすことがあります（例: 型で当てたとき）。中の追跡していない file は消えますが、門は通します。もう無い file や、合流で片方が消し、その後だれも直していない file への `rm -f` は、失う物が無いので通します。同じ命令に `git reset --hard` か `git clean -f` が在れば、木の全体を数えます。枝を切り替える・作る命令（`git checkout <枝>`・`-b`・`--orphan`・`--detach`）は捨てる命令とは見ません。その後ろは読みます。会話の folder で走る `checkout`・`restore`・`rm -f` を 1 つずつ数えます（`git checkout <commit> && git checkout -- .` は止まります）。
- 会話と別の folder で走る命令（`cd <dir> && git …`・`git -C <dir> …`）は、そこでも数えます。`*`・`?`・`[` の型が在り、そこで変更を失うなら止めます。型が無ければ、その folder を理由には止めず、失う変更を行に残します（規則 `elsewhere`）。試しの写しをわざと元に戻す命令が多いためです。`git -C` の型は、殻と git がするとおり、殻の居る所で開き、何も開かないときだけ git の側の folder で当てます。`git restore --staged`（file は残る）・`git clean` が触れない file・注釈・ヒアドキュメントの本文は数えません。folder は、そのまま（引用してもよい）書いてあるか、同じ命令の中で決めた名（`R=/path; cd "$R"`）・`$HOME`・`$PWD` のときに読みます。
- git が道の 1 つを断っても（注釈の語、repo の外の道）、ほかの道は数えます。git がまったく読めないときは通します（規則 `unknown`）。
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
- 別の folder での、型の無い破棄。行を残すだけで、1 つの命令で見るのは 4 つまで。`$(…)` や、よそで決めた名から取る folder と、`--git-dir`・`--work-tree` は見ない。
- 会話の folder での、git のほかの指定の後の破棄（`git -c a=b restore …`・`git --no-pager restore …`）。
- 波括弧と型の組: `git restore sub/{a,b}*.log`。folder を回す輪: `for d in a b; do cd $d && git restore '*.log'; done`。
- 型を回す輪や管: `for f in *.log; do git restore $f; done`、`git ls-files … | xargs git restore`。
- 引用の中の命令（`bash -c "…"`）。
- 台本の中や、人の手で行う破棄。
- git が読めないとき。推測では止めず通す。

## 記録の置き場
- 判定の記録 `<state>/guard.jsonl`。規則は `uncommitted`（止めた。数と file の名前も書く）、`allow_discard`・`nothing`・`unknown`（通した）、`elsewhere`（別の folder での破棄。止めず、folder と file の名を書く）、`not_destructive`・`not_bash`（管轄外）。
