---
template: home.html
hide:
  - footer
title: 実世界の入口：AI エージェントが人と社会に働きかける一手ごとの守り
description: maynae は、AI エージェントが仕事の作法を守らなかったときに止める、フック（門）・下位エージェント（体）・スキル（作法）のオープンソースの集まりです。Claude Code のプラグインとして動きます。
---

[English](../en/index.md)

<header class="rh-hero">
  <p class="rh-eyebrow">maynae <span aria-hidden="true">·</span> オープンソース <a class="rh-lang" href="../" hreflang="en" lang="en">English</a></p>
  <h1>実世界の入口：AI エージェントが人と社会に働きかける一手ごとの守り</h1>
  <p class="rh-lead">作法を文で頼むだけでは、長い仕事の途中で忘れられます。maynae は、守ってほしい作法の一部をフック（門）にして、守らなかったときに機械が止めます。push や PR の着地のように、仕事が手元から外へ出ていく一手の手前で止める門もあります（まだ一部の一手だけです）。</p>
  <p class="rh-actions"><a class="rh-button rh-button--primary" href="get-started/">使い始める</a> <a class="rh-button" href="gates/">門</a> <a class="rh-button" href="../../README.md">GitHub</a></p>
  <ul class="rh-status" aria-label="いまの状態">
    <li><code>v0.31.0</code></li>
    <li>Claude Code のプラグイン</li>
    <li>Node.js 22.18 以降</li>
    <li>MIT License</li>
  </ul>
</header>

<section class="rh-section" aria-labelledby="usecases">
  <h2 id="usecases">ユースケース</h2>
  <div class="rh-grid rh-grid--3">
    <article class="rh-card">
      <h3>確かめた範囲を超えた言い切りを見つける</h3>
      <p>AI は、出力の一部だけを見て「ほかには無い」「全部通った」と書くことがあります。hearsay-guard は、どこを見たかを書かない「無い」「全部」を見つけて判定の記録に残します（設定で止めることもできます）。intent-guard は、人のコードの意図を言う前に、試験・仕様・対照を見に行ったかを確かめます。</p>
      <p class="rh-scope">いま。</p>
    </article>
    <article class="rh-card">
      <h3>戻せない操作や秘密の手前で止める</h3>
      <p>secret-guard は、鍵やトークンを AI が読める所へ出す操作を止めます。discard-guard は、commit していない作業を黙って捨てる git の命令を止めます。push-guard と branch-guard は、合流済みの枝への push や、CI が走っている間の push を止めます。</p>
      <p class="rh-scope">いま。</p>
    </article>
    <article class="rh-card">
      <h3>ほかのハーネスで同じ門を使う</h3>
      <p>門を「判じる芯」と「ハーネスごとの口」に分け、同じ芯がほかのハーネスでも走るようにします。最初の相手は AMATE です。</p>
      <p class="rh-scope">計画中。いまは Claude Code だけに対応しています。</p>
    </article>
  </div>
  <p class="rh-actions"><a class="rh-button" href="use-cases/">ユースケースの一覧</a></p>
</section>

<section class="rh-section" aria-labelledby="principles">
  <h2 id="principles">設計の方針</h2>
  <div class="rh-grid rh-grid--3">
    <article class="rh-card">
      <h3>頼むのでなく、止める</h3>
      <p>文で頼んだ作法は忘れられます。忘れると困る作法は門にして、守らなければ道具の呼び出しやターンの終わりを止めます。止めたときは、どう直せば通るかを文で示します。</p>
      <p class="rh-gaveup"><span>あきらめたこと</span>答えが正しいかを判じること。門が見るのは動きの形です。中身が正しいかは、人や試験が確かめます。</p>
    </article>
    <article class="rh-card">
      <h3>通る道は、誰が開けられるかまで書く</h3>
      <p>門の多くには通る道（許しの語）があります。その語を人だけが書けるのか、AI も書けるのかを、判定の表に門ごとに書いています。</p>
      <p class="rh-gaveup"><span>あきらめたこと</span>AI にも許しの語が書ける門での強制。そうした門は、通したことを記録するだけで、止めはしません。</p>
      <p class="rh-src"><a href="requirements/">要件の表</a></p>
    </article>
    <article class="rh-card">
      <h3>届かない所を隠さない</h3>
      <p>門が見ていない抜け道は、門の頁の「届かない所」に書きます。門が頼っている Claude Code の性質も「前提」として 1 つずつ書きます。</p>
      <p class="rh-gaveup"><span>あきらめたこと</span>表の行番号を、直すたびに合わせること。試験は、目印の字が今も file に在ることまで見ます。番号は目印から書き直します。</p>
      <p class="rh-src"><a href="../../docs/gates/README_ja.md">docs/gates/</a></p>
    </article>
  </div>
