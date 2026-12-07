# stall-watch

[English](stall-watch.md) · [門の一覧](README_ja.md)

## 守るもの
返事が終わるときに、仕事が残っているのに、それを動かすものが何も無い状態を見張ります。今は数えるだけで、返事を止めません。

## 動くとき
| 行事 | 道具 | 役 |
|---|---|---|
| Stop | — | 数える |

## 止める・知らせる条件
- 止めません。画面にも何も出しません。門そのものが落ちたときも、記録に 1 行書くだけです（`hook_crashed`）。
- 返事の終わりごとに、会話の記録の最後の 4 MB を読み、仕事の表を作ります。
  - Claude は仕事の行を、何もしない殻の命令として書きます: `: work add ID 文`・`: work wait ID self|human|peer`・`: work done ID`。ID は英字・数字・`-`・`_` で、40 字までです。
  - ほかの会話へ問いを送ると、その相手を待つ行が足されます。ほかの会話から問いを受けると、Claude が答える行が足され、Claude がその相手へ送ると閉じます。「あなたに聞きます」や "I ask you" を含むか、`?` か `？` で終わる行がある文を、問いと数えます。
  - 裏で走っている作業（`run_in_background` の Bash・非同期の Agent・Monitor）を数えます。終わりの知らせが来たものと、TaskStop で止めたものは引きます。
- 判定: Claude が動かす行（`self`）が残り、裏で走っている作業が 0 なら、`would_stop`（止める門なら止めた）と書きます。
- ほかの規則: `ok_running`（行が残るが作業が走っている）・`ok_waiting`（残りは全部、人か相手の会話の待ち）・`no_rows`・`no_transcript`。

## 通る道
- 止めないので、通す語はありません。行を閉じるには `: work done ID` を打ちます。次に誰が動くかを示すには `: work wait ID human` か `: work wait ID peer` を打ちます。

## 設定
この門だけの設定はありません。

## 止めたときの文の例
文は出しません。

## 頼っている前提
- 見える物 — `P-TRANSCRIPTPATH`・`P-TRANSCRIPTSHAPE`: 入力に `transcript_path` が載り、記録は user と assistant の行・道具の呼び出し・結果を持つ JSON の行である。（コードの註による）
- 見える物 — `P-QUEUED`・`P-TRANSCRIPTWRITER`: 裏の作業が終わると、記録に task id か tool-use id を名指す `<task-notification>` が残る。ターンの途中に届いたものは `queued_command` の添え物になる。（コードの註による）
- 見える物 — `P-TOOLRESPONSE`: 裏で始めた呼び出しの結果は、文でそう言い（`running in background`・`Async agent launched`・`Monitor started`）、task id を含む。（コードの註による）
- 見える物 — `P-TRANSCRIPTWRITER`: ほかのセッションからの便は、記録に `<cross-session-message from=…>` として現れる。（コードの註による）
- 打てる手 — `P-NOOP-COMMAND`: Claude は Bash で `: work …` を打てる。殻は何もせず、その行が記録に残る。（コードの註による）
- 壊れたとき — `P-GATETIMEOUT`: 入口は門ごとに 10 秒で打ち切る。打ち切った門は通し、`timeout` と書く。（コードの註による）

## 届かない所
- 記録の最後の 4 MB より前に始めた裏の作業（取りこぼすので、走っている数が少なく出る。行に `tail_cut` を書く）。
- ScheduleWakeup などの目覚ましは、仕事を動かすものとして数えない。
- `: work` の行を書かずに、AI が頭の中だけで持っている仕事。
- 返事の中の「続けます」などの言葉（門は表だけを見て、言葉は見ない）。

## 記録の置き場
- 判定の記録 `<state>/guard.jsonl`: 返事ごとに 1 行。`would_stop`・開いている行の数・残っている行（5 つまで）・走っている作業の数・予約した作業の数（数えるだけで判定には使わない）・形の悪い仕事の行の数・`tail_cut`（記録が 4 MB より長いとき true。それより前に始めた作業を取りこぼすことがある）を書きます。
