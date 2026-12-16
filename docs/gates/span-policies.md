# span-policies

[日本語](span-policies_ja.md) · [All gates](README.md)

## What it guards
It counts stalls that a person's word had to restart without adding anything: a reply that asks a choice the policies already settle, or a reply that ends with its own work left and nothing running. Today it only counts; it never stops a reply.

## When it runs
| Event | Tools | Role |
|---|---|---|
| Stop | — | counts |
| UserPromptSubmit | — | counts |
| PreToolUse | AskUserQuestion | counts |
| PostToolUse | AskUserQuestion | counts |

## When it stops or tells
- It never stops and prints nothing. Even when the check fails, it only writes a row (`check_failed`).
- At the end of a reply (Stop) it opens a span in the span book when the reply is a stall:
  - a question: the question form (`To decide:` with `Recommended:`), a question with a recommendation, or a question line in the middle with a recommendation under it;
  - silent: work rows of its own left (read as stall-watch reads them), or the reply lists work left and not started, or says "about N minutes left" or "I go on", while no background job and no clock job is running.
- A question asked with AskUserQuestion (PreToolUse) opens a span too (form `ask_tool`): it waits inside the tool, so the turn does not end and Stop does not run. The recommendation is "(Recommended)" or "recommend" in an option's label or description. The answer (PostToolUse) closes the span: `span_confirmed` when every question got its recommended option.
- A reply that says it waits for something to finish while nothing runs is a silent stall too (`waits_none`). A teammate's `idle_notification` (idleReason available) is read as the end of that teammate's work.
- A stall while a span is open writes `span_again` (with `same` when the same question is written again).
- The turn's second Stop (the rewrite after another gate stopped the first) is judged too, as the turn's last reply. When the rewrite is no stall, the first Stop's opening is taken back (`span_withdrawn`). When it is a stall, `span_again` is written with `second` and not counted among the stalls.
- The person's next word (UserPromptSubmit) closes the span. A word that only approves ("as recommended", "go ahead", "continue": no new fact, no new choice, no permission word) writes `span_confirmed` with the span's length and the number of rewrites. After a silent stop, a word that only asks how it goes counts too. Anything else writes `span_unconfirmed`. A notice from a task or another session leaves the span open (`not_person`). So does the watcher's own waking text, known by the key the `overdue` mark keeps (`watcher_word`).
- Every phrase that opens a span (a question, waiting for a reply, going on, waiting for work to finish, work left) is read with its negation: a は・が・も and a negation after it in the same sentence ("nothing to wait for", "no need to ask") opens nothing (not across a comma: the next clause has its own predicate); in English, a not or no before it.
- Questions that must be asked are kept out (`excluded`): a permission word only the person can give, a step that cannot be undone (push, merge and deletion included), money, law, data, production, publishing, or a fact only the person knows. They are read in the question lines only.
- The closing row carries the number of notices queued during the span (`notices`) and whether the watcher woke it (`woke`). A notice counts at the time it was queued, not delivered (during a wait in AskUserQuestion it is not delivered until the answer).
- A mark's time is the time of the transcript's last line. Only the person's word and the answer read the clock: they are not in the transcript yet.
- The Stop row carries `would_stop`: true when a policy could have chosen and nothing is excluded. It is what a stopping version would stop; it is kept so the rate can be read before stopping is decided.

## How to get through
- Nothing to get through: it does not stop. Choosing by the policy, saying so and starting the next step leaves no span.

## Settings
None of its own. The span book is kept under the state folder (`spans/`), one file per conversation, with times, kinds, counts and short keys only (no words of the conversation).

## The watcher woken by the clock (span-watch)
`hooks/span-watch.mts` is a script a clock (launchd, cron) runs every few minutes; maynae does not register it with any clock. It reads every span book and wakes, for one turn, the conversation of a span left open past its limit (30 minutes for S3) with `claude --resume <session> -p <short text>`. Four guards:
- Not while the conversation moves (the transcript's last line or the file is newer than 2 minutes, or a claude process names the conversation on its command line or runs in its folder. claude processes are found by the head of the `ps` command line (for npm's install, node running `@anthropic-ai/claude-code/cli.js`): lsof shows them under their version number); nothing is marked.
- A conversation left with its terminal open (the transcript older than 2 minutes, but a claude process on the conversation) is not woken: a second process on one conversation may break its transcript (the policy of 2026-12-16). The `overdue` mark gets `held` instead (`span_held`), and the gate tells the conversation once at its next event (the person's word or the AskUserQuestion answer; `held_told`). The closing row carries `held`. The note states the fact only and puts the person's word in the same event first. Once the mark is set, closing the terminal later in that limit does not wake it; another conversation running in the same folder also makes it `held` (both lean toward never starting a second process).
- Once per limit (the `overdue` mark is written before waking).
- The waking is kept: the `overdue` mark in the book and one row in the decision log (`span_woke`).
- While the weekly limit notice is in the transcript's last 20 lines it does not wake; a `woke=false` mark and a `span_limited` row only count it.

## Example message
The gate shows no message. The watcher wakes a conversation with "The 30-minute limit has passed. Report where things stand, or go on with the work."

## What it relies on
- seen — `P-TRANSCRIPTPATH`, `P-TRANSCRIPTSHAPE`: The input carries `transcript_path`, and the record is JSON lines with user and assistant lines, tool calls and tool results. (from the code's notes)
- seen — `P-QUEUED`, `P-TRANSCRIPTWRITER`: A finished background job shows in the record as a `<task-notification>` naming its task id or tool-use id. (from the code's notes)

## Where it cannot see
- The quiet time itself: no hook runs while nobody acts, so a span is judged only at the next word. The watcher runs only where it is registered with a clock.
- A long stop with a child still running (a running background job keeps it from being a stall).
- Whether a teammate's or a task's notice runs UserPromptSubmit at all (not checked).
