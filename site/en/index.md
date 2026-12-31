---
template: home.html
hide:
  - footer
title: "The entrance to the real world: a guard on each step where an AI agent acts on people and society"
description: maynae is an open-source set of hooks (gates), subagents (bodies) and skills (manners) that stop an AI agent when it breaks a working manner. It runs as a Claude Code plugin.
---

[日本語](../ja/index.md)

<header class="rh-hero">
  <p class="rh-eyebrow">maynae <span aria-hidden="true">·</span> open-source <a class="rh-lang" href="ja/" hreflang="ja" lang="ja">日本語</a></p>
  <h1>The entrance to the real world: a guard on each step where an AI agent acts on people and society</h1>
  <p class="rh-lead">Manners asked for in words get forgotten in the middle of a long task. maynae turns some of them into hooks (gates), and a machine stops the AI when it does not keep them. Some gates stop the step just before work leaves the machine, such as a push or landing a pull request; only some steps are covered so far.</p>
  <p class="rh-actions"><a class="rh-button rh-button--primary" href="get-started/">Get started</a> <a class="rh-button" href="gates/">Gates</a> <a class="rh-button" href="../../README.md">GitHub</a></p>
  <ul class="rh-status" aria-label="Project status">
    <li><code>v0.31.0</code></li>
    <li>Claude Code plugin</li>
    <li>Node.js 22.18 or later</li>
    <li>MIT License</li>
  </ul>
</header>

<section class="rh-section" aria-labelledby="usecases">
  <h2 id="usecases">Use cases</h2>
  <div class="rh-grid rh-grid--3">
    <article class="rh-card">
      <h3>Find claims that go beyond what was checked</h3>
      <p>The AI sometimes writes "there are no others" or "all passed" after seeing only part of the output. hearsay-guard finds a "none" or "all" that does not say where it looked and keeps it in the decision log (a setting makes it stop the turn). intent-guard checks that the AI looked at a test, a spec or a control before stating the intent of someone else's code.</p>
      <p class="rh-scope">Now.</p>
    </article>
    <article class="rh-card">
      <h3>Stop before irreversible steps and secrets</h3>
      <p>secret-guard stops a step that puts a key or token where the AI can read it. discard-guard stops git commands that silently throw away uncommitted work. push-guard and branch-guard stop a push to a merged branch or while CI is running.</p>
      <p class="rh-scope">Now.</p>
    </article>
    <article class="rh-card">
      <h3>Use the same gates on other harnesses</h3>
      <p>Split each gate into a core that decides and an adapter per harness, so the same core runs on another harness. The first target is AMATE.</p>
      <p class="rh-scope">Planned. Today only Claude Code is supported.</p>
    </article>
  </div>
  <p class="rh-actions"><a class="rh-button" href="use-cases/">All use cases</a></p>
</section>

<section class="rh-section" aria-labelledby="principles">
  <h2 id="principles">Design principles</h2>
  <div class="rh-grid rh-grid--3">
    <article class="rh-card">
      <h3>Stop, don't ask</h3>
      <p>A manner asked for in words gets forgotten. The ones that matter become gates, which stop a tool call or the end of a turn. A stop always says how to get through.</p>
      <p class="rh-gaveup"><span>Gave up</span> judging whether an answer is right. Gates look at the shape of a move; whether the content is right is for people and tests.</p>
    </article>
    <article class="rh-card">
      <h3>Say who can open each way through</h3>
      <p>Most gates have a way through (an allow word). Whether only the person or also the AI can write that word is recorded per gate in the rules table.</p>
      <p class="rh-gaveup"><span>Gave up</span> enforcement where the AI can also write the allow word. Such a gate records that it let something through; it does not stop.</p>
      <p class="rh-src"><a href="requirements/">Requirements tables</a></p>
    </article>
    <article class="rh-card">
      <h3>Do not hide what a gate cannot reach</h3>
      <p>The gaps a gate does not see are listed on its page under "Where it cannot see". The Claude Code behaviours a gate relies on are listed one by one as premises.</p>
      <p class="rh-gaveup"><span>Gave up</span> keeping line numbers in the tables right on every change. The tests check that the marked text is still in the file; the numbers are written again from the marks.</p>
      <p class="rh-src"><a href="../../docs/gates/README.md">docs/gates/</a></p>
    </article>
  </div>
