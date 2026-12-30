# pr-guard

[日本語](pr-guard_ja.md) · [All gates](README.md)

## What it guards
A PR should not land before someone has read its current contents. This gate stops a landing when there is no record that the contents were read, where review is required. It also stops `gh pr merge --admin`, which lands past the branch protection.

## When it runs
| Event | Tools | Role |
|---|---|---|
| PreToolUse | Bash | decides |

## When it stops or tells
- A landing is `gh pr create` without `--draft`, `gh pr ready`, or `gh pr merge`. A draft (`gh pr create --draft` / `-d`, `gh pr ready --undo`) needs no record (rule `draft`).
- **No review record** (rule `unreviewed`). The record is `<state>/review/<content key>.json`. The content key is a fingerprint of every tracked file. An older record named by the commit sha is also found. The stop message shows how to write the record. A record that cannot be read counts as none.
  - It stops only where review is required. Otherwise it tells and does not stop (rule `unreviewed_not_required`).
  - **A PR of mutation results only** (2026-12-30, until 2027-01-11). When the one changed file is `mutation_results.json` in the ledger folder (`.vicara/ledger/` for example), `gh pr ready` and `gh pr merge` need no record: the gate compares the results with the ones before by itself. It passes (rule `results_checked`) when nothing differs and the line of the check is in a comment on the PR. Run `git fetch` first: the results before are read from `origin/main` in this clone. When the line is not there yet, it stops and shows the line to comment (rule `results_comment`). More targets than before is not a difference. It stops as `unreviewed`, with the reason, when the totals do not match the rows, the number of targets is not the one in the ledger of the commit the run was made on, a target that is not red was not there before or was different, more targets could not be judged, the base has newer results or its results came from a later commit than this run, the file or the PR cannot be read (GitHub answering too slowly for the time a gate has is the same), or a workflow (`app/github-actions`) did not open the PR. From 2027-01-12 every such PR needs a record again.
- **A merge past the branch protection** (rule `admin_merge`, 2026-12-20). `gh pr merge` with `--admin` (or `--admin=true`) is stopped before every other check, in any repository, inside or outside a tree, also inside `bash -c` and when the command cannot be read. A review record does not let it through: the record says the contents were read, not that the required checks passed. No word lets it through, because an `allow` in the command is written by the session that merges. A person who means it merges on the PR's page on GitHub or types the command in their own terminal. A value such as `--body --admin`, and `--admin=false`, are not the flag.
- **A repair left in the record** (rule `repair_left`). When the record lists findings with `kind: repair`, the landing stops until they are fixed.
- **A record its author wrote** (rule `author_record`, 2026-12-15). A review record counts only when someone other than the author wrote it: in a subagent transcript of this session, the record tool (`review-record`) run by Bash said it wrote the record, or the same in the transcripts of the other session the record names, on this machine. A key in a prompt or shown by another tool does not count. A record file changed after that output (rewritten by the parent) does not count. Otherwise, where review is required, the landing stops; a session on another machine cannot be checked and stops too. Without a transcript path from the harness it cannot be judged and passes as before (counted as `x_author: unknown`).
- **Another repository** (rule `other_repo`). `gh pr create -R <owner/repo>` (and `ready` or `merge` with `-R`) for a repo other than this tree's `origin` is stopped, because this tree's contents cannot be judged for it.
- **A `cd` to a folder that is not there yet** (rule `cd_unreadable`). Every `cd` before the landing is read in order. If one goes to a folder the same command makes (a clone, for example) and no tree is left to judge, the landing is stopped instead of passing as outside a tree. Do the clone and the `cd` in a separate command first.
- **PR head not in this clone** (rule `head_missing`). For `merge` and `ready`, it looks up the record by the PR's own head commit. If that commit is not in the clone, it asks for a `git fetch`.
- When the record was written by the same session, it passes but prints a note.
- **The owner's words that allowed a merge** (2026-12-24; counted only, a merge is never stopped by this). `gh` runs under the owner's own name, so GitHub cannot show whether a merge was allowed. Put some of the owner's words in front: `MAYNAE_APPROVAL='<words of the owner>' gh pr merge 5 …`. The gate looks for them itself, only in the lines a person typed in the transcript (a peer's message, a notice, a summary, a tool result, an accepted suggestion, text the person pasted or the agent's own text does not count). Fewer than four characters must be the whole line. For words said in another conversation on this machine, write `<session id>:<words>`.
  - Found (rule `approval_found`): the line, its time, the session and the PR's HEAD are added to `<state>/merge/<repo>-<PR>.jsonl`, and a note gives the one line to comment on the PR. The words themselves are left out of that line, because a PR may be public. The PR number is read from the words of that merge step alone. With several merges in one command each gets its own row, and the HEAD of the second and later ones may be empty. A merge written without a number is kept with an empty number.
  - Not named (`approval_missing`), not found (`approval_not_found`), or the transcript could not be read or the file not written (`approval_unread`): only a row in the decision log.
- It follows `cd <dir>` before the command. Outside a git tree (and without `-R`) it does not judge.

## How to get through
- `admin_merge`: no word lets it through. Run `gh pr merge` without `--admin` (add `--auto` to merge once the checks are done).
- Write `allow NOREVIEW` in the same command, **outside quotes**. Words inside `--title` or `--body` do not count. The pass is logged (rule `allow_noreview`).
- Write `allow REPAIR` in the same command, outside quotes, to land with a repair left. The ids of the repairs are logged (rule `allow_repair`).
- Or write the review record, then land.
- `results_comment`: comment the one line the message shows on the PR, exactly as it is, then run the command again.

