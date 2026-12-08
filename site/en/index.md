# maynae

[日本語](../ja/index.md)

maynae is a set of parts that **make an AI agent keep its working manners**. Manners asked for in words get forgotten in the middle of a long task. maynae turns some of them into hooks (gates), and a machine stops the AI when it does not keep them.

- Version: `0.25.7`
- Harnesses: Claude Code (as a plugin). AMATE next. Others are being looked at ([use cases](use-cases.md))
- Needs: Node.js 22.18 or later. No dependencies, no build step
- License: MIT

## Five parts

| Part | Where | What it does | Page |
|---|---|---|---|
| Gates (hooks) | `plugins/maynae/hooks/` | Run before and after tool calls and at the end of a turn, and stop or add a note when the AI breaks a manner. 25 gates. | [Gates](gates.md) |
| Bodies (subagents) | `plugins/maynae/agents/` | Five subagents for reviewing one point with several reviewers. The definition says which tools a body has; gates bind what it may point them at. | [Bodies](agents.md) |
| Manners (skills) | `plugins/maynae/skills/` | Three procedures for writing, reporting and researching. Also where a gate's stop message points. | [Manners](skills.md) |
| Forwarding tool | `plugins/maynae/send/` | Filters sensitive information out of the gates' audit log for forwarding. | [Forwarding tool](send.md) |
| Tests | `plugins/maynae/tests/` | 29 test files for the gates, bodies, tables and messages. They run on GitHub for every PR. | [Tests and checks](tests.md) |

## Design principles

- **Stop, don't ask.** A manner asked for in words gets forgotten. The ones that matter become gates, which stop a tool call or the end of a turn. A stop always says how to get through.
- **Say who can open each way through.** Most gates have a way through (an allow word). Whether only the person or also the AI can write that word is recorded per gate ([requirements tables](requirements.md)).
- **Do not hide what a gate cannot reach.** The gaps a gate does not see are listed on its page under "out of reach". The Claude Code behaviours a gate relies on are listed one by one as premises.

## Read next

- Install and run: [Get started](get-started.md)
- Add a gate or change settings: [Extending](extending.md)
- One page per gate: [the gate list](../../docs/gates/README.md)
