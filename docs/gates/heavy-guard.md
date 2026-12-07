# heavy-guard

[日本語](heavy-guard_ja.md) · [All gates](README.md)

## What it guards
A heavy build or test can fill the disk or overload the machine. This gate stops a heavy command when the disk is nearly full, and stops a second cargo build or test while one is already running.

## When it runs
| Event | Tools | Role |
|---|---|---|
| PreToolUse | Bash | decides |

## When it stops or tells
- It stops a heavy command when the free space is under the minimum (rule `low_disk`). The free space is the smaller of the disk holding the working folder and the system disk.
- It stops a heavy cargo command while a cargo build or test is already running (rule `cargo_running`). It finds the running one with `pgrep`. Two heavy cargo commands sent to the background in one command count as running at once.
- Heavy commands it knows:
  - cargo: `build`, `test`, `run`, `check`, `clippy`, `doc`, `install`, `bench`, `nextest`, `package`, `publish` and a few more (also with `+toolchain`);
  - npm: `ci`, `install`, `test`, `install-test`, and `npm run build…` / `npm run test…`;
  - yarn, pnpm, bun: `install`, `add`, `ci`, `test`, `build`, `run build…` / `run test…`, and a bare `yarn`;
  - also `node --test`, `npx tsc` / `bunx tsc`, `flutter build`, `xcodebuild`, `docker build` (also `buildx build`, `compose build`), `pytest`, `pip install`, `python -m pytest`, `python -m pip install`, `uv pip install`, and `tamarin-prover`.
- Asking only for help or the version (`--help`, `--version`, `--dry-run` …) is light and passes.
- It reads behind wrappers (`timeout`, `nice`, `env`, `sudo` …), a shell's `-c`, `eval`, `find -exec`, and `$(…)`.
- When `pgrep` is missing or the free space cannot be read, it leaves that check out and writes a note row (rule `unseen`). It does not stop on what it could not see.

## How to get through
- No word lets it through. Free some space first (for example, remove merged worktrees or build outputs), or wait for the running cargo to end.
- Setting `MAYNAE_HEAVY_MIN_FREE_GB=0` turns the space check off.

## Settings
| Variable | Default | Meaning |
|---|---|---|
| `MAYNAE_HEAVY_MIN_FREE_GB` | `10` | The minimum free space in GB. `0` turns the space check off. A value that is not a number, or is negative, falls back to 10. |

## Example message
> **The disk has 6.20 GB free, under the minimum of 10 GB, so the heavy command was stopped.**
>
> Command you were about to run: cargo test
>
> … Free some space first (remove merged worktrees or build outputs), then run it.

> **A cargo build or test is already running.** … Run it after the running cargo ends. No word lets this pass.

## What it relies on
- action: `P-PREDENY` A `deny` answer to PreToolUse stops the tool call before it runs, and Claude sees the reason. (from the code's comments)
- seen: `P-TOOLINPUT` The hook input carries the whole Bash command as text (`tool_input.command`) before it runs. (from the code's comments)
- seen: `P-CWD` The hook input carries the session's working folder (`cwd`); the gate follows `cd` in the command from there. (from the code's comments)
- seen: `P-HOSTTOOLS` `pgrep` lists the command lines of running processes, so a running cargo build or test can be found. (from the code's comments)
- seen: `P-HOSTTOOLS` The free space of the disk can be read from the hook (`statfs`). (from the code's comments)
- on failure: `P-GATETIMEOUT` A gate still running after 10 seconds is cut off and passes; the cut is written as a crash row. (from the code's comments)
- on failure: `P-GATECRASH` A gate that throws an error stops the call (deny on PreToolUse, block on Stop) instead of letting it through. (from the code's comments)
- body model: `P-SUBAGENTHOOKS` Tool calls made by subagents go through the same PreToolUse hooks as the main conversation. (not checked)

## Where it cannot see
- Heavy work started inside a script or a Makefile (`make`, `./build.sh`): only the words of the command are read.
- Heavy work started by a person in another terminal, or by another tool.
- A second cargo when `pgrep` is missing (for example on Windows), and the space when it cannot be read: the gate writes a note and passes.
- Shell expansion (variables, aliases, functions), and commands nested more than 4 levels deep.

## Where it records
- The decision log `<state>/guard.jsonl`. Rules: `low_disk`, `cargo_running` (stopped), `heavy_ok` (passed), `unseen` (a check was left out), `not_heavy` (no heavy command). Rows carry the free space and the minimum in GB.
