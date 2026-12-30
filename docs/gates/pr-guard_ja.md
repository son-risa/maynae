# pr-guard

[English](pr-guard.md) · [門の一覧](README_ja.md)

## 守るもの
PR は、誰かが今の中身を読んでから着地させるべきです。この門は、査読を求めた所で、中身を読んだ記録が無いままの着地を止めます。枝の保護を飛ばして着地する `gh pr merge --admin` も止めます。

## 動くとき
| 行事 | 道具 | 役 |
|---|---|---|
| PreToolUse | Bash | 判定 |

## 止める・知らせる条件
- 着地とは、下書きでない `gh pr create`、`gh pr ready`、`gh pr merge` のことです。下書き（`gh pr create --draft`・`-d`、`gh pr ready --undo`）は記録なしで通します（規則 `draft`）。
- **読んだ記録が無い**（規則 `unreviewed`）。記録は `<state>/review/<中身の鍵>.json` です。中身の鍵は、追跡している全部の file から作った指紋です。commit の sha で名付けた古い記録も探します。止めたときの文に、記録の書き方を示します。読めない記録は「無い」と同じに扱います。
  - 止めるのは、査読を求めた所だけです。ほかでは止めずに知らせます（規則 `unreviewed_not_required`）。
  - **変異試験の結果だけの PR**（2026-12-30、2027-01-11 まで）。変わった file が台帳の folder（`.vicara/ledger/` など）の `mutation_results.json` 1 つだけなら、`gh pr ready` と `gh pr merge` に査読の記録は要りません。門が自分で前の結果と照らします。食い違いが無く、照らしの 1 行が PR のコメントに在れば通します（規則 `results_checked`）。前の結果は手元の clone の `origin/main` から読むので、先に `git fetch` します。1 行がまだ無ければ、止めて、コメントする 1 行を見せます（規則 `results_comment`）。的が増えただけでは食い違いとしません。次のときは、理由を添えて `unreviewed` で止めます。数の合計が行と合わない。的の数が、走行が当てた commit の台帳と合わない。赤でない的が、前の結果に無いか、前と違う。判定できない的が増えた。本線の結果が新しくなっているか、この走行より後の commit の物。file か PR を読めない（GitHub の答えが遅くて、門の持ち時間に収まらないときも同じ）。workflow（`app/github-actions`）が開いた PR でない。2027-01-12 からは、この種の PR にも、また査読の記録が要ります。
- **枝の保護を飛ばす合流**（規則 `admin_merge`、2026-12-20）。`--admin`（か `--admin=true`）を付けた `gh pr merge` を、ほかのどの検査より先に止めます。どの repo でも、木の内でも外でも、`bash -c` の中でも、読めない命令でも止めます。査読の記録があっても通しません。記録は中身を読んだ印で、必須の check が通った印ではないからです。命令に書く `allow` は合流するセッション自身が書けるので、どの語でも通しません。本当に要るなら、人が GitHub の PR の画面で合流するか、自分の端末で打ちます。`--body --admin` のような値と `--admin=false` は旗と読みません。
- **記録に repair が残っている**（規則 `repair_left`）。記録に `kind: repair` の指摘があれば、直すまで着地を止めます。
- **本人が書いた記録**（規則 `author_record`、2026-12-15）。査読の記録は、本人以外が書いたものだけを数えます。本人以外とは、このセッションの子の体の会話の記録で、Bash で走らせた記録の道具（`review-record`）が「その記録を書いた」と出力した場合か、記録が名指す別のセッション（この機械）の会話の記録で同じことが起きた場合です。頼みの文に書いた鍵や、別の道具が見せた鍵は数えません。その出力より後に記録の file が変わっていれば（親が書き換えた）数えません。どちらでもなければ、査読を求めた所では着地を止めます。別の機械のセッションは確かめられないので、これも止まります。ハーネスが会話の記録の道を渡さなければ判じられないので、今までどおり通します（`x_author: unknown` と数えます）。
- **別の repo**（規則 `other_repo`）。この木の `origin` と違う repo への `gh pr create -R <持ち主/repo>`（`-R` を付けた `ready`・`merge` も）を止めます。この木の中身では、その PR を判じられないからです。
- **まだ無い folder への `cd`**（規則 `cd_unreadable`）。着地より前の `cd` を順に全部読みます。同じ命令の中で作る folder（clone の先など）へ `cd` して、判じる木が残らなければ、木の外として通さずに止めます。clone と `cd` は、先に別の命令で済ませてください。
- **PR の HEAD がこの clone に無い**（規則 `head_missing`）。`merge` と `ready` では、PR 自身の HEAD の中身で記録を引きます。その commit が clone に無ければ、`git fetch` を求めます。
- 記録を書いたのが同じセッションなら、通しますが、知らせを出します。
- **合流を許したオーナーの言葉**（2026-12-24。数えるだけで、これで合流を止めることはありません）。`gh` はオーナーの名で走るので、許しの在った合流かどうかは GitHub からは分かりません。合流の前に、オーナーの言葉の一部を付けます: `MAYNAE_APPROVAL='<オーナーの言葉>' gh pr merge 5 …`。門は、会話の記録の、人が打った行からだけ、その言葉を自分で探します（ほかの会話の便・知らせ・要約・道具の結果・受け入れた候補・人が貼った文・エージェント自身の文は数えません）。4 字に満たない言葉は、行の全体と同じときだけ数えます。この機械の別の会話で出た許しなら、`<会話の id>:<言葉>` と書きます。
  - 見つかった（規則 `approval_found`）: その行・時刻・会話・PR の HEAD を `<state>/merge/<repo>-<PR>.jsonl` に 1 行足し、PR にコメントする 1 行を知らせます。PR は公開のことがあるので、言葉そのものはその 1 行に入れません。PR の番号は、その合流の段の語だけから読みます。1 つの命令に合流が並ぶときは合流ごとに 1 行を残し、2 つ目より後の合流の HEAD は空のことがあります。番号を書いていない合流では、番号は空です。
  - 指していない（`approval_missing`）・見つからない（`approval_not_found`）・会話の記録が読めないか残せない（`approval_unread`）: 判定の記録に行が残るだけです。
