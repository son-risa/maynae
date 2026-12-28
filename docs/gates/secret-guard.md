# secret-guard

[日本語](secret-guard_ja.md) · [All gates](README.md)

## What it guards
The value of a secret should not enter the conversation. A write to a file can be undone, but a read puts the value into the conversation's record for good. This gate stops operations that would read, print, copy or send the contents of a secret file.

## When it runs
| Event | Tools | Role |
|---|---|---|
| PreToolUse | Bash, Read, Write, Edit, NotebookEdit, Glob, Grep | decides |

## When it stops or tells
- **Secret files it knows by name:** `.env` and `.env.<name>`, `.npmrc`, `.netrc`, `.pypirc`, `id_rsa` / `id_dsa` / `id_ecdsa` / `id_ed25519`, `*.pem`, `*.p12`, `*.pfx`, `*.jks`, `*.keystore`, `secrets.json|yaml|yml|txt|env` (and `secret.…`), `.aws/credentials`, `.docker/config.json`, service account JSON files, and credential files by the shape of their name.
- **Files that pass:** public keys and templates: `.pub`, `.example`, `.sample`, `.template`, `.dist`.
- **File tools** (Read, Write, Edit, NotebookEdit): it stops when the path is a secret file. **Grep**: it stops when the path or the glob picks a secret file, unless only names or counts come out. The search word is not a value and passes. **Glob** only lists names and passes.
- **Bash:** it stops when a secret file is an argument, an input (`<`) or a target (`>`). It passes forms known not to put the value out (for example `ls`, `stat`, `wc`, `test`; `echo` and `printf` only look at the target). It also stops a script given to an interpreter (`-c`, `-e`) that names a secret file.
- **A glob in a command** (`cat ./.en*`): it is opened as the shell would open it, and it stops when a secret file is among the matches. A glob written for documents or patches (ending in `.md` or `.patch`, such as `docs/*.md`) passes over a `.md` or `.patch` file whose name is only letters, digits, `_` and `-` and holds the word credential(s) joined with `-` (`deploy-credentials.md`). Still stopped: every other name with the word (`credentials.md`, `credentials_prod.md`, `credentials copy.md`, `prod-credentials.json.md`), a folder so named (also when `cd` goes into it), every other secret name, a glob without the extension (`docs/*`), and the file named without a glob.
- **A search through a whole folder** (`grep -r` / `-R`, or `rg` with `--hidden` / `-uu`): it stops when a secret file sits below the folder searched and is not left out by `--exclude` / `--include` (or `rg -g`), and the search word looks for a secret (password, token, key, credential, auth, `DB_` …). Only names or counts (`-l`, `-c`) pass. The message says how to narrow the search.
- **Keychain:** it stops any command that names Claude Code's own sign-in item in the macOS keychain, and `git credential fill` / a helper's `get`, which print a stored password.
- A command it cannot read for sure is matched as a whole.
- Mentioning a name, listing a file, or using the name as a search word passes.
- Limits: it knows only names, so a key inside `notes.txt` is not stopped. Environment variables (`echo $TOKEN`) are not looked at.

## How to get through
- The user writes `allow SECRET` in their own message in this turn. It passes, and the pass is logged (rule `allow_secret`). A message sent while a turn is running counts too, in either form the transcript records it (a string or a list of blocks). The word in the command, in Claude's text, in a relayed message or in an automatic notice does not count (until 2026-12-08 the word in the command opened it).
- To see only the key names of a `.env`-style file, use `cut -s -d= -f1 <file>`. The message says so when adding `-s` would pass.

## Settings
None of its own. It reads curl's config files (`.curlrc`) to decide whether a `curl` word may be read as a local file.

## Example message
> **You are about to touch a place that holds secrets.**
>
>   Matched pattern: `.env`
>   Target:          cat ./.env
>
> **Even reading is stopped.** A write can be undone, but **a read puts the value into the conversation log and cannot be undone.** …
>
> **If you really need it, tell the user why.** It passes when the user writes `allow SECRET` in their own message in this turn

## What it relies on
- action: `P-PREDENY` A `deny` answer to PreToolUse stops the tool call before it runs, and Claude sees the reason. (from the code's comments)
- seen: `P-TOOLINPUT` The hook input carries the whole Bash command as text (`tool_input.command`) before it runs. (from the code's comments)
- seen: `P-TOOLINPUT` File tools carry the path they touch in their input (`file_path`, `path`, `glob`, `notebook_path`). (from the code's comments)
- on failure: `P-GATETIMEOUT` A gate still running after 10 seconds is cut off and passes; the cut is written as a crash row. (from the code's comments)
- on failure: `P-GATECRASH` A gate that throws an error stops the call (deny on PreToolUse, block on Stop) instead of letting it through. (from the code's comments)
- body model: `P-SUBAGENTHOOKS` Tool calls made by subagents go through the same PreToolUse hooks as the main conversation. (not checked)

## Where it cannot see
- A secret kept under an ordinary name (a key inside `notes.txt`): only names are known.
- A folder search for a word that does not look for a secret (`grep -rn localhost .` would print a `DB_HOST=localhost` line): passed, to keep false stops few. Files more than 8 levels down, or past the first 20,000 entries, are not looked for.
- A bare name after a space in some forms (`cat credentials`, `vim secrets.json`): the patterns look for path-like forms.
- Environment variables (`echo $TOKEN`) and secrets in the output of other commands.
- Files read inside a script or by a program the command starts, MCP tools, and a person's own actions.
- Keychain items other than Claude Code's own sign-in.

## Where it records
- The decision log `<state>/guard.jsonl`. Rules: `secret` (stopped, with the matched word), `allow_secret`, `ok` (passed), `no_target`, `not_applicable` (not its business).
