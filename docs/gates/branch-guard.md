# branch-guard

[日本語](branch-guard_ja.md) · [All gates](README.md)

## What it guards
Two mistakes that git does not warn about: pushing more commits onto a branch that is already merged (they never reach main), and committing straight onto `main` or `master`.

## When it runs
| Event | Tools | Role |
|---|---|---|
| PreToolUse | Bash | decides |

## When it stops or tells
- **Push to a merged branch.** For each `git push` in the command, it finds the repo and the branch. The branch is the one named in `git push <remote> <branch>`, or else the one checked out. If `origin/<branch>` is already an ancestor of `origin/main`, it stops (rule `merged_branch`) and shows how many commits are on it.
  - It passes `main`, `master`, a detached HEAD, and a branch not pushed yet (rule `new`).
  - It reads the remote-tracking refs as they are, without a fetch. It does not catch squash merges.
- **Commit on the trunk.** It stops `git commit` when the branch is `main` or `master` and the repository has `maynae.json` (or a name in `MAYNAE_CONFIG_NAMES`) at its root (rule `commit_on_trunk`). In other repositories it only writes a row (rule `commit_elsewhere`).
- It follows `cd`, `pushd`, `popd` and `git -C <dir>` in the command to find which repo each commit or push goes to. Heredoc bodies that only write text are not read as commands.

## How to get through
- Commit on the trunk: write `allow MAIN` in the same command. Better: cut a branch first with `git switch -c <branch>`.
- Push to a merged branch: no word lets it through. Cut a new branch from main and pick the commits up again (`git cherry-pick origin/<branch>..HEAD`).

## Settings
| Variable | Default | Meaning |
|---|---|---|
| `MAYNAE_CONFIG_NAMES` | (empty) | More file names, comma-separated, that mark a repository as bound, next to `maynae.json`. Names with `/` or `..` are dropped. |

## Example message
> **`feature-x` is a branch that has already been merged into main.**
>
>   Commits on it: **2**
>
> Pushing here **does not put them into main.** …
>
> **Cut a new branch from main and pick the commits up again.**

> **You are about to commit on the trunk (main).** … **Cut a branch first.** `git switch -c <branch>` … **If you really mean to commit to the trunk, write `allow MAIN`.**

## What it relies on
- action: `P-PREDENY` A `deny` answer to PreToolUse stops the tool call before it runs, and Claude sees the reason. (from the code's comments)
- seen: `P-TOOLINPUT` The hook input carries the whole Bash command as text (`tool_input.command`) before it runs. (from the code's comments)
- seen: `P-CWD` The hook input carries the session's working folder (`cwd`); the gate follows `cd` in the command from there. (from the code's comments)
- seen: `P-HOSTTOOLS` `git` can be run from the hook and reads the same repository the command will touch. (from the code's comments)
- on failure: `P-GATETIMEOUT` A gate still running after 10 seconds is cut off and passes; the cut is written as a crash row. (from the code's comments)
- on failure: `P-GATECRASH` A gate that throws an error stops the call (deny on PreToolUse, block on Stop) instead of letting it through. (from the code's comments)
- body model: `P-SUBAGENTHOOKS` Tool calls made by subagents go through the same PreToolUse hooks as the main conversation. (not checked)

## Where it cannot see
- A merge done by squash: the branch tip is not an ancestor of main, so it is not seen as merged.
- Stale remote-tracking refs: the gate does not fetch, and passes when it cannot judge.
- A commit or push run inside a script, from another tool (an IDE, a GUI), or by a person.
- A path built by shell expansion: the gate then judges with the session's working folder.

## Where it records
- The decision log `<state>/guard.jsonl`. Rules: `merged_branch`, `commit_on_trunk` (stopped), `ok`, `new`, `commit_ok` (passed), `commit_elsewhere`, `not_push`, `not_bash` (not its business).
- When `allow MAIN` lets a commit through, no row of its own is written for that commit.
