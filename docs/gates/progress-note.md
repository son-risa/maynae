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
- Tells (`plans_noted`, or `noted` with a `plans` count): the typed text asks how long or how to make the work shorter or faster (`進捗`, `進み具合`, `何分`, `何時間`, `何日`, `短く`, `半分`, `速く`, `早く`, `見積`, `how long`, `shorter`, `faster`, `estimate`), and the repository lists its plans in a plans file. The note then holds each plan's decisions section, up to 1,500 characters in all, and asks Claude to start estimates and ideas from those decisions. These words do not ask for the report form.
- The plans file is `.maynae/plans.json` (or a name in `MAYNAE_PLANS_FILES`), found from the working folder up to the repository root: `{"plans": [{"name": "P4", "source": "docs/plan.md", "decisions": "## Decisions"}]}`. `source` may start with `~/`; a relative one is read from the folder the plans file was found in. The section runs from the line equal to `decisions` to the next heading of the same or a higher level. A plans file that cannot be read, or a missing heading, is said in the note; nothing stops.
- Every turn it writes a turn mark: whether such a word was there. The Stop gate [progress-guard](progress-guard.md) reads this mark.

## How to get through
It never stops, so there is nothing to get through.

## Settings
| Variable | Default | Meaning |
|---|---|---|
| `MAYNAE_BRAND` | `maynae` | The name at the head of the note. |
| `MAYNAE_PLANS_FILES` | — | More plans file names, comma-separated, relative to a folder (`..` is dropped). |

## Example message
> maynae progress-note: the user asked about progress, or asked for work already under way. Reply in the report-manners skill's form. The first line is one of three. In progress (waiting on your own run, CI or a person's answer included): "In progress. Now waiting for X (about N more minutes)." Had stopped: "It had stopped. The reason was X.", then where it restarted from. No work (all done included): "No work is in progress." …

## What it relies on
- seen `P-PROMPT`: UserPromptSubmit carries the person's text in `prompt`, with pasted text, system reminders and task notifications in their own tags. (from a code comment)
- action `P-ADDCONTEXT`: `additionalContext` from the hook reaches the model before its next text. (not checked)

## Where it cannot see
- A question in English or in other words than the five Japanese words.
- A question inside pasted text, or from another session or a notice (taken out on purpose).

## Where it records
- Decision log `<state>/guard.jsonl`. Rules: `noted`, `plans_noted`, `no_words`, `note_failed` (the check failed; it prints nothing).
- Turn mark `<state>/progress-note/<session, transcript and agent id>.json` (`{"asked": …, "word": …}`), rewritten every turn.
