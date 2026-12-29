# Requirements tables

[日本語](../ja/requirements.md)

What maynae can guarantee rests on what Claude Code shows a hook, what a hook can do, and when it runs. The tables in `docs/requirements/data/` write this down in layers. How to read them is in [docs/requirements/](../../docs/requirements/README.md).

| Layer | File | One row is |
|---|---|---|
| 1. Premises | `premises.json` | One Claude Code behaviour a gate relies on (60 rows), of six kinds: what is visible, what a hook can do, timing, how bodies work, what is out of reach, what happens when it breaks. Each has its basis and what breaks if it fails. |
| 2. Mechanisms | `mechanisms.json` | Which gate runs on which event and tool, and which body has which tools. Generated from the wiring by `gen-mechanisms.mjs`; never edited by hand. |
| 3. Rules | `rules.json` | One condition of one gate: when it matches, what the gate does, and who can open the way through. |
| 4. Details | `details.json` | One requirement in prose, naming the gates, rules and premises it stands on. |
| 5. Gate pages | `docs/gates/` | One page per gate. |

Other tables: `settings.json` (settings and files the gates read), `external.json` (what the gates talk to), `dmodel.json` (where state is kept), `steps.json` (the workflows the gates sit in).

## Who can open the way through

Each rule row names who can open its way through:

- the person's word (the person's own message in this turn)
- a word Claude can write (in a command or a reply)
- a body (subagent)
- another session
- no one

A gate opened by a word Claude can write lets the AI open its own lock. Read such a gate as "records that it let something through", not as "stops". Moving a gate to the person's word is decided per gate (`allow SECRET` moved in `0.25.5`).

## Whether a premise also holds on other harnesses (planned)

The premises table will get a column "does this also hold on other harnesses". When the gates go beyond Claude Code ([Use cases](use-cases.md)), it shows which premises an adapter has to provide again.

## What the tables do not say

A premise whose basis says `unverified` was inferred from how the gates use it, not read in Claude Code's documentation. A place in the tables is made from a mark, a text that is in the file exactly once, and the test turns red when that text is gone. Line numbers inside sentences are where the code was read when written, and can drift.
