# peer-guard

[English](peer-guard.md) · [門の一覧](README_ja.md)

## 守るもの
査読の体（subagent）の起動を、呼び出す側で見張ります。費用の高い査読は、門番の体が同じ課題文を 2 回通したあとでだけ始められます。体に名前を付けさせません。返ってきた 2 つの査読は、自分で突き合わせず突き合わせの体に渡させます。体が「観測した」と言うなら、道具を呼んだ記録が要ります。ターンの中で起こした重い実行系を、動いたまま残させません。

## 動くとき
| 行事 | 道具 | 役 |
|---|---|---|
| PreToolUse | Agent | 判定 |
| PostToolUse | Agent | 溜める |
| Stop | — | 判定 |
| SubagentStart | — | 溜める |
| SubagentStop | — | 溜める |
| SessionStart | — | 溜める |

「守る体」は、plugin の `agents/` にある体と、`subagent_type` が `MAYNAE_AGENT_NS` のどれかの名と `:` で始まる体です。`name` の規則だけは、`tools:` の行を書いた体も守ります（plugin の `agents/`・`~/.claude/agents/`・作業の project の `.claude/agents/`・ほかに入れた plugin）。ほかの Agent の呼び出しは記録しません。

## 止める・知らせる条件
起動のとき（PreToolUse、守る体だけ）。この順に見ます:
- **止める**（`name`）: `name` を渡す起動。名前を付けた体は、ほかの体の名簿に載り、`tools:` の縛りが外れ、結果が返りません。
- **止める**（`unreadable`）: plugin の `agents/` が読めないときの、`name` つきの起動。
- **止める**（`relay_truncated`）: `clusterer` の課題文に、同じ課題で返ってきた体の本文の尾（空白を除いた末尾 60 字）が無いとき。要約でなく本文を渡してください。
- **止める**（`foreign_material`）: 課題文の `<<<FOUND hash=…` の札が、この課題のハッシュと違うとき。
- `gatekeeper` の起動で: 読めない `FOLLOWS:` の行があれば**止めます**（`round_malformed`）。
- 変更の査読（`SCOPE:` か `FOLLOWS:` の行がある）で: 1〜10 個の file を名指す `FIRST:` の行が無い（`task_no_first`）・diff を貼っている（`task_diff_pasted`）・課題文が `MAYNAE_TASK_MAX_CHARS` 字より長い（`task_too_long`）ときに**止めます**。
- 査読の巡（`gatekeeper` の課題文に `FOLLOWS: <記録の鍵>`）。巡を数える道具が設定されているときだけ（設定の節を見てください）、前の巡の記録をその道具に通します。助言が「続けてよい」でない（`round_advice`）・記録に問題がある（`round_problems`）・記録が無い（`round_no_record`）・記録の commit がこの木に無い（`round_other_tree`）・道具が落ちた（`round_crash`）ときに**止めます**。`CAUSE: ci` と書いた巡は、指摘 0 で閉じた巡のあとで、その commit か後の commit の CI が失敗だと `gh` で確かめられたときだけ通します（`round_cause_ci`。確かめられなければ `round_cause_unverified`）。道具が無いときは止めず、`round_core_missing` と記録します。
- 門番が走る前に、巡を数える道具の隣の手伝いが記録を探すことがあります（止めません。`presearch_*`）。起動の中身は変えません。Claude Code の auto mode は門より先に起動を調べ、門が変えた起動を断るからです。見つけた行は、課題文の始めを見出しにして、状態の置き場に置きます。
- `agents/*.md` の `cost_kt` が `MAYNAE_GATE_COST_KT`（100）より小さい体は、ここで通ります（`cheap`）。配っている体では、門番が要るのは `peer`（200）だけです。
- 費用の高い体は: 課題文が `<<<TASK … TASK>>>` で挟まれていない（`no_marker`）・そのハッシュの門番の判定が無い（`no_verdict`）・最後の判定か、`MAYNAE_GATE_TTL_SEC` の期限内の判定のどれか 1 つが `LAUNCH` でない（`no_launch`。後から `LAUNCH` が出ても消えません）・判定が全部 `MAYNAE_GATE_TTL_SEC` より古い（`stale`）・新しい `LAUNCH` が 2 つ無い（`need_second`）・この課題ですでに 2 体を起こした（`over_bodies`）ときに**止めます**。課題文を 1 字でも変えると、ハッシュが変わります。

門番が始まるとき（SubagentStart）: 同じ会話で 10 分以内に置いた塊を、課題文の始めと一緒に渡します（`presearch_given`）。いくつか待っているときは、それぞれの課題文の始めと file の道を渡し、自分の分を読ませます。