## Settings
| Variable | Default | Meaning |
|---|---|---|
| `MAYNAE_REVIEW_REQUIRED` | (not set) | `1` requires review, `0` turns it off. It wins over the repo's file. |
| `MAYNAE_REVIEW_DEFAULT` | (not set) | For a product that takes the gates in: `1` requires review by default. A repo's own `"review": {"required": false}` still wins. |
| `MAYNAE_REVIEW_DIR` | `<state>/review` | The folder of review records. |
| `MAYNAE_APPROVAL_DIR` | `<state>/merge` | The folder where the owner's words that allowed a merge are kept. |
| `MAYNAE_CONFIG_NAMES` | (empty) | More settings file names next to `maynae.json`. |
| `MAYNAE_ROUNDS_CORE_PROJECT` | (unset) | Round counter tool, as a path from the project folder. Read first. Used only for the round written next to a decision. |
| `MAYNAE_ROUNDS_CORE` | (unset) | Round counter tool, as a path from the plugin folder or absolute. |

The order is: `MAYNAE_REVIEW_REQUIRED`, then `"review": {"required": true|false}` in `maynae.json` at the root, then `MAYNAE_REVIEW_DEFAULT`, then not required.

## Example message
> **About to land without a review record** (`gh pr merge`; HEAD `1a2b3c4d5e6f`, fingerprint `9f8e7d6c5b4a`, records in `<state>/review`).
> A draft (`gh pr create --draft`) needs no record. For ready, merge, or a non-draft create, read `git diff main...HEAD` in this branch's tree and leave the record below first. …

> **This PR (create) has no review record.** … This repo does not require review, so it is **not stopped**.

## What it relies on
- action: `P-PREDENY` A `deny` answer to PreToolUse stops the tool call before it runs, and Claude sees the reason. (from the code's comments)
- seen: `P-TOOLINPUT` The hook input carries the whole Bash command as text (`tool_input.command`) before it runs. (from the code's comments)
- seen: `P-CWD` The hook input carries the session's working folder (`cwd`); the gate follows `cd` in the command from there. (from the code's comments)
- seen: `P-HOSTTOOLS` `git` can be run from the hook and reads the same repository the command will touch. (from the code's comments)
- seen: `P-HOSTTOOLS` `gh` is installed and signed in, so the gate can ask GitHub about runs and PRs. (from the code's comments)
- seen: `P-REVIEW-RECORD-TRUSTED` Anyone who can write files can write the review record; the gate does not check what it says. Who wrote it is judged from whether a tool's output in the transcripts showed its key (rule author_record, 2026-12-15). (from the code's comments)
- seen: `P-TRANSCRIPTS` The harness hands the gate its transcript path (transcript_path), and subagent transcripts sit at `<that folder>/<session>/subagents/agent-*.jsonl`. Transcripts are ordinary files, so a parent that appends to them gets through; no gate stops that yet. (from the code's comments)
- on failure: `P-GATETIMEOUT` A gate still running after 10 seconds is cut off and passes; the cut is written as a crash row. (from the code's comments)
- on failure: `P-GATECRASH` A gate that throws an error stops the call (deny on PreToolUse, block on Stop) instead of letting it through. (from the code's comments)
- body model: `P-SUBAGENTHOOKS` Tool calls made by subagents go through the same PreToolUse hooks as the main conversation. (not checked)

## Where it cannot see
- Landing from the GitHub web page, another tool, or a person: only `gh pr` in Bash is seen.
- The GitHub API called directly (`gh api`, `curl`) and MCP tools. This includes merges and trunk writes through the API with an admin's key (`pulls/<n>/merge`, `merges`, `git/refs/heads/main`), which skip the branch protection like `--admin` does; neither this gate nor push-guard reads them.
- Whether the record reflects a real reading: it is not judged.
- Whether the results in a results PR are what the run really gave: the gate compares numbers and words, and does not read the run. Nor does it compare which targets they are, only how many.
- A parent that tells its reviewer which record to write (for example "write --none"): the subagent wrote it, so it counts.
- Writes to the transcripts themselves: no gate stops the parent from appending to a subagent transcript yet (premise `P-TRANSCRIPTS`).

- A merge inside `bash -c`, with flags before `pr` (`gh -R … pr merge`), or after a draft `gh pr create` in the same command: it is not counted, and its words are not kept.
- Whether the owner's words really allow this PR: the gate only checks that a person typed them. A person reads the kept file to judge.
- Whether the merge went through: the words are kept when the command passes this gate, before `gh` runs.

## Where it records
- The decision log `<state>/guard.jsonl`. Stopping rules: `admin_merge`, `unreviewed` (`x_results`: why a results PR did not pass), `results_comment`, `repair_left`, `author_record`, `other_repo`, `head_missing`, `cd_unreadable`. Others: `reviewed`, `results_checked`, `draft`, `allow_noreview`, `allow_repair`, `allow_in_quotes`, `same_repo`, `head`, `unreviewed_not_required`, `approval_found`, `approval_missing`, `approval_not_found`, `approval_unread`, `no_repo`, `not_create`.
- It reads review records in `<state>/review/` (or `MAYNAE_REVIEW_DIR`). It does not write them. The owner's words that allowed a merge go to `<state>/merge/` (or `MAYNAE_APPROVAL_DIR`), readable by you only.
