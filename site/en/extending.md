# Extending

[日本語](../ja/extending.md)

## Add a gate

1. Put the gate script (`.mts`) in `packages/core/hooks/`. It reads the hook JSON on stdin and writes its answer and its audit-log line with the shared parts (`hooks/lib/gate.mts`).
2. Add one line under the event in `hooks/registry.json`.

   ```json
   "Stop": [{ "script": "my-guard.mts", "role": "判定" }]
   ```

   For the tool events, give the tool name as `"matcher": "Bash"` (several with `|`). `role` is one of 判定 (decide), 書き換える (rewrite), 溜める (store), 添える (note), 数える (count).
3. Add the stop message to `packages/core/data/gate_messages.json` as a Japanese/English pair.
4. Add a stopping test and a passing test of the same shape (a negative control) in `tests/test_gate_<gate>.ts`.
5. Add one row per condition to the rules table of the [requirements tables](requirements.md) (`docs/requirements/data/rules.json`). `test_requirements_data.ts` turns red for a wired gate without a rule row.
6. Write the gate's page in `docs/gates/<gate>.md` and `<gate>_ja.md`.

No restart of Claude Code is needed; the entry point reads `registry.json` on every call.

## Add a field's words

hearsay-guard and intent-guard take words for a field from a words file.

```json
{"intent_control": ["golden file"], "count_nouns": ["scenarios"]}
```

- `intent_control`: words intent-guard counts as "went to look at a test, a spec or a control".
- `count_nouns`: nouns hearsay-guard reads. "All N <noun>" is read as stating a denominator, and "no <noun> is left" as a claim.

Inside a repo, the nearest words file up to the root applies. To apply one outside any repo, point `MAYNAE_WORDS_FILE` at it. A file that cannot be read is not ignored; it stops the end of the turn.

## Build maynae into a product under another name

| Variable | Meaning |
|---|---|
| `MAYNAE_BRAND` | The name at the head of gate notes (default `maynae`). |
| `MAYNAE_AGENT_NS` | The bodies' namespaces, separated by commas (default `maynae`). |
| `MAYNAE_CONFIG_NAMES` | More file names that, like `maynae.json`, mark a repo the gates bind (comma-separated). |
| `MAYNAE_HEARSAY_SOURCES` | More source names hearsay-guard treats like another session. |
| `MAYNAE_REVIEW_DEFAULT` | `1` makes pr-guard stop by default. |

Every setting is in the settings table (`settings.json`) of the [requirements tables](requirements.md).

## Other harnesses (planned)

Today the gates are written in Claude Code's hook shape. The plan to split a decision core from per-harness adapters is in [Use cases](use-cases.md).
