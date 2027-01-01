# Gates

[日本語](README_ja.md)

One page per gate in `adapters/claude-code/hooks/registry.json` (26 gates). The one-line summaries in the top-level `README.md` stay; these pages are the longer version.

Each page has the same sections: what it guards, when it runs, when it stops or tells, how to get through, settings, an example message, what it relies on, where it cannot see, and where it records.

## Words used on these pages

- **stops**: the gate refuses the tool call (PreToolUse) or sends the reply back (Stop, SubagentStop). Claude must change what it does.
- **tells**: the gate adds a note for Claude. Nothing is refused.
- **decision log**: one JSON line per decision in `<state>/guard.jsonl`. `<state>` is `MAYNAE_STATE_DIR`, else `$XDG_STATE_HOME/maynae`, else `~/.local/state/maynae`. `MAYNAE_GUARD_LOG` points the log elsewhere. Only a row where a gate stopped a tool call (`"decision": "deny"`) carries `input`, what was stopped. For Bash it is only the command's shape, never an argument's value: per step the program's name, for a program with subcommands (git, npm, gh and others) its first subcommand, and the marks `<<` (heredoc), `-c`, redirections and the separators between steps, for example `git push | head >`. Names and subcommands come only from fixed lists: a name or subcommand not listed is `?`. A leading `NAME=value` and heredoc bodies are dropped, and a command that cannot be read is `〔伏せた〕`. For any other tool it is the tool's name and the file's path (never what it writes), cut at 500 characters on a word's end, with secrets masked: a secret file's name becomes `〔伏せた〕`, a home folder (on macOS or Linux) becomes `~`, and when it holds what looks like a key's value the whole `input` is `〔伏せた〕`. `send/mask_log.ts` never writes `input`, so it does not leave the machine.
- **what it relies on**: properties of Claude Code or of subagents that the gate counts on and cannot change. Each has a short name (`P-...`) and a kind: seen (what the hook input carries), action (what a hook can do), timing (the order of events), body model (main conversation, subagents, sessions, permission modes), on failure (what happens when a gate times out or crashes). "Not checked" means the code does not show it.
- **where it cannot see**: ways around the gate that it does not watch. They are part of what the gate can and cannot do, so they are written down, not hidden.
- **role** (from `registry.json`): decides, counts, collects (keeps data for a later event), rewrites (changes the command), adds a note.

## Settings every gate shares

| Variable | Default | Meaning |
|---|---|---|
| `MAYNAE_STATE_DIR` | `~/.local/state/maynae` | Where the decision log and the gates' marks are kept. |
| `MAYNAE_GUARD_LOG` | `<state>/guard.jsonl` | Where the decision log is written. |
| `MAYNAE_OBSERVE` | not set | An end date (`YYYY-MM-DD`). Until that day every gate only writes to the decision log and stops nothing. |
| `MAYNAE_OBSERVE_GATES` | not set | `END:gate,gate`. The same as `MAYNAE_OBSERVE`, for the named gates only. |
| `MAYNAE_LANG` | from `LC_ALL` / `LC_MESSAGES` / `LANG`, else English | The language of the gates' messages (`ja` or `en`). |
| `MAYNAE_BRAND` | `maynae` | The name at the head of a notice. |

A gate that crashes stops the reply instead of letting it through.

## Gates by when they run

### Before a tool runs (PreToolUse)

| Gate | Tools | What it does |
|---|---|---|
| [body-guard](body-guard.md) | all | Keeps subagents (bodies) to the tools their role allows. |
| [peer-guard](peer-guard.md) | Agent | Lets a review body start only after the gatekeeper passed the same task twice. Also runs at other events. |
| [payload-guard](payload-guard.md) | Agent | Stops a task text that would hand a body the answer. |
| [review-recorder](review-recorder.md) | Agent, Skill | Counts each review start. Never stops. |
| [cut-note](cut-note.md) | Bash | Rewrites a simple `head` / `tail` / `sed -n` cut to say what was not seen. Also adds notes after Bash, Grep and Glob. |
| [list-guard](list-guard.md) | Write, Edit, NotebookEdit, Bash | Lets only items on a person's list be added. |
| [branch-guard](branch-guard.md) | Bash | Stops a push onto a merged branch and a commit on `main`. |
| [rc-guard](rc-guard.md) | Bash | Stops reading `$?` after a pipe that ends in a cutting tool. |
| [discard-guard](discard-guard.md) | Bash | Stops git commands that throw away uncommitted work. |
| [npm-age-guard](npm-age-guard.md) | Bash | Stops taking npm's release wait off. |
| [transcript-guard](transcript-guard.md) | Bash, Write, Edit, NotebookEdit | Stops writing into the conversation transcript. |
| [secret-guard](secret-guard.md) | Bash, Read, Write, Edit, NotebookEdit, Glob, Grep | Stops reading, printing, copying or sending a secret's value. |
| [heavy-guard](heavy-guard.md) | Bash | Stops a heavy build when the disk is nearly full, and a second cargo run. |
| [push-guard](push-guard.md) | Bash | Stops a `git push` at the wrong time. |
| [pr-guard](pr-guard.md) | Bash | Stops a PR landing with no record that it was read. |
| [bell-guard](bell-guard.md) | SendMessage | Stops a long message that does not point to a file. |
| [lang-guard](lang-guard.md) | all | Only with `MAYNAE_REPLY_LANG=ja`: keeps replies in Japanese. |

