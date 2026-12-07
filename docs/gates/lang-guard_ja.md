# lang-guard

[English](lang-guard.md) · [門の一覧](README_ja.md)

## 守るもの
日本語を話す人への Claude の文を、日本語のままにします。返事は、直前の入力（英語の知らせや道具の出力）の言語に引きずられやすいからです。`MAYNAE_REPLY_LANG=ja` のときだけ動きます。

## 動くとき
| 行事 | 道具 | 役 |
|---|---|---|
| PreToolUse | すべて | 数える（ただし道具を 1 回止めることがあります。下を見てください） |
| PostToolUse | すべて | 数える |
| Stop | — | 判定 |

subagent の文は読みません。SubagentStop には登録がなく、道具の合間でも subagent の呼び出しは飛ばします。

## 止める・知らせる条件
コードの囲み・行の中のコード・URL・道は数えません。残りの中で、日本語の字（仮名・漢字）と英字を数えます。
- Stop で止めます（`english`）: このターンに書いた文で、数えた字が 80 以上あり、日本語が 1 割未満のとき。最後の返事だけでなく、前の Stop の後に書いた文を全部読みます。80 字に満たない短い文は、まとめて 1 つとして判じます。
- Stop で止めます（`chinese`）: 文が中国語に読めるとき。中国語にしかない字が、ほかの漢字と並んで 2 つあるとき。または、その字が 1 つで、漢字が 10 字以上あり、仮名が 0 のとき。この判定では引用も数えません。
- PostToolUse で知らせます（`english_midturn`・`chinese_midturn`）: 前に見た後の道具の合間の文が、英語（数えた字 40 から）か中国語のとき。そして次の道具に印を付けます。
- PreToolUse で、印の付いた次の道具を 1 回止めます（`midturn_held`）。止めると印は消えるので、同じ呼び出しは 2 回目に通ります。
- PreToolUse で知らせます（`english_description`）: 道具の `description`（人の画面に出る説明）に英字が 12 以上あり、日本語が 1 割未満のとき。

## 通る道
- 返事の中に `allow LANG` と書きます（人が英語や中国語を頼んだとき）。これは人の言葉ではなく Claude の文です。門は通し、記録に残します（`allow_lang`）。
- 止めた後の書き直し（同じターンの 2 回目の Stop）は判じません。
- 数えるだけの形: `MAYNAE_REPLY_LANG_OBSERVE=YYYY-MM-DD` にすると、その日まで数えるだけにします。その後はふつうに止めます。この版では、日付の無い `1` は期限切れと読み、止めてそのことを知らせます。

## 設定
| 変数 | 既定 | 意味 |
|---|---|---|
| `MAYNAE_REPLY_LANG` | 無し（動かない） | `ja` で動きます。ほかの値では動きません。 |
| `MAYNAE_REPLY_LANG_OBSERVE` | 無し | 終わりの日付 `YYYY-MM-DD`。その日まで数えるだけにします（`english_observed`・`chinese_observed`）。 |

決まった数（80 字・1 割・合間の 40 字・説明の 12 字・中国語の漢字 10 字）はコードに決めてあります。

## 止めたときの文の例
> **このターンの利用者への文が、英語になっている。日本語でまとめ直すこと。**
>
>   英語ばかりの文 2 本 ／ 見た文 3 本（日本語の文字 12 ／ 英字 340。コード・URL・道は数えていない）
>
> …利用者が英語を頼んだのなら、返事の中に `allow LANG` と書く（判定の記録に残る）。

## 頼っている前提
- 見える物 `P-TRANSCRIPTPATH`・`P-TRANSCRIPTSHAPE`: `transcript_path` は会話の記録の JSONL を指す。1 行に 1 件で、ターンの間も読める。（コードの註による）
- 見える物 `P-LASTREPLY`: Stop の入力に、最後の返事が `last_assistant_message` として載る。（コードの註による）
- 時機 `P-STOPONCE`: Stop を止めた後、同じターンの次の Stop には `stop_hook_active` が付く。門はそれを見て書き直しを通せる。（コードの註による）
- 打てる手 `P-STOPBLOCK`: Stop で `decision: block` を返すと、Claude は理由を読んで続けて書き直す。（確かめていない）
- 打てる手 `P-PREDENY`: PreToolUse で deny を返すと、道具は走らず、理由が Claude に渡る。（確かめていない）
- 打てる手 `P-ADDCONTEXT`: hook の `additionalContext` は、次の文の前にモデルに届く。（確かめていない）
- 見える物 `P-DESCRIPTION-SHOWN`: 道具の呼び出しの `description` は、人の画面に出る。（コードの註による）
- 体の仕組み `P-AGENTID`・`P-SAMESESSION`: subagent の呼び出しには `agent_id` が付き、`session_id` と `transcript_path` は親と同じ。（コードの註による）

## 届かない所
- subagent の文。
- コードの囲み・行の中のコード・URL・道（わざと数えない）。
- 英語と中国語のほかの言語（たとえば韓国語は数えない）。
- `MAYNAE_REPLY_LANG` が `ja` でないときは全部。

## 記録の置き場
- 判定の記録 `<state>/guard.jsonl`。枝: `english`・`chinese`・`midturn_held`（止めた）、`english_midturn`・`chinese_midturn`・`english_description`・`english_observed`・`chinese_observed`（知らせた・数えた）、`japanese`・`allow_lang`（通した）、`off`・`short`・`no_message`（見なかった）。止めたターンでは、英語の文の頭 40 字を残します。機密らしい語は伏せます。
- 読んだ位置: `<state>/lang-guard/<会話と記録>.json`（前の Stop で読み終えた所）、`….mid.json`（道具の合間）、`….owe.json`（次の道具を止める印）。
