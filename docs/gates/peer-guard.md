# peer-guard

[日本語](peer-guard_ja.md) · [All gates](README.md)

## What it guards
It guards the launch of review bodies (subagents) at the call site: a costly review starts only after the gatekeeper body has passed the same task text twice, bodies are not named, two returned reviews are merged by the clusterer and not by hand, a body's claim of observations must have tool calls behind it, and heavy runtimes started in a turn are not left running.

## When it runs
| Event | Tools | Role |
|---|---|---|
| PreToolUse | Agent | decides |
| PostToolUse | Agent | collects |
| Stop | — | decides |
| SubagentStart | — | collects |
| SubagentStop | — | collects |
| SessionStart | — | collects |

"Guarded bodies" are the bodies in the plugin's `agents/` folder, any `subagent_type` starting with a name in `MAYNAE_AGENT_NS` + `:`, and, for the `name` rule, any body that declares a `tools:` line in the plugin's `agents/`, `~/.claude/agents/`, the project's `.claude/agents/` or another installed plugin. Other Agent calls are not recorded.

## When it stops or tells
At launch (PreToolUse, guarded bodies only), in this order:
- **Stops** (`name`) a launch that passes `name`. A named body joins other agents' roster, loses its `tools:` limit, and its result is not returned.
- **Stops** (`unreadable`) a launch with `name` when the plugin's `agents/` folder cannot be read.
- **Stops** (`relay_truncated`) a `clusterer` launch whose text lacks the tail (last 60 characters, spaces removed) of a body's returned text for the same task: give the clusterer the full texts, not a summary.
- **Stops** (`foreign_material`) a task text holding `<<<FOUND hash=…` with a hash that is not this task's.
- For a `gatekeeper` launch: **stops** (`round_malformed`) a `FOLLOWS:` line that cannot be read.
- For a change review (a line `SCOPE:` or `FOLLOWS:`): **stops** when there is no `FIRST:` line naming 1 to 10 files (`task_no_first`), when a diff is pasted (`task_diff_pasted`), or when the text is longer than `MAYNAE_TASK_MAX_CHARS` (`task_too_long`).
- Review rounds (`gatekeeper` with `FOLLOWS: <record key>`), only when a round counter tool is set (see Settings): the previous round's record is run through it. **Stops** when its advice is not "continue" (`round_advice`), the record has problems (`round_problems`), no record (`round_no_record`), the record's commit is not in this tree (`round_other_tree`), or the tool failed (`round_crash`). With `CAUSE: ci`, a round closed with 0 findings may go on only when `gh` shows a failed CI run on that commit or later (`round_cause_ci`; otherwise `round_cause_unverified`). Without a counter tool these rules pass and record `round_core_missing`.
- Before the gatekeeper runs, records may be searched by a helper next to the round counter (never stops; `presearch_*`). The start itself is not changed: Claude Code's auto mode checks a start before the gates run and refuses one a gate has changed. The lines found are kept in the state folder under the beginning of the task text.
- Bodies whose `cost_kt` (in their `agents/*.md`) is under `MAYNAE_GATE_COST_KT` (100) pass here (`cheap`). With the shipped bodies, this means only `peer` (200) needs the gatekeeper.
- For a costly body: **stops** when the task is not wrapped in `<<<TASK … TASK>>>` (`no_marker`), no gatekeeper verdict exists for its hash (`no_verdict`), the last verdict, or any verdict still within `MAYNAE_GATE_TTL_SEC`, is not `LAUNCH` (`no_launch`; later `LAUNCH` verdicts do not undo it), every verdict is older than `MAYNAE_GATE_TTL_SEC` (`stale`), fewer than two fresh `LAUNCH` verdicts (`need_second`), or two bodies were already launched on this task (`over_bodies`). Changing one character of the task text changes the hash.

When a gatekeeper starts (SubagentStart): the block kept in the same session within the last 10 minutes is handed to it, with the beginning of its task text (`presearch_given`). When several are waiting, it gets each beginning and the path of the file, and reads its own.

