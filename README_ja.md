# maynae

maynae は、AI エージェントに**仕事の作法を守らせる**ための部品の集まりです。

AI エージェントは、長い仕事の途中で、文で頼んだ作法を忘れます。調べた範囲を書かずに「ほかには無い」と言い切る、進み具合を聞かれて何を待っているかを書かない、秘密の file を読みに行く、といった形です。頼み直すだけでは、同じことが繰り返されます。maynae は、忘れると困る作法を機械で確かめ、守らなかったときにエージェントを止めます。止めたときは、何が当たったかと、どう直せば通るかを示します。

部品は 3 つです。

- **作法（skill）**: エージェントが仕事の途中で読む手順書です。書く・報告する・調べるとき、システムを要件にするときの 4 つがあります。
- **門（フック）**: エージェントが道具を使う前後や、ターンを終えるときに走る小さな script です。作法を守らない動きを止めるか、一言添えます。止めたときの文は、読むべき作法を名指しします。
- **体（下位エージェント）**: 1 つの論点を、互いの判定を知らない何人かで査読するための下位エージェントです。

このほかに、門の監査ログから機微な情報を取り除いた写しを作る道具（`send/`）があります。この道具は何も送りません。写しを送るかどうか、どう送るかは、あなたが決めます。

## 対応ハーネス

ハーネスは、AI のモデルを道具や会話の記録とつないで、エージェントとして動かす土台です。maynae の門は、ハーネスが出来事ごとに呼ぶ口（フック）に載ります。

| ハーネス | 状態 |
|---|---|
| Claude Code | 対応しています。プラグインとして入れます（下の「入れ方」）。 |
| AMATE | 次に対応します（計画中）。 |
| pi・Codex CLI・Gemini CLI・OpenClaw・Hermes Agent など | 広げられるかを調べています。 |

いまの門は、Claude Code のフックの入力と出力の形で書いています。これを、判定する芯（どのハーネスにも依らない）と、ハーネスごとの口に分けて、口を足せば同じ門と作法と体がほかのハーネスでも動くようにする計画です。門が頼っているハーネスの性質（道具の前に止められるか、会話の記録を読めるか、など）がほかのハーネスで成り立つかは、[要件の表](docs/requirements/README_ja.md)の前提ごとに確かめます。

## 作法（skill）

- **`plain-writing`**: 読み手に向けた文書や報告を書くときの手順です。先に読み手を決めること、分かりにくい文の型ごとの点検、たとえの選び方、報告の書き方（主張ごとに出所を添える・探した所を名指す・断りは短く）を扱います。点検表の型のうち機械で拾える形（定義の無い番号や略語・長い 1 文など）を正規表現で先に拾う道具 `bin/plain-lint.mjs` が付きます。拾うのは候補だけで、分かりやすいかを判じるのは読む人か AI です。
- **`report-manners`**: 仕事の結果やいまの状態を返すときの手順です。1 行目に「進めている（待ちも含む）・止まっていた・済んだ」と、いま何を待っているかを書き、表で段ごとの残り分数と根拠を示します。返す前に、してはいけないこと 13 項目で点検します。ほかの会話の進み具合を見る順、問いの目的（待つか・わかりたい・選ぶ・見通しを立てる・結果を使う）ごとに何を先に書くか、AI が自分で決めたことの書き方も書いてあります。
- **`research-manners`**: 「無い」「それで全部」「確かめた」と言う前に、探す・数える・確かめるための手順です。探す前に何をどこまで探すかを決め、探した所と探していない所を書きます。返す前に、してはいけないこと 10 項目で点検します。
- **`requirements-manners`**: 動いているシステムを、要件・試験に結んだ要件詳細・文書にする仕事の順です（コードからの目録、7 覧、非機能要件、要件詳細、台帳、文書、それを照らす CI）。段ごとに、実際につまずいたことを添え、後で直すときの順も書きます。

門がそれぞれ何を判じ、どの行事で走り、Claude Code のどの性質に頼っているかは、[docs/requirements/](docs/requirements/README_ja.md) に表で、門ごとの頁は [docs/gates/](docs/gates/README_ja.md) にあります。5 つの部品（門・体・作法・隠した写しを作る道具・試験）の案内は [site/ja/index.md](site/ja/index.md) から始まります。

