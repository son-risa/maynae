#!/usr/bin/env bash
# Builds the English site into site/public/ and the Japanese site into site/public/ja/.
# SITE_URL only sets canonical links and the sitemap; links between pages are relative either way.
# The pages are copied to site/.build/ first (site/prepare.mjs) so links that only work on GitHub are fixed.
set -euo pipefail
cd "$(dirname "$0")"

export SITE_URL="${SITE_URL:-https://docs.amate.ai/maynae/}"
export SITE_URL_JA="${SITE_URL%/}/ja/"

node prepare.mjs
rm -rf public
# English first: its build cleans site_dir, which would remove public/ja/.
zensical build --strict -f mkdocs.en.yml
zensical build --strict -f mkdocs.ja.yml
