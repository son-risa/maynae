# stall-watch

[日本語](stall-watch_ja.md) · [All gates](README.md)

## What it guards
It watches for work that is left over when a reply ends, with nothing set to move it. Today it only counts; it never stops a reply.

## When it runs
| Event | Tools | Role |
|---|---|---|
| Stop | — | counts |

## When it stops or tells
- It never stops and prints nothing. Even when the gate itself fails, it only writes a row (`hook_crashed`).
- At the end of each reply it reads the last 4 MB of the conversation record and builds a work table:
  - Claude writes work rows as shell no-op commands: `: work add ID text`, `: work wait ID self|human|peer`, `: work done ID`. An ID is letters, digits, `-` and `_`, up to 40 characters.
  - A question sent to another conversation adds a row that waits on that peer. A question received from another conversation adds a row for Claude, closed when Claude sends a message back. A text counts as a question when it says "I ask you" or "あなたに聞きます", or has a line ending in `?` or `？`.
  - Background jobs that are still running are counted (a Bash with `run_in_background`, an async Agent, a Monitor), minus those that sent an end notice or were stopped with TaskStop.
- The judgment: if a row waiting on Claude (`self`) is left and no background job is running, it writes `would_stop` ("a stopping gate would have stopped here").
- Other rules: `ok_running` (rows left, a job is running), `ok_waiting` (all rows wait on the person or a peer), `no_rows`, `no_transcript`.

## How to get through
- Nothing to get through: it does not stop. To close a row, run `: work done ID`. To say who must move next, run `: work wait ID human` or `: work wait ID peer`.

## Settings
None of its own.

## Example message
It shows no message.

## What it relies on
- seen — `P-TRANSCRIPTPATH`, `P-TRANSCRIPTSHAPE`: The input carries `transcript_path`, and the record is JSON lines with user and assistant lines, tool calls and tool results. (from the code's notes)
- seen — `P-QUEUED`, `P-TRANSCRIPTWRITER`: A finished background job shows in the record as a `<task-notification>` naming its task id or tool-use id; one that arrives mid-turn is a `queued_command` attachment. (from the code's notes)
- seen — `P-TOOLRESPONSE`: The result of a background start says so in its text (`running in background`, `Async agent launched`, `Monitor started`) with the task id. (from the code's notes)
- seen — `P-TRANSCRIPTWRITER`: A message from another session appears in the record as `<cross-session-message from=…>`. (from the code's notes)
- action — `P-NOOP-COMMAND`: Claude can run `: work …` in Bash; the shell does nothing and the line stays in the record. (from the code's notes)
- on failure — `P-GATETIMEOUT`: The entry cuts each gate at 10 seconds; a gate cut this way passes and is written as `timeout`. (from the code's notes)

## Where it cannot see
- A background job started before the last 4 MB of the record (it is missed, so running jobs read low; the row says `tail_cut`).
- ScheduleWakeup and other wake-ups are not counted as something that will move the work.
- Work the AI keeps in its head without writing a `: work` row.
- Words in the reply such as "I will continue": the gate looks only at the table, not at words.

## Where it records
- Decision log `<state>/guard.jsonl`: one row per reply, with `would_stop`, the number of open rows, up to 5 rows left, the number of running jobs, scheduled jobs (counted, not used to judge), malformed work lines, and `tail_cut` (true when the record is longer than 4 MB, so a job started earlier may be missed).
