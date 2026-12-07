# hearsay-guard

[日本語](hearsay-guard_ja.md) · [All gates](README.md)

## What it guards
It catches a final reply that claims more than was checked: "none" or "all" after cutting the output or without saying where Claude searched, "all tests passed" after running only some, a pass with no denominator, and outside advice stated as fact without checking.

## When it runs
| Event | Tools | Role |
|---|---|---|
| PostToolUse | Bash | collects (keeps each command and its output line count for this turn) |
| Stop | — | decides |
| SubagentStop | — | decides |

A subagent keeps its own notebook, apart from its parent's.

## When it stops or tells
The gate reads the last reply. In a Japanese reply it reads Japanese wordings; English words such as `none` or `all of them` count only when the reply is in English.

Stops by default:
- `proxy_metric` — a bold claim such as **all PASS** or **all green** (in Japanese: 全・すべて・全部 with PASS・緑・通過・合格・成功) with no "N of N" on the same line. A correction or a quotation is not stopped.
- `unverified_hearsay` — the reply passes on something from outside ("from another session", "according to …", "外部から", "別セッション" and names in `MAYNAE_HEARSAY_SOURCES`) as fact, and this turn ran no command. A reply whose every such sentence ends with "… they said" passes.
- `words_unreadable` — a words file named by `MAYNAE_WORDS_FILE` or a `gate-words.json` in the tree cannot be read. The gate stops instead of judging with fewer words.

**Only logged by default** (the gate does not stop and shows nothing; set `MAYNAE_HEARSAY_STOP=1` to stop, or `MAYNAE_HEARSAY_TELL=1` to show a one-line notice):
- `truncated_claim` — this turn cut the output of a command (`| head`, `| tail`, `head -5`, `grep -m`, `--max-count`, `| sed -n 'A,Bp'`) and the reply says "none" or "all" without a range. A cut on a command that acts (`git push`, `git commit`, `gh pr create`, `npm install`, `mkdir` …) does not count, and neither does a cut that showed fewer lines than its limit, or picking one item into a variable (`f=$(ls -t | head -1)`).
- `scope_unstated` — this turn searched (`grep`, `rg`, `find`, `ls`, `glob`) and the reply says "none" or "all" without saying where.
- `partial_test_claim` — this turn ran some `test_*.py|js|ts|mts` files, the repository has more, and the reply says the tests passed without a scope ("these 2", "N of N").

A range counts as written when the reply has a path, words such as "the range I checked", "not looked at" with a place, a "N of N" denominator, or "N lines of M so far".

## How to get through
- Write a caveat. A hedge anywhere in the reply passes the whole reply and is logged (`hedged`). Examples: "unverified", "might", "truncated", "not exhaustive", or Japanese ones such as 未検証・かもしれ・伝聞.
- Write the range: where you searched and where you did not, or "N of N".
- The rewrite after a stop (the second Stop of the turn) is not judged (`second_stop`).
- No `allow` word exists for this gate.

## Settings
| Variable | Default | Meaning |
|---|---|---|
| `MAYNAE_HEARSAY_STOP` | not set | `1` makes `truncated_claim`, `scope_unstated` and `partial_test_claim` stop instead of only being logged. |
| `MAYNAE_HEARSAY_TELL` | not set | `1` shows those logged-only findings to the person as one line. |
| `MAYNAE_HEARSAY_SOURCES` | not set | More names of outside sources, comma-separated, matched as plain text. |
| `MAYNAE_WORDS_FILE` | not set | The product's words file. Its `count_nouns` add nouns read as a denominator and in "no … is left". |
| `MAYNAE_CONFIG_NAMES` | not set | More file names that mark a tree's root, where the search for `gate-words.json` stops. |
| `CLAUDE_CODE_ENTRYPOINT` | — | Claude Code's own value. With `cli`, a stop asks for one added line; otherwise it asks for the whole answer again. |

A tree's own `gate-words.json` only makes the gate stop more: its `count_nouns` join the "no … is left" form and nothing else. See README.md for the words file.

## Example message
> **You state a pass without a denominator.**
>
>   **all PASS**
>
> "All passed" without **how many out of how many** does not let the reader tell "passed" from "**not looked at**".
> …
> **Write it as "N of N".** If you have not counted, count first.

> **You wrote "all" or "none" after using a tool that cut the output.**
> The tool you used: grep -rn foo src | head -20
> … Recount without cutting, or add how far you looked in one line (120 characters at most).

## What it relies on
- seen `P-LASTREPLY`: The Stop input carries the last reply in `last_assistant_message`. (from a code comment)
- timing `P-STOPONCE`: After a Stop is blocked, the next Stop of the same turn has `stop_hook_active` set, so the gate can let the rewrite pass. (from a code comment)
- action `P-STOPBLOCK`: `decision: block` at Stop makes Claude go on and rewrite, with the reason shown to it. (not checked)
- seen `P-TOOLRESPONSE`: PostToolUse for Bash carries the output in `tool_response.stdout`. (not checked)
- timing `P-EVENTS`, `P-FAILEVENT`: Every Bash run of the turn raises PostToolUse before the Stop, so the notebook is complete when the Stop reads it. (not checked)
- body model `P-AGENTID`, `P-SAMESESSION`: A subagent's calls carry `agent_id`, and share `session_id` and `transcript_path` with the parent. (from a code comment)
- body model `P-ENTRYPOINT-CLI`: With `CLAUDE_CODE_ENTRYPOINT=cli` the stopped answer stays on screen; with `-p` or a subagent, only the last message is returned. (from a code comment)
- seen `P-CWD`: The input carries `cwd`, the folder the work runs in. (not checked)

## Where it cannot see
- Wordings not in its tables.
- A search narrowed without a cutting tool (`grep -r X one/folder`).
- Read, Grep and Glob limits, and web lookups: the code can keep them, but only Bash is registered after tools.
- English claim words inside a Japanese reply.
- Whether the claim itself is true; it reads only the words.

## Where it records
- Decision log `<state>/guard.jsonl`. Rules: `proxy_metric`, `unverified_hearsay`, `words_unreadable` (stopped); `truncated_claim`, `scope_unstated`, `partial_test_claim` (stopped, or a note row with `tell_only` by default); `hedged`, `ok` (passed); `second_stop`, `no_message`. Every Stop row keeps the reply's length, not its text.
- The turn's notebook: `<state>/hearsay/<session, transcript and agent id>.json`. It is removed when the Stop reads it.
