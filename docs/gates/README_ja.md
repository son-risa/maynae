# 門の一覧

[English](README.md)

`adapters/claude-code/hooks/registry.json` に載った門（25 本）を、1 本ずつ 1 頁で説明します。いちばん上の `README_ja.md` にある 1 行の説明はそのまま残ります。この頁たちは、その詳しい版です。

どの頁も同じ節でできています。守るもの・動くとき・止める／知らせる条件・通る道・設定・止めたときの文の例・頼っている前提・届かない所・記録の置き場です。

## この頁で使う言葉

- **止める**: 門が道具の呼び出しを断ります（PreToolUse）。または返事を差し戻します（Stop・SubagentStop）。Claude はやり方を変えなければなりません。
- **知らせる**: 門が Claude に一言を添えます。何も断りません。
- **判定の記録**: 門が判断するたびに、`<state>/guard.jsonl` に JSON を 1 行書きます。`<state>` は `MAYNAE_STATE_DIR` です。無ければ `$XDG_STATE_HOME/maynae`、それも無ければ `~/.local/state/maynae` です。`MAYNAE_GUARD_LOG` で記録の file を別の場所にできます。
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

### ターンの終わり（Stop・SubagentStop）

| 門 | すること |
|---|---|
| [hearsay-guard](hearsay-guard_ja.md) | 確かめた範囲を超えた「無い」「全部」「全部通った」を見つけます。 |
| [intent-guard](intent-guard_ja.md) | コードの意図を言い切る前に、試験・仕様・対照を見たかを確かめます。 |
| [progress-guard](progress-guard_ja.md) | 進み具合の返事に、何を待つかと残りの分数を書かせます。 |
| [stall-watch](stall-watch_ja.md) | 動かすものが無いまま残った仕事を数えます。止めません。 |
| [token-advice](token-advice_ja.md) | 自動圧縮の設定を勧めます。止めません。 |

`peer-guard`・`rc-guard`・`push-guard`・`lang-guard`・`plain-note` も Stop で動きます。それぞれの頁を見てください。

### ほかの行事

| 門 | 行事 | すること |
|---|---|---|
| [progress-note](progress-note_ja.md) | UserPromptSubmit | 「どこまで進んだ？」への答え方を Claude に伝えます。 |
| [plain-note](plain-note_ja.md) | UserPromptSubmit | わかりやすく書く手筋を Claude に伝えます。 |
| [review-recorder](review-recorder_ja.md) | UserPromptSubmit | 人が頼んだ査読を数えます。 |
| [compact-note](compact-note_ja.md) | PreCompact・SessionStart | 圧縮の前に仕事の状態を書き置き、圧縮の後に読み直させます。 |
| [token-advice](token-advice_ja.md) | SessionStart | 自動圧縮の設定を勧めます。 |
| [peer-guard](peer-guard_ja.md) | SessionStart | 査読の決まりのための状態を溜めます。 |
