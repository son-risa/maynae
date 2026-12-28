# Bodies (subagents)

[日本語](../ja/agents.md)

A body is the definition of a subagent that Claude Code starts. Each lives in `packages/bodies/agents/` as one Markdown file, with its name, description and tools in the header. maynae has five, all for **reviewing one point with several reviewers**.

## The five bodies

| Body | Role | Tools |
|---|---|---|
| `gatekeeper` | Decides whether reviewers may be started. Checks that the question is a proposition and that the requester does not already hold the answer, and answers with a `VERDICT:` line. It does not believe "I don't have the answer"; it searches the records. | Read, Glob, Grep |
| `peer` | The reviewer. Judges the point from the given material only and returns structured judgments. Not told what other reviewers said. | Read, Glob, Grep |
| `replicator` | Checks the named facts for real and returns only what it observed. Not told the point at issue. | Read, Glob, Grep, Bash |
| `blind-reader` | Reads only the task text and checks whether the setter's expected answer can be guessed from it. | none (a gate refuses every call) |
| `clusterer` | Receives judgments with their sources hidden and groups those that point at the same claim. Does not judge correctness. Runs on Sonnet; the other four run on the model of the conversation that starts them. | Read |

## What the definition binds and what the gates bind

A body's `tools:` line can only say **which tools it has**. It cannot say **what it may point them at**. Gates bind that.

| Bound | Where |
|---|---|
| The tools a body has | `tools:` in the definition |
| The blind reader uses no tool at all | gate body-guard |
| No body reads the conversation record | gate body-guard |
| No reviewer starts until the gatekeeper has said yes twice | gate peer-guard |
| The turn does not end until two reviews are compared | gate peer-guard |
| A task text carries no wanted verdict, no other body's judgment, no point at issue for the replicator | gate payload-guard |
| Each review start is counted | gate review-recorder |

A body with only Read can still open the conversation record and see other bodies' judgments. Having or not having a tool cannot keep a reader blind, so a gate does.

## Namespace

Bodies are called with the plugin's namespace (default `maynae`, changed with `MAYNAE_AGENT_NS`; to guard the bodies of two plugins side by side, list both names with a comma). When a product has its own bodies in the same shape, the gates tell them apart by name.

## Tests

`tests/test_agents.ts` checks that the five bodies exist with `name:` matching the file name and that the gatekeeper is bound to output a `VERDICT:` line, among others. The gates' side is checked by `test_gate_body.ts`, `test_gate_peer.ts`, `test_gate_payload.ts` and `test_gate_review-recorder.ts`.
