# Get started

[日本語](../ja/get-started.md)

## Needs

- Claude Code
- Node.js 22.18 or later (runs `.ts` and `.mts` directly). No dependencies, no build step.

## Install

In Claude Code:

```
/plugin marketplace add son-risa/maynae
/plugin install maynae@maynae
```

Restart Claude Code afterwards. The gates, bodies and manners come in together.

## See that it runs

Each gate writes one JSON line to the audit log (the decision log) per decision.

```
tail -n 5 ~/.local/state/maynae/guard.jsonl
```

`MAYNAE_STATE_DIR` moves it. Without it, `$XDG_STATE_HOME/maynae`, else `~/.local/state/maynae`.

## Watch before stopping

If you do not want to be stopped right away, set an end date. Until then the gates only record.

```
export MAYNAE_OBSERVE=2027-01-31          # every gate only records until this day
export MAYNAE_OBSERVE_GATES=2027-01-31:push-guard,pr-guard   # only the named gates
```

A value without a valid date makes the gates stop as usual, so they never stay off silently.

## Language of the gate messages

Stop messages come in Japanese and English. `MAYNAE_LANG` (`ja` or `en`) decides, then `LC_ALL`, `LC_MESSAGES` and `LANG`; with none, English.

To keep the replies themselves in Japanese, `MAYNAE_REPLY_LANG=ja` turns on lang-guard.

## Per-repo settings

A `maynae.json` at the root of a repo makes these gates stricter there.

| Key | Gate | Meaning |
|---|---|---|
| (the file alone) | branch-guard | Stops commits on `main` and `master`. |
| `"ci"` | push-guard | Stops a `git push` without a mark that local CI passed on the current contents. |
| `"review": {"required": true}` | pr-guard | Stops landing a PR without a reading record. |

## When a gate stops you

The stop message says what matched and how to get through. Many gates have a way through (an allow word); whether only the person or also the AI can write it differs per gate. See "way through" on each gate's page ([the gate list](../../docs/gates/README.md)).
