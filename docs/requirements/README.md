# Requirements of maynae

[日本語](README_ja.md)

maynae is not an ordinary program. It is a set of gates that Claude Code runs at its hook events, so what it can guarantee rests on what Claude Code shows a hook, what a hook can do, and when it runs. These tables write that down in layers, read top to bottom:

| layer | file | what one row is |
|---|---|---|
| 1. Premises | `data/premises.json` | One property of Claude Code that the gates rely on: what is seen, what can be done, when, how agents work, what is out of reach, what happens when something breaks. Each has its basis (docs, observation, test) and what breaks if it stops holding. |
| 2. Mechanisms | `data/mechanisms.json` | Which gate runs at which hook event and for which tool, and which agents exist with which tools. **Generated** from `hooks/hooks.json`, `hooks/registry.json`, `hooks/dispatch.mts` (an event it runs under another event's gates, such as a failed tool) and `agents/` by `gen-mechanisms.mjs`; never edited by hand. |
| 3. Decision rules | `data/rules.json` | One condition of one gate: when it applies, what the gate does (stop / tell / pass / record only), and who can open the way out (the person's own words, words Claude can write, a subagent, another session, or nobody). |
| 4. Requirement details | `data/details.json` | One requirement in prose, with `from` naming the gate, the rules and the premises it stands on. |
| 5. Gate pages | `../gates/` | One page per gate: what it does, the premises it relies on, and what it cannot reach. |

Other lists: `settings.json` (every setting and file the gates read), `external.json` (what the gates talk to), `dmodel.json` (where state is kept), `steps.json` (the work flows the gates sit in), `config.json` (notes on what is not covered, such as screens).

## How the tables stay true

`tests/test_requirements_data.ts` checks, on every test run:

- the mechanisms table equals what the wiring says;
- every gate in the wiring has at least one decision rule, and every rule names a gate that is wired;
- every premise id, rule id and gate named anywhere in the tables or gate pages exists;
- every place has a mark, and the text of each mark is in its file exactly once;
- every file under `packages/`, `adapters/` and `tests/` that the tables cite exists.

`drift.ts` of req-tools also runs in CI on the whole ledger, with the settings in `.vicara/drift.json`: every test the ledger or a promise names must have run under exactly that name, every target's text must be in its file once, and the number of tests the ledger does not name must not go over the cap in `unboundMax`. The cap is 0, so a new test that is not in the ledger turns CI red. To add a test, name it in `.vicara/ledger/tests.json` and tie it to a promise: with a target, or, when no target aims at it, by adding its number to that promise in `.vicara/ledger/bindings.json`. Read the test before you tie it: breaking what the promise says must be able to turn it red. A test that states no promise goes into `.vicara/ledger/unbound.json` with its reason. `tests/test_requirements_data.ts` checks that every test the ledger names is tied to a promise in force.

`drift.ts --pr` of req-tools runs in CI on every pull request, with the settings in `.vicara/follow.json`. When a gate's code changed, the same pull request must also change a promise in `.vicara/ledger/`, that gate's rule or requirement detail, and both of its pages; a shared part (`hooks/lib/`, the entry point, the wiring) needs the same three, for any gate. It checks that they changed, not that they say the right thing: that is the reviewer's to read. It does not look at `gate_messages.json`, so a change to the wording alone passes.

It also looks the other way round (`textNeedsCode`): when the text of a promise in force changed but none of the files its targets point at did, CI turns red. If only the wording was put better, say so in a commit message, with a reason of 10 characters or more: `No-Change: <promise number> code: <reason>`. A promise with no target is not looked at.

CI also runs mutation tests on every pull request, on the targets that pull request concerns: those in a file it changed, those it added or rewrote, those whose test now has another name, and those whose test sits in a test file it changed. Targets it deleted are not looked at. `.vicara/node-slice.mts --pick` chooses them. If a test stays green while its code is broken, the required check `test` turns red. This is what finds a test whose body was taken out, marked `todo` or not: run alone, it still passes. When the targets cannot be told, the check is red too. A target for a rule that works on macOS only is left out when a hash of its content and the reason are written in that same file, and only then; once rewritten, it is applied again. `mutation.yml` runs once a day, at night in Japan, and decides what to run: every target when many changed or when the last full run is 7 days old and one changed, only the ones changed since its last green daily run, or nothing. Started by hand, it runs every target. In a full run a macOS runner judges the targets left out on Linux, so every target is judged once. A merge to main does not start it. When it cannot decide, or a target stays green, that run is red. After a full run it opens a pull request that brings the results into the ledger. Its checks start when someone with write access presses "Approve workflows to run" on its page, and a person merges it.

Change a gate in this order: the requirement, the promise, a test that turns red, the code, the pages. If the behaviour stays the same, say so in a commit message, with a reason of 10 characters or more:

```
No-Change: <gate|shared> <promise|requirement|page|all>: <reason>
```

A place in the tables (`at`, `reg`, `reader` and the like, "file:line") is made from the mark beside it: `at_mark` and the like hold the file and a text that is in it exactly once. When you change that text in the code, the test turns red; put the new text in the mark and run `places.ts --config docs/requirements/data/links.json --root .` of req-tools, which writes the line numbers again. The test does not check that a number is today's; `places.ts --check` does, and CI runs it: a change that moves a marked line needs `places.ts` run again in the same pull request. It also turns red when the layout of the file (indent 1, one newline at the end) is not what `places.ts` writes. Line numbers inside sentences (`why`, `doubt`) are where the text was read when it was written, and nothing checks them.

`data/links.json` is the setting of `links.ts` of req-tools, which counts holes. A hole is a row that no requirement detail names in `from`, either itself or through a decision row it is tied to, or a gate none of whose rows has a requirement detail (a row and its gate can both be counted). `holesMax` is the number there today; lower it as holes are closed, never raise it. CI runs `links.ts --holes` and turns red when there are more holes than that, and `links.ts --places`, which turns red when a place does not exist. Put a rule's id (`R-`) in `from` only when the detail states both the condition and what the gate does; being the same gate or the same topic is not enough.

## What these tables do not say

A premise marked `unverified` in its basis was inferred from how the gates use it, not read in Claude Code's documentation. The gate pages mark statements that were not checked against the code.
