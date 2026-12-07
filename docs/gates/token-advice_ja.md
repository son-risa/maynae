# token-advice

[English](token-advice.md) · [門の一覧](README_ja.md)

## 守るもの
トークンを減らす手伝いをします。自動圧縮の設定を勧め、会話の文脈が大きくなったら知らせます。設定は変えず、何も止めません。

## 動くとき
| 行事 | 道具 | 役 |
|---|---|---|
| SessionStart | — | 数える |
| Stop | — | 数える |

## 止める・知らせる条件
- SessionStart（起動・再開・圧縮の後）で知らせます（`advised`）: 自動圧縮の窓が設定されていないか、300,000 トークンより大きいとき。知らせは人（systemMessage）と Claude（additionalContext）の両方に出します。設定は次の順に読み、最初に見つけた値を使います。環境変数 `CLAUDE_CODE_AUTO_COMPACT_WINDOW`。次に `<cwd>/.claude/settings.local.json`・`<cwd>/.claude/settings.json`・`~/.claude/settings.json` の `autoCompactWindow` か `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW`。読めない file は飛ばします。
- Stop で知らせます（`context_noted`）: 文脈が 250,000 トークンを超えたとき。大きさは、会話の記録の最後の assistant の行（本筋の行だけ）の `input_tokens + cache_read_input_tokens + cache_creation_input_tokens` です。知らせは段ごとに会話で 1 回です。段は 25 万・35 万・45 万…（10 万ずつ）です。自動圧縮の設定が無いか 300,000 より大きければ、推奨の設定も添えます。
- 確かめが落ちたときは何も出しません（`setting_failed`・`context_failed`）。

## 通る道
止めないので、通る道は要りません。

## 設定
| 変数 | 既定 | 意味 |
|---|---|---|
| `CLAUDE_CODE_AUTO_COMPACT_WINDOW` | 無し | Claude Code の設定。門は読むだけです。 |
| `MAYNAE_BRAND` | `maynae` | 知らせの頭に出す名前。 |

推奨の値（300,000）・最初の段（250,000）・段の刻み（100,000）はコードに決めてあります。

## 止めたときの文の例（知らせ）
> **maynae token-advice: 自動圧縮の窓を 300000 トークンにすることを勧めます**（設定が無く、既定の約 967K で圧縮されます）。トークンを減らすためです。`~/.claude/settings.json` に次の 2 行を足すと、次の起動から効きます（この知らせは設定を変えていません）: …

> **maynae token-advice: 文脈が約 26 万トークンになりました**（257412 トークン）。…/compact を使ってください（この段の知らせはこの会話で 1 回だけ）

## 頼っている前提
- 時機 `P-SESSIONSOURCE`: SessionStart には `source`（`startup`・`resume`・`compact`）が載る。（コードの註による）
- 見える物 `P-TRANSCRIPTSHAPE`: 会話の記録の本筋の assistant の行に、入力とキャッシュのトークン数を持つ `message.usage` が載る。（コードの註による）
- 体の仕組み `P-AUTO-COMPACT-SETTING`: Claude Code の自動圧縮の窓は、`CLAUDE_CODE_AUTO_COMPACT_WINDOW` か設定 file の `autoCompactWindow` で決まり、既定は約 967K。（コードの註による）
- 打てる手 `P-SYSMSG`: hook の `systemMessage` は人の画面に出る。（コードの註による）
- 壊れたとき `P-GATETIMEOUT`: 入口は門 1 本に約 10 秒を与える。だから門は会話の記録を後ろから 8 MB までしか読まない。（コードの註による）

## 届かない所
- 環境変数と、読む 3 つの設定 file のほかで与えた設定（たとえば管理された設定やコマンドの旗）。
- subagent の文脈（本筋でない行は飛ばす）。
- 最後の usage が末尾から 8 MB より前にある記録。

## 記録の置き場
- 判定の記録 `<state>/guard.jsonl`。枝: `advised`・`setting_ok`・`setting_failed`・`not_start`・`context_noted`・`context_small`・`context_seen`・`no_usage`・`context_failed`。
- 知らせた段: `<state>/token-advice/<会話の id>.json`。
