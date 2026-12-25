# push-guard

[English](push-guard.md) · [門の一覧](README_ja.md)

## 守るもの
押してはいけない時の `git push` は、作業を失ったり、CI の時間をむだにしたりします。この門は次のものを止めます: 本線（main・master）への直の押し、マージ済みの枝への押し、CI が走っている間の押し、手元の CI を通していない押し（repo が求めたときだけ）、開いた PR に出す commit を溜めたままのターンの終わり。古い merge を使い回す `gh run rerun` も止めます。

## 動くとき
| 行事 | 道具 | 役 |
|---|---|---|
| PreToolUse | Bash | 判定 |
| Stop | — | 判定 |

## 止める・知らせる条件
`git push` のとき（命令が書き込む repo と枝ごとに、順に見ます）:
- **本線への直の押し**（規則 `trunk_push`、2026-12-20）。`main` か `master` を本当に書く押しを、ほかの規則より先に、どの repo でも止めます。refspec の宛先（`origin main`・`HEAD:main`・`feat:refs/heads/main`・`+feat:main`）、枝を名指さないときの今いる枝、本線を消す形、`--all`・`--branches`・`--mirror` が当たります。`bash -c` の中も読みます。読めない命令では、push の語の後に綴られた本線で見ます（`(cd . && git -c k=v push origin main)` のように、`push` の前に git 自身の旗が挟まっていても読みます。2026-12-25 から）。今いる枝を数えるのは、push が段の頭に立ち、dir が分かるときだけです。`--dry-run`・`-n` は何も書かないので通します。新しい repo の最初の押しも止まります。枝の保護の管理者の上書きが残っていると、管理者の鍵は必須の check を飛ばして押せるので、どの語でも通しません。人が自分の端末で押します。
- **手元の CI の印が無い**（規則 `unchecked`）。根の `maynae.json` に `"ci"` の鍵がある repo だけで見ます。`<state>/ci-local.json` が無いとき、別の中身で書かれたとき、走行が落ちたと書いてあるときに止めます。中身は、追跡している全部の file から作った指紋で比べます。絞って走らせた印は通しますが、数えます（規則 `fast_stamp`）。
- **枝がマージ済み**（規則 `merged_branch`）。`origin/main` の最近のマージの題（`Merge pull request #N from <持ち主>/<枝>`。既定で 200 件）を読み、枝の名前があれば止めます。
- **枝で CI がまだ走っている**（規則 `ci_running`）。`gh run list` で、終わっていない走行を数えます。同じ命令の中で、それらを先に全部止めるか待つなら通します（`gh run cancel <番号>`・`gh run watch <番号>`・`until … completed` の輪）。

`gh run rerun <番号>` のとき:
- **古い走り直し**（規則 `rerun_stale`）。`pull_request` の出来事で起きた走行で、その後に既定の枝へ新しい commit が入っていたら止めます。走り直しは古い merge の版を使い回すからです。代わりに PR を閉じて開き直す手順を見せます。

ターンの終わり（Stop）:
- **commit を溜めたまま**（規則 `held`）。押していない commit があり、下書きでない開いた PR があるとき、ターンの終わりを止めます。PR が下書きだけ、または PR が無いなら通します。

判定できないとき（`origin` が無い、`gh` が無いか失敗した、枝の控えが無いなど）は通し、理由を書きます（`undecidable`・`runs_unknown`・`pr_unknown`・`rerun_unknown`・`key_unknown`）。

## 通る道
- 通す語はありません。
- `trunk_push`: 枝を切って押し、PR を立ててください。本当に本線へ押すなら、人が自分の端末で押します。
- `unchecked`: `<state>/ci-local.json` を書く手元の CI の道具を走らせてから押してください。
- `merged_branch`: 新しい枝を切って（`git switch -c <新しい枝>`）、そちらを押してください。
- `ci_running`: 変更を溜めて 1 回で押すか、同じ命令の中で走っているものを止めてください（`gh run cancel <番号>`）。
- `held`: ターンを終える前に押してください。
- 枝を消すだけの押し（`git push origin --delete <枝>`）は判じません。ただし本線を消す形は止めます。