</section>

<section class="rh-section" aria-labelledby="features">
  <h2 id="features">Features</h2>
  <div class="rh-grid rh-grid--3">
    <article class="rh-card rh-feature">
      <h3>Gates (hooks)</h3>
      <p>25 gates. They run before and after tool calls, at the end of a turn and on other hook events, and stop a move or add a note. A gate that crashes stops; it does not let the call through.</p>
      <p class="rh-scope">Scope: written in Claude Code's hook shape today.</p>
      <p class="rh-src"><a href="../../packages/core/hooks/">packages/core/hooks/</a> <a href="../../adapters/claude-code/hooks/registry.json">registry.json</a></p>
    </article>
    <article class="rh-card rh-feature">
      <h3>Bodies (subagents)</h3>
      <p>5 subagents for reviewing one point with several reviewers: gatekeeper, peer, replicator, clusterer and blind reader.</p>
      <p class="rh-scope">Scope: the definition says which tools a body has; gates bind what it may point them at.</p>
      <p class="rh-src"><a href="../../packages/bodies/agents/">packages/bodies/agents/</a></p>
    </article>
    <article class="rh-card rh-feature">
      <h3>Manners (skills)</h3>
      <p>3 procedures, for writing, reporting and researching. A gate's stop message points to one of them.</p>
      <p class="rh-scope">Scope: the checking core of the writing gate (plain-note) is not in this repo; without it that gate does nothing.</p>
      <p class="rh-src"><a href="../../packages/manners/skills/">packages/manners/skills/</a></p>
    </article>
    <article class="rh-card rh-feature">
      <h3>Masking tool</h3>
      <p>Filters sensitive information out of the gates' audit log. Only fields on a list are written; free text never is.</p>
      <p class="rh-scope">Scope: it makes a filtered copy on your machine and sends nothing. Whether and where the copy goes is up to the user.</p>
      <p class="rh-src"><a href="../../packages/send/mask_log.ts">packages/send/mask_log.ts</a> <a href="../../packages/send/fields.json">fields.json</a></p>
    </article>
    <article class="rh-card rh-feature">
      <h3>Tests</h3>
      <p>32 test files for the gates, bodies, tables, messages and builds. They use only node's own test runner and run on GitHub for every PR and every push to <code>main</code>.</p>
      <p class="rh-scope">Scope: each stopping test has a passing test of the same shape next to it (a negative control).</p>
      <p class="rh-src"><a href="../../tests/">tests/</a> <a href="../../.github/workflows/test.yml">test.yml</a></p>
    </article>
  </div>
</section>

