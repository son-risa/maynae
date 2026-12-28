# 拡張のしかた

[English](../en/extending.md)

## 門を足す

1. `packages/core/hooks/` に門の script（`.mts`）を置きます。標準入力でフックの JSON を受け取り、共通の部品（`hooks/lib/gate.mts`）で答えと監査ログの行を書きます。
2. `hooks/registry.json` の行事の下に 1 行足します。

   ```json
   "Stop": [{ "script": "my-guard.mts", "role": "判定" }]
   ```

   道具の前後の行事では `"matcher": "Bash"` のように道具の名前（`|` で複数）を書きます。`role` は 判定・書き換える・溜める・添える・数える のどれかです。
3. 止めたときの文を `packages/core/data/gate_messages.json` に日本語と英語の組で足します。
4. `tests/test_gate_<門>.ts` に、止める試験と、同じ形で通る試験（陰性対照）を足します。
5. [要件の表](requirements.md)の判定の表（`docs/requirements/data/rules.json`）に、門の条件を 1 行ずつ足します。`test_requirements_data.ts` は、配線に在って判定の行の無い門を赤にします。
6. 門の頁を `docs/gates/<門>.md` と `<門>_ja.md` に書きます。

Claude Code を起動し直す必要はありません。受け口が呼ぶたびに `registry.json` を読みます。

## 分野の語を足す

hearsay-guard と intent-guard は、分野ごとの語を語の file から受け取ります。

```json
{"intent_control": ["golden file"], "count_nouns": ["シナリオ"]}
```

- `intent_control`: intent-guard が「試験・仕様・対照を見に行った」と数える語。
- `count_nouns`: hearsay-guard が読む名詞。「N 本の○○がすべて」を分母を書いた形と、「○○はもう無い」を言い切った形と読みます。

語の file は repo の中に置くと、根までで最も近いものが効きます。repo の外でも効かせるときは `MAYNAE_WORDS_FILE` で指します。読めない file は、黙って無視せずにターンの終わりで止めます。

## 別の名前で組み込む

maynae を製品の中に組み込むときの設定です。

| 変数 | 意味 |
|---|---|
| `MAYNAE_BRAND` | 門の知らせの頭に出す名前（既定 `maynae`）。 |
| `MAYNAE_AGENT_NS` | 体の名前空間。コンマ区切り（既定 `maynae`）。 |
| `MAYNAE_CONFIG_NAMES` | `maynae.json` と並んで「門が縛る repo」の印になる file の名前を足します（コンマ区切り）。 |
| `MAYNAE_HEARSAY_SOURCES` | hearsay-guard が「別のセッション」と同じに扱う出どころの名前を足します。 |
| `MAYNAE_REVIEW_DEFAULT` | `1` で pr-guard の既定を「止める」にします。 |

設定の全部は、[要件の表](requirements.md)の設定の表（`settings.json`）にあります。

## ほかのハーネスへ（計画中）

いまの門は Claude Code のフックの形で書いています。判定の芯と各ハーネスの口を分ける計画は [ユースケース](use-cases.md) にあります。