### After a tool runs (PostToolUse)

| Gate | Tools | What it does |
|---|---|---|
| [hearsay-guard](hearsay-guard.md) | Bash | Collects what was run, for the check at the end of the turn. |
| [intent-guard](intent-guard.md) | all | Collects what was looked at, for the check at the end of the turn. |
| [plain-note](plain-note.md) | Write, Edit | Checks a written text for people. Never stops. |
| [usage-note](usage-note.md) | all | Tells Claude the 7-day usage: when first known, at 80% and 90%, and when the pace runs out. Never stops. |

### When a turn ends (Stop, SubagentStop)

| Gate | What it does |
|---|---|
| [hearsay-guard](hearsay-guard.md) | Catches "none" / "all" / "all passed" claimed beyond what was checked. |
| [intent-guard](intent-guard.md) | Asks that a test, a spec or a control was looked at before stating code's intent. |
| [progress-guard](progress-guard.md) | Asks a progress reply to say what it waits for and the minutes left. |
| [stall-watch](stall-watch.md) | Counts work left with nothing to move it. Never stops. |
| [span-policies](span-policies.md) | Counts stalls a person's word restarted without adding anything. Never stops. |
| [token-advice](token-advice.md) | Suggests an auto-compact setting. Never stops. |

`peer-guard`, `rc-guard`, `push-guard`, `lang-guard` and `plain-note` also run at Stop. See their pages.

### Other events

| Gate | Event | What it does |
|---|---|---|
| [progress-note](progress-note.md) | UserPromptSubmit | Reminds Claude how to answer "how is it going?". |
| [plain-note](plain-note.md) | UserPromptSubmit | Reminds Claude of the plain-writing tactics. |
| [review-recorder](review-recorder.md) | UserPromptSubmit | Counts a review asked for by the person. |
| [usage-note](usage-note.md) | UserPromptSubmit | Tells Claude the 7-day usage: when first known, at 80% and 90%, and when the pace runs out. |
| [compact-note](compact-note.md) | PreCompact, SessionStart | Writes the state of the work before compaction and asks to read it after. |
| [token-advice](token-advice.md) | SessionStart | Suggests an auto-compact setting. |
| [peer-guard](peer-guard.md) | SessionStart | Collects state for the review rules. |
| [peer-guard](peer-guard.md) | SubagentStart | Hands a starting gatekeeper what the machine found in the records. |

## Gates by group

The 26 gates fall into 6 groups by what they protect.

| Group | Gates | What it protects |
|---|---|---|
| Guard gates | secret-guard, discard-guard, transcript-guard, npm-age-guard, heavy-guard | secret values, work that cannot be undone, conversation records, packages installed, the machine's headroom |
| Merge gates | pr-guard, push-guard, branch-guard | landing a PR, when to push, branches |
| Check gates | hearsay-guard, intent-guard, rc-guard | saying "checked" without having looked, misreading an exit status |
| Telling gates | lang-guard, progress-guard, bell-guard, list-guard | the reply language, how progress is told, the length of a bell, the person's lists |
| Body gates | body-guard, payload-guard, peer-guard | a subagent's tools, its task text, how reviewers are started |
| Notes (never stop) | compact-note, cut-note, plain-note, progress-note, token-advice, stall-watch, span-policies, review-recorder, usage-note | adding a line, counting |

Besides the gates there are 4 manners (plain-writing, report-manners, research-manners, requirements-manners) and 5 bodies in 2 groups: review bodies (gatekeeper, peer, clusterer) and checking bodies (replicator, blind-reader).

## Words for tests

- **Operation test**: a test that checks a gate, manner or body works as decided. It lives in `tests/`; anyone can run it at any time.
- **Promise test**: an operation test bound to a promise (a numbered rule the gate must keep). Promises are in the ledger file `promises.json`.
