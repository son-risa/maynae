# rc-guard

[日本語](rc-guard_ja.md) · [All gates](README.md)

## What it guards
It keeps a failure from looking like a success. After a pipe that ends in `| head`, `| tail` or `| grep`, `$?` is the exit code of that last tool, not of the tool you are measuring.

## When it runs
| Event | Tools | Role |
|---|---|---|
| PreToolUse | Bash | decides |
| Stop | — | listed, but the gate judges only PreToolUse Bash; at Stop it records `skip` and does nothing |

## When it stops or tells
- Stops (`after_pipe`): a command reads `$?` right after a step whose pipe ends in a cutting or filtering tool. These tools count: `head`, `tail`, `grep`, `egrep`, `fgrep`, `rg`, `ag`, `sed`, `awk`, `gawk`, `mawk`, `nawk`, `cut`, `sort`, `uniq`, `wc`, `tee`, `tr`, `jq`, `xargs`, `column`, `fold`, `nl`, `fmt`, `less`, `more`, `cat`, `paste`, `comm`, `rev`, `tac`, `sponge`, `ghead`, `gtail`, `gsed`, `ggrep`, `zgrep`. Wrapper words in front (`command`, `env`, `sudo`, `timeout`, `nice` and others) are skipped, so `| command grep` still counts. If the last step cannot be read, the gate stops.
- Stops on macOS only (`missing_flag`): `pgrep -c` covered by a default value (`2>/dev/null || echo 0`, or `| xargs echo`). macOS `pgrep` has no `-c`, so the command always prints 0.
- Does not stop: the last step of the pipe is the tool being measured (`printf … | node gate.mts; echo rc=$?`); a `|` inside quotes; the body of a heredoc that only writes data (`cat > f <<'EOF'`).

## How to get through
- Write `${PIPESTATUS[0]}` or `set -o pipefail` anywhere in the command. The gate passes it and logs `escaped`.
- Or do not use a pipe: write the output to a file, then read the file.
- No `allow` word exists for this gate.

## Settings
None of its own.

## Example message
> **You read `$?` after a pipe.**
>
> `$?` returns the exit status of **the last element of the pipeline**. With `| head`, `| tail` or `| grep` in between, **the rc of the tool you are measuring is lost.**
> …
> **Do one of these.** Take the first rc with `${PIPESTATUS[0]}` / Put `set -o pipefail` first / Write the output to a file and read it

## What it relies on
- action `P-PREDENY`: A PreToolUse deny keeps the tool from running and shows the reason to Claude. (not checked)
- on failure `P-GATECRASH`: When the gate itself fails, the shared runner closes: it denies or blocks instead of letting the call through. (from a code comment)

## Where it cannot see
- A script file that reads `$?` after a pipe (`./check.sh`): the gate reads only the command line.
- `$?` read in a later, separate Bash call.
- The body of a heredoc that only writes data (`cat > f <<'EOF'`); left out on purpose.
- The `pgrep -c` check works only on macOS.
- MCP tools and other tools that run commands.

## Where it records
- Decision log `<state>/guard.jsonl`. Rules: `after_pipe`, `missing_flag` (stops), `escaped`, `ok` (passes), `no_question`, `not_applicable` (skipped).
