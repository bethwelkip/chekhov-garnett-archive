#!/usr/bin/env bash
set -euo pipefail

BASE_URL="https://www.ibiblio.org/eldritch/ac/jr"
OUT_DIR="${1:-site}"

mkdir -p "$OUT_DIR"

echo "Fetching index page..."
curl -fsSL "$BASE_URL/garnett.htm" -o "$OUT_DIR/garnett.htm"

# Mirror every three-digit story file referenced by the index.
files=$(rg -o 'href="[0-9]{3}\.htm"' "$OUT_DIR/garnett.htm" | rg -o '[0-9]{3}\.htm' | sort -u)
count=$(printf '%s\n' "$files" | sed '/^$/d' | wc -l | tr -d ' ')

echo "Found ${count} story files in index."

printf '%s\n' "$files" | while IFS= read -r f; do
  [ -z "$f" ] && continue
  curl -fsSL "$BASE_URL/$f" -o "$OUT_DIR/$f"
done

echo "Downloaded ${count} stories into $OUT_DIR"
