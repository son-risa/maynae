# push-guard

[日本語](push-guard_ja.md) · [All gates](README.md)

## What it guards
A `git push` at the wrong time loses work or wastes CI time. This gate stops direct pushes to the trunk (main, master), pushes to a branch already merged, pushes while CI is still running, pushes that have not passed the local CI (where a repo asks for it), and the end of a turn that still holds commits for an open PR. It also stops a `gh run rerun` that would reuse an old merge.

## When it runs
| Event | Tools | Role |
|---|---|---|
| PreToolUse | Bash | decides |
| Stop | — | decides |

## When it stops or tells
On a `git push` (each repo and branch the command writes, in order):
- **A direct push to the trunk** (rule `trunk_push`, 2026-12-20). A push that writes `main` or `master` for real is stopped before the other rules, in any repository: a refspec's target (`origin main`, `HEAD:main`, `feat:refs/heads/main`, `+feat:main`), the branch checked out when none is named, a delete of the trunk, and `--all` / `--branches` / `--mirror`. Inside `bash -c` too; when the command cannot be read, a trunk spelled after the push word counts (git's own flags may stand before `push`, as in `(cd . && git -c k=v push origin main)`; read since 2026-12-25), and the branch checked out counts only when the push starts a step and its dir is known. `--dry-run` / `-n` write nothing and pass. The first push of a new repository is stopped too. With the admin override of the branch protection kept, an admin's key pushes past the required checks, so no word lets it through; a person pushes from their own terminal.
- **No local CI stamp** (rule `unchecked`). Only in a repo whose `maynae.json` at the root has a `"ci"` key. The push is stopped when `<state>/ci-local.json` is missing, was written for other contents, or says the run failed. The contents are compared by a fingerprint of every tracked file. A stamp from a narrowed run passes but is counted (rule `fast_stamp`).
- **Branch already merged** (rule `merged_branch`). It reads the subjects of the last merges on `origin/main` (`Merge pull request #N from <owner>/<branch>`, 200 by default) and stops when the branch name is there.
- **CI still running on the branch** (rule `ci_running`). It asks `gh run list` for runs that are not completed. It passes when the same command first cancels or waits for every one of those runs (`gh run cancel <id>`, `gh run watch <id>`, or an `until … completed` loop).

On `gh run rerun <id>`:
- **Stale rerun** (rule `rerun_stale`). When the run came from a `pull_request` event and the default branch has new commits since the run started, the rerun would reuse the old merge commit. The message shows how to close and reopen the PR instead.

At the end of a turn (Stop):
- **Held commits** (rule `held`). When the branch has commits not pushed and an open PR that is not a draft, the turn is stopped. A draft PR or no PR passes.

When it cannot judge (no `origin`, `gh` missing or failing, refs not there), it passes and writes why (`undecidable`, `runs_unknown`, `pr_unknown`, `rerun_unknown`, `key_unknown`).

## How to get through
- No word lets it through.
- `trunk_push`: cut a branch, push it, and open a PR. A person who means to push to the trunk does it from their own terminal.
- `unchecked`: run the local CI tool that writes `<state>/ci-local.json`, then push.
- `merged_branch`: cut a new branch (`git switch -c <new branch>`) and push that.
- `ci_running`: gather changes and push once, or stop the running runs (`gh run cancel <id>`) in the same command.
- `held`: push before ending the turn.
- A push that only deletes a branch (`git push origin --delete <branch>`) is not judged, unless the branch is the trunk.

## Settings
| Variable | Default | Meaning |
|---|---|---|
| `MAYNAE_PUSH_LOOKBACK` | `200` | How many merges on `origin/main` it reads to decide "already merged". A value that is not a number makes the gate fail, and a failed gate stops. |
| `MAYNAE_CONFIG_NAMES` | (empty) | More file names, next to `maynae.json`, that it reads as the repo's settings file (for the `"ci"` key). |
| `GH_HOST` | `github.com` | The host used when comparing repository names. |

## Example message
> **CI is still running 2 times on this branch (`feature-x`).**
>
> Each push adds one. One takes 5–6 minutes, so **pushing in small steps makes the wait that much longer.** …
>
> **If in a hurry, stop the running ones before pushing.**
>   Look with `gh run list --branch feature-x`, then `gh run cancel <id>`

> **There are 3 commits not pushed. PR #12 is open.** As things stand, **the held commits are lost the moment the user merges.** …

## What it relies on
- action: `P-PREDENY` A `deny` answer to PreToolUse stops the tool call before it runs, and Claude sees the reason. (from the code's comments)
- seen: `P-TOOLINPUT` The hook input carries the whole Bash command as text (`tool_input.command`) before it runs. (from the code's comments)
- seen: `P-CWD` The hook input carries the session's working folder (`cwd`); the gate follows `cd` in the command from there. (from the code's comments)
- seen: `P-HOSTTOOLS` `git` can be run from the hook and reads the same repository the command will touch. (from the code's comments)
- seen: `P-HOSTTOOLS` `gh` is installed and signed in, so the gate can ask GitHub about runs and PRs. (from the code's comments)
- timing: `P-STOPBLOCK`, `P-STOPONCE` A Stop hook can block the end of a turn; when `stop_hook_active` is set (the turn was already sent back once) the gate does not block again. (from the code's comments)
- seen: `P-MERGE-SUBJECT` Merges on main have the subject `Merge pull request #N from <owner>/<branch>`, so the branch name tells whether it was merged. (from the code's comments)
- on failure: `P-GATETIMEOUT` A gate still running after 10 seconds is cut off and passes; the cut is written as a crash row. (from the code's comments)
- on failure: `P-GATECRASH` A gate that throws an error stops the call (deny on PreToolUse, block on Stop) instead of letting it through. (from the code's comments)
- body model: `P-SUBAGENTHOOKS` Tool calls made by subagents go through the same PreToolUse hooks as the main conversation. (not checked)

## Where it cannot see
- A merge whose subject does not name the branch (squash, rebase, a merge queue): it is not seen as merged.
- A push run inside a script, from another tool, or by a person.
- A push after `cd` (or `git -C`) into a dir that an earlier `git clone`, `git init` or `git worktree add` in the same command may make (`git clone <url> d && cd d && git push`): the dir is not known, so the branch checked out there is not read; only a trunk named in the push is stopped.
- A push after `cd <dir> &&` into a dir that is not there and that nothing earlier makes: the push does not run, so it is not judged.
- A rewrite of the trunk through the API (`gh api`): push-guard does not read it.
- When `gh` or `origin` cannot be read: it passes and writes why.
- Whether the local CI really ran: it trusts the stamp `<state>/ci-local.json` that another tool writes.
- Held commits at the end of a subagent's work: the registry runs it on Stop only.

## Where it records
- The decision log `<state>/guard.jsonl`. Stopping rules: `trunk_push`, `unchecked`, `merged_branch`, `ci_running`, `rerun_stale`, `held`. Passing and counting rules include `checked`, `fast_stamp`, `not_merged`, `ok_after_runs`, `nothing_held`, `held_draft_only`, `held_no_pr`, `no_ci_mirror`, `on_trunk`, `no_repo`, `not_push`.
- It reads the local CI stamp `<state>/ci-local.json`. It does not write it.