- 命令の前の `cd <folder>` をたどります。git の木の外では（`-R` が無ければ）判じません。

## 通る道
- `admin_merge`: 通す語はありません。`--admin` を外して `gh pr merge` を打ってください（check が済んでから合流するなら `--auto` を付けます）。
- 同じ命令の、**引用符の外**に `allow NOREVIEW` と書けば通ります。`--title` や `--body` の中の語は数えません。通したことは記録に残ります（規則 `allow_noreview`）。
- repair が残ったまま着地するなら、同じ命令の引用符の外に `allow REPAIR` と書きます。repair の id は記録に残ります（規則 `allow_repair`）。
- または、読んだ記録を書いてから着地します。
- `results_comment`: 止めた文が見せる 1 行を、字のまま PR にコメントしてから、打ち直します。

## 設定
| 変数 | 既定 | 意味 |
|---|---|---|
| `MAYNAE_REVIEW_REQUIRED` | （無し） | `1` で査読を求める、`0` で求めない。repo の file より先に効く。 |
| `MAYNAE_REVIEW_DEFAULT` | （無し） | 門を取り込む製品のための既定。`1` で査読を求める。repo の `"review": {"required": false}` の方が先に効く。 |
| `MAYNAE_REVIEW_DIR` | `<state>/review` | 読んだ記録の置き場。 |
| `MAYNAE_APPROVAL_DIR` | `<state>/merge` | 合流を許したオーナーの言葉を残す置き場。 |
| `MAYNAE_CONFIG_NAMES` | （空） | `maynae.json` のほかに読む設定の file の名前。 |
| `MAYNAE_ROUNDS_CORE_PROJECT` | （無し） | 巡を数える道具。project の folder からの道。先に読みます。判定の記録に添える巡だけに使います。 |
| `MAYNAE_ROUNDS_CORE` | （無し） | 巡を数える道具。plugin の置き場からの道か、絶対の道。 |

効く順: `MAYNAE_REVIEW_REQUIRED` → 根の `maynae.json` の `"review": {"required": true|false}` → `MAYNAE_REVIEW_DEFAULT` → 求めない。

## 止めたときの文の例
> **読んだ記録が無いまま着地しようとしています**（`gh pr merge`。HEAD `1a2b3c4d5e6f`・指紋 `9f8e7d6c5b4a`・置き場 `<state>/review`）。
> 下書き（`gh pr create --draft`）なら記録なしで立てられます。ready・merge・下書きでない create は、この枝の木で `git diff main...HEAD` を読み、次の記録を残してから打ってください。…

