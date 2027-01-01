# usage-note

[English](usage-note.md) · [門の一覧](README_ja.md)

## 守るもの
7 日枠の使用率を Claude に知らせ、終えられない仕事を始めないようにします。使用率は status line に出ますが、それは人にしか見えません。何も止めません。

**使用率の status line が要ります。** Claude Code が使用率を渡すのは status line の台本だけで、plugin は status line を置けません。`~/.claude/settings.json` に次の 1 行を置くか、1 回の起動だけなら `claude --settings '…'` で渡してください。

```json
{"statusLine": {"type": "command", "command": "node <plugin>/usage/usage-line.ts", "refreshInterval": 600}}
```

無ければ値が無いので、この門は何も言いません。

## 動くとき
| 行事 | 道具 | 役 |
|---|---|---|
| PostToolUse | すべて | 数える |
| UserPromptSubmit | — | 数える |

## 止める・知らせる条件
使用率とリセットまでの時間を、会話と枠ごとに 1 回ずつ知らせます（`usage_told`）。
- `known`: この会話で使用率が初めて分かったとき。
- `80`・`90`: 使用率が 80・90 に届いたとき。
- `pace`: 今までのペースだと、リセットの時刻に 100% を超える見込みのとき。見込みは status line が出します。枠の始めの 1 日は出ません。

同時に来た物は 1 つの知らせにまとめます。次の枠か、無料リセット（5 ポイント以上の下がり）の後は数え直します。下がってから 1 時間は、5 ポイント以上高い値をリセットの前の古い値とみて使いません。値が無い・壊れている・6 時間たった・枠が終わったとき、子の体の中、`claude -p` の走行では黙ります。確かめが落ちたときは何も出しません（`note_failed`）。

## 通る道
止めないので、通る道は要りません。

## 設定
| 変数 | 既定 | 意味 |
|---|---|---|
| `MAYNAE_BRAND` | `maynae` | 知らせの頭に出す名前。 |
| `MAYNAE_USAGE_HOURLY_USD` | `10` | status line の目安。この会話がこの 1 時間に、このドルの額を超えて使ったら一言添えます。 |
| `MAYNAE_USAGE_NOW` | 無し | 時計を固定します（ISO の時刻）。試験のためです。 |

「最大 2 倍使える」期間の終わりの時刻（ISO）を `<state>/usage/double-until` に置くと、その後の時間を見込みで 2 倍に数えます。

## 止めたときの文の例（知らせ）
> maynae usage-note: 7 日枠の使用率はいま 81% です。リセットまで 2 日 3 時間。
> 残りで終えられる仕事かを見てから始めてください。急がない重い仕事はリセットの後に回し、終えられないときは利用者に伝えてください。

## 頼っている前提
- 見える物 `P-STATUSLINE-USAGE`: 使用率は、最初の応答の後から、status line の台本だけに渡る。（Claude Code の文書による）
- 見える物 `P-AGENTID`・`P-SESSIONID`: 子の体は `agent_id`、会話は `session_id` で見分ける。（コードの註による）
- 打てる手 `P-ADDCONTEXT`: `additionalContext` は、何も止めずに Claude に届く。（コードの註による）
- 体の仕組み `P-ENTRYPOINT-CLI`: `claude -p` の走行では `CLAUDE_CODE_ENTRYPOINT` が `sdk` で始まる。（コードの註による）

## 届かない所
- この機械で status line を置いていない会話と、別の機械で使った分（ここのどれかの会話が応答を受けるまで）。
- 会話の始め: status line が値を置くのは、最初の行から費用が増えた後です。この 6 時間にほかの会話も値を置いていなければ、最初の知らせは最初の発言のときでなく、その後に出ます。
- 5 時間枠。
- 知らせの後に Claude が何をするか。

## 記録の置き場
- 判定の記録 `<state>/guard.jsonl`。枝: `usage_told`（`at`・`seven`・`projected`・`told` が載る）・`usage_unknown`（使える値が無かった。会話ごとに 1 行。同じ会話に `usage_told` も無ければ、status line を置いていないのかもしれません）・`note_failed`。
- 知らせた印: 空の file `<state>/usage-note/<会話>-<リセット>-<起点>-<どれか>`。
- status line: `<state>/usage/rate-<UTC の日付>.jsonl` と `<state>/usage/latest.json`。
