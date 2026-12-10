# maynae

[日本語](../ja/index.md)

maynae is a set of parts that **make an AI agent keep its working manners**. Manners asked for in words get forgotten in the middle of a long task. maynae turns some of them into hooks (gates), and a machine stops the AI when it does not keep them.

- Version: `0.30.2`
- Harnesses: Claude Code (as a plugin). AMATE next. Others are being looked at ([use cases](use-cases.md))
- Needs: Node.js 22.18 or later. No dependencies, no build step
- License: MIT

## Five parts

| Part | Where | What it does | Page |
|---|---|---|---|
| Gates (hooks) | `packages/core/hooks/` | Run before and after tool calls and at the end of a turn, and stop or add a note when the AI breaks a manner. 25 gates. | [Gates](gates.md) |
| Bodies (subagents) | `packages/bodies/agents/` | Five subagents for reviewing one point with several reviewers. The definition says which tools a body has; gates bind what it may point them at. | [Bodies](agents.md) |
| Manners (skills) | `packages/manners/skills/` | Three procedures for writing, reporting and researching. Also where a gate's stop message points. | [Manners](skills.md) |
| Forwarding tool | `packages/send/` | Filters sensitive information out of the gates' audit log for forwarding. | [Forwarding tool](send.md) |
| Tests | `tests/` | 29 test files for the gates, bodies, tables and messages. They run on GitHub for every PR. | [Tests and checks](tests.md) |

## Design principles

- **Stop, don't ask.** A manner asked for in words gets forgotten. The ones that matter become gates, which stop a tool call or the end of a turn. A stop always says how to get through.
- **Say who can open each way through.** Most gates have a way through (an allow word). Whether only the person or also the AI can write that word is recorded per gate ([requirements tables](requirements.md)).
- **Do not hide what a gate cannot reach.** The gaps a gate does not see are listed on its page under "out of reach". The Claude Code behaviours a gate relies on are listed one by one as premises.

## What it does not do

- **It does not judge whether an answer is right.** Gates look at the shape of a move (saying "none" without checking, saying "all" after cutting the output). Whether the content is right is for people and tests.
- **It does not fix things after a stop.** The agent fixes them. A gate only says what it hit and how to get through.
- **It does not replace the harness's permission settings.** A gate that an allow word the AI can also write gets through is a record, not enforcement ([requirements tables](requirements.md)).
- **It does not send audit logs anywhere by itself.** The send tool stops at making a copy with sensitive information removed. Where it goes is up to the user.

## Status and next steps

- The current version is `0.30.2`, running as a Claude Code plugin.
- Next is the AMATE adapter. After that, the gates split into a judging core and one adapter per harness, so they can reach other harnesses ([design document](../../docs/design/harness-neutral.md)).
- Manners and a gate that cut down stopping to ask at every reversible choice in long work are being tried in-house. They come in after their effect is measured.

## Related products

- **AMATE**: an AI harness for business work. It is planned to ship with maynae (not yet). The next adapter maynae gets is AMATE's (see "Status and next steps" above).
- **AMATE app**: the window for asking AMATE's AI from an iPhone or a Mac ([docs](https://docs.amate.ai/apple/)). maynae works on the AMATE side, so nothing goes into the app.
- **rust-idp**: an OpenID Connect provider and WebAuthn/FIDO2 server written in Rust ([docs](https://docs.amate.ai/idp/)). The AI sessions that develop it run under maynae's gates.
- **req-tools**: rules and tools for writing requirement lists, including non-functional requirements. It is a separate product and does not need maynae.

## Read next

- Install and run: [Get started](get-started.md)
- Add a gate or change settings: [Extending](extending.md)
- One page per gate: [the gate list](../../docs/gates/README.md)