## 設定
| 変数 | 既定 | 意味 |
|---|---|---|
| `MAYNAE_PUSH_LOOKBACK` | `200` | 「マージ済み」を決めるために読む `origin/main` のマージの数。数でない値だと門が落ち、落ちた門は止める。 |
| `MAYNAE_CONFIG_NAMES` | （空） | `maynae.json` のほかに、repo の設定として読む file の名前（`"ci"` の鍵を見るため）。 |
| `GH_HOST` | `github.com` | repo の名前を比べるときの host。 |

## 止めたときの文の例
> **この枝（`feature-x`）で、CI がまだ 2本走っている。**
>
> 押すたびに1本積まれる。1本 5〜6分なので、**小刻みに押すと待ち時間がそのぶん伸びる。** …
>
> **急ぐなら、走っているものを止めてから押す。**
>   `gh run list --branch feature-x` で見て、`gh run cancel <id>`

> **押していない commit が 3件ある。PR #12 は開いている。** このままだと、**利用者がマージした瞬間に、溜めた分が落ちる。** …

## 頼っている前提
- 打てる手: `P-PREDENY` PreToolUse に `deny` を返すと、道具の呼び出しは走る前に止まり、Claude は理由を読める。（コードの註による）
- 見える物: `P-TOOLINPUT` hook の入力には、走る前の Bash の命令の全文が文字列で載る（`tool_input.command`）。（コードの註による）
- 見える物: `P-CWD` hook の入力にはセッションの作業 folder（`cwd`）が載る。門は命令の中の `cd` をそこからたどる。（コードの註による）
- 見える物: `P-HOSTTOOLS` hook の中から `git` を走らせられ、命令が触る repo と同じものを読める。（コードの註による）
- 見える物: `P-HOSTTOOLS` `gh` が入っていてサインイン済みなので、門は GitHub に走行や PR のことを聞ける。（コードの註による）
- 時機: `P-STOPBLOCK`・`P-STOPONCE` Stop の hook はターンの終わりを止められる。`stop_hook_active` が立っている（もう 1 回戻した）ときは、門はもう止めない。（コードの註による）
- 見える物: `P-MERGE-SUBJECT` main のマージの題は `Merge pull request #N from <持ち主>/<枝>` の形なので、枝の名前でマージ済みかが分かる。（コードの註による）
- 壊れたとき: `P-GATETIMEOUT` 10 秒で終わらない門は切られて通す側になる。切ったことは crash の行に書く。（コードの註による）
- 壊れたとき: `P-GATECRASH` 門が例外で落ちたら、通さずに止める（PreToolUse では deny、Stop では block）。（コードの註による）
- 体の仕組み: `P-SUBAGENTHOOKS` 子の体の道具の呼び出しも、主の会話と同じ PreToolUse の hook を通る。（確かめていない）

## 届かない所
- 題に枝の名前が出ないマージ（squash・rebase・マージの列）。マージ済みと見えない。
- 台本の中・別の道具・人の手で行う push。
- 同じ命令の前の `git clone`・`git init`・`git worktree add` が作りうる dir へ `cd`（か `git -C`）した後の push（`git clone <url> d && cd d && git push`）。dir が分からないので、そこで今いる枝を読みません。止まるのは push で名指した本線だけです。
- 無い dir への `cd <dir> &&` の後の push で、前の段がその dir を作らないもの。push が走らないので判じません。
- API（`gh api`）での本線の書き換え。push-guard は読みません。
- `gh` や `origin` が読めないとき。通して、理由を書く。
- 手元の CI が本当に走ったか。別の道具が書く印 `<state>/ci-local.json` を信じる。
- 子の体の仕事の終わりに溜めた commit。登録は Stop だけ。

## 記録の置き場
- 判定の記録 `<state>/guard.jsonl`。止める規則は `trunk_push`・`unchecked`・`merged_branch`・`ci_running`・`rerun_stale`・`held`。通す・数える規則には `checked`・`fast_stamp`・`not_merged`・`ok_after_runs`・`nothing_held`・`held_draft_only`・`held_no_pr`・`no_ci_mirror`・`on_trunk`・`no_repo`・`not_push` などがあります。
- 手元の CI の印 `<state>/ci-local.json` を読みます。書くのは別の道具です。