## 門（フック）

- **`hearsay-guard.mts`**: Claude がターンを終えるときに動きます。確かめた範囲を超えた言い切りを 5 つの形で見つけ、既定では判定の記録に残すだけで、止めず、画面にも出しません: 外から来た話（別のセッション・子の体の報告）を確かめずに言い切った形、分母なしの「通った」、出力を切った後（`| head` など）の「無い」「全部」、どこを探したかを書かない「無い」「全部」、試験の一部だけを走らせた「全部通った」。`MAYNAE_HEARSAY_STOP=1` で止め、`MAYNAE_HEARSAY_TELL=1` で止めずに画面に出します。範囲か断りを一言書いた返事は数えません。
- **`cut-note.mts`**: Bash の命令の最後が単純な `| head -N`・`| tail -N`・`| sed -n 'A,Bp'` のとき、同じ行を見せたうえで「[全体 57 行のうち 1〜5 行目を表示。6〜57 行目は見ていません]」のような 1 行を添える形に書き換えます。書き換えるのは権限の確認を省く形（`bypassPermissions`）のときだけです。ほかの形では、書き換えた命令に Claude Code が許可を求めてしまうので、書き換えずに道具の後に注記を添えます。ほかの切り方や、Grep・Glob の結果、`grep -r`・`rg` には、見せていない所・探していない所を一言添えます。何も止めません。
- **`discard-guard.mts`**: `git checkout -- <道>`・`git restore`・`git reset --hard` が、commit していない作業を捨てるときに止めます。これらは黙って消すので、後から「捨てた」と「最初から無かった」の区別が付きません。命令の中の `allow DISCARD` で通ります（記録に残ります）。門が読むのは AI が書く命令の文なので、AI にも書けます。黙って捨てるのを防ぐ門で、捨てること自体を禁じる門ではありません。
- **`stall-watch.mts`**: 返事の終わりのたびに、残っている仕事を動かす物が何も無いかを数えます（`: work add ID 文` で足し、`: work done ID` で閉じていない行があり、裏で走っている作業が 0 のとき）。段 0 は判定の記録に 1 行書くだけで、止めません。
- **`rc-guard.mts`**: 切る・絞る道具（`| head`・`| tail`・`| grep` など）で終わるパイプの後ろで `$?` を読むのを止めます。そこでの `$?` は最後の道具の終了値で、測りたい道具のものではないので、失敗が成功に見えます。
- **`transcript-guard.mts`**: 会話の記録に AI が書き込むのを止めます。門のいくつかは人の一言（`allow NPM` など）を記録から読むので、書き込んだ行が人の言葉として通ってしまうためです。人の発言から読む許しの語は `allow NPM`・`allow SECRET`・`allow ROUND`（巡を数える道具が読む）だけです。ほかの `allow` の語は AI が書く命令や返事から読むので、AI にも書けます（通った記録は残ります）。
- **`branch-guard.mts`**: マージ済みの枝に積んで押すのを止めます（足した分が main に届かない）。根に `maynae.json` がある repo では、`main`・`master` の上の commit も止めます（命令の中の `allow MAIN` で通ります。AI にも書けます）。
- **`secret-guard.mts`**: 秘密の file（鍵・トークン・資格情報の file・OS の鍵束の中のサインイン）の値を、AI が読める所へ出す操作を止めます。Bash でも file の道具でも、読む・刷る・写す・送るが対象です。名前を書く・file を並べる・探す語に書くことは通します。確かに読めない命令は、命令全体に当てて判じます。そのターンの人自身の発言に `allow SECRET` があれば通ります（判定の記録に残ります）。命令の中や AI の文にある同じ語では通りません。
- **`heavy-guard.mts`**: 作業中の folder のディスクの空きが `MAYNAE_HEAVY_MIN_FREE_GB`（既定 10。`0` で見ない）より少ないときの重い build・試験（cargo・npm・yarn・pnpm・bun）と、cargo が走っている間の 2 本目の重い cargo の命令を止めます。通す語はありません。空きを作るか、走っている cargo が終わるのを待ちます。
- **`push-guard.mts`**: 押してはいけない時の `git push` を止めます。マージ済みの枝への押し、Actions の run が走っている間の押し、下書きでない開いた PR がある枝に commit を溜めたままの押しが対象です。根の `maynae.json` に `"ci"` の鍵がある repo では、手元の CI が今の中身で通った印（`<state>/ci-local.json`）が無い押しも止めます。鍵が無ければ印は求めません。pull_request の走行を、その後に既定の枝が進んだのに `gh run rerun` で走り直すのも止めます。走り直しは古い merge の版を使い回すので、代わりに PR を閉じて開き直す手順を示します。
- **`pr-guard.mts`**: 読んだ記録が無いままの着地（下書きでない `gh pr create`・`gh pr ready`・`gh pr merge`）を止めます。記録は `<state>/review/<中身の鍵>.json` で、止めたときに書き方を示します。下書きの PR は記録なしで立てられます。命令の中の `allow NOREVIEW` で通ります（判定の記録に残ります。AI にも書けます）。止めるのは査読を求めた所だけです: 根の `maynae.json` の `"review": {"required": true}`、または `MAYNAE_REVIEW_REQUIRED=1`（`0` で切り、file より先に効きます）。門を取り込む製品は `MAYNAE_REVIEW_DEFAULT=1` で既定を「止める」にできます（repo の `"required": false` はこれより先に効きます）。ほかでは止めずに知らせます。
- **`npm-age-guard.mts`**: npm の出てからの待ち（`min-release-age`、3 日）を外す・短くする Bash の命令を止めます。環境変数 `npm_config_min_release_age`・`npm_config_before`、npm と npx の `--min-release-age`・`--before`、その設定の `npm config set|delete` が対象です。そのターンの人自身の発言に `allow NPM` があれば通ります（判定の記録に残ります）。
- **`intent-guard.mts`**: 他人のコードの意図（「意図」「設計どおり」「上流のバグ」など）を最後の返事で言い切ったなら、同じターンで試験・仕様・対照を道具で見たかを確かめます。言い分が正しいかは判じません。見ていない言い切りは、既定では記録に残すだけです（`MAYNAE_INTENT_STOP=1` で止めます）。返事の中で「確かめていない」と書くか、返事の中の `allow INTENT` で通ります（どちらも判定の記録に残ります）。
- **`lang-guard.mts`**: `MAYNAE_REPLY_LANG=ja` のときだけ動きます。ターンの終わりに、そのターンで書いた文を全部読み、英語ならそのターンのうちに日本語でまとめ直させます。道具の合間の文が英語なら知らせ、次の道具を 1 回止めます。既定では何もしません。返事の中の `allow LANG` で通ります（記録に残ります）。
- **`bell-guard.mts`**: 別の体やセッションへの長いメッセージ（`SendMessage`、既定 800 字、`MAYNAE_BELL_MAX`）を、中身の置き場（file の名前と末尾の語）を示さない限り止めます。中身は残る file に書き、メッセージは呼び鈴だけにします。
- **`progress-note.mts`・`progress-guard.mts`**: 進み具合を聞かれたら、`progress-note` が `report-manners` の形で返すよう一言差し込みます。`progress-guard` は、1 行目に何を待っているか（「進めています。いまは○○を待っています」）が無いか、残り分数の表が無い返事を 1 回止めます。
- **`plain-note.mts`**: 人に渡す文の相談なら `plain-writing` の手筋を促し、書いた文を確かめて、当たりを `<state>/plain-note/findings.jsonl` に残します。止めません。**確かめる芯は、この repo には入っていません**。`MAYNAE_PLAIN_CORE`（plugin の置き場からの道か、絶対の道）で芯を指してください。芯が無ければ何もせず、判定の記録に `no_core` と書きます。
- **`compact-note.mts`・`token-advice.mts`**: `compact-note` は会話の圧縮の前に仕事の状態を書き置き、圧縮の後に読み直させます。`token-advice` は自動圧縮の設定が無いか大きすぎるとき、推奨の値を知らせます。どちらも設定を変えず、止めません。
- **`usage-note.mts`・`usage/usage-line.ts`**: `usage-line.ts` は 7 日枠の使用率を出して記録する status line です。`usage-note` は、その % を、初めて分かったとき・80%・90%・尽きる見込みのときに Claude へ知らせます。plugin は status line を置けないので、自分の設定に 1 行置いてください（[書き方](docs/gates/usage-note_ja.md)）。止めません。
- **査読の体（`agents/`）**: 1 つの論点を何人かで査読するための 5 体の下位エージェントです。`gatekeeper`（査読者を起こしてよいかを決める）、`peer`（査読者）、`replicator`（論点を知らされずに事実を確かめる）、`blind-reader`（課題文だけを読む）、`clusterer`（出どころを伏せた判定をまとめる）。`clusterer` は Sonnet で動き、ほかの 4 体は起動した会話と同じモデルで動きます。
- **`body-guard.mts`・`payload-guard.mts`・`review-recorder.mts`**: その体を役のとおりに働かせます。`body-guard` は目隠しの読み手（と、製品が自前で持つ `drafter` という名前の体）に道具を 1 つも使わせず、どの体にも会話の記録を読ませません。`payload-guard` は体に答えを渡してしまう課題文（望む判定・他の体の判定・追試役への論点・在らない file）を止めます。`review-recorder` は査読を起こすたびに判定の記録に数えるだけです。体の名前空間は `MAYNAE_AGENT_NS`（既定は `maynae`。コンマで並べると、どの名前の体も守ります）です。
- **`peer-guard.mts`**: 査読の体（subagent）の起動を見張ります。同じ課題文に門番の体が `VERDICT: LAUNCH` を 2 回返すまで査読の体を起動させず、`name` を渡させず、返ってきた 2 体の査読を突き合わせるまでターンを終わらせず、道具を 1 回も呼ばずに観測したと言う申告を差し戻し、ターンの間に起こして残した重い実行系（VM・コンテナ）があれば最後の返事に `allow VM` と書くまで止めます。体の plugin の名前は `MAYNAE_AGENT_NS`（既定は `maynae`。並べたときは、門の文は先頭の名で体を呼びます）。繰り返しの査読の巡を数える道具は任意で、`MAYNAE_ROUNDS_CORE_PROJECT`（project からの道）か `MAYNAE_ROUNDS_CORE`（plugin の置き場からの道）で指します。どちらも無ければ、その規則は止めずに通して記録だけを残します。
- **`list-guard.mts`**: 人が選ぶ門です。人が一覧を JSON の file に書き、`MAYNAE_LIST` でその file を指します。

  ```json
  { "watch": "\\b(ABC-[0-9]+)\\b", "items": ["ABC-12", "ABC-40"] }
  ```

  `watch` は、一覧が扱うものを文の中から見つける正規表現です（最初の組、組が無ければ当たり全体）。Write・Edit で、見張るものが増え、それが `items` に**無い**ときは止めます。一覧の file そのものへの書き込みも止め、通す語はありません。一覧を直すのは人の手だけです。`MAYNAE_LIST` が無いときは寝ています。