<section class="rh-section" aria-labelledby="architecture">
  <h2 id="architecture">Architecture</h2>
  <figure class="rh-figure">
    <svg class="rh-diagram" viewBox="0 0 720 400" role="img" aria-labelledby="arch-title">
      <title id="arch-title">The harness calls maynae's gates before a tool runs and at the end of a turn. Each gate writes one line per decision to the audit log. The masking tool makes a copy of the audit log with sensitive information filtered out. Bodies are subagents the harness starts, and manners are skills a stop message points to.</title>
      <g class="d-node">
        <rect x="10" y="140" width="160" height="64" rx="6"/>
        <text x="90" y="167" class="d-title">Harness</text>
        <text x="90" y="187" class="d-sub">Claude Code</text>
      </g>
      <g class="d-edge">
        <path d="M170 160 H250"/><path d="M170 184 H210 V234 H250"/>
      </g>
      <rect class="d-frame" x="230" y="10" width="240" height="290" rx="8"/>
      <text x="350" y="36" class="d-title d-accent">Gates · 25</text>
      <g class="d-node">
        <rect x="250" y="132" width="200" height="54" rx="5"/>
        <text x="350" y="155" class="d-title">Before a tool</text>
        <text x="350" y="174" class="d-sub">stop or let through</text>
        <rect x="250" y="206" width="200" height="54" rx="5"/>
        <text x="350" y="229" class="d-title">End of turn</text>
        <text x="350" y="248" class="d-sub">send the agent back</text>
      </g>
      <g class="d-label">
        <text x="350" y="64">also after a tool, after the person's</text>
        <text x="350" y="80">message, at session start</text>
      </g>
      <g class="d-edge">
        <path d="M470 150 H530"/><path d="M610 182 V230"/>
      </g>
      <g class="d-node">
        <rect x="530" y="118" width="180" height="64" rx="6"/>
        <text x="620" y="145" class="d-title">Audit log</text>
        <text x="620" y="165" class="d-sub">one line per decision</text>
        <rect x="530" y="230" width="180" height="64" rx="6"/>
        <text x="620" y="257" class="d-title">Masking tool</text>
        <text x="620" y="277" class="d-sub">listed fields only</text>
      </g>
      <g class="d-edge">
        <path d="M90 204 V330"/><path d="M350 300 V330"/>
      </g>
      <g class="d-node">
        <rect x="10" y="330" width="200" height="56" rx="6"/>
        <rect x="250" y="330" width="200" height="56" rx="6"/>
      </g>
      <g class="d-text">
        <text x="110" y="353" class="d-title">Bodies · 5</text>
        <text x="110" y="373" class="d-sub">subagents for review</text>
        <text x="350" y="353" class="d-title">Manners · 3</text>
        <text x="350" y="373" class="d-sub">where a stop points</text>
      </g>
    </svg>
    <figcaption>Only Claude Code is supported today. The AMATE adapter is next.</figcaption>
  </figure>
</section>

<section class="rh-section" aria-labelledby="checked">
  <h2 id="checked">What is checked, and what is not</h2>
  <div class="rh-scroll">
    <table>
      <thead><tr><th>Check</th><th>Covers</th><th>Does not cover</th></tr></thead>
      <tbody>
        <tr><td>Gate tests</td><td>22 per-gate test files plus <code>test_smoke.ts</code>: a gate stops what it should and lets through what it should, with its stop message and audit-log line</td><td>Whether the AI's answer is right; gates read only the shape of a move</td></tr>
        <tr><td>Requirements tables</td><td><code>test_requirements_data.ts</code>: the mechanisms table equals what the wiring generates, every gate has a rule row, every premise, rule, gate and file the tables name exists, and the marked text of every place is in its file once</td><td>That a line number is today's</td></tr>
        <tr><td>Premises table</td><td>60 Claude Code behaviours the gates rely on, each with its basis and what breaks if it fails</td><td>Premises whose basis says <code>unverified</code> were inferred from how the gates use them, not read in Claude Code's documentation</td></tr>
        <tr><td>Pages and code</td><td><code>site/doc-drift.mjs</code> lists commits to the code a page describes made after the page last changed</td><td>It is not a test; it only finds pages to look at again</td></tr>
      </tbody>
    </table>
  </div>
  <p class="rh-src"><a href="tests/">Tests and checks</a> <a href="requirements/">Requirements tables</a></p>
</section>

<section class="rh-section" aria-labelledby="start">
  <h2 id="start">Get started</h2>
  <div class="rh-grid rh-grid--2">
    <article class="rh-card">
      <h3>Install it in Claude Code</h3>
      <p>Add the maynae marketplace, then install the plugin and restart Claude Code. The gates, bodies and manners come in together.</p>
      <pre><code>/plugin install maynae@maynae</code></pre>
      <p class="rh-scope">Needs Node.js 22.18 or later. No dependencies, no build step.</p>
    </article>
    <article class="rh-card">
      <h3>Watch before stopping</h3>
      <p>Set an end date and the gates only record until then. Each decision is one JSON line in the audit log.</p>
      <pre><code>export MAYNAE_OBSERVE=2027-01-31
