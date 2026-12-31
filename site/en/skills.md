# Manners (skills)

[日本語](../ja/skills.md)

A manner is a Claude Code skill: a procedure the AI reads in the middle of its work, kept in `packages/manners/skills/<name>/SKILL.md`. A gate's stop message names the manner to read. **The manner says how to fix it; the gate checks that it was fixed.**

## The four manners

| Manner | When | What it holds | Paired gates |
|---|---|---|---|
| `plain-writing` | Writing a document, a report or text that asks a person to decide | Decide the reader first. Check the text type by type for unclear forms. For analogies, the AI proposes options and their gaps and the writer chooses. In reports, give the source of each claim. | plain-note |
| `report-manners` | Returning results or the current state of work | The first line starts with one of three states: in progress (waiting counts), had stopped, or no work in progress; when in progress or stopped, a table gives minutes left per step with the basis. It also sets what to put first for each kind of question (waiting, understanding, choosing, planning, using a result) and how to list what the AI decided by itself (what, why and how to undo it, one line each). Check against 13 NG items before replying. To see how another conversation is doing: the end of its record, GitHub, the local git log, then a message; write what was merged or passed only after GitHub or git has confirmed it. | progress-note, progress-guard |
| `research-manners` | Before saying "there is none", "that is all" or "I checked" | Before searching, decide what to look for and how far. Write where you looked and where you did not. Check against 10 NG items before replying. | hearsay-guard, cut-note |
| `requirements-manners` | Turning an existing system into requirements, requirement details and documents, and changing it later | Build an inventory from the code first, then the seven lists, non-functional requirements, details tied to tests, the ledger and the documents, in that order. Each step lists the stumbles met in practice. A later change goes requirement, promise, test, code, target, mutation test, documents, in one pull request. Tests that arrive from an upstream are an index of requirements; those tied to promises are mainly the ones that go through an entry. Before holes are read one by one, count how many an existing table closes. | — |

## Picking out forms that tend to be unclear

`packages/manners/bin/plain-lint.mjs` lists, with line numbers, the forms on the `plain-writing` checklist that a machine can find. It works line by line with regular expressions and by counting characters and words. It uses no LLM and no network. **It does not judge whether the text is clear.** The reader or the AI reads the lines it found and decides.

The forms it picks out: internal names or numbers without a definition, abbreviations, long sentences, the writer's history, questions without options, and some Japanese phrasings.

```
node packages/manners/bin/plain-lint.mjs [--json] [--medium mail|handwritten|word|slide|message] <document.md>
```

- Hits are candidates to read and decide on, not verdicts. The exit code is 0 whatever it finds (2 only when no file is given).
- Lines without Japanese are counted and printed, so an English document does not look "clean" only because the Japanese checks do not match it.

## The gate's core is not shipped

The gate plain-note checks written text only when `MAYNAE_PLAIN_CORE` points at a checking core. The core is not in this repo. Without it the gate does nothing and writes `no_core` to the audit log.

## Tests

`test_plain_lint.ts` and the plain-lint part of `test_smoke.ts` check that each check hits, that the forms that should not hit do not (negative controls), and that English lines are printed.
