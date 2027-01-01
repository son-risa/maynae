# 門の一覧

[English](README.md)

`adapters/claude-code/hooks/registry.json` に載った門（26 本）を、1 本ずつ 1 頁で説明します。いちばん上の `README_ja.md` にある 1 行の説明はそのまま残ります。この頁たちは、その詳しい版です。

どの頁も同じ節でできています。守るもの・動くとき・止める／知らせる条件・通る道・設定・止めたときの文の例・頼っている前提・届かない所・記録の置き場です。

## この頁で使う言葉

- **止める**: 門が道具の呼び出しを断ります（PreToolUse）。または返事を差し戻します（Stop・SubagentStop）。Claude はやり方を変えなければなりません。
- **知らせる**: 門が Claude に一言を添えます。何も断りません。
- **判定の記録**: 門が判断するたびに、`<state>/guard.jsonl` に JSON を 1 行書きます。`<state>` は `MAYNAE_STATE_DIR` です。無ければ `$XDG_STATE_HOME/maynae`、それも無ければ `~/.local/state/maynae` です。`MAYNAE_GUARD_LOG` で記録の file を別の場所にできます。門が道具の呼び出しを止めた行（`"decision": "deny"`）にだけ、止めた中身を欄 `input` に書きます。Bash なら命令の形だけで、引数の値は書きません。段ごとのプログラムの名、サブコマンドを持つプログラム（git・npm・gh など）ならその最初のサブコマンド、印 `<<`（heredoc）・`-c`・リダイレクトと段の区切りです（例 `git push | head >`）。名とサブコマンドは決まった一覧の語だけを書き、一覧に無い名とサブコマンドは `?` にします。前置きの `NAME=値` と heredoc の本文は落とし、読めない命令は `〔伏せた〕` にします。ほかの道具は道具の名と file の道です（書く中身は書きません）。語の終わりで 500 字以内に切り、秘密を伏せます。秘密の file の名は `〔伏せた〕`、家の道（macOS と Linux の）は `~` にします。鍵の値らしい物があれば、`input` 全体を `〔伏せた〕` にします。`send/mask_log.ts` は `input` を書かないので、この機械の外へは出ません。
- **頼っている前提**: 門が当てにしている Claude Code や子の体の性質です。maynae はこれを変えられません。1 つずつ短い名（`P-...`）と種類を付けます。種類は、見える物（hook の入力に何が載るか）・打てる手（hook に何ができるか）・時機（行事の順）・体の仕組み（主の会話・子の体・別のセッション・権限の形）・壊れたとき（門が時間切れや落ちたときにどうなるか）です。「確かめていない」は、コードから確かめられなかったという意味です。
- **届かない所**: 門が見ていない抜け道です。門が守れる範囲の一部なので、隠さずに書きます。
- **役**（`registry.json` の欄）: 判定・数える・溜める（あとの行事のためにデータを取っておく）・書き換える（命令を書き換える）・添える。

## どの門にも効く設定

| 変数 | 既定 | 意味 |
|---|---|---|
| `MAYNAE_STATE_DIR` | `~/.local/state/maynae` | 判定の記録と門の印を置く folder です。 |
| `MAYNAE_GUARD_LOG` | `<state>/guard.jsonl` | 判定の記録を書く file です。 |
| `MAYNAE_OBSERVE` | なし | 終わりの日付（`YYYY-MM-DD`）です。その日までは、どの門も判定の記録に書くだけで、何も止めません。 |
| `MAYNAE_OBSERVE_GATES` | なし | `END:門,門` の形です。`MAYNAE_OBSERVE` と同じことを、名前を書いた門だけに行います。 |
| `MAYNAE_LANG` | `LC_ALL`・`LC_MESSAGES`・`LANG` から。無ければ英語 | 門の文の言語（`ja` か `en`）です。 |
| `MAYNAE_BRAND` | `maynae` | 知らせの頭に出す名前です。 |

門が途中で落ちたときは、返事を通さずに止めます。

## 動くときで分けた一覧

### 道具を使う前（PreToolUse）

| 門 | 道具 | すること |
|---|---|---|
| [body-guard](body-guard_ja.md) | すべて | 子の体（subagent）に、役に合った道具だけを使わせます。 |
| [peer-guard](peer-guard_ja.md) | Agent | 門番が同じ課題文を 2 回通したあとでだけ、査読の体を起こさせます。ほかの行事でも動きます。 |
| [payload-guard](payload-guard_ja.md) | Agent | 体に答えを渡してしまう課題文を止めます。 |
| [review-recorder](review-recorder_ja.md) | Agent・Skill | 査読を始めるたびに数えます。止めません。 |
| [cut-note](cut-note_ja.md) | Bash | 単純な `head`・`tail`・`sed -n` の切り方を書き換え、見ていない所を示します。Bash・Grep・Glob の後にも一言を添えます。 |
| [list-guard](list-guard_ja.md) | Write・Edit・NotebookEdit・Bash | 人の一覧に載ったものだけを足させます。 |
| [branch-guard](branch-guard_ja.md) | Bash | マージ済みの枝への押しと、`main` の上での commit を止めます。 |
| [rc-guard](rc-guard_ja.md) | Bash | 切る道具で終わるパイプの後ろで `$?` を読むのを止めます。 |
| [discard-guard](discard-guard_ja.md) | Bash | commit していない作業を捨てる git の命令を止めます。 |
| [npm-age-guard](npm-age-guard_ja.md) | Bash | npm の新しい版の待ちを外すのを止めます。 |
| [transcript-guard](transcript-guard_ja.md) | Bash・Write・Edit・NotebookEdit | 会話の記録に書くのを止めます。 |
| [secret-guard](secret-guard_ja.md) | Bash・Read・Write・Edit・NotebookEdit・Glob・Grep | 秘密の値を読む・刷る・写す・送るのを止めます。 |
| [heavy-guard](heavy-guard_ja.md) | Bash | ディスクの空きが少ないときの重い build と、cargo の 2 本目を止めます。 |
| [push-guard](push-guard_ja.md) | Bash | 押してはいけない時の `git push` を止めます。 |
| [pr-guard](pr-guard_ja.md) | Bash | 読んだ記録の無い PR の着地を止めます。 |
| [bell-guard](bell-guard_ja.md) | SendMessage | file を指さない長いメッセージを止めます。 |
| [lang-guard](lang-guard_ja.md) | すべて | `MAYNAE_REPLY_LANG=ja` のときだけ、返事を日本語に保ちます。 |