体が返ったとき（PostToolUse）と体が終わるとき（SubagentStop）: 門番の `VERDICT: LAUNCH|NO_LAUNCH` の行を、課題のハッシュごとに控えます（非同期の門番は、あとで出力の file から、門番の地の文と `SubagentHandback` で渡した報告を読み、判定のある最後の文を採ります）。1 つの文に両方の判定があれば、どこで読んだ文でも NO_LAUNCH と読みます。1 行に両方を並べただけの形（`VERDICT: LAUNCH|NO_LAUNCH`・`LAUNCH か NO_LAUNCH`）も同じです。LAUNCH の後ろの理由の文に NO_LAUNCH の語があるだけなら、LAUNCH のままです。返ってきた査読の体は、その課題の「未処理の山」に足し、本文の尾を残します。体（目隠しの読み手と下書きの読み手を除く）の本文が観測を主張し（`観測回数: N回`・`observations: N`・`wc -l`・`grep`・`rg`）、body-guard の記録にその体の道具呼び出しが無いときは、控えておきます。

ターンの終わり（Stop）:
- **止める**（`vm_left`）: ターンの始めには無かった重い実行系が、いま動いているとき（`ps` で `qemu-system`・`vfkit`・`colima`・`podman`・`OrbStack`・`com.docker`・`VirtualBox`・`VBoxHeadless` を探します）。
- **止める**（`unbacked_report`）: 体の観測の主張に、道具呼び出しの裏づけが無かったとき。
- **1 回だけ止める**（`self_merged`）: このセッションで、同じ課題文の査読の体が 2 つ以上返り、突き合わせの体を起こしていないとき。

## 通る道
- `vm_left` は、Claude の最後の返事に `allow VM` と書けば通ります（門が読むのは返事で、人の言葉ではありません）。記録には `allow_vm` と残ります。
- 巡の助言で止めたときは、人が書いた `allow ROUND` か `ROUND off` で通ります。巡を数える道具が、人の言葉からこれを読みます。記録には `allow_round`・`round_off` と残ります。
- 門番の課題文に、行の頭から `ANOTHER ROUND:` と理由（10 字以上）を書いた行が在っても、巡の助言の止めは通ります。引用や字下げの行・コードの柵の中・埋めていない `<…>` は数えません。Claude が聞かずに書いてよい行です。理由と前の巡の助言を人に知らせ、記録に `round_reported` と残します。ほかの止め（記録が無い・誤りがある・別の木・道具が落ちた）は通りません。
- ほかの規則には通す語がありません。同じ課題の塊で門番を（2 回）通す・`name` を外す・突き合わせに本文を渡す・実行系を止める、のどれかをしてください。

## 設定
| 変数 | 既定 | 意味 |
|---|---|---|
| `MAYNAE_AGENT_NS` | `maynae` | 体を配る plugin の名前。コンマで並べると（`acme,maynae`）、どの名前の体も守ります。門の文は先頭の名で体を呼ぶので、門番の居る plugin の名を先頭に書きます。 |
| `MAYNAE_GATE_COST_KT` | `100` | `cost_kt` がこれより小さい体は、門番の規則を飛ばします。`cost_kt` の無い体は高い体として扱います。 |
| `MAYNAE_GATE_TTL_SEC` | `21600`（6 時間） | 門番の判定が使える時間。 |
| `MAYNAE_TASK_MAX_CHARS` | `4000` | 変更の査読の課題文の長さの上限。 |
| `MAYNAE_GATE_DIR` | `<state>/gate` | 判定の置き場。 |
| `MAYNAE_REVIEW_DIR` | `<state>/review` | 査読の記録を読む置き場。 |
| `MAYNAE_ROUNDS_CORE_PROJECT` | （無し） | 巡を数える道具。project の folder からの道。先に読みます。 |
| `MAYNAE_ROUNDS_CORE` | （無し） | 巡を数える道具。plugin の置き場からの道か、絶対の道。 |
| `MAYNAE_PEER_TAIL_HOURS` | `6` | 体の道具呼び出しを探すとき、判定の記録をどこまでさかのぼるか（時間）。 |
| `MAYNAE_PEER_TAIL_MAX` | 1 GiB | 判定の記録を末尾から読む量の上限。 |
| `MAYNAE_AGENT_ROOTS` | （無し） | `tools:` を書いた体を探す folder を足します（`:` で区切る）。 |
| `MAYNAE_VM_FAKE` | （無し） | 動いている実行系の名前を足します（試験用。足すことしかできません）。 |