tail -n 5 ~/.local/state/maynae/guard.jsonl</code></pre>
      <p class="rh-scope">A value without a valid date makes the gates stop as usual, so they never stay off silently.</p>
    </article>
  </div>
  <p><a href="get-started/">Step-by-step guide</a></p>
</section>

<section class="rh-section" aria-labelledby="extend">
  <h2 id="extend">Extending it</h2>
  <div class="rh-scroll">
    <table>
      <thead><tr><th>To do this</th><th>Change</th></tr></thead>
      <tbody>
        <tr><td>Add a gate</td><td>A script in <code>packages/core/hooks/</code>, one line in <code>registry.json</code>, a Japanese/English message pair, a stopping test and a passing test, and a rule row. No restart of Claude Code is needed.</td></tr>
        <tr><td>Add a field's words</td><td>A words file (<code>intent_control</code>, <code>count_nouns</code>) in the repo, or <code>MAYNAE_WORDS_FILE</code> outside any repo</td></tr>
        <tr><td>Make gates stricter in one repo</td><td>A <code>maynae.json</code> at the repo root (<code>"ci"</code>, <code>"review"</code>)</td></tr>
        <tr><td>Build maynae into a product under another name</td><td><code>MAYNAE_BRAND</code>, <code>MAYNAE_AGENT_NS</code>, <code>MAYNAE_CONFIG_NAMES</code> and others</td></tr>
      </tbody>
    </table>
  </div>
  <p><a href="extending/">Extending</a></p>
</section>

<section class="rh-section" aria-labelledby="nongoals">
  <h2 id="nongoals">What it does not do</h2>
  <ul class="rh-list">
    <li><strong>It does not judge whether an answer is right.</strong> Gates look at the shape of a move (saying "none" without checking, saying "all" after cutting the output). Whether the content is right is for people and tests.</li>
    <li><strong>It does not fix things after a stop.</strong> The agent fixes them. A gate only says what it hit and how to get through.</li>
    <li><strong>It does not replace the harness's permission settings.</strong> A gate that an allow word the AI can also write gets through is a record, not enforcement.</li>
    <li><strong>It does not send audit logs anywhere by itself.</strong> The masking tool stops at making a copy with sensitive information removed. Where it goes is up to the user.</li>
  </ul>
</section>

<section class="rh-section" aria-labelledby="status">
  <h2 id="status">Status and next steps</h2>
  <ul class="rh-list">
    <li>The current version is <code>0.31.0</code>, running as a Claude Code plugin.</li>
    <li>Next is the AMATE adapter. After that, the gates split into a judging core and one adapter per harness, so they can reach other harnesses.</li>
    <li>Manners and a gate that cut down stopping to ask at every reversible choice in long work are being tried in-house. They come in after their effect is measured.</li>
  </ul>
  <p class="rh-src"><a href="../../docs/design/harness-neutral.md">docs/design/harness-neutral.md</a></p>
</section>

<section class="rh-section" aria-labelledby="related">
  <h2 id="related">Related products</h2>
  <ul class="rh-list">
    <li><strong>AMATE</strong>: an AI harness for business work. It is planned to ship with maynae (not yet). The next adapter maynae gets is AMATE's.</li>
    <li><strong>AMATE app</strong>: the window for asking AMATE's AI from an iPhone or a Mac (<a href="https://docs.amate.ai/apple/">docs</a>). maynae works on the AMATE side, so nothing goes into the app.</li>
    <li><strong>rust-idp</strong>: an OpenID Connect provider and WebAuthn/FIDO2 server written in Rust (<a href="https://docs.amate.ai/idp/">docs</a>). The AI sessions that develop it run under maynae's gates.</li>
    <li><strong>req-tools</strong>: rules and tools for writing requirement lists, including non-functional requirements. It is a separate product and does not need maynae.</li>
  </ul>
  <p><a href="https://docs.amate.ai/">All docs at docs.amate.ai</a></p>
</section>
