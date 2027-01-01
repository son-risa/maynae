# usage-note

[日本語](usage-note_ja.md) · [All gates](README.md)

## What it guards
It tells Claude how much of the 7-day usage is spent, so that it does not start work it cannot finish. The percentage is shown in the status line, which only a person sees. It never stops anything.

**It needs the usage status line.** Claude Code passes the percentage only to a status line command, and a plugin cannot set one. Put this in `~/.claude/settings.json`, or pass it to one start with `claude --settings '…'`:

```json
{"statusLine": {"type": "command", "command": "node <plugin>/usage/usage-line.ts", "refreshInterval": 600}}
```

Without it there is no value, and this gate says nothing.

## When it runs
| Event | Tools | Role |
|---|---|---|
| PostToolUse | all | counts |
| UserPromptSubmit | — | counts |

## When it stops or tells
It tells (`usage_told`) the percentage and the time to the reset, once each per conversation and window:
- `known`: the first time the percentage is known in this conversation.
- `80`, `90`: the percentage reached 80 or 90.
- `pace`: at the pace so far, the reset would find it over 100%. The status line works the projection out; there is none during the first day of a window.

Ones that come due together make one note. A new window, or a free reset (a drop of 5 points or more), starts over. For an hour after a drop, a value 5 points or more higher is taken as an old one from before the reset and is not used. It stays silent when the value is missing, broken or 6 hours old, when the window is over, inside a subagent, and in a `claude -p` run. If the check fails, it prints nothing (`note_failed`).

## How to get through
It never stops, so there is nothing to get through.

## Settings
| Variable | Default | Meaning |
|---|---|---|
| `MAYNAE_BRAND` | `maynae` | The name at the head of the notice. |
| `MAYNAE_USAGE_HOURLY_USD` | `10` | For the status line: it adds a word when this conversation spent more than this many dollars in the last hour. |
| `MAYNAE_USAGE_NOW` | not set | Fixes the clock (ISO time). For tests. |

`<state>/usage/double-until` may hold the ISO time an "up to 2x usage" period ends; the time after it counts double in the projection.

## Example message
> maynae usage-note: 81% of the 7-day usage is spent. It resets in 2 days 3 hours.
> Before starting work, see whether it can finish within what is left. Put off heavy work that is not urgent until after the reset, and tell the person when it cannot finish.

## What it relies on
- seen `P-STATUSLINE-USAGE`: the percentages reach only the status line command, from after the first response. (from Claude Code's documentation)
- seen `P-AGENTID`, `P-SESSIONID`: `agent_id` tells a subagent, and `session_id` the conversation. (from a code comment)
- action `P-ADDCONTEXT`: `additionalContext` reaches Claude without stopping anything. (from a code comment)
- body model `P-ENTRYPOINT-CLI`: `CLAUDE_CODE_ENTRYPOINT` starts with `sdk` in a `claude -p` run. (from a code comment)

## Where it cannot see
- A conversation with no status line on this machine, and usage spent on another machine until some conversation here gets a response.
- The start of a conversation: the status line keeps a value only once the conversation's cost has grown since its first row. If no other conversation has kept one in the last 6 hours, the first note comes after that, not at the first message.
- The 5-hour window.
- What Claude does after the note.

## Where it records
- Decision log `<state>/guard.jsonl`. Rules: `usage_told` (with `at`, `seven`, `projected` and `told`), `usage_unknown` (no usable value, one row per conversation: if the conversation has no `usage_told` either, the status line may not be set), `note_failed`.
- What was told: empty files `<state>/usage-note/<session>-<reset>-<start>-<which>`.
- The status line: `<state>/usage/rate-<UTC date>.jsonl` and `<state>/usage/latest.json`.
