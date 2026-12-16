# span-policies

[日本語](span-policies_ja.md) · [All gates](README.md)

## What it guards
It counts stalls that a person's word had to restart without adding anything: a reply that asks a choice the policies already settle, or a reply that ends with its own work left and nothing running. Today it only counts; it never stops a reply.

## When it runs
| Event | Tools | Role |
|---|---|---|
| Stop | — | counts |
| UserPromptSubmit | — | counts |

## When it stops or tells
- It never stops and prints nothing. Even when the check fails, it only writes a row (`check_failed`).
- At the end of a reply (Stop) it opens a span in the span book when the reply is a stall:
  - a question: the question form (`To decide:` with `Recommended:`), a question with a recommendation, or a question line in the middle with a recommendation under it;
  - silent: work rows of its own left (read as stall-watch reads them), or the reply lists work left and not started, or says "about N minutes left" or "I go on", while no background job and no clock job is running.
- A stall while a span is open writes `span_again` (with `same` when the same question is written again).
- The person's next word (UserPromptSubmit) closes the span. A word that only approves ("as recommended", "go ahead", "continue": no new fact, no new choice, no permission word) writes `span_confirmed` with the span's length and the number of rewrites. After a silent stop, a word that only asks how it goes counts too. Anything else writes `span_unconfirmed`. A notice from a task or another session leaves the span open (`not_person`).
- Questions that must be asked are kept out (`excluded`): a permission word only the person can give, a step that cannot be undone, money, law or data. They are read in the question lines only.
- The Stop row carries `would_stop`: true when a policy could have chosen and nothing is excluded. It is what a stopping version would stop; it is kept so the rate can be read before stopping is decided.

## How to get through
- Nothing to get through: it does not stop. Choosing by the policy, saying so and starting the next step leaves no span.

## Settings
None of its own. The span book is kept under the state folder (`spans/`), one file per conversation, with times, kinds, counts and short keys only (no words of the conversation).

## Example message
It shows no message.

## What it relies on
- seen — `P-TRANSCRIPTPATH`, `P-TRANSCRIPTSHAPE`: The input carries `transcript_path`, and the record is JSON lines with user and assistant lines, tool calls and tool results. (from the code's notes)
- seen — `P-QUEUED`, `P-TRANSCRIPTWRITER`: A finished background job shows in the record as a `<task-notification>` naming its task id or tool-use id. (from the code's notes)

## Where it cannot see
- The quiet time itself: no hook runs while nobody acts, so a span is judged only at the next word. A watcher woken by the clock is not built yet.
- Whether a teammate's or a task's notice runs UserPromptSubmit at all (not checked).
