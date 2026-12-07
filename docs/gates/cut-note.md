# cut-note

[日本語](cut-note_ja.md) · [All gates](README.md)

## What it guards
When output is cut (`| head`, `| tail`, `| sed -n`) or a search skips some files, it adds one line that says what was shown and what was not seen. Then Claude does not mistake "not shown" for "not there". It never stops anything.

## When it runs
| Event | Tools | Role |
|---|---|---|
| PreToolUse | Bash | rewrites |
| PostToolUse | Bash | adds a note (also after a failed call) |
| PostToolUse | Grep, Glob | adds a note (also after a failed call) |

## When it stops or tells
- Rewrites (`rewrote`) a Bash command whose last step is a plain `head -N`, `head -n N`, `tail -N`, `tail -n N` or `sed -n 'A,Bp'`. The command runs the same, its output is held in a temp file (up to 20 MB), shown cut the same way, and one line is added. The exit code is the cutting tool's, as before.
  - **Only in the `bypassPermissions` permission mode.** In other modes Claude Code would ask for permission for the wrapped command, so the gate does not rewrite (`not_bypass`) and adds a note after the result instead.
  - It does not rewrite when the left side has `&&`, `||`, `;` or `&`, a heredoc, a backquote, a newline, unbalanced quotes, or a command that keeps waiting (`tail -f`, `docker logs -f`, `ping`, `watch`, `top` …).
- Adds a note (`noted`) after other cuts: `head -c`, `cut -c`, `grep -m N`, or a cut in the middle of a longer command. With one command ending in `head -n N` or `tail -n N`, it says "was cut" when the output reached N lines; otherwise it says "may have been cut".
- Adds the range searched (`searched`):
  - Grep: the folder, the glob or type limit, and how many files matched and were shown. It notes that files left out by `.gitignore` were not searched.
  - Glob: how many matched and how many were shown.
  - `grep -r` in Bash, when Claude Code's shell snapshot replaces `grep` with ugrep: `.gitignore`d files, binaries and `.git` were not searched.
  - `rg` without `-u`/`-uu`/`-uuu`/`--no-ignore`: ignored files, hidden files and binaries were not searched.
- Every note ends with a pointer to the `research-manners` skill.

## How to get through
It never stops, so there is nothing to get through.

## Settings
| Variable | Default | Meaning |
|---|---|---|
| `MAYNAE_SHELL_SNAPSHOTS` | `~/.claude/shell-snapshots` | Where to look for Claude Code's shell snapshot, to see whether `grep` is replaced by ugrep. |

## Example message
> [Showing lines 1-5 of 57. Lines 6-57 were not seen]

> [This result may have been cut by `tail -8`. The total line count was not counted, and what was cut off was not seen] [Before writing "none", "all" or "checked", see the skill research-manners]

## What it relies on
- action `P-REWRITE`: A PreToolUse `updatedInput` replaces the command that runs. (not checked)
- body model `P-PERMMODE`: The input carries `permission_mode`; in modes other than `bypassPermissions`, Claude Code asks before running a wrapped `{ … ; }` command (and under `-p` refuses it). (from a code comment)
- seen `P-TOOLRESPONSE`: PostToolUse for Bash carries the output in `tool_response.stdout`. (not checked)
- timing `P-FAILEVENT`: A failed tool call raises a separate after-tool event, which the entry passes on as PostToolUse. (from a code comment)
- seen `P-TOOLRESPONSE`: Grep results carry `numFiles`, `totalFiles` or `appliedLimit`; Glob results carry `numFiles`, `totalMatches`, `truncated` and `countIsComplete`. (not checked)
- body model `P-SHELL-SNAPSHOT-UGREP`: Claude Code keeps a shell snapshot in `~/.claude/shell-snapshots`, and it may replace `grep` with a ugrep function that skips ignored files. (from a code comment)
- action `P-ADDCONTEXT`: `additionalContext` from the hook reaches the model before its next text. (not checked)

## Where it cannot see
- Cuts inside a script file, and cuts made by other tools (`awk 'NR<5'`, a program's own limit).
- Read with `limit` or `offset`, and MCP tools.
- In modes other than `bypassPermissions`, nothing is rewritten; only a note is added.

## Where it records
- Decision log `<state>/guard.jsonl`. Rules: `rewrote`, `noted`, `searched` (noted), `not_cut`, `not_bypass`, `not_applicable` (skipped). A failed tool call is logged under its own event name.
