# lang-guard

[日本語](lang-guard_ja.md) · [All gates](README.md)

## What it guards
It keeps Claude's text to a Japanese-speaking person in Japanese. A reply tends to slide into the language of the input just before it, such as an English notice or tool output. It is off unless `MAYNAE_REPLY_LANG=ja`.

## When it runs
| Event | Tools | Role |
|---|---|---|
| PreToolUse | all | counts (but it can stop one tool call; see below) |
| PostToolUse | all | counts |
| Stop | — | decides |

Subagents are not read: at SubagentStop it is not registered, and between tools it skips a subagent's calls.

## When it stops or tells
Code blocks, inline code, URLs and paths are not counted. Of the rest, it counts Japanese characters (kana, kanji) and Latin letters.
- Stop — stops (`english`) when a text written in this turn has at least 80 counted characters and less than 10% of them are Japanese. It reads every assistant text since the last Stop, not only the last reply. Short texts under 80 characters are joined and judged together.
- Stop — stops (`chinese`) when a text reads as Chinese: two characters used only in Chinese next to other kanji, or one such character with at least 10 kanji and no kana. Quotes are not counted for this check.
- PostToolUse — tells (`english_midturn`, `chinese_midturn`) when the texts between tools since the last look are English (from 40 counted characters) or Chinese. Then it marks the next tool call.
- PreToolUse — stops the next tool call once (`midturn_held`) after such a mark. The mark goes away with the stop, so the same call passes the second time.
- PreToolUse — tells (`english_description`) when a tool's `description` (shown to the person) has at least 12 Latin letters and is under 10% Japanese.

## How to get through
- Write `allow LANG` in the reply (for when the person asked for English or Chinese). This is Claude's own text, not the person's. It passes and is logged (`allow_lang`).
- The rewrite after a stop (the second Stop of the turn) is not judged.
- Count-only mode: `MAYNAE_REPLY_LANG_OBSERVE=YYYY-MM-DD` only counts until that date, then stops as usual. In this version, `1` without a date is read as expired, so the gate stops and says so.

## Settings
| Variable | Default | Meaning |
|---|---|---|
| `MAYNAE_REPLY_LANG` | not set (off) | `ja` turns the gate on. Any other value leaves it off. |
| `MAYNAE_REPLY_LANG_OBSERVE` | not set | An end date `YYYY-MM-DD`: until then, only count (`english_observed`, `chinese_observed`). |

The limits (80 characters, 10%, 40 between tools, 12 for a description, 10 kanji for Chinese) are fixed in the code.

## Example message
> **Your text to the user this turn is in English. Rewrite it in Japanese.**
>
>   Mostly-English passages 2 / passages checked 3 (Japanese characters 12 / Latin letters 340; code, URLs and paths are not counted)
>
> …If the user asked for English, write `allow LANG` in the reply (it stays in the decision log).

## What it relies on
- seen `P-TRANSCRIPTPATH`, `P-TRANSCRIPTSHAPE`: `transcript_path` points to the conversation's JSONL file, one entry per line, readable while the turn runs. (from a code comment)
- seen `P-LASTREPLY`: The Stop input carries the last reply in `last_assistant_message`. (from a code comment)
- timing `P-STOPONCE`: After a Stop is blocked, the next Stop of the same turn has `stop_hook_active` set, so the gate can let the rewrite pass. (from a code comment)
- action `P-STOPBLOCK`: `decision: block` at Stop makes Claude go on and rewrite, with the reason shown to it. (not checked)
- action `P-PREDENY`: A PreToolUse deny keeps the tool from running and shows the reason to Claude. (not checked)
- action `P-ADDCONTEXT`: `additionalContext` from the hook reaches the model before its next text. (not checked)
- seen `P-DESCRIPTION-SHOWN`: A tool call's `description` is shown to the person on screen. (from a code comment)
- body model `P-AGENTID`, `P-SAMESESSION`: A subagent's calls carry `agent_id`, and share `session_id` and `transcript_path` with the parent. (from a code comment)

## Where it cannot see
- A subagent's texts.
- Code blocks, inline code, URLs and paths (left out on purpose).
- Languages other than English and Chinese (for example Korean is not counted).
- Everything, when `MAYNAE_REPLY_LANG` is not `ja`.

## Where it records
- Decision log `<state>/guard.jsonl`. Rules: `english`, `chinese`, `midturn_held` (stopped); `english_midturn`, `chinese_midturn`, `english_description`, `english_observed`, `chinese_observed` (noted); `japanese`, `allow_lang` (passed); `off`, `short`, `no_message` (skipped). A stopped turn keeps the first 40 characters of each English text, with secret-looking words hidden.
- Positions: `<state>/lang-guard/<session and transcript>.json` (where the last Stop read up to), `….mid.json` (between tools), `….owe.json` (the mark to stop the next tool).
