# review-recorder

[日本語](review-recorder_ja.md) · [All gates](README.md)

## What it guards
It counts each start of a code review in the decision log, with what was reviewed and a fingerprint of the tree, so that "0 reviews" can be told from "not recorded". It never stops a review.

## When it runs
| Event | Tools | Role |
|---|---|---|
| PreToolUse | Agent | counts |
| PreToolUse | Skill | counts |
| UserPromptSubmit | — | counts |

## When it stops or tells
- It does not stop and shows nothing in normal use.
- It writes `review_recorded` for the agreed spellings of a review start:
  - an Agent whose `subagent_type` contains `code-review` (any case);
  - the Skill `code-review`;
  - a person's message whose first line is `/code-review` (with or without arguments), or a `<command-name>/code-review</command-name>` tag.
- It writes `review_unnamed` for other spellings it knows: the Skill `ultrareview`, the `/ultrareview` command, and Agents named in `MAYNAE_REVIEW_UNNAMED_AGENTS` (by default `peer` and `maynae:peer`).
- Only the first line of the person's message is read as a command. A line inside a code fence is not a command.
- If the gate itself crashes, it **stops** the call with a message, because a silent failure would make "0 reviews" read as "nothing happened".

## How to get through
- Nothing to get through in normal use.

## Settings
| Variable | Default | Meaning |
|---|---|---|
| `MAYNAE_REVIEW_UNNAMED_AGENTS` | `peer,maynae:peer` | Comma-separated Agent types counted as `review_unnamed`. |

## Example message
Only when the gate crashes:
> **A hook in this layer crashed.** Even a counting layer denies when it crashes.
> **Dying silently makes "0 reviews" read as "nothing happened".**

## What it relies on
- seen — `P-AGENTTYPE`, `P-TOOLINPUT`: An Agent call's `tool_input.subagent_type` names the body, and a Skill call's `tool_input.skill` names the skill. (not checked)
- seen — `P-PROMPT`: UserPromptSubmit carries `prompt`; a slash command shows either as `<command-name>/name</command-name>` or as the bare `/name` line. (from the code's notes)
- seen — `P-HOSTTOOLS`: `git` can be run in the working folder to find the top level and list tracked files. (not checked)
- on failure — `P-GATECRASH`: A gate that throws closes: it denies at PreToolUse and blocks at Stop, SubagentStop and UserPromptSubmit; other events pass. (from the code's notes)
- on failure — `P-GATETIMEOUT`: The entry cuts each gate at 10 seconds; a gate cut this way passes and is written as `timeout`. (from the code's notes)

## Where it cannot see
- Reviews started under other names than the agreed spellings (they are not counted at all).
- Reviews done by a person, or in another tool or service.
- Whether the review finished, and what it found: only the start is counted.
- A slash command that is not on the first line of the message.

## Where it records
- Decision log `<state>/guard.jsonl`, one row per spelling found, with `form` (for example `Agent:code-reviewer`, `Skill:code-review`, `slash:code-review`), `target` (the Agent's description or the Skill's arguments, up to 80 characters), `repo` (the folder name of the git top level) and `key` (a SHA-256 over every tracked file's name and contents; empty when git is not available).
