# intent-guard

[日本語](intent-guard_ja.md) · [All gates](README.md)

## What it guards
When a final reply states as fact what code was designed to do, it asks that something which could deny the claim (a test, a spec or a control run) was looked at in the same turn. It does not judge whether the claim is right; it only checks that the other side was searched.

## When it runs
| Event | Tools | Role |
|---|---|---|
| PostToolUse | all (reads Bash, Grep, Glob, Read, WebSearch, WebFetch) | collects |
| Stop | — | decides |
| SubagentStop | — | decides |

## When it stops or tells
- **Collecting** (PostToolUse): when a search tool's input (`command`, `pattern`, `path`, `file_path`, `query`, `glob`) contains `test`, `spec`, `__tests__`, `_test.`, `.test.`, `conftest`, `対照`, `ctrl_` or `baseline`, the turn is marked as "searched".
- **Only logged by default** (`unprobed`; `MAYNAE_INTENT_STOP=1` makes it stop the end of the turn): the last reply contains a design claim and the turn has no "searched" mark. Nothing is shown. The claim words are Japanese forms only: `上流の意図`, `上流のバグ`, `上流の欠陥`, `設計の意図`, `意図的に`, `設計どおり`, `設計上の`, `わざと…している`, `意図している`, `想定されている` and similar. An English reply does not match these words.
- **Stops** (`words_unreadable`) the end of a turn when the product's words file (`MAYNAE_WORDS_FILE`) is set but cannot be read, is missing, or lacks the `intent_control` list.
- Passes and records `none` (no claim), `no_message`, `probed` (searched), `hedged` or `allow_intent`.

## How to get through
- Look at a test, a spec or a control in the same turn, with a tool.
- Or say in the same reply that it was not checked. These Japanese words count as a caveat: `確かめていない`, `確認していない`, `試験は見ていない`, `読んだだけ`, `推測`, `かもしれない`, `断定できない`, `未確認`, `見ていません`. Logged as `hedged`.
- Or write `allow INTENT` in the reply itself (the gate reads Claude's last reply, not the person's message). Logged as `allow_intent`.

## Settings
| Variable | Default | Meaning |
|---|---|---|
| `MAYNAE_INTENT_STOP` | not set | `1` makes `unprobed` stop the turn instead of only being logged. |
| `MAYNAE_WORDS_FILE` | (unset) | A product's words file. Its `intent_control` list adds words that count as "searched". A tree's own `gate-words.json` cannot add them. See README.md. |

## Example message
> **You state a design intent as fact, but did not look for evidence against it.**
>
>   Word you wrote: "設計どおり"
>   Sources of counter-evidence searched this turn: **0**
>
> …
> **Search first.**
>   Tests    grep for a test that asserts the behavior
>   Control  compare with a run that drops one condition
>   Spec     look for a document that says so
>
> **If you cannot search, say so when you write it** ("I did not look at the tests", "not verified").
> To pass anyway, write `allow INTENT`. **It stays in the decision log.**

## What it relies on
- seen — `P-LASTREPLY`: The Stop and SubagentStop input carries the final reply as `last_assistant_message`. (not checked)
- action — `P-STOPBLOCK`: A Stop or SubagentStop answer with `decision: block` makes Claude go on and read the reason. (not checked)
- timing — `P-STOPONCE`: After a block, the next Stop comes with `stop_hook_active` true; the gate does not stop it again, so a turn is stopped at most once. (from the code's notes)
- seen — `P-TOOLINPUT`: PostToolUse carries the tool's input (`command`, `pattern`, `path`, `file_path`, `query`, `glob`), so what was searched can be read after each call. (not checked)
- seen — `P-SESSIONID`: `session_id` and `transcript_path` (with `agent_id` for a subagent) tell one turn's searches apart from another conversation's. (from the code's notes)
- on failure — `P-GATECRASH`: A gate that throws closes: it denies at PreToolUse and blocks at Stop, SubagentStop and UserPromptSubmit; other events pass. (from the code's notes)
- on failure — `P-GATETIMEOUT`: The entry cuts each gate at 10 seconds; a gate cut this way passes and is written as `timeout`. (from the code's notes)

## Where it cannot see
- What was actually read: "searched" is taken from the tool's input words, not from the content.
- Claims in English, and claims that put the cause outside ("because the service changed"): the claim words are a short Japanese list.
- Whose code it is: an explanation of one's own code is hit too.
- Searches done by a subagent count only for that subagent, not for the parent's turn.
- Searches done through MCP tools or other tools not in the list (Bash, Grep, Glob, Read, WebSearch, WebFetch).

## Where it records
- Decision log `<state>/guard.jsonl`. Rules: `unprobed`, `probed`, `hedged`, `allow_intent`, `none`, `no_message`, `words_unreadable`.
- A per-turn file `<state>/intent/<session|transcript|agent>.json` holds the search inputs of the turn (each cut to 200 characters). It is removed at the end of the turn.
