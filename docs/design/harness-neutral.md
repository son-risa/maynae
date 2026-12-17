# Design: running maynae on any harness (2026-12-08)

[日本語](harness-neutral_ja.md)

## 1. Goal

Make maynae's gates, manners and bodies run not only on Claude Code but also on AMATE and other harnesses (pi, Codex CLI, OpenClaw, Hermes Agent, Gemini CLI / Antigravity CLI). The order is Claude Code (now), then AMATE, then the others.

## 2. How the harnesses differ (public docs read on 2026-12-08)

| What it can do | Claude Code | Codex CLI | Gemini CLI | pi | OpenClaw | Hermes |
|---|---|---|---|---|---|---|
| Stop before a tool | yes | yes | yes | yes | yes | yes |
| Send the agent back at the end of a turn | yes | yes | yes | yes | partly: one more pass only | partly: only after code edits |
| Add a note after a tool | yes, a field | yes, a field | yes, a field | yes, by rewriting the result | no, observe only | yes, by rewriting the result |
| Receive the words the person just typed | yes | yes | yes | not confirmed (messages carry a role, but whether an extension's injected message can be told apart was not found) | not confirmed | partly (inferred) |
| Gates also see a subagent's tool calls | yes | not confirmed | not confirmed | no subagents | not confirmed | partly (inferred) |
| Manners (SKILL.md) | yes | yes | yes | yes (tool limits are not read) | yes | yes |
| How a gate runs | separate process, JSON | separate process, JSON | separate process, JSON | function in-process (TS) | function in-process (TS) | both (Python / separate process) |

Three facts that shape the design:
- A Claude Code plugin cannot point outside its own root (`..` and symlinks are rejected). A plugin installed from a marketplace is copied to a cache.
- Gates run in two ways. So the core is a function, and harnesses that run a separate process get an adapter that wraps that function.
- A gate that opens only on the person's own word does not read the conversation record afterwards. The adapter keeps the person's words when they arrive, and the gate reads that copy.

About AMATE (answers from reading AMATE's code, 2026-12-02):
- AMATE is built on pi but **does not use pi's extension points**. Its tools are its own, and every tool passes through one wrapper (the approval gate). So the AMATE adapter is not a "pi adapter": **gates are added to AMATE's tool wrapper** (a change to AMATE's core).
- **There is no conversation record file.** The record is in database tables, and each row carries its author. The person's words come from there, or from the text handed in at the start of a turn.
- **State files cannot be used** (AMATE runs as several instances, so files vanish or split). Gate state goes into the database.
- Tools are grouped as "name + action" (reading and writing files is one tool). There is no tool like Edit or Grep, and many operations go through the tool that runs commands, so gates that read commands matter more.
- When a gate before a tool fails, the tool is stopped (the opposite of Claude Code). **There is no timeout.**
- A way to keep going at the end of a turn (while a goal remains) and a way to wake on a schedule (wake the AI only when a command exits 1) already exist.
- Subagents are AMATE's own. There is no table that limits tools per role (only one flag that limits a subagent to reading).

## 3. Layers

| Layer | What it holds | Knows about harnesses? |
|---|---|---|
| Core `packages/core` | A function that takes common events (before and after a tool, end of turn, the person's message, session start, before compaction) and returns a verdict (stop, add a note, pass) and an audit log line. The gate messages (English and Japanese). **The core also decides each gate's timeout and whether a failure stops or passes** (harnesses differ in opposite ways) | no |
| Ports the core asks for (the core defines the shape, the adapter supplies it) | **Where state is kept** (files or a database), **how the record is read** (the person's words, the last reply, the result of the last tool), **tool name mapping** (`files` read to Read, and so on), **where commands run** (which machine holds the repo) | no (the adapter plugs them in) |
| Manners `packages/manners` | The 3 SKILL.md files and plain-lint | no |
| Bodies `packages/bodies` | One harness-neutral definition per body: role, kinds of tools it may use, instructions | no |
| Masking tool `packages/send` | Makes a copy of the audit log on your machine with sensitive information removed; sends nothing | no |
| Adapter `adapters/<harness>` | Turns the harness's events and tool names into the core's shape. Writes the body files in the harness's format. Declares what the harness can do | one harness only |

## 4. What each adapter declares

Each adapter keeps the rows of the table above in machine-readable form (for example `blockBeforeTool: true, sendBackAtEnd: "once", noteAfterTool: false, humanWords: "prompt-hook", stateStore: "db", hookTimeout: false, subagentToolGates: true`).
Each gate states which properties it relies on, and these are matched against the adapter's declaration:
- The property holds: the gate runs as it is.
- No way to add a note: the gate only records, or sends the agent back once at the end of the turn.
- The person's words cannot be received: gates that open on the person's word are turned off (they fall to the closed side).

Some gates are for one harness only. **peer-guard is for Claude Code only.** Its rules read the Agent tool's input and the body files' `tools:` and `name` fields. Another harness has its own way of starting subagents. If such a harness needs the same rules, they are written again in its adapter. peer-guard keeps its state in files, and the core's state port does not cover it.

The result of the matching goes into a table in the docs automatically. The premises column "does it hold on other harnesses?" in the requirements tables is filled from these declarations.

## 5. Folders and the build

```
packages/core/          the core
packages/manners/       manners and plain-lint
packages/bodies/        harness-neutral body definitions
packages/send/          the masking tool
adapters/claude-code/   loads the core and speaks Claude Code's JSON
adapters/amate/         calls the core as a function (next)
dist/claude-code/       the build output (formerly plugins/maynae; also kept in the repo)
docs/ site/ tests/
```

- The build only copies the core and manners, writes the body files and writes hooks.json. Node runs .ts directly, so there is no compile step.
- Claude Code's marketplace installs from git, so the build output is kept in the repo. A test checks that building again gives the same files, which stops hand edits to the output.
- For people who install maynae, nothing changes: the same install, and no build step on their side.

## 6. The npm package `maynae`

- The name is taken at 0.0.2, with the description "A harness for AI coding agents. Coming soon." maynae is not a harness but parts for harnesses, so the description will change (for example "Gates, manners and subagents that make an AI agent keep its working manners, for any harness").
- What it ships: `packages/core` (a library for harnesses that call gates as functions) and a CLI (for harnesses that run a separate process, such as `npx maynae hook claude-code`).
- Whether adapters become separate packages (such as `@maynae/claude-code`) is decided after the second adapter exists.

## 7. Steps

1. Split today's gates into the core and the Claude Code adapter (no change in behaviour; every current test stays green). Add the build and the "building again gives the same files" test.
2. Build the AMATE adapter: add the gates to AMATE's tool wrapper, and supply the state store and the record reader from the database (a change to AMATE's core, done together with AMATE). If step 1 already has the core take the state store and the record reader from the adapter, the core does not change here.
   - Done on the core side (0.27.0): verdicts can go to a sink instead of stdout (`useOutput`), and `lib/evaluate.mts` calls a gate as a function: `evaluate(gate, payload, { state })` returns the verdicts and whether the gate crashed. Calls run one at a time. A gate that does not answer within 10 seconds passes (`timedOut`): the harness then acts on its own rules only (decided 2026-12-09). `evaluateWith` takes the gate's main instead of its name, for a build that bundles the gates. A harness without a transcript file gives the person's words of the turn as `humanWords`, so the gates that open on a person's word read them. `dist/amate` (built by `adapters/amate/build.mjs`) is the same gates as JavaScript with types (`index.d.ts`), for a harness that cannot strip types from a package. The record reader for the rest is next: today several gates read Claude Code's transcript file themselves.
3. Pick the third harness (Codex CLI: its hooks are closest to Claude Code's). The next candidate is Gemini CLI / Antigravity CLI. Its hooks have the same shape (section 2), and it costs less to run.

## 8. Decisions (2026-12-08)

- (a) The folders follow section 5.
- (b) The npm description changes and the core ships after the AMATE adapter exists and the core's shape has settled across two adapters.
- (c) The third harness is Codex CLI.