## 止まった会話を起こす見張り（自分で入れない限り動かない）

`hooks/span-watch.mts` は、仕事を残したまま止まった会話を起こす見張りです。**maynae はこの見張りをどこにも登録しないので、この見張りは、そのままでは動きません。** あなたが自分で launchd や cron に登録したときだけ動きます。動くと、期限（いまは 30 分）を過ぎて置かれたままの会話を探し、あなたの機械の上で `claude --resume <会話> -p <短い文>` を使って起こします。起こすのは、止まった区間ごとに 1 回です。短い文は「いまの状態を報告するか、続きを進めてください」という中身です。会話が動いている間、端末を開いたままの間、週の上限の知らせが出ている間は起こさず、起こすたびに判定の記録へ 1 行書きます。見張り自身は外へ何も送りません。ただし、起こされた会話は、あなたが打ったときと同じ Claude Code として動きます。つまり、ふだんどおりモデルと通信し、その会話に許された範囲で道具も使います。入れるかどうかは、あなたが決めます。くわしくは [docs/gates/span-policies_ja.md](docs/gates/span-policies_ja.md) にあります。

## 監査ログの、機微な情報を隠した写しを作る道具（何も送らない）

`send/mask_log.ts` は、門の監査ログ（判定の記録）から機微な情報を取り除いた写しを、あなたの機械の中に作ります。**この道具は何も送りません。** 写しを送るかどうか、どう送るかは、あなたが決めます。写しには、名簿に載った欄だけを書きます。名簿に無い決まった語は `other` に、識別子は塩つきの hash に置き換え、門の版（commit の頭か vX.Y.Z）はそのまま書き、自由な文は書かず、時刻は分までにします。`~/.config/maynae/send.json` に自分の決まり（`{"drop": [...], "hash": [...]}`）を置くと、写しをさらに減らせます。減らす向きにしか効かず、ほかの鍵があれば何も書かずに止まります。表示するのは数だけで、値は出しません。

