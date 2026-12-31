# intent-guard

[English](intent-guard.md) · [門の一覧](README_ja.md)

## 守るもの
最後の返事で、コードが「どう作られたか（設計の意図）」を断定したとき、同じターンで、その断定を否定しうるもの（試験・仕様・対照の走行）を見に行ったかを確かめます。断定が正しいかは判定しません。反対側を探したかだけを見ます。

## 動くとき
| 行事 | 道具 | 役 |
|---|---|---|
| PostToolUse | すべて（読むのは Bash・Grep・Glob・Read・WebSearch・WebFetch） | 溜める |
| Stop | — | 判定 |
| SubagentStop | — | 判定 |

## 止める・知らせる条件
- **溜める**（PostToolUse）: 探す道具の入力（`command`・`pattern`・`path`・`file_path`・`query`・`glob`）に `test`・`spec`・`__tests__`・`_test.`・`.test.`・`conftest`・`対照`・`ctrl_`・`baseline` のどれかがあれば、そのターンに「探した」印を付けます。
- **ふだんは記録だけ**（`unprobed`。`MAYNAE_INTENT_STOP=1` ならターンの終わりを止めます）: 最後の返事に設計の断定があり、そのターンに「探した」印が無いとき。画面には何も出しません。断定の語は日本語の形だけです: `上流の意図`・`上流のバグ`・`上流の欠陥`・`設計の意図`・`意図的に`・`設計どおり`・`設計上の`・`わざと…している`・`意図している`・`想定されている` など。英語の返事はこの語に当たりません。
- **止める**（`words_unreadable`）: 製品の語の file（`MAYNAE_WORDS_FILE`）が指定されているのに、読めない・無い・`intent_control` の一覧が無いとき。
- 通した回も記録します: `none`（断定なし）・`no_message`・`probed`（探した）・`hedged`・`allow_intent`。

## 通る道
- 同じターンで、道具を使って試験・仕様・対照を見に行く。
- または、同じ返事の中で「確かめていない」と断る。次の語を断りと数えます: `確かめていない`・`確認していない`・`試験は見ていない`・`読んだだけ`・`推測`・`かもしれない`・`断定できない`・`未確認`・`見ていません`。記録には `hedged` と残ります。
- または、返事そのものに `allow INTENT` と書く（門が読むのは Claude の最後の返事で、人の言葉ではありません）。記録には `allow_intent` と残ります。

## 設定
| 変数 | 既定 | 意味 |
|---|---|---|
| `MAYNAE_INTENT_STOP` | （無し） | `1` にすると、`unprobed` を記録だけでなく止めます。 |
| `MAYNAE_WORDS_FILE` | （無し） | 製品の語の file。その `intent_control` の一覧が、「探した」と数える語を足します。作業の木の `gate-words.json` では足せません。README_ja.md を見てください。 |

## 止めたときの文の例
> **設計の意図を断定しているのに、否定する側を探していない。**
>
>   書いた語: 「設計どおり」
>   このターンで探した反証源: **0件**
>
> …
> **先に探すこと。**
>   試験    その挙動を assert している試験が無いか grep する
>   対照    条件を1つ外した走行と比べる
>   仕様    そう書いてある文書が無いか探す
>
> **探せないなら、断って書くこと**（「試験は見ていない」「確かめていない」）。
> それでも通すなら `allow INTENT` と書くこと。**判定の記録に残る。**

## 頼っている前提
- 見える物 — `P-LASTREPLY`: Stop・SubagentStop の入力に、最後の返事が `last_assistant_message` として載る。（確かめていない）
- 打てる手 — `P-STOPBLOCK`: Stop・SubagentStop で `decision: block` を返すと、Claude は続けて理由を読む。（確かめていない）
- 時機 — `P-STOPONCE`: 止めたあとの次の Stop には `stop_hook_active` が true で来る。門は 2 度目を止めないので、1 つのターンを止めるのは 1 回まで。（コードの註による）
- 見える物 — `P-TOOLINPUT`: PostToolUse に道具の入力（`command`・`pattern`・`path`・`file_path`・`query`・`glob`）が載るので、何を探したかを呼び出しごとに読める。（確かめていない）
- 見える物 — `P-SESSIONID`: `session_id` と `transcript_path`（子の体なら `agent_id` も）で、ターンの探した記録をほかの会話と分けられる。（コードの註による）
- 壊れたとき — `P-GATECRASH`: 例外で落ちた門は閉じる: PreToolUse では拒否し、Stop・SubagentStop・UserPromptSubmit では止める。ほかの行事では通す。（コードの註による）
- 壊れたとき — `P-GATETIMEOUT`: 入口は門ごとに 10 秒で打ち切る。打ち切った門は通し、`timeout` と書く。（コードの註による）

## 届かない所
- 実際に何を読んだか（「探した」は道具の入力の語で見る。中身は見ない）。
- 英語の断定と、原因を外に置く断定（「相手の側が変わったので」など）。断定の語は日本語の短い一覧だけ。
- 誰のコードか（自分のコードの説明にも当たる）。
- 子の体が探したことは、その子の体の分だけに数え、親のターンには数えない。
- 一覧（Bash・Grep・Glob・Read・WebSearch・WebFetch）に無い MCP の道具などで探したこと。

## 記録の置き場
- 判定の記録 `<state>/guard.jsonl`。規則: `unprobed`・`probed`・`hedged`・`allow_intent`・`none`・`no_message`・`words_unreadable`。
- ターンごとの file `<state>/intent/<session|transcript|agent>.json` に、そのターンの探す入力（1 つ 200 字まで）を溜めます。ターンの終わりに消します。
