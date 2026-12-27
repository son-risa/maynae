# progress-guard

[日本語](progress-guard_ja.md) · [All gates](README.md)

## What it guards
When the person asked how the work is going, the reply must say in its first line which of three states the work is in: in progress (waiting included), had stopped, or no work (all done included). In progress or had stopped, it must also give the minutes left. Otherwise the person does not know what to wait for, or that something had stopped.

## When it runs
| Event | Tools | Role |
|---|---|---|
| Stop | — | decides |

## When it stops or tells
- It reads the turn mark that [progress-note](progress-note.md) wrote. It judges only a turn where the person asked (the mark says `asked`). It removes the mark after reading it.
- Stops once (`off_form`) when the last reply lacks one of these:
  - a first line that starts with one of the three states: `In progress. Now waiting for` (in progress; Japanese `進めています。いまは`), `It had stopped.` (`止まっていました。`), or `No work is in progress` (`いま実施している作業はありません`);
  - in progress or had stopped: a table row (a line starting with `|`) with a "Remaining" header (`remaining` or `残り`, any case) and a row with minutes (`min` or `分`);
  - when a row's state column (header `State`, `Status` or `状態`) in a progress table (a table whose header row also has the Remaining column; other tables, such as past incidents, are not read) starts with `stopped`, `stalled` or `It had stopped`, or says `止まっていた`, `止まっている` or `止まったまま`: a first line that starts with `It had stopped.`. One stopped job of its own makes the whole reply "had stopped". A negative (`not stopped`, `止まらずに`) does not count, and neither do two kinds of row: one whose state or remaining cell says it waits for a person (`your answer`, `お返事`, `許し待ち`, `返事から 30 分`, `伺い中` and the like), as waiting is in progress; naming a person or an answer without waiting for it (`オーナーの Mac が眠っていた`) is not enough, and a row still counts when it says the answer was missed or misread, the job fell while waiting, it has restarted, or the wait comes after its own work (`気づかなかった`, `勘違い`, `間に落ちた`, `再開した`, `その後`, `missed`, `then`); and one marked `hearsay` (`伝聞`), as it is another conversation's job. Until 2026-12-27 any `止ま` in the cell counted; all 8 stops found in the records were read, and 5 were waiting for a person and 3 were other uses of the word.
- The first line is read with its bold marks (`**`) and surrounding spaces taken off. It is "no work" only when its first sentence (up to `。`, `.` or the line end) is the phrase alone: "No work is in progress, but CI is running" is not.
- Passes (`no_work`) when the first line says no work is in progress; no table is needed. Until 2026-12-16 a reply that only said merged or done (or whose remaining cells were all 0 min) passed as `done_reply`; it now needs the no-work first line.
- On every Stop, asked or not (2026-12-20), stops once (`idle_with_work`) a reply whose first line says no work is in progress, but which lists work it will do itself (`remaining work`, `next I will`, `one by one`; Japanese `残っている仕事`, `次にやる`, `順に進めます`, `これから…します`) with no reason to wait in the sentence that has the words, nor in that paragraph without its numbered or bulleted lines (a word in another paragraph, such as the story of the merge, does not count). If the rest is its own work, it starts now; if not, it says what it waits for. A word inside a numbered or bulleted line is read with its own sentence and the paragraph without the list; "CI", "12:30" or "明日" in an item is the content of that work, not a reason to wait for the sentence above the list or for another item. Not stopped: words negated anywhere in the same sentence (`No remaining work`, `There is no real work left`, `残っている仕事はありません`, `次にやる作業は、いまのところありません`, `はありませんが`, `0 件`, `none`, `left: 0`); either of the last two paragraphs ending in a question (to the owner); a reason to wait in the sentence with the words or in the paragraph without its list: the owner, someone or another session checking, deciding or answering, `待っています`, a run in the background or still running, `CI`, a time (`14 時から`, `13:59`, `at 2 pm`), `明日` or `tomorrow`, `once you reply`. On 2026-12-20 a merge report in this form left the session idle for an hour.

## How to get through
- Rewrite the reply in that shape.
- The second Stop of the same turn (the rewrite) is not judged; it is only logged (`second_stop`).
- No `allow` word exists for this gate. If the check itself fails, the gate does not stop (`check_failed`).

## Settings
None of its own.

## Example message
> **The user asked about progress ("進捗"), but the reply lacks a first line starting with "In progress. Now waiting for", "It had stopped." or "No work is in progress".**
>
> The user wants to know the state now, what is being waited on, and how many more minutes. Rewrite the whole answer in the report-manners form.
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
- A reply that ends the turn with work left but does not write the rest at all (`idle_with_work` reads only what the reply says).

## Where it records
- Decision log `<state>/guard.jsonl`. Rules: `off_form`, `idle_with_work` (stopped), `form_ok`, `no_work` (passed), `not_asked`, `no_turn`, `second_stop`, `check_failed`.
- It reads and then removes `<state>/progress-note/<…>.json`.
- When a product writes its own judge mark `<state>/progress-judge/<the same key>.json` (`{"asked": true|false, "by": "…", "prompt": "…"}`, or `{"pending": true, "until": <epoch ms>, "fallback": true|false, "by": "…", "prompt": "…"}` while a model is still deciding), the gate uses it instead of the word mark. `prompt` is the first 32 hex characters of the sha256 of the hook input's `prompt` as it came; progress-note writes the same in the word mark, and a judge mark for another prompt (a late answer of an earlier turn) is not used. With no word mark the turn is idle, whatever the judge mark says. A pending mark is waited for up to 8 seconds; then `fallback` decides. The default state store replaces a mark whole (since 2026-12-26), so the gate never reads one half written; before that it could find the mark empty while the judge was rewriting it, and judged by the words. A row decided by reading a word mark carries `judge_by` (who decided: `word`, the judge's name, or `<name>_fallback`) and `word_asked` (what the words said), so the judge can be measured against the words. It removes that mark too.
