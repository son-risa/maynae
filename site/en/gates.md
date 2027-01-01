# Gates (hooks)

[日本語](../ja/gates.md)

A gate is a small script that runs on one of Claude Code's hook events: before and after a tool call, at the end of a turn, after the person's message, and so on. It stops a move that breaks a manner, or adds a note. There are 26. One page per gate is in [the gate list](../../docs/gates/README.md).

## Wiring

```
hooks/hooks.json      wires every event to one entry point (10 events)
   ↓
hooks/dispatch.mts    the entry point: picks the gates from registry.json and merges their answers
   ↓
hooks/registry.json   event × tool name → gate script and role
   ↓
hooks/<gate>.mts       one gate; shared parts are in hooks/lib/
```

- One line in `registry.json` adds a gate. No restart of Claude Code is needed.
- When several gates stop, `dispatch.mts` lists every reason in one answer.
- **A gate that crashes stops; it does not let the call through.** A broken gate never passes things silently.
- A failed tool call (PostToolUseFailure) runs the gates of PostToolUse.

## Events and gate counts

| Event | Gates | Roles |
|---|---|---|
| Before a tool (PreToolUse) | 18 | decide 14, rewrite 1, count 3 |
| After a tool (PostToolUse) | 8 | store 3, note 2, count 3 |
| End of turn (Stop) | 10 | decide 7, count 3 |
| Start of a body (SubagentStart) | 1 | store 1 |
| End of a body's turn (SubagentStop) | 3 | decide 2, store 1 |
| After the person's message (UserPromptSubmit) | 4 | count 4 |
| Session start (SessionStart) | 3 | store 1, count 2 |
| Before compaction (PreCompact) | 1 | count 1 |

One gate can run on several events, so the rows add up to more than 26. The numbers count rows in the registry. Some gates have two rows on the same event (before a tool, review-recorder for Agent and for Skill; after a tool, cut-note for Bash and for Grep|Glob), so counted as gates there are 17 before a tool and 7 after a tool. `hooks.json` also wires SessionEnd and Notification to the entry point, but no gate is on them today.

Roles:

- **decide**: stops or lets through.
- **rewrite**: rewrites the command given to a tool (cut-note only).
- **store**: keeps data for a later event to decide on.
- **note**: adds a note to a tool's result.
- **count**: only writes to the audit log; never stops.

## Gate groups

| Group | Gates |
|---|---|
| Claims and reports | hearsay-guard, intent-guard, progress-note, progress-guard, lang-guard, plain-note |
| Showing what was not seen | cut-note, rc-guard |
| Irreversible steps and secrets | secret-guard, discard-guard, transcript-guard, npm-age-guard, heavy-guard |
| git and PRs | branch-guard, push-guard, pr-guard |
| Bodies and review | peer-guard, payload-guard, body-guard, review-recorder, bell-guard |
| Chosen by a person | list-guard |
| Keeping work going | stall-watch, compact-note, token-advice, usage-note |

## Ways through, and who can open them

Most gates that stop have a way through, such as the allow word `allow SECRET`. What matters is **who can write that word**.

- **Only the person**: the gate reads the word from the person's own message in this turn. The word in the AI's text, inside a command, in a message from another session or in an automatic notice does not count. `allow NPM` and `allow SECRET`, among others, work this way today.
- **The AI too**: the gate reads the word from a command or reply the AI writes. The AI can open it itself, so such a gate does not stop so much as record that it let something through.
- **No one**: the gate has no word (list-guard's list file, heavy-guard and others).

The list per gate and per condition is the rules table (`rules.json`) in the [requirements tables](requirements.md).

## Audit log

Each gate writes one JSON line per decision to `<state>/guard.jsonl`: which gate, when, what it matched, and whether it stopped or let through. To make a copy with sensitive information removed, use the [masking tool](send.md); it sends nothing.
