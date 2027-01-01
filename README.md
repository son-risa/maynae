# maynae

maynae is a set of parts that **make an AI agent keep its working manners**.

In the middle of a long task, an AI agent forgets the manners it was asked to keep in words. It says "there are no others" without saying where it looked, answers "how far along is it?" without saying what it is waiting for, or goes to read a secret file. Asking again does not stop it happening again. maynae checks the manners that matter by machine and stops the agent when it does not keep them. A stop says what matched and how to get through.

There are three parts.

- **Manners (skills)**: procedures the agent reads in the middle of its work. There are four: for writing, reporting, researching, and turning a system into requirements.
- **Gates (hooks)**: small scripts that run before and after the agent uses a tool and when it ends its turn. They stop a move that breaks a manner, or add a note. A stop names the manner to read.
- **Bodies (subagents)**: subagents for reviewing one point with several reviewers who do not know each other's judgments.

There is also a tool that makes a copy of the gates' audit log with sensitive information removed (`send/`). It sends nothing; whether and how to send the copy is up to you.

## Supported harnesses

A harness connects an AI model to tools and to the conversation record and runs it as an agent. maynae's gates sit on the hooks a harness calls on each event.

| Harness | Status |
|---|---|
| Claude Code | Supported, as a plugin (see "Install" below). |
| AMATE | Next (planned). |
| pi, Codex CLI, Gemini CLI, OpenClaw, Hermes Agent and others | We are looking at whether they can be supported. |

Today the gates are written in the shape of Claude Code's hook input and output. The plan is to split them into a core that decides (independent of any harness) and an adapter per harness, so that adding an adapter makes the same gates, manners and bodies run on another harness. Whether each harness behaviour a gate relies on (can it stop before a tool, can it read the conversation record, and so on) holds on another harness is checked premise by premise in the [requirements tables](docs/requirements/README.md).

## Manners (skills)

- **`plain-writing`**: a checklist for documents and reports meant for a reader. It covers deciding the reader first, checking a draft for common kinds of unclear writing, choosing analogies, and how to write a report (say where each claim came from, name where you searched, keep caveats short). It comes with `bin/plain-lint.mjs`, which picks out, with regular expressions, the forms on the checklist a machine can find (numbers or abbreviations without a definition, long sentences and so on). It only lists candidates; whether the text is clear is for the reader or the AI to judge.
- **`report-manners`**: how to return the result or the current state of work. The first line says whether the work is in progress (waiting counts as in progress), stopped or done, and what it is waiting for; a table gives the minutes left per stage and the basis. 13 things not to do are checked before replying. It also gives the order for looking at how another conversation is doing, what to put first for each kind of question (waiting, understanding, choosing, planning, using a result), and how to list what the AI decided by itself.
- **`research-manners`**: how to search, count and check before saying "there is none", "that is all" or "I checked". Decide what to look for and how far before searching; say where you searched and where you did not. 10 things not to do are checked before replying.
- **`requirements-manners`**: the order of work for turning an existing system into requirements, requirement details tied to tests, and documents (an inventory from the code, the seven lists, non-functional requirements, details, the ledger, documents, the CI that checks them), with the stumbles met at each step, and the order for changing the system later.

What each gate decides, which hook events it runs at, and which properties of Claude Code it relies on are written as tables in [docs/requirements/](docs/requirements/README.md), with one page per gate in [docs/gates/](docs/gates/README.md). An overview of the five parts (gates, bodies, manners, the masking tool, tests) starts at [site/en/index.md](site/en/index.md).

## Gates (hooks)