</section>

<section class="rh-section" aria-labelledby="features">
  <h2 id="features">機能</h2>
  <div class="rh-grid rh-grid--3">
    <article class="rh-card rh-feature">
      <h3>門（フック）</h3>
      <p>25 本。道具を使う前後、ターンの終わり、ほかのフックの行事で走り、作法を守らない動きを止めるか、一言添えます。落ちた門は止める側に倒れ、呼び出しを通しません。</p>
      <p class="rh-scope">範囲: いまは Claude Code のフックの形で書いています。</p>
      <p class="rh-src"><a href="../../packages/core/hooks/">packages/core/hooks/</a> <a href="../../adapters/claude-code/hooks/registry.json">registry.json</a></p>
    </article>
    <article class="rh-card rh-feature">
      <h3>体（下位エージェント）</h3>
      <p>1 つの論点を何人かで査読するための 5 体: 門番（gatekeeper）・査読役（peer）・再現役（replicator）・束ね役（clusterer）・目隠しの読み手（blind reader）。</p>
      <p class="rh-scope">範囲: どの道具を持つかは体の定義で、何に向けて使うかは門で縛ります。</p>
      <p class="rh-src"><a href="../../packages/bodies/agents/">packages/bodies/agents/</a></p>
    </article>
    <article class="rh-card rh-feature">
      <h3>作法（スキル）</h3>
      <p>書く・報告する・調べるときの手順 3 つ。門が止めたときの文は、このどれかを指します。</p>
      <p class="rh-scope">範囲: 書く門（plain-note）の点検の芯はこの repo に入っていません。芯が無いと、その門は何もしません。</p>
      <p class="rh-src"><a href="../../packages/manners/skills/">packages/manners/skills/</a></p>
    </article>
    <article class="rh-card rh-feature">
      <h3>隠した写しを作る道具</h3>
      <p>門の監査ログから機微な情報を取り除きます。名簿に載った欄だけを書き、自由な文は書きません。</p>
      <p class="rh-scope">範囲: 取り除いた写しを手元に作るところまでで、何も送りません。送るかどうか、どこへ送るかは使う人が決めます。</p>
      <p class="rh-src"><a href="../../packages/send/mask_log.ts">packages/send/mask_log.ts</a> <a href="../../packages/send/fields.json">fields.json</a></p>
    </article>
    <article class="rh-card rh-feature">
      <h3>試験</h3>
      <p>門・体・表・文・組み立ての試験 32 本。node の試験の仕組みだけで動き、PR のたびと <code>main</code> への push のたびに GitHub で走ります。</p>
      <p class="rh-scope">範囲: 止める試験の隣に、同じ形で通るはずの試験（陰性対照）を置きます。</p>
      <p class="rh-src"><a href="../../tests/">tests/</a> <a href="../../.github/workflows/test.yml">test.yml</a></p>
    </article>
  </div>
</section>

