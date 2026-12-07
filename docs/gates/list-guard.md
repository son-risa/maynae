# list-guard

[日本語](list-guard_ja.md) · [All gates](README.md)

## What it guards
It lets a person choose what the AI may write: a Write or Edit may add only the things on a list the person keeps. The AI may read the list but never change it.

## When it runs
| Event | Tools | Role |
|---|---|---|
| PreToolUse | Write, Edit, NotebookEdit, Bash | decides |

## When it stops or tells
- The list is a JSON file named by `MAYNAE_LIST`:
  ```json
  { "watch": "\\b(ABC-[0-9]+)\\b", "items": ["ABC-12", "ABC-40"] }
  ```
  `watch` is a regular expression. Its first group (or the whole match, when it has no group) is the thing being watched. `items` are the things the person chose. Both sides are compared after NFKC and with spaces removed.
- **Stops** (`unlisted`) a Write or Edit when a watched thing that is not in `items` appears more often after the call than before. Only an increase stops: a file that already holds an unlisted thing can still be edited elsewhere.
- **Stops** (`list_readonly`) any Write, Edit or NotebookEdit of the list file itself (symlinks and case differences are resolved), and a Bash command that names the list file together with a write form (`tee`, `sed -i`, `mv`, `cp`, `rm`, a `>` redirect, `git checkout`, `writeFile(...)` and the like).
- **Tells, does not stop** (`list_unreadable`) when `MAYNAE_LIST` is set but the file cannot be read or has the wrong shape. That write is not judged.
- Sleeps (`no_list`) when `MAYNAE_LIST` is not set: one row per write, nothing stopped.
- Not seen: what a Bash command writes into other files, and NotebookEdit cells.

## How to get through
- No word lets it through. Rewrite the text with things on the list. If something should be on the list, a person edits the list by hand.

## Settings
| Variable | Default | Meaning |
|---|---|---|
| `MAYNAE_LIST` | (unset: the gate sleeps) | Path of the list file. |

## Example message
> **You are about to write something that is not on the list.** This file may hold only what is on the list a person decided (MAYNAE_LIST).
>
>   Not on the list: `ABC-99`
>
> **Rewrite it with what is on the list.** …

> **The list file (list.json) cannot be changed.** A person chooses what is on the list; the AI only reads it. No word lets this pass.

## What it relies on
- action — `P-PREDENY`: A PreToolUse answer with `permissionDecision: deny` stops the tool call and shows the reason to Claude. (not checked)
- action — `P-ADDCONTEXT`: `additionalContext` from a hook reaches Claude as text without stopping anything. (not checked)
- seen — `P-TOOLINPUT`: Write's `tool_input` has the whole `content`; Edit's has `old_string`, `new_string` and `replace_all`, so the text after the call can be built before it runs. (not checked)
- seen — `P-TOOLINPUT`: A Bash call's `tool_input.command` holds the command text as written. (not checked)
- on failure — `P-GATECRASH`: A gate that throws closes: it denies at PreToolUse and blocks at Stop, SubagentStop and UserPromptSubmit; other events pass. (from the code's notes)
- on failure — `P-GATETIMEOUT`: The entry cuts each gate at 10 seconds; a gate cut this way passes and is written as `timeout`. (from the code's notes)

## Where it cannot see
- What a Bash command writes into other files (the text is not known before it is written).
- NotebookEdit cells.
- A script or program that writes the list file without naming it on the command line.
- MCP tools and other tools that write files.
- Changes a person makes by hand (allowed on purpose: only a person edits the list).
- The gate's own files: a person who can change the plugin can change the gate.

## Where it records
- Decision log `<state>/guard.jsonl`. Rules: `clear`, `unlisted`, `list_readonly`, `no_list`, `list_unreadable`, `not_applied` (an Edit that cannot apply), `not_write`. The log keeps counts only, never the watched things themselves.