```
node packages/send/mask_log.ts IN OUT [--day YYYY-MM-DD]
```

## 要るもの（Claude Code）

`.ts`・`.mts` を直に動かせる Node.js 22.18 以降です。依存も、組み立ての手順もありません。

## 入れ方（Claude Code）

```
/plugin marketplace add son-risa/maynae
/plugin install maynae@maynae
```

入れた後に Claude Code を起動し直してください。

## 門の枠組み

`hooks/hooks.json` は、すべての行事を受け口 `hooks/dispatch.mts` 1 本に配線します。どの行事・どの道具でどの門を呼ぶかは、`hooks/registry.json` に書いたデータで決まります。

```json
"Stop": [{ "script": "hearsay-guard.mts" }]
```

門を足すときは、`hooks/` に script を置いて `registry.json` に 1 行足します。起動し直す必要はありません。複数の門が止めたときは、`dispatch.mts` が理由を全部並べて 1 つにまとめます。落ちた門は、通さずに止めます。共通の部品は `hooks/lib/gate.mts` にあります。

門は判定ごとに 1 行を判定の記録に残します。置き場は `MAYNAE_STATE_DIR` で、既定は `~/.local/state/maynae/guard.jsonl` です。止めずにしばらく様子を見たいときは、`MAYNAE_OBSERVE` に終わりの日付（`YYYY-MM-DD`）を入れます。その日までは、門は判定の記録に書くだけです。ほかの値では、ふつうに止めます。