### 道具を使った後（PostToolUse）

| 門 | 道具 | すること |
|---|---|---|
| [hearsay-guard](hearsay-guard_ja.md) | Bash | 走らせた命令を、ターンの終わりの判定のために溜めます。 |
| [intent-guard](intent-guard_ja.md) | すべて | 見たものを、ターンの終わりの判定のために溜めます。 |
| [plain-note](plain-note_ja.md) | Write・Edit | 人に渡す文を調べます。止めません。 |
| [usage-note](usage-note_ja.md) | すべて | 7 日枠の使用率を Claude に知らせます。初めて分かったとき・80%・90%・尽きる見込みのときです。止めません。 |

### ターンの終わり（Stop・SubagentStop）

| 門 | すること |
|---|---|
| [hearsay-guard](hearsay-guard_ja.md) | 確かめた範囲を超えた「無い」「全部」「全部通った」を見つけます。 |
| [intent-guard](intent-guard_ja.md) | コードの意図を言い切る前に、試験・仕様・対照を見たかを確かめます。 |
| [progress-guard](progress-guard_ja.md) | 進み具合の返事に、何を待つかと残りの分数を書かせます。 |
| [stall-watch](stall-watch_ja.md) | 動かすものが無いまま残った仕事を数えます。止めません。 |
| [span-policies](span-policies_ja.md) | 人の一言が何も足さずに再開させた止まりを数えます。止めません。 |
| [token-advice](token-advice_ja.md) | 自動圧縮の設定を勧めます。止めません。 |

`peer-guard`・`rc-guard`・`push-guard`・`lang-guard`・`plain-note` も Stop で動きます。それぞれの頁を見てください。

### ほかの行事

| 門 | 行事 | すること |
|---|---|---|
| [progress-note](progress-note_ja.md) | UserPromptSubmit | 「どこまで進んだ？」への答え方を Claude に伝えます。 |
| [plain-note](plain-note_ja.md) | UserPromptSubmit | わかりやすく書く手筋を Claude に伝えます。 |
| [review-recorder](review-recorder_ja.md) | UserPromptSubmit | 人が頼んだ査読を数えます。 |
| [usage-note](usage-note_ja.md) | UserPromptSubmit | 7 日枠の使用率を Claude に知らせます。初めて分かったとき・80%・90%・尽きる見込みのときです。 |
| [compact-note](compact-note_ja.md) | PreCompact・SessionStart | 圧縮の前に仕事の状態を書き置き、圧縮の後に読み直させます。 |
| [token-advice](token-advice_ja.md) | SessionStart | 自動圧縮の設定を勧めます。 |
| [peer-guard](peer-guard_ja.md) | SessionStart | 査読の決まりのための状態を溜めます。 |
| [peer-guard](peer-guard_ja.md) | SubagentStart | 始まる門番に、機械が記録から見つけた行を渡します。 |

## 組で分けた一覧

26 本の門は、守るものによって 6 つの組に分かれます。

| 組 | 門 | 守るもの |
|---|---|---|
| 守りの門 | secret-guard・discard-guard・transcript-guard・npm-age-guard・heavy-guard | 秘密の値・捨てたら戻せない作業・会話の記録・入れる部品・機械の余力 |
| 合流の門 | pr-guard・push-guard・branch-guard | PR の着地・押す時機・枝 |
| 確かめの門 | hearsay-guard・intent-guard・rc-guard | 見ていないことを「確かめた」と言わない・終わりの状態の読み違え |
| 伝え方の門 | lang-guard・progress-guard・bell-guard・list-guard | 返事の言語・進み具合の伝え方・呼び鈴の長さ・人の一覧 |
| 体の門 | body-guard・payload-guard・peer-guard | 子の体（subagent）の道具・課題文・査読の起こし方 |
| 知らせ（止めない） | compact-note・cut-note・plain-note・progress-note・token-advice・stall-watch・span-policies・review-recorder・usage-note | 一言を添える・数える |

門のほかに、作法が 4 つ（plain-writing・report-manners・research-manners・requirements-manners）と、体が 2 組 5 つあります。査読の体（gatekeeper・peer・clusterer）と、確かめの体（replicator・blind-reader）です。

## 試験の言葉

- **稼働試験**: 門・作法・体が、決めたとおりに動くかを試す試験です。`tests/` にあり、誰でも、いつでも走らせられます。
- **約束試験**: 約束（番号の付いた、守るべき決め）と結んだ稼働試験です。約束は台帳の `promises.json` にあります。
