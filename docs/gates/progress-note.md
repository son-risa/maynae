# progress-note

[日本語](progress-note_ja.md) · [All gates](README.md)

## What it guards
When the person asks how the work is going, it reminds Claude to answer in the shape of the `report-manners` skill. It never stops anything.

## When it runs
| Event | Tools | Role |
|---|---|---|
| UserPromptSubmit | — | counts |

## When it stops or tells
- Tells (`noted`): the text the person typed has one of these words: `進捗`, `進み具合`, `何分`, `進めてください`, `合流まで`. The gate then adds a note for Claude (additionalContext). The words are Japanese only; an English question such as "how is it going?" does not match.
- Only the person's typed text is read. Pasted text, system reminders and task notifications are taken out first. For a slash command, only the arguments after the command name are read.
- Every turn it writes a turn mark: whether such a word was there. The Stop gate [progress-guard](progress-guard.md) reads this mark.

## How to get through
It never stops, so there is nothing to get through.

## Settings
| Variable | Default | Meaning |
|---|---|---|
| `MAYNAE_BRAND` | `maynae` | The name at the head of the note. |

## Example message
> maynae progress-note: the user asked about progress, or asked for work already under way. Reply in the report-manners skill's form. First line: "In progress. Now waiting for X (about N more minutes)." Then a table with, for each work item, its state, remaining minutes, and a one-line basis. …

## What it relies on
- seen `P-PROMPT`: UserPromptSubmit carries the person's text in `prompt`, with pasted text, system reminders and task notifications in their own tags. (from a code comment)
- action `P-ADDCONTEXT`: `additionalContext` from the hook reaches the model before its next text. (not checked)

## Where it cannot see
- A question in English or in other words than the five Japanese words.
- A question inside pasted text, or from another session or a notice (taken out on purpose).

## Where it records
- Decision log `<state>/guard.jsonl`. Rules: `noted`, `no_words`, `note_failed` (the check failed; it prints nothing).
- Turn mark `<state>/progress-note/<session, transcript and agent id>.json` (`{"asked": …, "word": …}`), rewritten every turn.