maynae を別の名前で組み込む製品のための設定が 2 つあります。`MAYNAE_CONFIG_NAMES` は、`maynae.json` と並んで「門が縛る repo」の印になる file の名前を足します（コンマ区切り、道は書かない）。`MAYNAE_HEARSAY_SOURCES` は、hearsay-guard が「別のセッション」と同じに扱う外の出どころの名前を足します（コンマ区切り、文字のまま照らす）。

2 つの門は、分野ごとの語を語の file から受け取ります。形は `{"intent_control": [...], "count_nouns": [...]}` です。`intent_control` は、intent-guard が「試験・仕様・対照を見に行った」と数える語を足します。`count_nouns` は、hearsay-guard が読む名詞を足します。「N 本の○○がすべて」では分母を書いた形と読み、「○○はもう無い」では「無い」と言い切った形と読みます。**主張を通す側の語（`intent_control` の全部と、分母としての `count_nouns`）は、製品の file からだけ受け取ります。**maynae を組み込む製品は、`MAYNAE_WORDS_FILE` でその file を指します（相対の道は plugin の根 `CLAUDE_PLUGIN_ROOT` から読みます）。この file は、作業がどの folder でも全部の会話に届きます。repo も自分の `gate-words.json` を置けます。門は作業の folder から上へ、木の根（`maynae.json` か `MAYNAE_CONFIG_NAMES` の名前のある folder）までこの file を探します。ただし、この file は木で働く誰でも書けるので、ここの語は門の止めを増やす側にしか使いません。使うのは `count_nouns` を「○○はもう無い」の形に足すことだけで、ほかは受け取りません。製品の file は 2 つの一覧を両方持つ必要があります（空の一覧でかまいません）。次のときは、製品が頼んだより少ない語で判定しないよう、ターンの終わりで止めます（規則 `words_unreadable`）。`MAYNAE_WORDS_FILE` が空の文字列のとき、指した file が無いとき、file に一覧が欠けているとき、語の file が JSON として読めないとき、一覧の形が違うとき。製品の語なしで動かすときは、`MAYNAE_WORDS_FILE` を環境から消してください。空の文字列にすると止まります。