<section class="rh-section" aria-labelledby="architecture">
  <h2 id="architecture">しくみ</h2>
  <figure class="rh-figure">
    <svg class="rh-diagram" viewBox="0 0 720 400" role="img" aria-labelledby="arch-title">
      <title id="arch-title">ハーネスは、道具を使う前とターンの終わりに maynae の門を呼びます。門は判定のたびに監査ログへ 1 行書きます。隠した写しを作る道具は、監査ログから機微な情報を取り除いた写しを作ります。体はハーネスが起こす下位エージェントで、作法は門が止めたときの文が指すスキルです。</title>
      <g class="d-node">
        <rect x="10" y="140" width="160" height="64" rx="6"/>
        <text x="90" y="167" class="d-title">ハーネス</text>
        <text x="90" y="187" class="d-sub">Claude Code</text>
      </g>
      <g class="d-edge">
        <path d="M170 160 H250"/><path d="M170 184 H210 V234 H250"/>
      </g>
      <rect class="d-frame" x="230" y="10" width="240" height="290" rx="8"/>
      <text x="350" y="36" class="d-title d-accent">門 · 25</text>
      <g class="d-node">
        <rect x="250" y="132" width="200" height="54" rx="5"/>
        <text x="350" y="155" class="d-title">道具の前</text>
        <text x="350" y="174" class="d-sub">止めるか通す</text>
        <rect x="250" y="206" width="200" height="54" rx="5"/>
        <text x="350" y="229" class="d-title">ターンの終わり</text>
        <text x="350" y="248" class="d-sub">エージェントを差し戻す</text>
      </g>
      <g class="d-label">
        <text x="350" y="64">ほかに、道具の後・人の発言の後・</text>
        <text x="350" y="80">セッションの始めにも走る</text>
      </g>
      <g class="d-edge">
        <path d="M470 150 H530"/><path d="M610 182 V230"/>
      </g>
      <g class="d-node">
        <rect x="530" y="118" width="180" height="64" rx="6"/>
        <text x="620" y="145" class="d-title">監査ログ</text>
        <text x="620" y="165" class="d-sub">判定ごとに 1 行</text>
        <rect x="530" y="230" width="180" height="64" rx="6"/>
        <text x="620" y="257" class="d-title">隠した写しを作る道具</text>
        <text x="620" y="277" class="d-sub">名簿の欄だけ</text>
      </g>
      <g class="d-edge">
        <path d="M90 204 V330"/><path d="M350 300 V330"/>
      </g>
      <g class="d-node">
        <rect x="10" y="330" width="200" height="56" rx="6"/>
        <rect x="250" y="330" width="200" height="56" rx="6"/>
      </g>
      <g class="d-text">
        <text x="110" y="353" class="d-title">体 · 5</text>
        <text x="110" y="373" class="d-sub">査読のための下位エージェント</text>
        <text x="350" y="353" class="d-title">作法 · 3</text>
        <text x="350" y="373" class="d-sub">止めたときに読む先</text>
      </g>
    </svg>
    <figcaption>いまは Claude Code だけに対応しています。次に AMATE の口を作ります。</figcaption>
  </figure>
</section>

<section class="rh-section" aria-labelledby="checked">
  <h2 id="checked">確かめていること・確かめていないこと</h2>
  <div class="rh-scroll">
    <table>
      <thead><tr><th>確かめ</th><th>見ている所</th><th>見ていない所</th></tr></thead>
      <tbody>
        <tr><td>門の試験</td><td>門ごとの試験 22 本と <code>test_smoke.ts</code>: 止めるべき形で止め、通すべき形で通すこと。止めたときの文と、監査ログの行</td><td>AI の答えが正しいか。門が読むのは動きの形だけです</td></tr>
        <tr><td>要件の表</td><td><code>test_requirements_data.ts</code>: 仕組みの表が配線から作った物と同じこと。どの門にも判定の行があること。表が名指す前提・判定・門・file が全部在ること。在処の目印の字が file に 1 回在ること</td><td>行番号が今の物か</td></tr>
        <tr><td>前提の表</td><td>門が頼っている Claude Code の性質 60 個。それぞれに根拠と、崩れたら何が起きるか</td><td>根拠に <code>unverified</code> とある前提は、Claude Code の文書で読んだのではなく、門の使い方から推したものです</td></tr>
        <tr><td>頁と code</td><td><code>site/doc-drift.mjs</code>: 頁を最後に直した後に、頁が説明する code に入った commit を並べます</td><td>試験ではありません。直す候補の頁を探すだけです</td></tr>
      </tbody>
    </table>
  </div>
  <p class="rh-src"><a href="tests/">試験と確かめ</a> <a href="requirements/">要件の表</a></p>
</section>

<section class="rh-section" aria-labelledby="start">
  <h2 id="start">使い始める</h2>
  <div class="rh-grid rh-grid--2">
    <article class="rh-card">
      <h3>Claude Code に入れる</h3>
      <p>maynae の marketplace を足してから、プラグインを入れて Claude Code を起動し直します。門・体・作法がまとめて入ります。</p>
      <pre><code>/plugin install maynae@maynae</code></pre>
      <p class="rh-scope">Node.js 22.18 以降が要ります。依存も、組み立ての手順もありません。</p>
    </article>
    <article class="rh-card">
      <h3>まず止めずに様子を見る</h3>
      <p>終わりの日付を決めると、その日まで門は記録だけにします。判定は 1 つずつ、監査ログに JSON の 1 行で残ります。</p>
      <pre><code>export MAYNAE_OBSERVE=2027-01-31
