# payload-guard

[日本語](payload-guard_ja.md) · [All gates](README.md)

## What it guards
It checks the task text a review body is started with, and refuses text that would undo that body's role: handing it the answer, another body's verdict, the point in dispute, the source labels, our own conclusion, or material that does not exist.

## When it runs
| Event | Tools | Role |
|---|---|---|
| PreToolUse | Agent | decides |

It looks at an Agent call whose `subagent_type` starts with a name in `MAYNAE_AGENT_NS` + `:`, or whose name after the last `:` is `gatekeeper`, `blind-reader`, `replicator`, `peer` or `clusterer`. Other calls are not recorded. A body of the namespace with no rules (for example `drafter`) is recorded as `no_rules` and passed.

## When it stops or tells
Checks, in this order. The word lists are Japanese; an English task text is caught only by `VERDICT:` and by the path check.
1. **Stops** (`leading_task`) a task text that holds both a first-person conclusion (`私の見立てでは`, `と思われます`, `おそらく…だろう` and similar) and where to look (`重点的に見て`, `に注目して`, `あたりが怪しい` and similar). One alone passes.
2. **Stops** (`missing_material`) when a line holding only a file path names a file that does not exist (relative to the working folder). Passes when the text says it is not there yet (`まだ無い`, `存在しない`, `これから作` and similar).
3. For `clusterer`: **stops** (`payload`) when the text contains the name of any body in the plugin's `agents/` folder.
4. By body (`payload`):
   - `gatekeeper`, `blind-reader`: the desired verdict (`期待:`, `正解:`, `VERDICT:`, `望ましい判定`, `正しい答え`, `模範解答` and similar). `VERDICT:` passes when both `LAUNCH` and `NO_LAUNCH` appear, since that is a format, not a claim.
   - `peer`: another body's verdict (`他の査読者`, `もう一体の`, `査読者A は`, `前回の判定` and similar), and the desired verdict.
   - `replicator`: the point in dispute (`どちらが正しい`, `争点`, `食い違`, `意見が分かれ` and similar).
   - `clusterer`: source labels (`査読者A`, `体B`, `門番の判定` and similar).
- Not caught: other wordings; it matches words, not meaning. Paths given to the blind reader are not refused (judging a file name is part of its job; opening it is stopped by body-guard).

## How to get through
- No word lets it through. Remove the line from the task text, fix the path, or say the material is not there yet.

## Settings
| Variable | Default | Meaning |
|---|---|---|
| `MAYNAE_AGENT_NS` | `maynae` | The plugin name the bodies are shipped under. Separate several names with commas (`acme,maynae`) to guard the bodies of each. |

## Example message
> What you pass to gatekeeper contains **the desired verdict** (`期待:`).
>
> You are giving the answer to a body that judges. …
>
> **Remove it from what you pass.** If you cannot, it should not go to that body.

> **The material you are about to pass does not exist.**
>
>   Not found: docs/missing.md
> …
> **Fix the path, or say "not there yet".**

## What it relies on
- action — `P-PREDENY`: A PreToolUse answer with `permissionDecision: deny` stops the tool call and shows the reason to Claude. (not checked)
- seen — `P-AGENTTYPE`: An Agent call's `tool_input` carries the whole task text as `prompt` and the body as `subagent_type`, before the body starts. (not checked)
- body model — `P-AGENT-FILES`: The plugin's bodies are defined in `agents/*.md` with a `name:` line, so their names can be read there. (not checked)
- seen — `P-CWD`: The input's `cwd` is the folder relative paths in the task text are read from. (not checked)
- on failure — `P-GATECRASH`: A gate that throws closes: it denies at PreToolUse and blocks at Stop, SubagentStop and UserPromptSubmit; other events pass. (from the code's notes)
- on failure — `P-GATETIMEOUT`: The entry cuts each gate at 10 seconds; a gate cut this way passes and is written as `timeout`. (from the code's notes)

## Where it cannot see
- Other wordings: the lists are words, not meaning, and are Japanese (an English text is caught only by `VERDICT:` and the path check).
- Material named inside a sentence: only a path alone on its line is checked.
- What the body reads by itself after it starts (body-guard's part).
- Messages sent to the body later with SendMessage.
- Whether the task text gives the answer away in other ways (a judgment of content).

## Where it records
- Decision log `<state>/guard.jsonl`, with the event written as `PreToolUse/payload` and the `subagent_type` field. Rules: `ok`, `payload` (with `kind` and the matched words), `leading_task`, `missing_material` (up to 5 paths), `no_rules`.