こうした設定は、データとして 1 度に書くこともできます。`hooks/` の隣の `data/env-defaults.json` に `MAYNAE_*` の名と文字列の値を書くと、環境に無い名にだけ使います。呼ぶたびに読むので、変えても開き直しは要りません。

maynae を独立した plugin として入れると、更新のたびに folder の中身が全部入れ替わります。maynae と一緒に働く製品は、設定を自分の側に置いてください。`MAYNAE_DEFAULTS_FILE` でその file を名指しします（絶対の道。形は同じ）。この file は `data/env-defaults.json` に勝ち、環境はどちらにも勝ちます。`MAYNAE_WORDS_FILE`・`MAYNAE_PLAIN_CORE`・`MAYNAE_HANDOFF_TOOL`・`MAYNAE_ROUNDS_CORE` に書いた相対の道は、その file の folder から読みます。名指しした file が使えないとき（絶対の道でない・そこに無い・JSON の object でない）は、頼まれた設定なしで門が走っていることになるので、ターンの終わりを 1 度だけ止めて理由を伝えます。

入口は、行事のたびに、状態の置き場（`MAYNAE_STATE_DIR`）の `entry/<会話の番号>` も書き直します。中身は maynae の版です。同じ門の写しを持つ製品は、この file が新しい間は写しを休ませられるので、門が 2 回走らずに済みます。古くなったら、写しをまた使えます。

ほかの設定（どれも任意）:

- 置き場: `MAYNAE_GUARD_LOG`（判定の記録の file）、`MAYNAE_GATE_DIR` と `MAYNAE_REVIEW_DIR`（peer-guard の判定と査読の記録。既定は `<state>/gate` と `<state>/review`）、`MAYNAE_APPROVAL_DIR`（合流を許したオーナーの言葉。既定は `<state>/merge`）、`MAYNAE_SHELL_SNAPSHOTS`（cut-note が Claude Code の殻の写しを探す所）、`MAYNAE_HANDOFF_TOOL`（bell-guard が文で案内する便の器）、`MAYNAE_PLAIN_CORE`（plain-note を参照）。
- 門の出し方と止め方: `MAYNAE_BRAND`（知らせの頭の名前。既定は `maynae`）、`MAYNAE_OBSERVE_GATES`（`終わりの日付:門,門`。日付までは名指しの門は止めずに、止めたはずの回を記録だけする。正しい日付が無ければ、どの門も止める）、`MAYNAE_REPLY_LANG_OBSERVE=1`（lang-guard は数えるだけ）、`MAYNAE_HEARSAY_STOP` と `MAYNAE_HEARSAY_TELL`（hearsay-guard を参照）、`MAYNAE_INTENT_STOP`（intent-guard を参照）。
- peer-guard の上限: `MAYNAE_GATE_TTL_SEC`（門番の判定が効く秒。既定 21600）、`MAYNAE_TASK_MAX_CHARS`（既定 4000）、`MAYNAE_GATE_COST_KT`（既定 100）、`MAYNAE_PEER_TAIL_HOURS` と `MAYNAE_PEER_TAIL_MAX`（判定の記録をどこまで遡って読むか。既定 6 時間と 1 GiB）、`MAYNAE_AGENT_ROOTS`（体の file を確かめる置き場を足す）、`MAYNAE_REVIEW_UNNAMED_AGENTS`（review-recorder が `name` なしで受ける査読の体の名。既定 `peer,maynae:peer`）。
- push-guard: `MAYNAE_PUSH_LOOKBACK`（遡って見るマージの数。既定 200）。
- 試験だけが使う: `MAYNAE_STALL_TEST_THROW`、`MAYNAE_VM_FAKE`。

門の文は日本語と英語があります。言語は `MAYNAE_LANG`、次に `LC_ALL`・`LC_MESSAGES`・`LANG` の順で決まり、どれも無ければ英語です。

## 試験

```
env -u NODE_TEST_CONTEXT node --test tests/*.ts
```

試験が何を確かめているかは [site/ja/tests.md](site/ja/tests.md) にあります。

## ライセンス

MIT。`LICENSE` を見てください。0.20.3 までの版は Apache-2.0 で出したもので、その版は Apache-2.0 のままです。
