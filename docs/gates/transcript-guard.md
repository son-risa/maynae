# transcript-guard

[日本語](transcript-guard_ja.md) · [All gates](README.md)

## What it guards
It stops the AI from writing into the conversation transcript (the `.jsonl` files under `~/.claude/projects`). Gates read the person's own words, such as `allow NPM`, from the transcript. A line the AI wrote there could pass for the person's word.

## When it runs
| Event | Tools | Role |
|---|---|---|
| PreToolUse | Bash, Write, Edit, NotebookEdit | decides |

## When it stops or tells
The transcript folders are `~/.claude/projects`, `$CLAUDE_CONFIG_DIR/projects`, and the folder of this session's transcript. Real paths behind links count too.
- Stops (`transcript_write`) a Write, Edit or NotebookEdit to a `.jsonl` file in those folders.
- Stops a Bash command that writes one. For example:
  - a redirection (`>`, `>>`) or `tee` to it; `sed -i` or `perl -i`, `truncate`, `rm`, `unlink`, `shred`, `dd of=` on it;
  - `mv` of a transcript, or `mv` from outside into the folder; `cp`, `install`, `ln`, `rsync`, `ditto`, `scp` into the folder;
  - `sort -o`, `curl -o`, `wget -O` to it; `tar -C` or `unzip -d` into the folder; `find … -delete` or `-exec` on it;
  - inline code for python, node, perl, ruby and others that names the folder and calls a write function.
  It also reads inside `bash -c`, `eval`, `xargs`, wrapper words (`sudo`, `env`, `timeout` …) and `<(…)`. A command it cannot read is stopped when it names the folder and looks like a write.
- Passes: reads (`cat`, `grep`, `tail`, a copy out of the folder, code that only opens files to read), a `find` whose every `-exec` or `-execdir` runs a tool that only reads (`stat`, `ls`, `grep`, `wc`, `cat`, `head`, `tail`) and that has no `-delete`, `-ok`, `-fprint` or `-fls` (the whole command must hold no word only the shell can open, such as `$X` other than `$HOME/`, `$(…)` or `{a,b}`, and no `xargs`), files under `memory/` (also a `sed -i ''` with one single-quoted substitute or delete expression, even with `[` or `*` in it, when every file it writes is a plain `.md` name), and renaming a whole session folder inside the transcript folder.
- It does not see a path held in a variable other than `$HOME`, or a script file that writes the transcript (`python3 x.py`).

## How to get through
No word lets it through. Only Claude Code writes the transcript.

## Settings
None of its own. It reads `CLAUDE_CONFIG_DIR` to find the transcript folder.

## Example message
> **This call writes to a conversation transcript (a .jsonl under ~/.claude/projects).**
>
> Matched: tee /…/.claude/projects/…/x.jsonl
>
> Only Claude Code writes the transcript. … No word lets this pass.

## What it relies on
- body model `P-TRANSCRIPTWRITER`: Only Claude Code writes the transcript under `~/.claude/projects` (or `$CLAUDE_CONFIG_DIR/projects`), and other gates read the person's `allow` words from it. (from a code comment)
- action `P-PREDENY`: A PreToolUse deny keeps the tool from running and shows the reason to Claude. (not checked)
- on failure `P-GATECRASH`: When the gate itself fails, the shared runner closes: it denies or blocks instead of letting the call through. (from a code comment)

## Where it cannot see
- A path held in a variable other than `$HOME`.
- A script file that writes the transcript (`python3 x.py`).
- MCP tools, other programs, and the person's own hand.
- Commands nested more than four levels deep are stopped only when they name the folder or `.jsonl`.

## Where it records
- Decision log `<state>/guard.jsonl`. Rules: `transcript_write` (stopped, with the matched words), `not_transcript` (skipped).
