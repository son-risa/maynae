#!/usr/bin/env bash
# Rebuild dist/claude-code from packages/, then run every test file and print the results as one tap stream.
# The tests read dist/claude-code, so a change made to packages/core reaches them only after the build.
#
# Each file runs on its own (`node --test-reporter=tap FILE`, not `node --test`). Under `node --test` a file that takes
# NODE_TEST_CONTEXT out of its own environment (19 files do, so the tests they start do not report to the outer run) switches
# to the human reporter, and its tests reach the outer tap only as "# ✔ name" comments, which the runner does not read.
# Each file's own "# tests" and "# fail" lines are dropped; one pair with the totals is printed at the end only when every
# file printed its pair. A file that died partway leaves no pair, so the runner reads the whole run as died, not as green.
# A file whose result lines are not as many as its "# tests" (a test that catches stdout can swallow them) is read as died too:
# a test whose name never reaches the tap can neither be tied to a promise nor be seen red.
#
# dist/claude-code を packages/ から組み立て直し、試験の file を全部走らせて、結果を 1 本の tap で出す。
# 試験は dist/claude-code を読むので、packages/core への変更は組み立てた後でないと届かない。
# file は 1 本ずつ走らせる（`node --test` でなく `node --test-reporter=tap FILE`）。`node --test` の下では、自分の環境から
# NODE_TEST_CONTEXT を外す file（19 本。中で起こす試験が外の走行に報告しないように外している）が人向けの書式に切り替わり、
# その試験は「# ✔ 名前」の注釈の行としてしか外の tap に出ず、走らせ役は読まない。
# file ごとの「# tests」「# fail」の行は外し、全部の file がその組を出したときだけ、最後に合計の組を 1 つ出す。
# 途中で死んだ file は組を出さないので、走らせ役は走行全体を died と読む（緑と読まない）。
# 結果の行の数が「# tests」と違う file（標準出力を拾う試験は、その行を飲み込みうる）も died と読む。名前が tap に出ない試験は、
# 約束に結べず、赤も見えない。
#
# The short script (2026-12-12, declared as `slice` in .vicara/ledger/runners.json): `--plan NAME --base BASE --out PLAN` writes the test
# files that hold NAME (read from BASE, a whole run's output, by .vicara/node-slice.mts) and `--from PLAN` runs only those files. Each file's
# output starts with "# file: tests/X.ts" so a whole run's output can be read that way.
# 短い台本（2026-12-12、.vicara/ledger/runners.json の `slice` で宣言）: `--plan 名前 --base 土台 --out 台本` は名前を持つ試験の file を
# 台本に書き（土台＝丸ごとの走行の出力を .vicara/node-slice.mts が読む）、`--from 台本` はその file だけを走らせる。各 file の出力の前に
# 「# file: tests/X.ts」を置き、丸ごとの出力をそう読めるようにする。
set -u
if [ "${1:-}" = "--plan" ]; then exec node .vicara/node-slice.mts "$@"; fi
list=$(ls tests/*.ts)
if [ "${1:-}" = "--from" ]; then list=$(node .vicara/node-slice.mts --files "${2:-}") || exit 2; fi
node adapters/claude-code/build.mjs >/dev/null || exit 2
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
printf '%s\n' $list | xargs -P 6 -I{} sh -c 'env -u NODE_TEST_CONTEXT MAYNAE_LANG=ja node --test-reporter=tap "$1" > "$2/$(basename "$1").tap" 2>&1' _ {} "$out"
tests=0 fail=0 whole=1
for f in "$out"/*.tap; do
  t=$(sed -n 's/^# tests \([0-9][0-9]*\)$/\1/p' "$f" | tail -1)
  x=$(sed -n 's/^# fail \([0-9][0-9]*\)$/\1/p' "$f" | tail -1)
  n=$(grep -c -E '^(not )?ok [0-9]' "$f")
  if [ -z "$t" ] || [ -z "$x" ] || [ "$n" != "$t" ]; then whole=0; echo "# died: $(basename "$f" .tap)"; else tests=$((tests + t)); fail=$((fail + x)); fi
  echo "# file: tests/$(basename "$f" .tap)"
  grep -v -E '^# (tests|suites|pass|fail|cancelled|skipped|todo|duration_ms) ' "$f"
done
if [ "$whole" = 1 ]; then echo "# tests $tests"; echo "# fail $fail"; fi
[ "$whole" = 1 ] && [ "$fail" = 0 ]
