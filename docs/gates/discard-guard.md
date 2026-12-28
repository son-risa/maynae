# discard-guard

[日本語](discard-guard_ja.md) · [All gates](README.md)

## What it guards
Some git commands throw away work that is not committed, without asking and without printing anything. Afterwards nobody can tell "thrown away" from "never there". This gate stops them when they would really throw something away.

## When it runs
| Event | Tools | Role |
|---|---|---|
| PreToolUse | Bash | decides |

## When it stops or tells
- It looks for four forms: `git reset --hard`, `git checkout <path>` / `git checkout -- <path>` / `git restore <path>`, `git rm -f <path>` (not with `--cached`, which keeps the file), and `git clean -f`.
- Before such a command runs, it counts the changes with `git status --porcelain` (changed files and untracked files). If there is something, it stops and lists every name (rule `uncommitted`). If nothing would be lost, it passes (rule `nothing`).
- For `checkout`, `restore` and `rm -f` with paths, it looks only at those paths. A pattern (`*`, `?`, `[`) is read as the shell and git read it: the files it opens to where the command runs, folder by folder, or, when it matches none there or is quoted, what git itself matches in the folders below too. Only tracked files count for a pattern and for `rm -f`, since git leaves the others alone. A checkout or restore from another commit also counts the untracked files, ignored ones included, that it writes over (the commit has the same name with other content). Past 2,000 such files their content is not compared, and all are counted. An untracked file that the command names without a pattern, and that `git status` lists by that name, is counted without comparing. A folder that stands where the commit has a file can be missed (for example, when a pattern matches it): the untracked files in it are lost and the gate passes. `rm -f` of a file that is already gone, or that one side of a merge deleted and nobody edited since, loses nothing and passes. When `git reset --hard` or `git clean -f` is in the same command, the whole tree is counted. Switching or making a branch (`git checkout <branch>`, `-b`, `--orphan`, `--detach`) is not a discard, but what follows it is still read: every `checkout`, `restore` and `rm -f` that runs in the session's folder is counted, one by one (`git checkout <commit> && git checkout -- .` stops).
- A command that runs in another folder than the session's (`cd <dir> && git …`, `git -C <dir> …`) is counted there too. If it carries a pattern (`*`, `?`, `[`) and would lose changes there, it stops. Without a pattern it is not stopped for that folder; the changes it would lose are written as a row (rule `elsewhere`), because many such commands put a trial copy back on purpose. With `git -C`, a pattern opens where the shell stands, and git matches it in its own folder only when nothing opened, as the shell and git do. `git restore --staged` (the file stays), files that `git clean` does not touch, comments and the body of a here-document are not counted. The folder is read when it is written as it is, in quotes, or with a name set in the same command (`R=/path; cd "$R"`), `$HOME` or `$PWD`.
- When git refuses one of the paths (a word of a comment, a path outside the repository), the other paths are still counted. When git cannot be read at all, it passes (rule `unknown`).
- It does not stop `git stash` (the work can be taken back), `rm`, or a command built by shell expansion (`$(…)`, variables).

## How to get through
- Write `allow DISCARD` in the same command. It passes, and the decision log keeps that it was written (rule `allow_discard`).
- Better: set the work aside first with `git stash -u`, or save it with `git diff > <file>`.

## Settings
None of its own.

## Example message
> **There are 2 uncommitted changes, and this operation throws them away.**
>
>   What you tried: git reset --hard
>
> … **Set it aside first.**
>   git stash -u          → set aside instead of discarding (recoverable)
>
> **If you really mean to discard, write `allow DISCARD` in the same command.**

## What it relies on
- action: `P-PREDENY` A `deny` answer to PreToolUse stops the tool call before it runs, and Claude sees the reason. (from the code's comments)
- seen: `P-TOOLINPUT` The hook input carries the whole Bash command as text (`tool_input.command`) before it runs. (from the code's comments)
- seen: `P-CWD` The hook input carries the session's working folder (`cwd`); the gate follows `cd` in the command from there. (from the code's comments)
- seen: `P-HOSTTOOLS` `git` can be run from the hook and reads the same repository the command will touch. (from the code's comments)
- on failure: `P-GATETIMEOUT` A gate still running after 10 seconds is cut off and passes; the cut is written as a crash row. (from the code's comments)
- on failure: `P-GATECRASH` A gate that throws an error stops the call (deny on PreToolUse, block on Stop) instead of letting it through. (from the code's comments)
- body model: `P-SUBAGENTHOOKS` Tool calls made by subagents go through the same PreToolUse hooks as the main conversation. (not checked)

## Where it cannot see
- `rm` and other tools that delete files: only git is looked at.
- A command built by shell expansion (`$(…)`, variables): it cannot be read and is passed.
- A discard without a pattern in another folder is only noted, and at most four such calls of one command are looked at. A folder that the command takes from `$(…)` or from a name set elsewhere, `--git-dir` and `--work-tree` are not looked at.
- In the session's own folder, a discard after git's other options (`git -c a=b restore …`, `git --no-pager restore …`).
- Braces beside a pattern: `git restore sub/{a,b}*.log`. A loop over folders: `for d in a b; do cd $d && git restore '*.log'; done`.
- A loop over a pattern, or a pipe: `for f in *.log; do git restore $f; done`, `git ls-files … | xargs git restore`.
- A command inside quotes (`bash -c "…"`).
- A discard run inside a script, or by a person by hand.
- When git cannot be read, it passes (it does not stop on a guess).

## Where it records
- The decision log `<state>/guard.jsonl`. Rules: `uncommitted` (stopped, with the count and the file names), `allow_discard`, `nothing`, `unknown` (passed), `elsewhere` (a discard in another folder, not stopped, with the folder and the file names), `not_destructive`, `not_bash` (not its business).
