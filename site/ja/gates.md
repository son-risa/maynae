# 門（フック）

[English](../en/gates.md)

門は、Claude Code のフックの行事ごとに走る小さな script です。道具を使う前後・ターンの終わり・人の発言の後などに走り、作法を守らない動きを止めるか、一言添えます。26 本あります。門ごとの詳しい説明は [門の一覧](../../docs/gates/README_ja.md) にあります。

## 配線

```
hooks/hooks.json      すべての行事を受け口 1 本に配線する（10 の行事）
   ↓
hooks/dispatch.mts    受け口。どの門を呼ぶかを registry.json で決め、答えを 1 つにまとめる
   ↓
hooks/registry.json   行事 × 道具の名前 → 門の script と役
   ↓
hooks/<門>.mts         1 本の門。共通の部品は hooks/lib/
```

- `registry.json` に 1 行足せば門が増えます。Claude Code を起動し直す必要はありません。
- 複数の門が止めたときは、`dispatch.mts` が理由を全部並べて 1 つにまとめます。
- **落ちた門は、通さずに止めます。** 門が壊れて黙って通すことはありません。
- 道具が失敗したとき（PostToolUseFailure）は、道具を使った後（PostToolUse）の門で走らせます。

## 行事と門の数

| 行事 | 門の数 | 役の内訳 |
|---|---|---|
| 道具を使う前（PreToolUse） | 18 | 判定 14・書き換える 1・数える 3 |
| 道具を使った後（PostToolUse） | 8 | 溜める 3・添える 2・数える 3 |
| ターンの終わり（Stop） | 10 | 判定 7・数える 3 |
| 体の始まり（SubagentStart） | 1 | 溜める 1 |
| 体のターンの終わり（SubagentStop） | 3 | 判定 2・溜める 1 |
| 人の発言の後（UserPromptSubmit） | 4 | 数える 4 |
| 会話の始まり（SessionStart） | 3 | 溜める 1・数える 2 |
| 圧縮の前（PreCompact） | 1 | 数える 1 |

1 本の門が複数の行事で走るので、行の和は 26 より多くなります。数は名簿の行の数です。同じ行事に 2 行で載る門があります（道具を使う前の review-recorder は Agent と Skill、道具を使った後の cut-note は Bash と Grep|Glob）。そのため、門の本数で数えると、道具を使う前は 17 本、道具を使った後は 7 本です。`hooks.json` は SessionEnd と Notification も受け口に配線していますが、いまはどの門も載っていません。

役の意味:

- **判定**: 止めるか通すかを決めます。
- **書き換える**: 道具に渡す命令を書き換えます（cut-note だけ）。
- **溜める**: あとの行事で判じるためにデータを取っておきます。
- **添える**: 道具の結果に一言を足します。
- **数える**: 監査ログに書くだけで、止めません。

## 門の分け方

| 群 | 門 |
|---|---|
| 言い切りと報告 | hearsay-guard・intent-guard・progress-note・progress-guard・lang-guard・plain-note |
| 見ていない所を示す | cut-note・rc-guard |
| 戻せない操作と秘密 | secret-guard・discard-guard・transcript-guard・npm-age-guard・heavy-guard |
| git と PR | branch-guard・push-guard・pr-guard |
| 体と査読 | peer-guard・payload-guard・body-guard・review-recorder・bell-guard |
| 人が選ぶ | list-guard |
| 仕事の続き | stall-watch・compact-note・token-advice・usage-note |

## 通る道と、誰が開けられるか

止める門の多くには、通る道があります。たとえば `allow SECRET` という許しの語です。大事なのは、**その語を誰が書けるか**です。

- **人の一言だけ**: 門がそのターンの人自身の発言から語を読むときです。AI の文・命令の中・別のセッションの便・自動の知らせにある語は数えません。いまは `allow NPM`・`allow SECRET` などがこれです。
- **AI も書ける**: 門が AI の書く命令や返事から語を読むときです。AI が自分で開けられるので、止めるのでなく「通した事実を記録に残す」門です。
- **誰も開けられない**: 通る語が無い門です（list-guard の一覧の file、heavy-guard など）。

門ごと・条件ごとの一覧は、[要件の表](requirements.md)の判定の表（`rules.json`）にあります。

## 監査ログ

門は判定のたびに `<state>/guard.jsonl` に JSON を 1 行書きます。どの門が、いつ、何に当たり、止めたか通したかが残ります。機微な情報を取り除いた写しは [隠した写しを作る道具](send.md) で作れます。この道具は何も送りません。
