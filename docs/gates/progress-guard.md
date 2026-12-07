# progress-guard

[日本語](progress-guard_ja.md) · [All gates](README.md)

## What it guards
When the person asked how the work is going, the reply must say what it is waiting for and how many minutes are left. Otherwise the person does not know what to wait for.

## When it runs
| Event | Tools | Role |
|---|---|---|
| Stop | — | decides |

## When it stops or tells
- It reads the turn mark that [progress-note](progress-note.md) wrote. It judges only a turn where the person asked (the mark says `asked`). It removes the mark after reading it.
- Stops once (`off_form`) when the last reply lacks either of these:
  - a first line that starts with `In progress. Now waiting for` (or the Japanese `進めています。いまは`);
  - a table row (a line starting with `|`) with a "Remaining" header (`remaining` or `残り`, any case) and a row with minutes (`min` or `分`).
- Passes (`done_reply`) when the work is over: the first sentence says merged, done, finished or completed (or the Japanese forms), or every cell in the remaining column is 0 min, done, `-` or `—`.

## How to get through
- Rewrite the reply in that shape.
- The second Stop of the same turn (the rewrite) is not judged; it is only logged (`second_stop`).
- No `allow` word exists for this gate. If the check itself fails, the gate does not stop (`check_failed`).

## Settings
None of its own.

## Example message
> **The user asked about progress ("進捗"), but the reply lacks a first line starting with "In progress. Now waiting for".**
>
> The user wants to know what is being waited on and how many more minutes. Rewrite the whole answer in the report-manners form.
> …
> | Work | State | Remaining | Basis |

## What it relies on
- seen `P-LASTREPLY`: The Stop input carries the last reply in `last_assistant_message`. (from a code comment)
- timing `P-STOPONCE`: After a Stop is blocked, the next Stop of the same turn has `stop_hook_active` set, so the gate can let the rewrite pass. (from a code comment)
- action `P-STOPBLOCK`: `decision: block` at Stop makes Claude go on and rewrite, with the reason shown to it. (not checked)

## Where it cannot see
- Texts written between tools: only the last reply is judged.
- A subagent's reply (not registered at SubagentStop).
- Whether the minutes in the table are right; only the shape is checked.

## Where it records
- Decision log `<state>/guard.jsonl`. Rules: `off_form` (stopped), `form_ok`, `done_reply` (passed), `not_asked`, `no_turn`, `second_stop`, `check_failed`.
- It reads and then removes `<state>/progress-note/<…>.json`.
