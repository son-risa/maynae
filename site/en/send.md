# Masking tool

[日本語](../ja/send.md)

`packages/send/mask_log.ts` makes a copy of the gates' audit log (the decision log) on your own machine, with sensitive information removed. **This tool sends nothing.** Whether to send the copy anywhere, and how, is up to you.

```
node packages/send/mask_log.ts IN OUT [--day YYYY-MM-DD] [--fields F] [--site S] [--salt S]
```

It runs on plain node with no dependencies. Copying only `mask_log.ts` and `fields.json` to another machine is enough.

## How it filters

**Only fields on a list are written.** A field not on the list is not blanked; it is never taken out in the first place. The list (`send/fields.json`) gives each field one kind.

| Kind | What | How it is written |
|---|---|---|
| time | a timestamp | Kept to the minute. Dropped if not a timestamp. |
| A | a fixed word (event names, decisions) | Values on the list are kept; others become `other`. |
| B | a number | A value that is not a number drops the field. |
| C | an identifier | A salted hash (a pseudonym). The same value gives the same pseudonym; it cannot be turned back. |
| ver | a gate version | Written as is when it is a commit (7 to 40 lowercase hex) or `v` and a version such as `v0.32.0`; dropped otherwise. A released version is public, but the gate reads HEAD as it is, so the head of a local commit that was never pushed is sent too. |
| D | free text | Never written. It is on the list only to show it was looked at and left out on purpose. |

## This machine's own rules

`~/.config/maynae/send.json` (moved with `MAYNAE_SEND_CONFIG` or `--site`) can hold this machine's own rules.

```json
{"drop": ["tool"], "hash": ["rule"]}
```

- `drop`: do not write these fields.
- `hash`: turn an A, B or ver field into a pseudonym (C).
- **They can only make the output smaller.** Any other key stops the run and writes nothing, so a typo never sends too much.

## Salt

The salt for pseudonyms is made on first use at `<state>/send-salt` by default (32 random bytes, mode 600). It is never printed and never written to the output. A new salt gives new pseudonyms for the same values.

## What it prints

Counts only, never values: rows read and written, lines that were not JSON, dropped field names with counts, values turned into `other`, and values dropped because they were not numbers.

`--day` writes one day only, matching the start of the `at` string as written (no time-zone conversion).

## Tests

The masking-tool part of `test_smoke.ts` checks that:

- no made-up secret and not the salt reaches the output or the screen;
- the same value gets the same pseudonym, and a new salt gives a new one;
- this machine's rules only drop or hash, and any other key stops with nothing written;
- the decision names on the list match what the gates declare, and every field the gates wrote during the test is on the list.