- **`hearsay-guard.mts`**: runs when Claude finishes a turn. It looks for five forms of a claim that goes beyond what was checked, and by default only records them, without stopping the turn or showing anything: something that came from outside (another session, a subagent) stated without checking it, a pass stated without its denominator, "none" or "all" after cutting the output (for example `| head`), "none" or "all" after searching without saying where, and "all tests passed" after running only some of them. `MAYNAE_HEARSAY_STOP=1` stops them; `MAYNAE_HEARSAY_TELL=1` shows them without stopping. A reply with the scope or a caveat in it is not counted.
- **`cut-note.mts`**: when a Bash command ends in a simple `| head -N`, `| tail -N` or `| sed -n 'A,Bp'`, it rewrites the command to show the same lines and then one line such as `[Showing lines 1-5 of 57. Lines 6-57 were not seen]`. It rewrites only when permission checks are skipped (`bypassPermissions`); in other modes Claude Code would ask for the rewritten command, so it adds the note after the tool instead. Other cuts, Grep / Glob results, `grep -r` and `rg` get a short note about what was not shown or not searched. It never stops anything.
- **`discard-guard.mts`**: stops `git checkout -- <path>`, `git restore` and `git reset --hard` when they would throw away work that is not committed. They delete it silently, and afterwards nobody can tell "thrown away" from "never there". `allow DISCARD` in the command lets it through (logged). The gate reads the command, which the AI writes, so the AI can write it too: the gate keeps work from being thrown away silently, not from being thrown away.
- **`stall-watch.mts`**: at the end of each reply, counts whether work is left that nothing will move (a row added with `: work add ID text` and not closed with `: work done ID`, while no background job is running). Stage 0 only writes a decision log row; it never stops.
- **`rc-guard.mts`**: stops reading `$?` after a pipe that ends in a tool that cuts or filters (`| head`, `| tail`, `| grep` and the like). There `$?` is the exit code of that last tool, not of the tool being measured, so a failure reads as a success.
- **`transcript-guard.mts`**: stops the AI from writing into the conversation transcript. Some gates read the person's own words (such as `allow NPM`) from the transcript, so a written line could pass for the person's. Only `allow NPM`, `allow SECRET` and `allow ROUND` (read by the round counter) are read from the person's own message; the other `allow` words are read from what the AI writes (a command or its reply), so the AI can write them too, and passing that way is logged.
- **`branch-guard.mts`**: stops pushing on top of a branch that is already merged (what is added never reaches main), and, in a repository that has `maynae.json` at its root, committing on `main` or `master` (`allow MAIN` in the command lets it through; the AI can write it too).
- **`secret-guard.mts`**: stops operations that would put the value of a secret file (keys, tokens, credential files, the sign-in in the OS keychain) where the AI can read it: reading, printing, copying or sending it, through Bash or the file tools. Mentioning a name, listing a file or writing a search word for it still passes. A command it cannot read for sure is matched as a whole. `allow SECRET` in the person's own message in that turn lets it through (logged); the same word in a command or in the AI's text does not.
- **`heavy-guard.mts`**: stops a heavy build or test (cargo, npm, yarn, pnpm, bun) when the disk holding the working folder has less free space than `MAYNAE_HEAVY_MIN_FREE_GB` (default 10, `0` turns it off), and a second heavy cargo command while one is already running. No word lets it through: free some space, or wait for the running cargo to end.
- **`push-guard.mts`**: stops a `git push` at the wrong time: to a merged branch, while an Actions run is going, or with commits held on a branch that has an open non-draft PR. In a repo whose `maynae.json` at the root has a `"ci"` key, it also stops a push whose current contents have no passing local CI stamp (`<state>/ci-local.json`); without that key the stamp is not asked for. It also stops `gh run rerun` of a pull_request run when the default branch has moved since the run: a rerun reuses the old merge commit, so it shows how to close and reopen the PR instead.
- **`pr-guard.mts`**: stops a landing (`gh pr create` without `--draft`, `gh pr ready`, `gh pr merge`) when no one has recorded reading it. The record is `<state>/review/<content key>.json`; the stop message shows how to write it. A draft PR needs no record. `allow NOREVIEW` in the command passes (logged; the AI can write it too). It stops only where review is required: `"review": {"required": true}` in `maynae.json` at the root, or `MAYNAE_REVIEW_REQUIRED=1` (`0` turns it off and wins over the file). A product that takes the gates in can stop by default with `MAYNAE_REVIEW_DEFAULT=1`; a repo's own `"required": false` still wins over it. Elsewhere it tells and does not stop.
- **`npm-age-guard.mts`**: stops a Bash command that takes npm's release wait (`min-release-age`, 3 days) off or shortens it: the `npm_config_min_release_age` / `npm_config_before` variables, `--min-release-age` / `--before` on npm and npx, and `npm config set|delete` of those keys. The person's `allow NPM` in their own message in this turn lets it through (and is logged).
- **`intent-guard.mts`**: when a final reply states what someone else's code was meant to do (its intent, "as designed", "an upstream bug"), it checks that a test, a spec or a control was looked at in the same turn. It does not judge whether the claim is right. By default a claim with no such look is only recorded; `MAYNAE_INTENT_STOP=1` stops it. Saying in the reply that it was not checked, or `allow INTENT` in the reply, lets it through (both are logged).
- **`lang-guard.mts`**: only with `MAYNAE_REPLY_LANG=ja`. At the end of a turn it reads every text written in that turn, and when they are English it has the turn summed up again in Japanese; between tool calls it notes an English text and stops the next tool once. Off by default. `allow LANG` in the reply lets it through (logged).
- **`bell-guard.mts`**: stops a long message to another agent or session (`SendMessage`, 800 characters by default, `MAYNAE_BELL_MAX`) unless it shows where the content is kept (the file's name and its last words). The content goes in a file, which stays; the message is only the bell.
- **`progress-note.mts`, `progress-guard.mts`**: when the person asks how the work is going, `progress-note` puts in a note to answer in the shape of `report-manners`; `progress-guard` stops a reply once if its first line does not say what it is waiting for ("In progress. Now waiting for …") or it has no table with the minutes left.
- **`plain-note.mts`**: prompts for the `plain-writing` tactics when the person asks about a text for people, and checks what was written; findings go to `<state>/plain-note/findings.jsonl`. It never stops. **It needs a checking core that is not shipped in this repository**: point `MAYNAE_PLAIN_CORE` at one (a path from the plugin folder, or an absolute path). Without it, it does nothing and records `no_core`.
- **`compact-note.mts`, `token-advice.mts`**: `compact-note` writes the state of the work to a note before the conversation is compacted and asks for it to be read again after. `token-advice` suggests an auto-compact setting when none is set or it is very large. Neither changes a setting or stops anything.
- **`usage-note.mts`, `usage/usage-line.ts`**: `usage-line.ts` is a status line that shows and records the 7-day usage; `usage-note` tells Claude the percentage when it is first known, at 80% and 90%, and when the pace would run out. A plugin cannot set a status line, so put it in your settings ([how](docs/gates/usage-note.md)). It never stops.
- **Review bodies (`agents/`)**: five subagents for reviewing a point with several readers: `gatekeeper` (decides whether reviewers may start), `peer` (the reviewer), `replicator` (checks facts without being told the point), `blind-reader` (reads only the task text) and `clusterer` (groups judgments with their sources hidden). `clusterer` runs on Sonnet; the others run on the model of the conversation that starts them.
- **`body-guard.mts`, `payload-guard.mts`, `review-recorder.mts`**: keep those bodies in their roles. `body-guard` stops the blind reader (and a body named `drafter`, if a product brings its own) from using any tool and stops any body from reading the conversation transcript; `payload-guard` stops a task text that would hand a body the answer (the wanted verdict, another body's verdict, the point to the replicator, a file that does not exist); `review-recorder` only counts each review start in the decision log. The bodies' namespace is `MAYNAE_AGENT_NS` (default `maynae`; several names are separated by commas, and the bodies of each are guarded).
- **`peer-guard.mts`**: guards the launch of review bodies (subagents). A review body is launched only after a gatekeeper body has answered `VERDICT: LAUNCH` twice for the same task text; it may not be given a `name`; two returned reviews must be merged before the turn ends; a claim of observations with no tool call is sent back; a heavy runtime (VM, container) started during the turn and left running stops the turn unless the final reply says `allow VM`. The bodies' plugin name is `MAYNAE_AGENT_NS` (default `maynae`; with several names, the texts call the bodies by the first). A round counter for repeated reviews is optional: name it with `MAYNAE_ROUNDS_CORE_PROJECT` (a path from the project) or `MAYNAE_ROUNDS_CORE` (a path from the plugin folder); with neither, those rules pass and only record it.
- **`list-guard.mts`**: a gate that lets a person choose. A person keeps a list in a JSON file and points `MAYNAE_LIST` at it:

  ```json
  { "watch": "\\b(ABC-[0-9]+)\\b", "items": ["ABC-12", "ABC-40"] }
  ```

  `watch` is a regular expression that finds the things the list is about (its first group, or the whole match). A Write or Edit that adds a watched thing **not** in `items` is stopped. Any write to the list file itself is stopped too, with no word to let it pass: only a person edits the list. Without `MAYNAE_LIST` the gate sleeps.

## A watcher that wakes a stopped conversation (off unless you turn it on)

`hooks/span-watch.mts` is a watcher that wakes a conversation that stopped with work left. **maynae does not register it anywhere, so by default it never runs.** It runs only if you yourself register it with launchd or cron. When it runs, it looks for a conversation that has been left past its time limit (now 30 minutes) and wakes it with `claude --resume <session> -p <short text>` on your own machine, once for each stopped span of work. The text asks the conversation to report where things stand or to go on with the work. It does not wake a conversation while it is moving, while its terminal is still open, or while the weekly limit notice shows, and it writes one line to the decision log each time. The watcher itself sends nothing anywhere. But the woken conversation runs as the same Claude Code you use when you type: it talks to the model as usual, and it may use tools within that conversation's permissions. Whether to turn it on is your decision. Details are in [docs/gates/span-policies.md](docs/gates/span-policies.md).

## Making a masked copy of the audit log (it sends nothing)

`send/mask_log.ts` makes a copy of the gates' audit log (the decision log) on your own machine, with sensitive information removed. **This tool sends nothing.** Whether to send the copy anywhere, and how, is up to you. The copy keeps only the fields on a list. Fixed words outside the list become `other`, identifiers become salted hashes, gate versions (a commit head or vX.Y.Z) are kept as is, free text is never written, and timestamps keep only the minute. Your own rules in `~/.config/maynae/send.json` (`{"drop": [...], "hash": [...]}`) can only make the copy smaller; any other key stops the run and writes nothing. It prints counts only, never values.

```
node packages/send/mask_log.ts IN OUT [--day YYYY-MM-DD]
```

## Requirements (Claude Code)

Node.js 22.18 or later, which runs `.ts` and `.mts` files directly. No dependencies, no build step.

## Install (Claude Code)

```
/plugin marketplace add son-risa/maynae
/plugin install maynae@maynae
```

Restart Claude Code after installing.

## The gate framework

`hooks/hooks.json` wires every hook event to a single entry point, `hooks/dispatch.mts`. Which gate runs on which event and tool is data in `hooks/registry.json`:

```json
"Stop": [{ "script": "hearsay-guard.mts" }]
```

To add a gate, put a script in `hooks/` and add a row to `registry.json`. No restart is needed. If more than one gate stops a reply, `dispatch.mts` puts all of their reasons into one message. A gate that crashes blocks instead of letting the reply through. Shared helpers live in `hooks/lib/gate.mts`.

Each gate writes one line per decision to a decision log under `MAYNAE_STATE_DIR` (default `~/.local/state/maynae/guard.jsonl`). To watch the gates for a while without being stopped, set `MAYNAE_OBSERVE` to an end date (`YYYY-MM-DD`): until that day the gates only write to the decision log. Any other value stops as usual.

Two settings help a product that embeds maynae under another name. `MAYNAE_CONFIG_NAMES` adds file names (comma-separated, no paths) that mark a repository as one the gates bind, next to `maynae.json`. `MAYNAE_HEARSAY_SOURCES` adds names of outside sources (comma-separated, matched as plain text) that hearsay-guard treats like "another session".

Two gates take a field's own words from a words file: `{"intent_control": [...], "count_nouns": [...]}`. `intent_control` adds words that count, for intent-guard, as having looked at a test, a spec or a control. `count_nouns` adds nouns that hearsay-guard reads in "N <unit> of <noun> all" as a stated denominator, and in "no <noun> is left" as a claim of none. **Words that let a claim through (all of `intent_control`, and `count_nouns` as a denominator) come only from the product's file**, which a product that embeds maynae names with `MAYNAE_WORDS_FILE` (a relative path is read from the plugin's root, `CLAUDE_PLUGIN_ROOT`); it reaches every conversation, in whatever folder the work is. A repository may also keep a `gate-words.json` of its own, found from the working folder upward up to the tree's root (the folder with `maynae.json` or a name in `MAYNAE_CONFIG_NAMES`), but anyone who works in the tree can write that file, so its words only make a gate stop more: its `count_nouns` join the "no <noun> is left" form, and nothing else is taken from it. The product's file must hold both lists (an empty list is fine). `MAYNAE_WORDS_FILE` set to an empty string, set but the file not there, a list missing from it, a words file that cannot be read as JSON, or a list of the wrong shape, stops the end of the turn (rule `words_unreadable`) rather than judging with fewer words than the product asked for. To run without the product's words, remove `MAYNAE_WORDS_FILE` from the environment; do not set it to an empty string.

Settings like these can also be written once as data: `data/env-defaults.json` next to `hooks/` holds `MAYNAE_*` names with string values, used when the environment does not set them. It is read on every call, so changing it needs no restart.

When maynae is installed as a plugin of its own, an update replaces everything in its folder, so a product that works with it keeps the settings on its own side: `MAYNAE_DEFAULTS_FILE` names that file (an absolute path, the same shape). It wins over `data/env-defaults.json`, and the environment wins over both. A relative path in `MAYNAE_WORDS_FILE`, `MAYNAE_PLAIN_CORE`, `MAYNAE_HANDOFF_TOOL` or `MAYNAE_ROUNDS_CORE` is read from the folder of that file. If the file is named but cannot be used (not an absolute path, not there, not a JSON object), the end of the turn is stopped once with the reason, because the gates are then running without settings someone asked for.

On every event the entry also writes `entry/<session id>` anew in the state folder (`MAYNAE_STATE_DIR`), holding maynae's version. A product that carries its own copies of these gates can rest them while the file is fresh, so that no gate runs twice, and use them again when it is not.

More settings, all optional:

- Where things are kept: `MAYNAE_GUARD_LOG` (the decision log file), `MAYNAE_GATE_DIR` and `MAYNAE_REVIEW_DIR` (peer-guard's verdicts and review records; default `<state>/gate` and `<state>/review`), `MAYNAE_APPROVAL_DIR` (the owner's words that allowed a merge; default `<state>/merge`), `MAYNAE_SHELL_SNAPSHOTS` (where cut-note looks for Claude Code's shell snapshots), `MAYNAE_HANDOFF_TOOL` (the letter tool bell-guard names in its message), `MAYNAE_PLAIN_CORE` (see plain-note).
- How gates show and stop: `MAYNAE_BRAND` (the name at the head of a notice; default `maynae`), `MAYNAE_OBSERVE_GATES` (`END:gate,gate`: until the date END, the named gates only record what they would have stopped; without a valid date, every gate stops), `MAYNAE_REPLY_LANG_OBSERVE=1` (lang-guard only counts), `MAYNAE_HEARSAY_STOP` and `MAYNAE_HEARSAY_TELL` (see hearsay-guard), `MAYNAE_INTENT_STOP` (see intent-guard).
- peer-guard's limits: `MAYNAE_GATE_TTL_SEC` (how long a gatekeeper's verdict holds; default 21600), `MAYNAE_TASK_MAX_CHARS` (default 4000), `MAYNAE_GATE_COST_KT` (default 100), `MAYNAE_PEER_TAIL_HOURS` and `MAYNAE_PEER_TAIL_MAX` (how far back the decision log is read; default 6 hours and 1 GiB), `MAYNAE_AGENT_ROOTS` (more folders whose agent files are checked), `MAYNAE_REVIEW_UNNAMED_AGENTS` (reviewer names that review-recorder accepts without a `name`; default `peer,maynae:peer`).
- push-guard: `MAYNAE_PUSH_LOOKBACK` (how many merges it looks back over; default 200).
- For tests only: `MAYNAE_STALL_TEST_THROW`, `MAYNAE_VM_FAKE`.

Gate messages come in Japanese and English. The language is taken from `MAYNAE_LANG`, then `LC_ALL` / `LC_MESSAGES` / `LANG`, and defaults to English.

## Test

```
env -u NODE_TEST_CONTEXT node --test tests/*.ts
```

What the tests check is in [site/en/tests.md](site/en/tests.md).

## License

MIT. See `LICENSE`. Versions up to 0.20.3 were released under Apache-2.0, and those releases stay under it.
