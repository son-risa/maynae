# token-advice

[日本語](token-advice_ja.md) · [All gates](README.md)

## What it guards
It helps save tokens. It recommends an auto-compact setting, and it tells when the conversation's context has grown large. It never changes a setting and never stops anything.

## When it runs
| Event | Tools | Role |
|---|---|---|
| SessionStart | — | counts |
| Stop | — | counts |

## When it stops or tells
- SessionStart (start, resume or after a compact) — tells (`advised`) when the auto-compact window is not set, or is larger than 300,000 tokens. The notice goes to the person (systemMessage) and to Claude (additionalContext). It reads the setting in this order and uses the first value it finds: the environment variable `CLAUDE_CODE_AUTO_COMPACT_WINDOW`; then `autoCompactWindow` or `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW` in `<cwd>/.claude/settings.local.json`, `<cwd>/.claude/settings.json`, and `~/.claude/settings.json`. A file it cannot read is skipped.
- Stop — tells (`context_noted`) when the context is over 250,000 tokens. The size is `input_tokens + cache_read_input_tokens + cache_creation_input_tokens` from the last main-thread assistant line of the transcript. It tells once per stage per conversation: 250K, 350K, 450K and so on (steps of 100K). If the auto-compact setting is missing or over 300,000, it adds the recommended setting.
- If a check fails, it prints nothing (`setting_failed`, `context_failed`).

## How to get through
It never stops, so there is nothing to get through.

## Settings
| Variable | Default | Meaning |
|---|---|---|
| `CLAUDE_CODE_AUTO_COMPACT_WINDOW` | not set | Claude Code's own setting. The gate only reads it. |
| `MAYNAE_BRAND` | `maynae` | The name at the head of the notice. |

The recommended value (300,000), the first stage (250,000) and the step (100,000) are fixed in the code.

## Example message
> **maynae token-advice: setting the auto-compact window to 300000 tokens is recommended** (not set; the default is about 967K). This saves tokens. Add these 2 lines to `~/.claude/settings.json`; they take effect from the next start (this notice did not change any setting): …

> **maynae token-advice: the context is now about 260K tokens** (257412 tokens). At a good break, … switch to a new conversation, or use /compact (this notice is shown once per level in this conversation)

## What it relies on
- timing `P-SESSIONSOURCE`: SessionStart carries `source` (`startup`, `resume`, `compact`). (from a code comment)
- seen `P-TRANSCRIPTSHAPE`: Each main-thread assistant line in the transcript carries `message.usage` with input and cache token counts. (from a code comment)
- body model `P-AUTO-COMPACT-SETTING`: Claude Code takes its auto-compact window from `CLAUDE_CODE_AUTO_COMPACT_WINDOW` or `autoCompactWindow` in the settings files, and the default is about 967K. (from a code comment)
- action `P-SYSMSG`: `systemMessage` from the hook is shown to the person. (from a code comment)
- on failure `P-GATETIMEOUT`: The entry gives each gate about 10 seconds, so the gate reads at most 8 MB from the end of the transcript. (from a code comment)

## Where it cannot see
- Settings given in other ways than the environment variable and the three settings files it reads (for example managed settings or command-line flags).
- A subagent's context (side lines are skipped).
- A transcript whose last usage is more than 8 MB from the end.

## Where it records
- Decision log `<state>/guard.jsonl`. Rules: `advised`, `setting_ok`, `setting_failed`, `not_start`, `context_noted`, `context_small`, `context_seen`, `no_usage`, `context_failed`.
- Stages already told: `<state>/token-advice/<session id>.json`.
