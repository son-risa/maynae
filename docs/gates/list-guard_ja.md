# list-guard

[English](list-guard.md) · [門の一覧](README_ja.md)

## 守るもの
AI が書いてよいものを、人が選べるようにします。Write と Edit で足せるのは、人が持つ一覧に載っているものだけです。AI は一覧を読めますが、書き換えられません。

## 動くとき
| 行事 | 道具 | 役 |
|---|---|---|
| PreToolUse | Write・Edit・NotebookEdit・Bash | 判定 |

## 止める・知らせる条件
- 一覧は、`MAYNAE_LIST` が指す JSON の file です。
  ```json
  { "watch": "\\b(ABC-[0-9]+)\\b", "items": ["ABC-12", "ABC-40"] }
  ```
  `watch` は正規表現です。最初の組（組が無ければ当たった所全体）が、見張るものになります。`items` は人が選んだものです。どちらも NFKC でそろえ、空白を除いてから比べます。
- **止める**（`unlisted`）: Write か Edit の後で、一覧に無い見張るものが、前より多く現れるとき。止めるのは増えるときだけです。一覧に無いものをすでに含む file でも、ほかの所は直せます。
- **止める**（`list_readonly`）: 一覧の file そのものへの Write・Edit・NotebookEdit（symlink や大文字小文字の違いも同じ file と読みます）。一覧の file の名前と、書く形（`tee`・`sed -i`・`mv`・`cp`・`rm`・`>` の書き出し・`git checkout`・`writeFile(...)` など）を両方含む Bash の命令。
- **知らせるだけで止めない**（`list_unreadable`）: `MAYNAE_LIST` があるのに、file が読めないか形が違うとき。その書き込みは判定しません。
- `MAYNAE_LIST` が無いときは寝ます（`no_list`）。書き込みごとに 1 行書き、何も止めません。
- 見ないもの: Bash がほかの file に書く中身と、NotebookEdit の cell。

## 通る道
- 通す語はありません。一覧に載っているもので書き直してください。一覧に足すべきものがあれば、人が手で一覧を直します。

## 設定
| 変数 | 既定 | 意味 |
|---|---|---|
| `MAYNAE_LIST` | （無し: 門は寝る） | 一覧の file の道。 |

## 止めたときの文の例
> **一覧に無いものを書こうとしている。** この file に書けるのは、人が決めた一覧（MAYNAE_LIST）に載っているものだけ。
>
>   一覧に無いもの: `ABC-99`
>
> **一覧に載っているものに書き直すこと。** …

> **一覧の file（list.json）は書き換えられない。** 一覧は人が選ぶもので、AI は読むだけ。通す語は無い。

## 頼っている前提
- 打てる手 — `P-PREDENY`: PreToolUse で `permissionDecision: deny` を返すと、道具の呼び出しが止まり、理由が Claude に見える。（確かめていない）
- 打てる手 — `P-ADDCONTEXT`: フックの `additionalContext` は、何も止めずに文として Claude に届く。（確かめていない）
- 見える物 — `P-TOOLINPUT`: Write の `tool_input` に `content` 全体が、Edit には `old_string`・`new_string`・`replace_all` が載るので、書いた後の中身を走る前に組み立てられる。（確かめていない）
- 見える物 — `P-TOOLINPUT`: Bash の `tool_input.command` に、書いたままの命令の文が載る。（確かめていない）
- 壊れたとき — `P-GATECRASH`: 例外で落ちた門は閉じる: PreToolUse では拒否し、Stop・SubagentStop・UserPromptSubmit では止める。ほかの行事では通す。（コードの註による）
- 壊れたとき — `P-GATETIMEOUT`: 入口は門ごとに 10 秒で打ち切る。打ち切った門は通し、`timeout` と書く。（コードの註による）

## 届かない所
- Bash がほかの file に書く中身（書く前に中身が分からない）。
- NotebookEdit の cell。
- 命令の行に名前を書かずに一覧の file を書き換える台本やプログラム。
- MCP の道具など、file を書くほかの道具。
- 人が手で直すこと（わざと通す。一覧を直すのは人）。
- 門そのものの file（plugin を変えられる人は門も変えられる）。

## 記録の置き場
- 判定の記録 `<state>/guard.jsonl`。規則: `clear`・`unlisted`・`list_readonly`・`no_list`・`list_unreadable`・`not_applied`（当てられない Edit）・`not_write`。記録には数だけを書き、見張るものそのものは書きません。
