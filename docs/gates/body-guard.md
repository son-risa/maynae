# body-guard

[日本語](body-guard_ja.md) · [All gates](README.md)

## What it guards
It binds how subagents (bodies) use their tools, the part an agent definition's `tools:` line cannot express. The blind reader and the drafter may use no tool; the review bodies may not read the conversation records; any body with a very large context is stopped once and asked to write a letter.

## When it runs
| Event | Tools | Role |
|---|---|---|
| PreToolUse | all | decides |

It looks only at calls made by a subagent (the payload has an `agent_id`). Calls from the main conversation are recorded as `main_thread` and never bound.

## When it stops or tells
- **Stops once** (`context_full`) any subagent whose context is over 250,000 tokens. The size is read from the body's own record (`<session>/subagents/agent-<agent_id>.jsonl` next to the main record: the sum of `input_tokens`, `cache_read_input_tokens` and `cache_creation_input_tokens` of its last reply). Only the first call over the limit is stopped, so the body can still write its letter. A record that cannot be read never stops (`context_unread`). Not applied to the blind reader or the drafter.
- For bodies of this plugin (the `subagent_type` starts with a name in `MAYNAE_AGENT_NS` + `:`):
  - **Stops** (`blind`) every tool call of `blind-reader` and `drafter`.
  - **Stops** (`transcript`) a call whose `file_path`, `path`, `pattern`, `glob` or Bash command names `.claude/projects`, `.claude/history.jsonl` or `.claude/teams` (also in the `~/` and `$HOME/` forms).
  - Passes everything else and records the tool and up to three targets (`tool_ok`).
- For other bodies: the same transcript read is **only recorded** (`transcript_unbound`), not stopped. Then `not_ours`.
- Not bound: what the replicator's Bash writes, and a transcript path hidden in a variable, split, or encoded.

## How to get through
- No word lets it through. For `context_full`, the next call passes.

## Settings
| Variable | Default | Meaning |
|---|---|---|
| `MAYNAE_AGENT_NS` | `maynae` | The plugin name the bodies are shipped under. Separate several names with commas (`acme,maynae`) to guard the bodies of each. |

## Example message
> The blind reader **uses no tools at all.** Look only at the text you were given. Once you open a file it points to, this check no longer holds.

> **You are about to read a place that holds the conversation.**
>   Target: ~/.claude/projects/…
>
> …**Artifacts that were written down and kept may be read; the conversation may not.**

> **This body's context is now 262000 tokens, over the limit of 250000.** This call is refused once.

## What it relies on
- action — `P-PREDENY`: A PreToolUse answer with `permissionDecision: deny` stops the tool call and shows the reason to Claude. (not checked)
- body model — `P-SUBAGENTHOOKS`, `P-AGENTTYPE`: PreToolUse also fires for a subagent's own tool calls, with `agent_type`. (from the code's notes)
- seen — `P-AGENTID`: A subagent's hook input has `agent_id`; the main conversation's does not (`agent_type` alone is also set under `claude --agent`). (from the code's notes)
- seen — `P-SUBAGENT-RECORD`: A subagent's record is `<session>/subagents/agent-<agent_id>.jsonl` next to the main record, and its assistant lines carry `usage` with the token counts. (from the code's notes)
- body model — `P-AGENTTOOLS`: A body with no tools cannot be defined (an empty `tools:` gives every tool), so the blind reader is held by refusing every call here. (from the code's notes)
- seen — `P-TRANSCRIPT-PLACES`: The conversation records live under `.claude/projects`, `.claude/history.jsonl` and `.claude/teams`. (from the code's notes)
- on failure — `P-GATECRASH`: A gate that throws closes: it denies at PreToolUse and blocks at Stop, SubagentStop and UserPromptSubmit; other events pass. (from the code's notes)
- on failure — `P-GATETIMEOUT`: The entry cuts each gate at 10 seconds; a gate cut this way passes and is written as `timeout`. (from the code's notes)

## Where it cannot see
- A transcript path reached through a shell variable, split into parts, or encoded: Bash is matched as text only.
- What the replicator's Bash writes (commands are not parsed).
- Bodies outside the namespace reading the transcript: counted, not stopped.
- MCP tools that read files.
- When the body's record cannot be read, the context limit is not applied (`context_unread`).

## Where it records
- Decision log `<state>/guard.jsonl`, with the event written as `PreToolUse/body` and the fields `agent_type`, `agent_id`, `tool`. Rules: `blind`, `transcript`, `transcript_unbound`, `tool_ok`, `context_full`, `context_unread`, `main_thread`, `not_ours`.
- A mark per body `<state>/body-context/<agent_id>.done`, so that `context_full` stops only once.