tail -n 5 ~/.local/state/maynae/guard.jsonl</code></pre>
      <p class="rh-scope">日付の無い値や読めない値では、門はふつうに止めます（黙って切れたままにならないように）。</p>
    </article>
  </div>
  <p><a href="get-started/">手順を詳しく</a></p>
</section>

<section class="rh-section" aria-labelledby="extend">
  <h2 id="extend">拡張のしかた</h2>
  <div class="rh-scroll">
    <table>
      <thead><tr><th>したいこと</th><th>変える所</th></tr></thead>
      <tbody>
        <tr><td>門を足す</td><td><code>packages/core/hooks/</code> の script、<code>registry.json</code> の 1 行、日本語と英語の文の組、止める試験と通る試験、判定の表の行。Claude Code を起動し直す必要はありません。</td></tr>
        <tr><td>分野の語を足す</td><td>repo の中の語の file（<code>intent_control</code>・<code>count_nouns</code>）。repo の外では <code>MAYNAE_WORDS_FILE</code></td></tr>
        <tr><td>1 つの repo だけ門を強くする</td><td>repo の根の <code>maynae.json</code>（<code>"ci"</code>・<code>"review"</code>）</td></tr>
        <tr><td>別の名前で製品に組み込む</td><td><code>MAYNAE_BRAND</code>・<code>MAYNAE_AGENT_NS</code>・<code>MAYNAE_CONFIG_NAMES</code> など</td></tr>
      </tbody>
    </table>
  </div>
  <p><a href="extending/">拡張のしかた</a></p>
</section>

<section class="rh-section" aria-labelledby="nongoals">
  <h2 id="nongoals">やらないこと</h2>
  <ul class="rh-list">
    <li><strong>答えの正しさは判じません。</strong>門が見るのは動きの形（確かめずに言い切った・切った出力で「全部」と言った、など）です。中身が正しいかは、人や試験が確かめます。</li>
    <li><strong>止めた後を直しません。</strong>直すのはエージェントです。門は、何が当たったかと、どう直せば通るかを示すだけです。</li>
    <li><strong>ハーネスの権限の設定の代わりにはなりません。</strong>AI にも書ける許しの語で通る門は、強制ではなく記録です。</li>
    <li><strong>監査ログを自分では外へ送りません。</strong>隠した写しを作る道具は、機微な情報を取り除いた写しを作るところまでです。どこへ送るかは使う人が決めます。</li>
  </ul>
</section>

<section class="rh-section" aria-labelledby="status">
  <h2 id="status">状態と今後</h2>
  <ul class="rh-list">
    <li>いまの版は <code>0.31.0</code> で、Claude Code のプラグインとして動きます。</li>
    <li>次に、AMATE の口を作ります。その後、門を「判じる芯」と「ハーネスごとの口」に分け、ほかのハーネスにも広げます。</li>
    <li>長い仕事で、戻せる選択のたびに人に聞いて止まる形を減らす作法と門を、社内で試しています。効き目を測ってから入れます。</li>
  </ul>
  <p class="rh-src"><a href="../../docs/design/harness-neutral_ja.md">docs/design/harness-neutral_ja.md</a></p>
</section>

<section class="rh-section" aria-labelledby="related">
  <h2 id="related">ほかの製品との関係</h2>
  <ul class="rh-list">
    <li><strong>AMATE</strong>: 業務に使う AI のハーネスです。maynae を同梱する予定です（いまは計画中）。maynae は次に、AMATE の口を作ります。</li>
    <li><strong>AMATE アプリ</strong>: AMATE の AI に iPhone と Mac から頼む窓口です（<a href="https://docs.amate.ai/apple/ja/">説明</a>）。maynae は AMATE の側で働くので、アプリに入れる物はありません。</li>
    <li><strong>rust-idp</strong>: Rust で書いた OpenID Connect の提供者と WebAuthn/FIDO2 のサーバーです（<a href="https://docs.amate.ai/idp/ja/">説明</a>）。開発する AI のセッションは、maynae の門の下で動いています。</li>
    <li><strong>req-tools</strong>: 要件の一覧（非機能要件を含む）を書くための決まりと道具です。別の製品で、maynae が無くても使えます。</li>
  </ul>
  <p><a href="https://docs.amate.ai/">docs.amate.ai の文書の一覧へ</a></p>
</section>