After a body returns (PostToolUse) and when a body ends (SubagentStop): the gatekeeper's `VERDICT: LAUNCH|NO_LAUNCH` line is stored for the task's hash (also for an async gatekeeper, read later from its output file: its own text and the report it hands back with `SubagentHandback`, the last text with a verdict counting). A text that holds both verdicts counts as NO_LAUNCH, wherever it was read; so does one line that lists both and nothing more (`VERDICT: LAUNCH|NO_LAUNCH`, `LAUNCH or NO_LAUNCH`). A LAUNCH followed by a reason that mentions NO_LAUNCH stays LAUNCH. A returned review body adds itself to the task's pending pile and leaves its tail. A body (other than the blind reader and the drafter) whose text claims observations (`観測回数: N回`, `observations: N`, or shows `wc -l`, `grep`, `rg`) while body-guard logged no tool call for it is noted.

At the end of a turn (Stop):
- **Stops** (`vm_left`) when a heavy runtime is running now that was not running at the start (`qemu-system`, `vfkit`, `colima`, `podman`, `OrbStack`, `com.docker`, `VirtualBox`, `VBoxHeadless`, found by `ps`).
- **Stops** (`unbacked_report`) when a body's claim of observations had no tool call behind it.
- **Stops once** (`self_merged`) when two or more review bodies returned on the same task text in this session and no clusterer was launched for it.

## How to get through
- `allow VM` in Claude's final reply passes `vm_left` (the gate reads the reply, not the person's message). Logged as `allow_vm`.
- `allow ROUND` or `ROUND off` written by the person passes a stop by round advice. The round counter tool reads these from the person's own words. Logged as `allow_round` / `round_off`.
- A line in the gatekeeper's task that begins with `ANOTHER ROUND:` and gives a reason (10 letters or more) passes a stop by round advice as well. Quoted or indented lines, lines in a code fence and a `<…>` left unfilled do not count. Claude may write it without asking; the person is told the reason and the advice, and it is logged as `round_reported`. It does not lift the other stops (a missing record, problems, another tree, a failed tool).
- The other rules have no word. Run the gatekeeper (twice) on the same task block, remove `name`, pass the full texts to the clusterer, or stop the runtime.

## Settings
| Variable | Default | Meaning |
|---|---|---|
| `MAYNAE_AGENT_NS` | `maynae` | The plugin name the bodies are shipped under. Separate several names with commas (`acme,maynae`) to guard the bodies of each. The gate's texts call the bodies by the first name, so write the plugin that has a gatekeeper first. |
| `MAYNAE_GATE_COST_KT` | `100` | Bodies with `cost_kt` under this skip the gatekeeper rules. A body with no `cost_kt` is treated as costly. |
| `MAYNAE_GATE_TTL_SEC` | `21600` (6 h) | How long a gatekeeper verdict is valid. |
| `MAYNAE_TASK_MAX_CHARS` | `4000` | Longest task text for a change review. |
| `MAYNAE_GATE_DIR` | `<state>/gate` | Where verdicts are kept. |
| `MAYNAE_REVIEW_DIR` | `<state>/review` | Where review records are read. |
| `MAYNAE_ROUNDS_CORE_PROJECT` | (unset) | Round counter tool, as a path from the project folder. Read first. |
| `MAYNAE_ROUNDS_CORE` | (unset) | Round counter tool, as a path from the plugin folder or absolute. |
| `MAYNAE_PEER_TAIL_HOURS` | `6` | How far back the decision log is read to find a body's tool calls. |
| `MAYNAE_PEER_TAIL_MAX` | 1 GiB | Most bytes read from the end of the decision log. |
| `MAYNAE_AGENT_ROOTS` | (unset) | More folders (`:`-separated) to look for bodies that declare `tools:`. |
| `MAYNAE_VM_FAKE` | (unset) | Names added to the running runtimes (for tests; it can only add). |

