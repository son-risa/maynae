# Tests and checks

[日本語](../ja/tests.md)

There are 32 test files in `tests/`. They use only node's own test runner; nothing is installed.

## Run them

```
env -u NODE_TEST_CONTEXT node --test tests/*.ts
```

- `NODE_TEST_CONTEXT` is removed so that a `node --test` started inside a test does not report to the outer run and exit 0 even when its own tests fail.
- Gate messages change with the language settings. Running once more with `LANG=C LC_ALL=C` checks the English side too.
- On GitHub the same command runs for every PR and every push to `main` (`.github/workflows/test.yml`).

## What they check

| Kind | Tests | What they check |
|---|---|---|
| Per gate | `test_gate_<gate>.ts` (22 files) | It stops what it should and lets through what it should; the stop message and the audit-log line. |
| Entry and wiring | `test_smoke.ts` | Every script in `registry.json` exists; the entry point wraps plain text as a note; cut-note's rewrite; list-guard and the masking tool. |
| Bodies | `test_agents.ts` | The five bodies exist with names matching their files; the gatekeeper outputs a `VERDICT:` line. |
| Gate messages | `test_gate_messages.ts` | Every message key a gate calls is in the table as a Japanese/English pair, with matching names; the check itself goes red on a broken table. |
| Word files | `test_repo_words.ts` | How a repo's word file is read; an unreadable file stops the end of the turn. |
| Requirements tables | `test_requirements_data.ts` | The mechanisms table equals what the wiring generates; every gate has a rule row; every premise, rule, gate and file the tables name exists. |
| Checker | `test_plain_lint.ts` | Each check hits; forms that should not hit. |
| Docs page table | `test_doc_sources.ts` | Every listed page has en and ja, no page is unlisted, every source exists; the drift tool lists only commits after the page. |

## Negative controls

Tests that only check stopping stay green even if a gate breaks into stopping everything. So next to each stopping test sits **a test of the same shape that must pass** (a negative control).

- list-guard: an item on the list passes; the same write with an item off the list stops (L1 in `test_smoke.ts`).
- plain-lint: a test listing forms that must not hit.
- secret-guard: the allow word in the person's message passes; the same word in a command, in the AI's text, in an automatic notice or in an earlier turn does not.

When a gate is fixed, we also check that putting the fixed spot back turns the intended test red.

## Table checks

The [requirements tables](requirements.md) are of two sorts: written by hand, and generated from the wiring. `test_requirements_data.ts` checks on every run that the tables agree with each other, with the gate pages and with the files. It also checks that the marked text of every place in the tables is in its file exactly once; it does not check that the line number is today's.

## Pages and code drifting apart

This `site/` lists in `site/doc-sources.json` which code each page describes. `node site/doc-drift.mjs` lists the commits to that code made after the page was last changed. It finds pages to look at again; it is not a test.