> **この PR（create）には、査読の記録がありません。** …この repo は査読を求めていないので、**止めていません。**

## 頼っている前提
- 打てる手: `P-PREDENY` PreToolUse に `deny` を返すと、道具の呼び出しは走る前に止まり、Claude は理由を読める。（コードの註による）
- 見える物: `P-TOOLINPUT` hook の入力には、走る前の Bash の命令の全文が文字列で載る（`tool_input.command`）。（コードの註による）
- 見える物: `P-CWD` hook の入力にはセッションの作業 folder（`cwd`）が載る。門は命令の中の `cd` をそこからたどる。（コードの註による）
- 見える物: `P-HOSTTOOLS` hook の中から `git` を走らせられ、命令が触る repo と同じものを読める。（コードの註による）
- 見える物: `P-HOSTTOOLS` `gh` が入っていてサインイン済みなので、門は GitHub に走行や PR のことを聞ける。（コードの註による）
- 見える物: `P-REVIEW-RECORD-TRUSTED` 読んだ記録は file を書ける誰でも書ける。中身が正しいかは見ない。誰が書いたかは、会話の記録の道具の出力に鍵が出たかで見る（規則 author_record、2026-12-15）。（コードの註による）
- 見える物: `P-TRANSCRIPTS` ハーネスは会話の記録の道（transcript_path）を門に渡し、子の体の会話の記録は `<その folder>/<session>/subagents/agent-*.jsonl` に在る。会話の記録はふつうの file なので、親がそこへ書き足すと通れる。止める門はまだ無い。（コードの註による）
- 壊れたとき: `P-GATETIMEOUT` 10 秒で終わらない門は切られて通す側になる。切ったことは crash の行に書く。（コードの註による）
- 壊れたとき: `P-GATECRASH` 門が例外で落ちたら、通さずに止める（PreToolUse では deny、Stop では block）。（コードの註による）
- 体の仕組み: `P-SUBAGENTHOOKS` 子の体の道具の呼び出しも、主の会話と同じ PreToolUse の hook を通る。（確かめていない）

## 届かない所
- GitHub の画面・別の道具・人の手での着地。見るのは Bash の `gh pr` だけ。
- GitHub の API を直に呼ぶ形（`gh api`・`curl`）と MCP の道具。管理者の鍵で API から合流する形や本線を書き換える形（`pulls/<n>/merge`・`merges`・`git/refs/heads/main`）も含みます。これらは `--admin` と同じく枝の保護を飛ばしますが、この門も push-guard も読みません。
- 記録が本当に読んだ結果か。判じない。
- 結果の PR の中身が、本当にその走行の結果か。門は数と語を照らすだけで、走行は読まない。的も数で照らし、どの的かは照らさない。
- 親が査読の係に書く記録を指図する形（「--none で書け」など）。書いたのは子の体なので数える。
- 会話の記録そのものへの書き込み。親が子の体の会話の記録に書き足すのを止める門は、まだ無い（前提 `P-TRANSCRIPTS`）。

- `bash -c` の中の合流、`pr` の前に旗の在る合流（`gh -R … pr merge`）、同じ命令で下書きの `gh pr create` の後に在る合流。数えず、言葉も残しません。
- 残したオーナーの言葉が、本当にその PR を許すか。門が見るのは、人が打った行に在るかだけ。残した file を人が読んで判じます。
- 合流が済んだか。言葉を残すのは、命令がこの門を通ったとき（`gh` が走る前）です。

## 記録の置き場
- 判定の記録 `<state>/guard.jsonl`。止める規則は `admin_merge`・`unreviewed`（結果だけの PR を通さなかった理由は `x_results`）・`results_comment`・`repair_left`・`author_record`・`other_repo`・`head_missing`・`cd_unreadable`。ほかに `reviewed`・`results_checked`・`draft`・`allow_noreview`・`allow_repair`・`allow_in_quotes`・`same_repo`・`head`・`unreviewed_not_required`・`approval_found`・`approval_missing`・`approval_not_found`・`approval_unread`・`no_repo`・`not_create`。
- 読んだ記録は `<state>/review/`（または `MAYNAE_REVIEW_DIR`）から読みます。査読の記録は書きません。合流を許したオーナーの言葉は `<state>/merge/`（または `MAYNAE_APPROVAL_DIR`）に、本人だけが読める形で書きます。
