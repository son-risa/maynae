# Use cases

[日本語](../ja/use-cases.md)

| Use case | Parts | Status |
|---|---|---|
| Find claims that go beyond what was checked | gates hearsay-guard, intent-guard; manner research-manners | Now |
| Keep progress replies in one shape | gates progress-note, progress-guard; manner report-manners | Now |
| Stop before irreversible steps and secrets | gates secret-guard, discard-guard, push-guard, transcript-guard and others | Now |
| Review with several reviewers without handing them the answer | five bodies; gates peer-guard, payload-guard, body-guard | Now |
| Keep the AI inside a list a person chose | gate list-guard | Now |
| Make a copy of the audit log with sensitive information removed (sends nothing) | masking tool mask_log.ts | Now |
| Use the same gates on other harnesses | split each gate into a core and an adapter | Planned |

## Find claims that go beyond what was checked

The AI sometimes writes "there are no others" or "all passed" after seeing only part of the output. hearsay-guard reads the reply at the end of the turn and finds a "none" or "all" that does not say where it looked, and a claim relayed from another session without checking. intent-guard checks that the AI looked at a test, a spec or a control before stating the intent of someone else's code. By default both only keep what they found in the decision log; `MAYNAE_HEARSAY_STOP=1` and `MAYNAE_INTENT_STOP=1` make them stop the turn. The procedure to read is `research-manners`.

## Keep progress replies in one shape

When asked "how far along is it?", progress-note adds how to answer, and progress-guard stops once a reply whose first line does not give the state (in progress, had stopped, or no work), or that is in progress without the minutes left. A person can read the state from the first line and the table.

## Stop before irreversible steps and secrets

- **secret-guard**: stops a step that puts the value of a key or token file where the AI can read it. Only `allow SECRET` in the person's own message in that turn opens it.
- **discard-guard**: stops git commands that silently throw away uncommitted work.
- **push-guard**, **branch-guard**: stop a push to a merged branch or while CI is running.
- **transcript-guard**: stops writes to the conversation record. Some gates read the person's word from that record, so a written line must not pass as the person's word.

## Review with several reviewers without handing them the answer

One point is reviewed by several bodies that do not know each other's judgments. A reviewer cannot be started until the gatekeeper body has said yes twice (peer-guard). A task text that carries the wanted verdict or another body's judgment is stopped (payload-guard). The blind reader can use no tool at all (body-guard). See [Bodies](agents.md).

## Keep the AI inside a list a person chose

A person writes a list in a JSON file and points `MAYNAE_LIST` at it. When the AI adds something not on the list with Write or Edit, list-guard stops it. Only a person's hand can change the list file itself.

## Make a copy of the audit log with sensitive information removed

Each gate writes one line to the audit log (the decision log) per decision. `mask_log.ts` copies only the fields on a list and writes a copy with sensitive information taken out. The tool sends nothing; whether and how to send the copy is up to you. See [Masking tool](send.md).

## Use the same gates on other harnesses (planned)

Today the gates are written in the shape of Claude Code's hook input and output. The plan is to split each gate into a core that decides (independent of any harness) and an adapter that turns a harness's input into the core's shape. After the split, adding an adapter makes the same core run on another harness.

- The first target is AMATE. AMATE's AI is built on a model API, not on Claude Code. The plan puts the before-tool gates in its tool wrapper and the end-of-turn gates in its rules mechanism. AMATE takes maynae in at a fixed version.
- Adapters for other coding-AI harnesses come after that.
- Which premises also hold on other harnesses will be a new column in the premises table of the [requirements tables](requirements.md).

The core and the adapters are not split yet. Today only Claude Code is supported.
