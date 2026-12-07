# branch-guard

[English](branch-guard.md) · [門の一覧](README_ja.md)

## 守るもの
git が注意してくれない 2 つの失敗を止めます。1 つは、マージ済みの枝に commit を足して押すこと（足した分は main に届きません）。もう 1 つは、`main` や `master` の上で直に commit することです。

## 動くとき
| 行事 | 道具 | 役 |
|---|---|---|
| PreToolUse | Bash | 判定 |

## 止める・知らせる条件
- **マージ済みの枝への押し。** 命令の中の `git push` ごとに、向かう repo と枝を調べます。枝は `git push <遠隔> <枝>` で名指したもの、無ければ今いる枝です。`origin/<枝>` がすでに `origin/main` の祖先なら止めます（規則 `merged_branch`）。そのとき、積んでいる commit の数も見せます。
  - `main`・`master`・枝の無い HEAD・まだ押していない枝は通します（規則 `new`）。
  - 遠隔の枝の控えを、fetch せずにそのまま読みます。squash でのマージは見分けられません。
- **本流の上の commit。** 枝が `main` か `master` で、repo の根に `maynae.json`（または `MAYNAE_CONFIG_NAMES` の名前）があるとき、`git commit` を止めます（規則 `commit_on_trunk`）。ほかの repo では行を書くだけです（規則 `commit_elsewhere`）。
- 命令の中の `cd`・`pushd`・`popd`・`git -C <folder>` をたどり、commit や push がどの repo に向かうかを調べます。文を書き出すだけの heredoc の本文は、命令として読みません。

## 通る道
- 本流の上の commit: 同じ命令に `allow MAIN` と書けば通ります。先に `git switch -c <枝>` で枝を切る方が安全です。
- マージ済みの枝への押し: 通す語はありません。main から新しい枝を切り、commit を拾い直してください（`git cherry-pick origin/<枝>..HEAD`）。

## 設定
| 変数 | 既定 | 意味 |
|---|---|---|
| `MAYNAE_CONFIG_NAMES` | （空） | `maynae.json` のほかに「門が縛る repo」の印にする file の名前。カンマ区切り。`/` や `..` を含む名前は捨てる。 |

## 止めたときの文の例
> **`feature-x` は、すでに main に取り込まれた枝です。**
>
>   積んでいるコミット: **2件**
>
> ここに押しても、**その分は main に入りません。** …
>
> **main から新しい枝を切って、拾い直してください。**

> **本流（main）の上で commit しようとしている。** …**先に枝を切ること。** `git switch -c <枝>` …**本当に本流へ入れるなら `allow MAIN` と書くこと。**

## 頼っている前提
- 打てる手: `P-PREDENY` PreToolUse に `deny` を返すと、道具の呼び出しは走る前に止まり、Claude は理由を読める。（コードの註による）
- 見える物: `P-TOOLINPUT` hook の入力には、走る前の Bash の命令の全文が文字列で載る（`tool_input.command`）。（コードの註による）
- 見える物: `P-CWD` hook の入力にはセッションの作業 folder（`cwd`）が載る。門は命令の中の `cd` をそこからたどる。（コードの註による）
- 見える物: `P-HOSTTOOLS` hook の中から `git` を走らせられ、命令が触る repo と同じものを読める。（コードの註による）
- 壊れたとき: `P-GATETIMEOUT` 10 秒で終わらない門は切られて通す側になる。切ったことは crash の行に書く。（コードの註による）
- 壊れたとき: `P-GATECRASH` 門が例外で落ちたら、通さずに止める（PreToolUse では deny、Stop では block）。（コードの註による）
- 体の仕組み: `P-SUBAGENTHOOKS` 子の体の道具の呼び出しも、主の会話と同じ PreToolUse の hook を通る。（確かめていない）

## 届かない所
- squash でのマージ。枝の先が main の祖先にならないので、マージ済みと見えない。
- 古い遠隔の枝の控え。門は fetch せず、判じられないときは通す。
- 台本の中・別の道具（IDE・GUI）・人の手で行う commit や push。
- 殻の展開で組み立てた道。そのときはセッションの作業 folder で判じる。

## 記録の置き場
- 判定の記録 `<state>/guard.jsonl`。規則は `merged_branch`・`commit_on_trunk`（止めた）、`ok`・`new`・`commit_ok`（通した）、`commit_elsewhere`・`not_push`・`not_bash`（管轄外）。
- `allow MAIN` で commit を通したときは、その commit について門は行を書きません。
