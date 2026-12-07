# plain-note

[日本語](plain-note_ja.md) · [All gates](README.md)

## What it guards
It helps texts for people (letters, mails, messages, notices) follow the `plain-writing` skill. It reminds Claude before the reply and records what it finds after. It never stops anything.

## When it runs
| Event | Tools | Role |
|---|---|---|
| UserPromptSubmit | — | counts |
| Stop | — | counts |
| PostToolUse | Write, Edit | counts |

**It needs a checking core.** The gate loads the core from `MAYNAE_PLAIN_CORE`. By default it looks for `packages/core/src/plain-check.ts` two folders above the plugin folder. The plugin as published does not ship that file. Without a core, the gate does nothing and logs `no_core` every time.

## When it stops or tells
With a core:
- UserPromptSubmit — tells (`prompt_noted`): the person's message reads as asking for a text for people. The gate adds a note for Claude. Words inside notices from the harness or other chats do not count.
- Stop — records (`reply_found`): the last reply has hits. A fenced block is checked by the rules of its medium; the rest of the reply by the common rules only.
- PostToolUse — records (`file_found`): Claude wrote a document file for people (`.md`, `.txt`, or files under handoff or docs folders). Write checks `content`; Edit checks `new_string`.
It never stops in any case. If the core fails, the gate prints nothing (`check_failed`).

## How to get through
It never stops, so there is nothing to get through.

## Settings
| Variable | Default | Meaning |
|---|---|---|
| `MAYNAE_PLAIN_CORE` | `../../packages/core/src/plain-check.ts` (from the plugin folder) | Path to the checking core, relative to the plugin folder or absolute. |
| `MAYNAE_BRAND` | `maynae` | The name at the head of the note. |

## Example message
> maynae plain-note: this request reads as asking for a text for other people (a letter, mail, message, notice). Write the reply following the skill plain-writing, and keep two things. (1) If the reader and the medium … are unclear, ask once with choices. (2) Put the text to hand over in a fenced block ```draft:<medium> …

## What it relies on
- seen `P-PROMPT`: UserPromptSubmit carries the person's text in `prompt`, with pasted text, system reminders and task notifications in their own tags. (from a code comment)
- seen `P-LASTREPLY`: The Stop input carries the last reply in `last_assistant_message`. (from a code comment)
- action `P-ADDCONTEXT`: `additionalContext` from the hook reaches the model before its next text. (not checked)

## Where it cannot see
- Everything, when the checking core is not there (the published plugin does not ship it).
- Documents written through Bash (`cat > f`), NotebookEdit or MCP tools; only Write and Edit are read.
- Text the person copies out of the chat and changes by hand.

## Where it records
- Decision log `<state>/guard.jsonl`. Rules: `prompt_noted`, `prompt_plain`, `reply_found`, `reply_clean`, `reply_empty`, `file_found`, `file_clean`, `not_doc`, `no_core`, `check_failed`. The log keeps rule ids and media only, never the text.
- Hits: `<state>/plain-note/findings.jsonl`, one line per reply or file (up to 50 hits each).
