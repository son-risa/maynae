# body-guard

[English](body-guard.md) · [門の一覧](README_ja.md)

## 守るもの
子の体（subagent）が道具をどう使うかを縛ります。体の定義の `tools:` の行では書けない部分です。目隠しの読み手と下書きの読み手には道具を使わせません。査読の体には会話の記録を読ませません。文脈がとても大きくなった体は 1 回だけ止め、便を書かせます。

## 動くとき
| 行事 | 道具 | 役 |
|---|---|---|
| PreToolUse | すべて | 判定 |

見るのは子の体の呼び出し（入力に `agent_id` があるもの）だけです。親の会話の呼び出しは `main_thread` と記録し、縛りません。

## 止める・知らせる条件
- **1 回だけ止める**（`context_full`）: 文脈が 250,000 トークンを超えた子の体。大きさは、その体の記録（親の記録の隣の `<session>/subagents/agent-<agent_id>.jsonl`）の最後の返事の `input_tokens`・`cache_read_input_tokens`・`cache_creation_input_tokens` の和で読みます。止めるのは上限を超えた最初の 1 回だけなので、体は便を書けます。記録が読めないときは止めません（`context_unread`）。目隠しの読み手と下書きの読み手には当てません。
- この plugin の体（`subagent_type` が `MAYNAE_AGENT_NS` のどれかの名と `:` で始まる）には:
  - **止める**（`blind`）: `blind-reader` と `drafter` のすべての道具呼び出し。
  - **止める**（`transcript`）: `file_path`・`path`・`pattern`・`glob`・Bash の命令に、`.claude/projects`・`.claude/history.jsonl`・`.claude/teams` を含む呼び出し（`~/` や `$HOME/` の形も見ます）。
  - それ以外は通し、道具と対象（3 つまで）を記録します（`tool_ok`）。
- ほかの体には: 同じ会話の記録の読み取りを**記録するだけ**で止めません（`transcript_unbound`）。そのあと `not_ours` と書きます。
- 縛れないもの: 追試者の Bash が書き換えること。変数・分割・符号化で隠した会話の記録の道。

## 通る道
- 通す語はありません。`context_full` は、次の呼び出しから通ります。

## 設定
| 変数 | 既定 | 意味 |
|---|---|---|
| `MAYNAE_AGENT_NS` | `maynae` | 体を配る plugin の名前。コンマで並べると（`acme,maynae`）、どの名前の体も守ります。 |

## 止めたときの文の例
> 目隠しの読み手は、**道具を1つも使いません。** 渡された文面だけを見てください。指し示されているファイルを開いた時点で、この検査は成立しなくなります。

> **会話のやりとりが入っている場所を読もうとしている。**
>   対象: ~/.claude/projects/…
>
> …**書かれて残された成果物は読んでよく、会話は読んではいけません。**

> **この体の文脈が 262000 トークンになり、上限の 250000 を超えました。**この呼び出しは 1 回だけ止めています。

## 頼っている前提
- 打てる手 — `P-PREDENY`: PreToolUse で `permissionDecision: deny` を返すと、道具の呼び出しが止まり、理由が Claude に見える。（確かめていない）
- 体の仕組み — `P-SUBAGENTHOOKS`・`P-AGENTTYPE`: 子の体の道具呼び出しにも PreToolUse が発火し、`agent_type` が付く。（コードの註による）
- 見える物 — `P-AGENTID`: 子の体のフックの入力には `agent_id` があり、親の会話には無い（`agent_type` は `claude --agent` でも付く）。（コードの註による）
- 見える物 — `P-SUBAGENT-RECORD`: 子の体の記録は親の記録の隣の `<session>/subagents/agent-<agent_id>.jsonl` にあり、assistant の行に `usage` のトークン数が載る。（コードの註による）
- 体の仕組み — `P-AGENTTOOLS`: 道具ゼロの体は定義できない（`tools:` を空にすると全部持つ）。だから目隠しの読み手は、ここで全部の呼び出しを拒んで縛る。（コードの註による）
- 見える物 — `P-TRANSCRIPT-PLACES`: 会話の記録は `.claude/projects`・`.claude/history.jsonl`・`.claude/teams` の下にある。（コードの註による）
- 壊れたとき — `P-GATECRASH`: 例外で落ちた門は閉じる: PreToolUse では拒否し、Stop・SubagentStop・UserPromptSubmit では止める。ほかの行事では通す。（コードの註による）
- 壊れたとき — `P-GATETIMEOUT`: 入口は門ごとに 10 秒で打ち切る。打ち切った門は通し、`timeout` と書く。（コードの註による）

## 届かない所
- 殻の変数・分割・符号化を通った会話の記録の道（Bash は文字の一致でしか見ない）。
- 追試者の Bash が書き換えること（命令を解析しない）。
- 名前空間の外の体が会話の記録を読むこと（数えるだけで止めない）。
- file を読む MCP の道具。
- 体の記録が読めないときは、文脈の上限を当てない（`context_unread`）。

## 記録の置き場
- 判定の記録 `<state>/guard.jsonl`。行事は `PreToolUse/body` と書き、`agent_type`・`agent_id`・`tool` の欄を付けます。規則: `blind`・`transcript`・`transcript_unbound`・`tool_ok`・`context_full`・`context_unread`・`main_thread`・`not_ours`。
- 体ごとの印 `<state>/body-context/<agent_id>.done`。`context_full` を 1 回だけにするために使います。
