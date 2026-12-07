# plain-note

[English](plain-note.md) · [門の一覧](README_ja.md)

## 守るもの
人に渡す文（手紙・メール・メッセージ・案内）が、スキル `plain-writing` に沿うよう手伝います。返事の前に Claude へ一言伝え、返事の後に見つけたことを記録します。何も止めません。

## 動くとき
| 行事 | 道具 | 役 |
|---|---|---|
| UserPromptSubmit | — | 数える |
| Stop | — | 数える |
| PostToolUse | Write・Edit | 数える |

**この門は、確かめの「芯」が要ります。** 門は `MAYNAE_PLAIN_CORE` が指す芯を読みます。既定では、plugin の folder の 2 つ上の `packages/core/src/plain-check.ts` を探します。公開している plugin には、この file が入っていません。芯が無いと、門は何もせず、毎回 `no_core` と記録します。

## 止める・知らせる条件
芯があるとき:
- UserPromptSubmit で知らせます（`prompt_noted`）: 人の発言が、人に渡す文の相談に読めるとき。門は Claude 向けの一言を足します。仕組みやほかの会話が入れた知らせの中の語は数えません。
- Stop で記録します（`reply_found`）: 最後の返事に当たりがあるとき。囲み（fence）の中は使い道ごとの決まりで、残りは共通の決まりだけで確かめます。
- PostToolUse で記録します（`file_found`）: Claude が人向けの文書の file（`.md`・`.txt`、handoff や docs の folder の下）を書いたとき。Write なら `content` を、Edit なら `new_string` を確かめます。
どの場合も止めません。芯が落ちたときは何も出しません（`check_failed`）。

## 通る道
止めないので、通る道は要りません。

## 設定
| 変数 | 既定 | 意味 |
|---|---|---|
| `MAYNAE_PLAIN_CORE` | plugin の folder から `../../packages/core/src/plain-check.ts` | 確かめの芯の道。plugin の folder からの道か、絶対の道。 |
| `MAYNAE_BRAND` | `maynae` | 一言の頭に出す名前。 |

## 止めたときの文の例（差し込む一言）
> maynae plain-note: この発言は、人に渡す文（手紙・メール・メッセージ・案内など）の相談と読みました。返事は skill plain-writing の手順で書き、次の 2 つを守ってください。① 読み手と使い道…が分からなければ、選択肢を示して 1 回だけ聞く。② 渡す文面は ```文面:<使い道> の囲みに入れる…

## 頼っている前提
- 見える物 `P-PROMPT`: UserPromptSubmit の `prompt` に人の文が載る。貼り付けた文・システムの知らせ・作業の知らせは、それぞれのタグに入る。（コードの註による）
- 見える物 `P-LASTREPLY`: Stop の入力に、最後の返事が `last_assistant_message` として載る。（コードの註による）
- 打てる手 `P-ADDCONTEXT`: hook の `additionalContext` は、次の文の前にモデルに届く。（確かめていない）

## 届かない所
- 芯が無いときは全部（公開の plugin には入っていない）。
- Bash（`cat > f`）・NotebookEdit・MCP の道具で書いた文書。読むのは Write と Edit だけ。
- 人が会話から写して手で直した文。

## 記録の置き場
- 判定の記録 `<state>/guard.jsonl`。枝: `prompt_noted`・`prompt_plain`・`reply_found`・`reply_clean`・`reply_empty`・`file_found`・`file_clean`・`not_doc`・`no_core`・`check_failed`。記録には決まりの id と使い道だけを残し、文は残しません。
- 当たり: `<state>/plain-note/findings.jsonl`。返事か file ごとに 1 行（当たりは 1 行に 50 件まで）。
