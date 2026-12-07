# hearsay-guard

[English](hearsay-guard.md) · [門の一覧](README_ja.md)

## 守るもの
確かめた以上のことを言い切る最後の返事を見つけます。たとえば、出力を切った後や、どこを探したかを書かずに「無い」「全部」と書く返事。試験の一部だけを走らせて「全部通った」と書く返事。分母の無い合格。外から届いた話を確かめずに事実として書く返事です。

## 動くとき
| 行事 | 道具 | 役 |
|---|---|---|
| PostToolUse | Bash | 溜める（このターンの命令と、出力の行数を控える） |
| Stop | — | 判定 |
| SubagentStop | — | 判定 |

subagent は、親とは別の控えを持ちます。

## 止める・知らせる条件
門は最後の返事を読みます。日本語の返事では日本語の言い方を読みます。`none` や `all of them` のような英語の語は、返事が英語のときだけ数えます。

ふだんから止めるもの:
- `proxy_metric`: 太字の **全部 PASS**・**すべて緑** のような合格（全・すべて・全部 と PASS・緑・通過・合格・成功）を、同じ行に「N 本中 N 本」なしで書いたとき。訂正や引用は止めません。
- `unverified_hearsay`: 外から届いた話（「外部から」「別セッションから」「〜によると」「〜とのこと」、`MAYNAE_HEARSAY_SOURCES` の名前）を事実として書き、このターンに命令を 1 回も走らせていないとき。そういう文がどれも「〜とのことです」「〜と言っています」で終わるなら通します。
- `words_unreadable`: `MAYNAE_WORDS_FILE` の語の file か、木の中の `gate-words.json` が読めないとき。語が足りないまま判じず、止めます。

**ふだんは記録だけのもの**（止めず、何も見せません。`MAYNAE_HEARSAY_STOP=1` で止め、`MAYNAE_HEARSAY_TELL=1` で 1 行の知らせを出します）:
- `truncated_claim`: このターンに命令の出力を切り（`| head`・`| tail`・`head -5`・`grep -m`・`--max-count`・`| sed -n 'A,Bp'`）、返事が範囲なしで「無い」「全部」と書いたとき。何かをする命令（`git push`・`git commit`・`gh pr create`・`npm install`・`mkdir` など）の出力を切ったときは数えません。出力が上限より少なかったとき、1 つだけ変数に取るとき（`f=$(ls -t | head -1)`）も数えません。
- `scope_unstated`: このターンに探し（`grep`・`rg`・`find`・`ls`・`glob`）、返事がどこを探したかを書かずに「無い」「全部」と書いたとき。
- `partial_test_claim`: このターンに `test_*.py|js|ts|mts` の一部だけを走らせ、repo にはもっとあり、返事が範囲（「この 2 本では」「N 本中 N 本」）なしで試験が通ったと書いたとき。

範囲を書いたと見なすもの: 道、「確かめた範囲」などの語、場所といっしょの「見ていない」、「N 本中 N 本」の分母、「N 件中 M 件まで」。

## 通る道
- 断りを書きます。返事のどこかに断りがあれば、返事全体を通し、記録に残します（`hedged`）。例: 未検証・かもしれ・伝聞・確かめていない・言い切れない、英語の unverified・might・truncated・not exhaustive。
- 範囲を書きます。どこを探し、どこを見ていないか。または「N 本中 N 本」。
- 止めた後の書き直し（同じターンの 2 回目の Stop）は判じません（`second_stop`）。
- この門に `allow` の語はありません。

## 設定
| 変数 | 既定 | 意味 |
|---|---|---|
| `MAYNAE_HEARSAY_STOP` | 無し | `1` にすると、`truncated_claim`・`scope_unstated`・`partial_test_claim` を記録だけでなく止めます。 |
| `MAYNAE_HEARSAY_TELL` | 無し | `1` にすると、記録だけのものを人に 1 行で見せます。 |
| `MAYNAE_HEARSAY_SOURCES` | 無し | 外の出どころの名前を足します。カンマ区切りで、文字どおりに当てます。 |
| `MAYNAE_WORDS_FILE` | 無し | 製品の語の file。その `count_nouns` は、分母の名詞と「○○はもう無い」の名詞に足されます。 |
| `MAYNAE_CONFIG_NAMES` | 無し | 木の根の印になる file の名前を足します。`gate-words.json` を探すのはそこまでです。 |
| `CLAUDE_CODE_ENTRYPOINT` | — | Claude Code の値。`cli` なら、止めたとき 1 行だけ足すよう頼みます。ほかでは答えを丸ごと書き直すよう頼みます。 |

木の中の `gate-words.json` は、門の止めを増やす向きにしか使いません。使うのは `count_nouns` を「○○はもう無い」の形に足すことだけです。語の file のことは README_ja.md を見てください。

## 止めたときの文の例
> **合格を、分母なしで断定している。**
>
>   **全部 PASS**
>
> 「全部通った」は、**何本中いくつ**かが書かれていないと、「通った」なのか「**見ていない**」なのか読む側から区別が付かない。
> …
> **「N本中 N本」の形で書くこと。** 数えていないなら、数えてから書く。

> **外部から届いた話を、確かめずに断定している。**
>
> このターンで、実行を1回もしていない（Bash / 試験を走らせていない）。
> …
> **確かめてから書くか、「未検証」「伝聞」と断ること。**

## 頼っている前提
- 見える物 `P-LASTREPLY`: Stop の入力に、最後の返事が `last_assistant_message` として載る。（コードの註による）
- 時機 `P-STOPONCE`: Stop を止めた後、同じターンの次の Stop には `stop_hook_active` が付く。門はそれを見て書き直しを通せる。（コードの註による）
- 打てる手 `P-STOPBLOCK`: Stop で `decision: block` を返すと、Claude は理由を読んで続けて書き直す。（確かめていない）
- 見える物 `P-TOOLRESPONSE`: Bash の PostToolUse には、出力が `tool_response.stdout` として載る。（確かめていない）
- 時機 `P-EVENTS`・`P-FAILEVENT`: ターンの Bash の実行はどれも Stop の前に PostToolUse を起こす。だから Stop が読むとき、控えはそろっている。（確かめていない）
- 体の仕組み `P-AGENTID`・`P-SAMESESSION`: subagent の呼び出しには `agent_id` が付き、`session_id` と `transcript_path` は親と同じ。（コードの註による）
- 体の仕組み `P-ENTRYPOINT-CLI`: `CLAUDE_CODE_ENTRYPOINT=cli` なら止めた答えが画面に残る。`-p` や subagent では最後の文だけが返る。（コードの註による）
- 見える物 `P-CWD`: 入力に、作業の folder `cwd` が載る。（確かめていない）

## 届かない所
- 表に無い言い方。
- 切る道具を使わずに狭めた探し方（`grep -r X one/folder`）。
- Read・Grep・Glob の上限と、web の調べ。コードは控えられるが、道具の後には Bash しか登録が無い。
- 日本語の返事の中の英語の言い切りの語。
- 言い切りそのものが正しいか。読むのは語だけ。

## 記録の置き場
- 判定の記録 `<state>/guard.jsonl`。枝: `proxy_metric`・`unverified_hearsay`・`words_unreadable`（止めた）、`truncated_claim`・`scope_unstated`・`partial_test_claim`（止めた。ふだんは `tell_only` 付きの note の行）、`hedged`・`ok`（通した）、`second_stop`・`no_message`。Stop の行には返事の長さを残し、文は残しません。
- ターンの控え: `<state>/hearsay/<会話・記録・agent の id>.json`。Stop が読んだら消します。
