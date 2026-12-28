# npm-age-guard

[日本語](npm-age-guard_ja.md) · [All gates](README.md)

## What it guards
npm can refuse versions that are younger than a set number of days (`min-release-age`). This gate keeps the AI from taking that wait off, or making it shorter than 3 days, on its own.

## When it runs
| Event | Tools | Role |
|---|---|---|
| PreToolUse | Bash | decides |

## When it stops or tells
- It stops a Bash command that takes the wait off or makes it shorter (rule `npm_age_bypass`). The forms are:
  - an environment assignment `npm_config_min_release_age=V` or `npm_config_before=D`, before the command or after `export`, `declare`, `typeset`, `readonly` or `local`;
  - `--min-release-age V` (or `=V`) and `--before D` on `npm` or `npx`;
  - `npm config set min-release-age V`, `npm config set before D`, `npm set …`, and `npm config delete|rm|unset min-release-age|before` (`config` may also be spelled `c` or `conf`).
- An age under 3 days, or one that is not a number, counts as shorter. A `--before` date newer than 3 days ago, or one it cannot read, counts as shorter too.
- It also reads inside `` `…` `` and `$(…)`, a shell's `-c` string and `<<<` string, `eval`, and a heredoc body fed to a shell. It skips wrapper words such as `env`, `sudo`, `timeout` and `nohup`.
- Nesting too deep to read is stopped as a form.
- It does not see: a string piped into a shell (`echo … | bash`), a command started from another language (`node -e`, `python3 -c`), variables, aliases, functions, wrappers not on its list (`watch`, `corepack`), or other package managers. Editing `.npmrc` is stopped by [secret-guard](secret-guard.md), not here.

## How to get through
- The person writes `allow NPM` in their own message in this turn. Only the person's words count: Claude's text, a message from another session and an automatic notice do not. A message sent while a turn is running counts too, in either form the transcript records it (a string or a list of blocks). The pass is logged (rule `allow_npm`).
- If a version that is at least 3 days old is enough, pin that version instead (for example, look at release dates with `npm view <name> time`).

## Settings
None of its own. The floor of 3 days is fixed in the code.

## Example message
> **This command takes npm's 3-day release wait (min-release-age) off or shortens it. It needs a word from the user in this turn.**
>
> Matched: `npm_config_min_release_age=0`
>
> … It passes when the user writes `allow NPM` in their own message in this turn (it is recorded).

## What it relies on
- action: `P-PREDENY` A `deny` answer to PreToolUse stops the tool call before it runs, and Claude sees the reason. (from the code's comments)
- seen: `P-TOOLINPUT` The hook input carries the whole Bash command as text (`tool_input.command`) before it runs. (from the code's comments)
- seen: `P-TRANSCRIPTPATH`, `P-TRANSCRIPTSHAPE` The transcript file is readable, and the line that heads the turn tells whether a human wrote it (`origin` kind `human`). (from the code's comments)
- on failure: `P-GATETIMEOUT` A gate still running after 10 seconds is cut off and passes; the cut is written as a crash row. (from the code's comments)
- on failure: `P-GATECRASH` A gate that throws an error stops the call (deny on PreToolUse, block on Stop) instead of letting it through. (from the code's comments)
- body model: `P-SUBAGENTHOOKS` Tool calls made by subagents go through the same PreToolUse hooks as the main conversation. (not checked)

## Where it cannot see
- A string piped into a shell (`echo … | bash`).
- A command started from another language (`node -e`, `python3 -c` with `execSync` or `os.system`).
- Shell expansion: variables (`$FLAG`), aliases, functions, a script that builds the flag at run time.
- Wrappers not on its list (`watch`, `corepack`) and a `\` continuation inside a word.
- Other package managers (pnpm's `minimumReleaseAge`) and a person editing the npm settings file by hand.
- MCP tools and Write/Edit: the gate looks only at Bash.

## Where it records
- The decision log `<state>/guard.jsonl`. Rules: `npm_age_bypass` (stopped, with the forms it matched), `allow_npm` (passed on the person's word), `not_npm_age` (not its business; written so the total is known).
