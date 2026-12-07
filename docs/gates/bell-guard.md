# bell-guard

[日本語](bell-guard_ja.md) · [All gates](README.md)

## What it guards
It keeps long content out of messages between agents or sessions. The content goes into a letter (a file that stays), and the message is only a bell that points to it. Conversations disappear; letters stay.

## When it runs
| Event | Tools | Role |
|---|---|---|
| PreToolUse | SendMessage | decides |

## When it stops or tells
- **Stops** (`no_letter`) a `SendMessage` whose text is `MAYNAE_BELL_MAX` characters (800 by default) or longer and does not show which letter holds the content.
- A letter is a `.md` file in the letters folder (`HANDOFF_DIR`, by default `~/handoff`). `INDEX.md` is not a letter.
- Passes without judging:
  - a message that is not text (for example a shutdown response) — `not_text`;
  - a long message from a subagent to its parent (`to` is `team-lead` or `main`), because the report reaches the parent anyway — `to_parent`;
  - a long message when the letters folder does not exist or holds no letter — `no_letters`. With no letters there is nothing to ask for, so on a fresh setup this gate does not stop.
- Not guaranteed: that the letter really holds what the message would have said. A thin letter with its tail pasted passes.

## How to get through
- Keep the message under the limit.
- Or paste the letter's **tail**: its last 60 characters with spaces removed (`tail`).
- Or write the letter's file name (without `.md`, standing alone) and paste its tail read loosely: spaces, the marks `` * ` # _ ~ > | `` and full / half width are ignored. The tail may also be the letter's last lines, from the end until they reach 20 characters, when no other letter ends the same way (`tail_loose`).
- No `allow` word.

## Settings
| Variable | Default | Meaning |
|---|---|---|
| `MAYNAE_BELL_MAX` | `800` | Length (in characters) from which a message must point to a letter. |
| `HANDOFF_DIR` | `~/handoff` | The letters folder. |
| `MAYNAE_HANDOFF_TOOL` | (unset) | A letter tool to show in the stop message (a path from the plugin folder, or absolute). Unset or not a file: the message leaves the commands out. |

## Example message
> **1234 characters. Put the content in a letter, not in the message.**
>
> **Conversations disappear. Letters stay.**
>
> …
> **Under 800 characters passes.** Pasting the letter's **tail** (last 60 characters, not counting spaces) also passes (there are **12** letters now).

## What it relies on
- action — `P-PREDENY`: A PreToolUse answer with `permissionDecision: deny` stops the tool call and shows the reason to Claude. (not checked)
- seen — `P-TOOLINPUT`: SendMessage's `tool_input` carries `to` and `message` (a string for plain text). (not checked)
- seen — `P-AGENTID`: A subagent's hook input has `agent_id`; the main conversation's does not (`agent_type` alone is also set under `claude --agent`). (from the code's notes)
- body model — `P-PARENT-NAMES`: A subagent's parent is addressed as `team-lead` or `main`, and a subagent's final result reaches its parent anyway. (from the code's notes)
- on failure — `P-GATECRASH`: A gate that throws closes: it denies at PreToolUse and blocks at Stop, SubagentStop and UserPromptSubmit; other events pass. (from the code's notes)
- on failure — `P-GATETIMEOUT`: The entry cuts each gate at 10 seconds; a gate cut this way passes and is written as `timeout`. (from the code's notes)

## Where it cannot see
- Messages sent through other tools (MCP, mail, chat services) or written by a person.
- Whether the letter holds the content: a thin letter with its tail pasted passes.
- Long messages when there is no letters folder or no letter (passed, since there is nothing to ask for).
- A subagent's long report to its parent.

## Where it records
- Decision log `<state>/guard.jsonl`. Rules: `ok`, `tail`, `tail_loose` (with the letter's name), `to_parent`, `no_letters`, `not_text`, `no_letter`. Each row has the message length.
