#!/usr/bin/env bash
# The kit as people get it: one file, in an empty folder, with the browser that is there.
# Build it first: pnpm --filter @flawtrail/theme-kit build
set -e
dist="$(cd "$(dirname "$0")/../dist" && pwd)"
cd "$(mktemp -d)"
cp "$dist"/flawtrail-theme-kit-*.tgz .
kit() { npx --yes ./flawtrail-theme-kit-*.tgz "$@"; }
kit init kelpie --name "Kelpie Pay"
kit check kelpie --visual --sample 5
kit render kelpie --format pdf --out kelpie.pdf
kit render kelpie --format docx --out kelpie.docx
test "$(head -c 4 kelpie.pdf)" = %PDF
