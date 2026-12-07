# heavy-guard

[English](heavy-guard.md) · [門の一覧](README_ja.md)

## 守るもの
重い build や試験は、ディスクを埋めたり、機械に負荷をかけすぎたりします。この門は、ディスクの空きが少ないときの重い命令と、cargo の build・試験が走っている間の 2 本目を止めます。

## 動くとき
| 行事 | 道具 | 役 |
|---|---|---|
| PreToolUse | Bash | 判定 |

## 止める・知らせる条件
- 空きが下限より少ないとき、重い命令を止めます（規則 `low_disk`）。空きは、作業中の folder のあるディスクと、システムのディスクのうち少ない方で見ます。
- cargo の build か試験がもう走っているとき、重い cargo の命令を止めます（規則 `cargo_running`）。走っているかは `pgrep` で調べます。1 つの命令の中で重い cargo を 2 本、裏に回したときも「同時に走る」と数えます。
- 門が重いと見る命令:
  - cargo: `build`・`test`・`run`・`check`・`clippy`・`doc`・`install`・`bench`・`nextest`・`package`・`publish` など（`+toolchain` 付きも）
  - npm: `ci`・`install`・`test`・`install-test`、`npm run build…`・`npm run test…`
  - yarn・pnpm・bun: `install`・`add`・`ci`・`test`・`build`、`run build…`・`run test…`、何も付けない `yarn`
  - ほかに `node --test`、`npx tsc`・`bunx tsc`、`flutter build`、`xcodebuild`、`docker build`（`buildx build`・`compose build` も）、`pytest`、`pip install`、`python -m pytest`、`python -m pip install`、`uv pip install`、`tamarin-prover`
- 使い方や版を聞くだけの命令（`--help`・`--version`・`--dry-run` など）は軽いので通します。
- 包む命令（`timeout`・`nice`・`env`・`sudo` など）の後ろ、殻の `-c`、`eval`、`find -exec`、`$(…)` の中も読みます。
- `pgrep` が無いときや空きが読めないときは、その確かめを外し、知らせの行を書きます（規則 `unseen`）。見えなかったことでは止めません。

## 通る道
- 通す語はありません。先に空きを作るか（例: 合流済みの作業木や build の出力を消す）、走っている cargo が終わるのを待ってください。
- `MAYNAE_HEAVY_MIN_FREE_GB=0` にすると、空きを見なくなります。

## 設定
| 変数 | 既定 | 意味 |
|---|---|---|
| `MAYNAE_HEAVY_MIN_FREE_GB` | `10` | 空きの下限（GB）。`0` で空きを見ない。数でない値やマイナスの値は 10 として扱う。 |

## 止めたときの文の例
> **ディスクの空きが 6.20 GB で、下限の 10 GB より少ないので、重い命令を止めました。**
>
> 打とうとした命令: cargo test
>
> …合流済みの作業木や build の出力を消して空きを作ってから打ってください。

> **cargo の build か試験が、もう走っています。** …走っている cargo が終わってから打ってください。通す語はありません。

## 頼っている前提
- 打てる手: `P-PREDENY` PreToolUse に `deny` を返すと、道具の呼び出しは走る前に止まり、Claude は理由を読める。（コードの註による）
- 見える物: `P-TOOLINPUT` hook の入力には、走る前の Bash の命令の全文が文字列で載る（`tool_input.command`）。（コードの註による）
- 見える物: `P-CWD` hook の入力にはセッションの作業 folder（`cwd`）が載る。門は命令の中の `cd` をそこからたどる。（コードの註による）
- 見える物: `P-HOSTTOOLS` `pgrep` で走っている process の命令行が見えるので、走っている cargo の build・試験を見つけられる。（コードの註による）
- 見える物: `P-HOSTTOOLS` hook の中からディスクの空きを読める（`statfs`）。（コードの註による）
- 壊れたとき: `P-GATETIMEOUT` 10 秒で終わらない門は切られて通す側になる。切ったことは crash の行に書く。（コードの註による）
- 壊れたとき: `P-GATECRASH` 門が例外で落ちたら、通さずに止める（PreToolUse では deny、Stop では block）。（コードの註による）
- 体の仕組み: `P-SUBAGENTHOOKS` 子の体の道具の呼び出しも、主の会話と同じ PreToolUse の hook を通る。（確かめていない）

## 届かない所
- 台本や Makefile の中で起きる重い仕事（`make`・`./build.sh`）。読むのは命令の語だけ。
- 人が別の端末で、または別の道具で起こした重い仕事。
- `pgrep` が無いとき（Windows など）の 2 本目の cargo と、読めないときの空き。門は知らせの行を書いて通す。
- 殻の展開（変数・alias・関数）と、4 段より深い入れ子の命令。

## 記録の置き場
- 判定の記録 `<state>/guard.jsonl`。規則は `low_disk`・`cargo_running`（止めた）、`heavy_ok`（通した）、`unseen`（確かめを外した）、`not_heavy`（重い命令が無い）。行には空きと下限（GB）も書きます。
