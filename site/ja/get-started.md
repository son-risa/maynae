# 使い始める

[English](../en/get-started.md)

## 要るもの

- Claude Code
- Node.js 22.18 以降（`.ts`・`.mts` を直に走らせます）。依存も、組み立ての手順もありません。

## 入れる

Claude Code の中で次を打ちます。

```
/plugin marketplace add son-risa/maynae
/plugin install maynae@maynae
```

入れた後に Claude Code を起動し直してください。門・体・作法が一度に入ります。

## 動いているかを見る

門は判定のたびに、監査ログ（判定の記録）に JSON を 1 行書きます。

```
tail -n 5 ~/.local/state/maynae/guard.jsonl
```

置き場は `MAYNAE_STATE_DIR` で変えられます。無ければ `$XDG_STATE_HOME/maynae`、それも無ければ `~/.local/state/maynae` です。

## まず止めずに様子を見る

入れてすぐ止められると困るときは、終わりの日付を決めて、その日まで記録だけにできます。

```
export MAYNAE_OBSERVE=2027-01-31          # どの門も、この日までは記録だけ
export MAYNAE_OBSERVE_GATES=2027-01-31:push-guard,pr-guard   # 名前を書いた門だけ
```

日付の無い値や読めない値では、門はふつうに止めます（黙って切れたままにならないように）。

## 門の文の言語

門が止めたときの文は日本語と英語があります。`MAYNAE_LANG`（`ja` か `en`）、次に `LC_ALL`・`LC_MESSAGES`・`LANG` の順で決まり、どれも無ければ英語です。

返事そのものを日本語に保ちたいときは、`MAYNAE_REPLY_LANG=ja` で lang-guard が動きます。

## repo ごとの設定

repo の根に `maynae.json` を置くと、その repo では次の門が強くなります。

| 鍵 | 効く門 | 意味 |
|---|---|---|
| （file があるだけで） | branch-guard | `main`・`master` の上の commit を止めます。 |
| `"ci"` | push-guard | 手元の CI が今の中身で通った印が無い `git push` を止めます。 |
| `"review": {"required": true}` | pr-guard | 読んだ記録が無い PR の着地を止めます。 |

## 止められたら

門が止めたときの文には、何が当たったかと、どう直せば通るかが書いてあります。多くの門には通る道（許しの語）があり、それを人だけが書けるのか AI も書けるのかは、門ごとに違います。門ごとの頁の「通る道」を見てください（[門の一覧](../../docs/gates/README_ja.md)）。