## Example message
> The gatekeeper has been run only once. **Run it once more before launching.**
> …
> **Run maynae:gatekeeper once more on the same task text.** It passes only if both are LAUNCH. **One NO_LAUNCH stops it**

> **You started a heavy runtime this turn and are about to finish without stopping it.**
>
>   What grew: podman
> …
> **Stop it before you finish.** `podman machine stop` / `colima stop` etc. — one command does it.
> **If you will keep using it, write `allow VM`. It stays in the decision log.**

## What it relies on
- action — `P-PREDENY`: A PreToolUse answer with `permissionDecision: deny` stops the tool call and shows the reason to Claude. (not checked)
- action — `P-STOPBLOCK`: A Stop or SubagentStop answer with `decision: block` makes Claude go on and read the reason. (not checked)
- timing — `P-STOPONCE`: After a block, the next Stop comes with `stop_hook_active` true; the gate does not stop it again, so a turn is stopped at most once. (from the code's notes)
- seen — `P-LASTREPLY`: The Stop and SubagentStop input carries the final reply as `last_assistant_message`. (not checked)
- body model — `P-NAME-LIFTS-TOOLS`: A subagent given `name` joins the other agents' roster, loses its `tools:` limit and does not return its result. (from the code's notes)
- seen — `P-TOOLRESPONSE`, `P-BODYRESULT`: PostToolUse of Agent carries the body's text in `tool_response.content`; an async start carries `outputFile` instead. (from the code's notes)
- action — `P-BODYSTART`: A note (`additionalContext`) returned at SubagentStart is read by the body that starts; the input does not say which launch it is. (seen in a real run)
- timing — `P-LASTREPLY`, `P-EVENTS`: SubagentStop fires when a body ends, with its final text as `last_assistant_message`, but does not say which launch it was. (from the code's notes)
- timing — `P-SESSIONSOURCE`: SessionStart fires at the start, resume, clear and compaction, with `source` saying which. (from the code's notes)
- seen — `P-HOSTTOOLS`: Heavy runtimes show by name in `ps -Ao comm`. (not checked)
- seen — `P-SUBAGENTHOOKS`, `P-AGENTID`: body-guard writes a `tool_ok` row for each tool call a body makes, so a body with no row called no tool. (from the code's notes)
- on failure — `P-GATECRASH`: A gate that throws closes: it denies at PreToolUse and blocks at Stop, SubagentStop and UserPromptSubmit; other events pass. (from the code's notes)
- on failure — `P-GATETIMEOUT`: The entry cuts each gate at 10 seconds; a gate cut this way passes and is written as `timeout`. (from the code's notes)

## Where it cannot see
- Bodies not shipped with the plugin and not in the namespace (built-in bodies such as general-purpose have no definition file): a `name` on them is only counted.
- Runtimes not in the name list, and runtimes started outside the turn's view (by a person, another session, a schedule).
- A review merged by hand without saying so, when the bodies were not wrapped in `<<<TASK … TASK>>>`.
- Claims of observations in other wordings than the few patterns.
- Round rules when no round counter tool is set (they pass).
- Which launch a starting gatekeeper came from: with several blocks waiting it is told how to find its own, not given one by guess.
- When two gatekeepers end at the same time, SubagentStop cannot tell which verdict is whose (recorded, not guessed).

## Where it records
- Decision log `<state>/guard.jsonl`, with `subagent_type` and `name`.
- `<state>/gate/<hash>.json`: gatekeeper verdicts and launched bodies per task.
- `<state>/gate/<session hash>.<task hash>.presearch`: the lines found for a gatekeeper, under the beginning of its task. Those older than 10 minutes are deleted when a gatekeeper next starts.
- `<state>/pending/<session>--<hash>.json`: review bodies returned per task (cleared by the clusterer or after one `self_merged` stop).
- `<state>/relay/<hash>.json`: the tails of returned texts.
- `<guard.jsonl>.unbacked/<session>.jsonl`: unbacked claims of observations.
- `<state>/vm/<session|agent>.json`: the runtimes running at the start (set at SessionStart; kept on compaction).
