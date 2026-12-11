# compact-note

[日本語](compact-note_ja.md) · [All gates](README.md)

## What it guards
Compaction replaces the conversation with a summary, and details get lost. This gate writes the state of the work to a note before compaction and has Claude read it again after. It never stops anything.

## When it runs
| Event | Tools | Role |
|---|---|---|
| PreCompact | — | counts |
| SessionStart | — | counts |

## When it stops or tells
- PreCompact — writes a note (`wrote`). The note holds: the time, the trigger, the working folder, the git branch and short HEAD, up to 5 handoff notes touched (`~/handoff/*.md`, or the folder in `HANDOFF_DIR`), up to 20 files written lately (Write, Edit, NotebookEdit), and up to 10 of the person's own latest messages (600 characters each). If writing fails, compaction still goes on (`write_failed`).
- When the repository lists its plans in a plans file (see [progress-note](progress-note.md)), the note also holds each plan's decisions section (600 characters each), near the head, before the handoff notes, so it survives the 2,000-character cut after compaction.
- Only the person's own words are copied. Tool results, system reminders, task notifications, messages from other sessions, command output and the compaction summary are left out.
- No secrets are copied. Names that [secret-guard](secret-guard.md) treats as secret are masked. A message that holds what looks like a key's value (for example `sk-…`, `ghp_…`, `AKIA…`, a private key header, or `token=…`) is dropped. If the secret check cannot be loaded, no messages and no paths are copied.
- SessionStart after a compaction (`source` is `compact`) — tells (`injected`). It gives Claude the note, cut to 2,000 characters, with the path of the full text. Other starts do nothing.

## How to get through
It never stops, so there is nothing to get through.

## Settings
| Variable | Default | Meaning |
|---|---|---|
| `HANDOFF_DIR` | `~/handoff` | Where handoff notes are kept; notes found there are listed. |

## Example message
> **The conversation was compacted. Re-read the note written before compaction.** The full text is here: `<state>/compact/<session id>.md`
>
> # Note written before compaction (compact-note)
> - time: …
> - trigger: auto
> …

## What it relies on
- timing `P-COMPACT`: PreCompact runs before the summary replaces the conversation, and SessionStart with `source: compact` runs after it. (from a code comment)
- timing `P-SESSIONSOURCE`: SessionStart carries `source` (`startup`, `resume`, `compact`). (from a code comment)
- seen `P-TRANSCRIPTSHAPE`, `P-TRANSCRIPTWRITER`: In the transcript, lines that are not the person's own words are marked (`isMeta`, `isSidechain`, `isCompactSummary`, `toolUseResult`, `origin`) or start with known tags. (from a code comment)
- action `P-ADDCONTEXT`: `additionalContext` from the hook reaches the model before its next text. (not checked)
- on failure `P-GATETIMEOUT`: The entry gives each gate about 10 seconds, so the gate reads at most 8 MB from the end of the transcript. (from a code comment)

## Where it cannot see
- Files written through Bash or MCP tools; only Write, Edit and NotebookEdit calls are listed.
- Handoff notes outside `~/handoff` or `HANDOFF_DIR`.
- Messages older than the last 8 MB of the transcript, and a subagent's work.

## Where it records
- The note: `<state>/compact/<session id>.md` (rewritten at each compaction).
- Decision log `<state>/guard.jsonl`. Rules: `wrote`, `write_failed`, `injected`, `no_note`, `not_compact`. The log keeps only counts, never the words.