## 止めたときの文の例
> 門番は1回しか通していない。**起動する前に、もう一度通すこと。**
> …
> **同じ課題文で、もう一度 maynae:gatekeeper を通すこと。** 2回とも LAUNCH のときだけ通る。**1回でも NO_LAUNCH なら止まる**

> **このターンで重い実行系を起こして、止めずに終わろうとしている。**
>
>   増えたもの: podman
> …
> **止めてから終わること。** `podman machine stop` / `colima stop` など、1回打てば済む。
> **続けて使うなら `allow VM` と書くこと。判定の記録に残る。**

## 頼っている前提
- 打てる手 — `P-PREDENY`: PreToolUse で `permissionDecision: deny` を返すと、道具の呼び出しが止まり、理由が Claude に見える。（確かめていない）
- 打てる手 — `P-STOPBLOCK`: Stop・SubagentStop で `decision: block` を返すと、Claude は続けて理由を読む。（確かめていない）
- 時機 — `P-STOPONCE`: 止めたあとの次の Stop には `stop_hook_active` が true で来る。門は 2 度目を止めないので、1 つのターンを止めるのは 1 回まで。（コードの註による）
- 見える物 — `P-LASTREPLY`: Stop・SubagentStop の入力に、最後の返事が `last_assistant_message` として載る。（確かめていない）
- 体の仕組み — `P-NAME-LIFTS-TOOLS`: `name` を渡した子の体は、ほかの体の名簿に載り、`tools:` の縛りが外れ、結果が返らない。（コードの註による）
- 見える物 — `P-TOOLRESPONSE`・`P-BODYRESULT`: Agent の PostToolUse には、体の本文が `tool_response.content` に載る。非同期の起動では代わりに `outputFile` が載る。（コードの註による）
- 打てる手 — `P-BODYSTART`: SubagentStart で返した注記（`additionalContext`）は、始まる体が読む。どの起動の体かは入力に無い。（本物の走行で見た）
- 時機 — `P-LASTREPLY`・`P-EVENTS`: 体が終わるとき SubagentStop が発火し、最後の本文が `last_assistant_message` に載る。どの起動の体かは言わない。（コードの註による）
- 時機 — `P-SESSIONSOURCE`: SessionStart は始め・再開・clear・要約で発火し、`source` がどれかを言う。（コードの註による）
- 見える物 — `P-HOSTTOOLS`: 重い実行系は `ps -Ao comm` に名前で出る。（確かめていない）
- 見える物 — `P-SUBAGENTHOOKS`・`P-AGENTID`: body-guard が体の道具呼び出しごとに `tool_ok` の行を書くので、行の無い体は道具を呼んでいない。（コードの註による）
- 壊れたとき — `P-GATECRASH`: 例外で落ちた門は閉じる: PreToolUse では拒否し、Stop・SubagentStop・UserPromptSubmit では止める。ほかの行事では通す。（コードの註による）
- 壊れたとき — `P-GATETIMEOUT`: 入口は門ごとに 10 秒で打ち切る。打ち切った門は通し、`timeout` と書く。（コードの註による）

## 届かない所
- plugin が配らず名前空間にも無い体（general-purpose などの組み込みの体は定義の file が無い）。その体の `name` は数えるだけ。
- 名前の一覧に無い実行系と、ターンの外で起こした実行系（人・別のセッション・予約）。
- `<<<TASK … TASK>>>` で挟まずに起こした体を、断らずに自分で突き合わせること。
- 少数の型に無い言い回しの観測の主張。
- 巡を数える道具が無いときの巡の規則（通す）。
- 始まる門番がどの起動の体か。塊がいくつか待っているときは、推測で 1 つを渡さず、自分の分の見つけ方を渡す。
- 2 つの門番が同時に終わると、SubagentStop ではどの判定かを見分けられない（推測せず記録だけ）。

## 記録の置き場
- 判定の記録 `<state>/guard.jsonl`。`subagent_type` と `name` の欄を付けます。
- `<state>/gate/<hash>.json`: 課題ごとの門番の判定と、起こした体。
- `<state>/gate/<会話のハッシュ>.<課題のハッシュ>.presearch`: 門番のために見つけた行。頭に課題文の始めが付きます。10 分より古い物は、次に門番が始まるときに消します。
- `<state>/pending/<session>--<hash>.json`: 課題ごとに返ってきた査読の体（突き合わせの体が返るか、`self_merged` で 1 回止めると消します）。
- `<state>/relay/<hash>.json`: 返ってきた本文の尾。
- `<guard.jsonl>.unbacked/<session>.jsonl`: 裏づけの無い観測の主張。
- `<state>/vm/<session|agent>.json`: 始めに動いていた実行系（SessionStart で置き、要約のときは残します）。
