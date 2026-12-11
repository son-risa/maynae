#!/usr/bin/env bash
# Rebuild dist/claude-code from packages/, then run every test and print the results as tap.
# The tests read dist/claude-code, so a change made to packages/core reaches them only after the build.
# dist/claude-code を packages/ から組み立て直し、試験を全部走らせて結果を tap で出す。
# 試験は dist/claude-code を読むので、packages/core への変更は組み立てた後でないと届かない。
set -u
node adapters/claude-code/build.mjs >/dev/null || exit 2
exec env -u NODE_TEST_CONTEXT MAYNAE_LANG=ja node --test --test-reporter=tap tests/*.ts
