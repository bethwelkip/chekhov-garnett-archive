#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
TARGETS_TSV="${1:-/tmp/chekhov_external_targets.tsv}"
OUT_DIR="$ROOT_DIR/site/closure"
RAW_DIR="$OUT_DIR/raw"
PAGES_DIR="$OUT_DIR/pages"
INDEX_HTML="$OUT_DIR/index.html"
MANIFEST="$OUT_DIR/manifest.tsv"

mkdir -p "$OUT_DIR" "$RAW_DIR" "$PAGES_DIR"
: > "$MANIFEST"
printf "id\tcategory\ttitle\toriginal_url\tsource\tsnapshot_ts\tlocal_page\tfetch_status\n" > "$MANIFEST"

if [ ! -f "$TARGETS_TSV" ]; then
  echo "Missing targets file: $TARGETS_TSV" >&2
  exit 1
fi

is_bad_capture() {
  local f="$1"
  rg -qi 'HTTP Error 404|404 Not Found|Wayback Machine has not archived|cannot be displayed|Forbidden|Access Denied|No results|Page not found|Domain.*for sale|parking page' "$f"
}

sanitize_html() {
  local in="$1" out="$2"
  perl -0777 -pe '
    s/<script\b[^>]*>.*?<\/script>//gis;
    s/<style\b[^>]*>.*?<\/style>//gis;
    s/<a\b[^>]*>(.*?)<\/a>/$1/gis;
    s/\s(?:href|src|action)=(["\x27])[^"\x27]*\1//gis;
  ' "$in" > "$out"
}

n=0
while IFS=$'\t' read -r category title url; do
  [ -z "${url:-}" ] && continue
  n=$((n + 1))
  id=$(printf "%03d" "$n")
  safe_title=$(printf "%s" "$title" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9]+/-/g; s/^-+//; s/-+$//; s/-+/-/g')
  [ -z "$safe_title" ] && safe_title="untitled"

  base_url="${url%%#*}"
  raw_file="$RAW_DIR/${id}-${category}-${safe_title}.html"
  page_file="$PAGES_DIR/${id}-${category}-${safe_title}.html"
  page_rel="pages/$(basename "$page_file")"

  source="none"
  snapshot_ts="-"
  fetch_status="missing"
  got=0

  # Wayback-first: iterate captures until a non-error HTML page is found.
  cdx=$(curl -fsSLG 'https://web.archive.org/cdx/search/cdx' \
    --data-urlencode "url=$base_url" \
    --data 'output=txt' \
    --data 'fl=timestamp,statuscode,mimetype' \
    --data 'filter=mimetype:text/html' \
    --data 'limit=20' \
    --data 'sort=ascending' || true)

  if [ -n "$cdx" ]; then
    while IFS=' ' read -r ts sc mt; do
      [ -z "${ts:-}" ] && continue
      tmp=$(mktemp)
      http_code=$(curl -L --max-time 30 -sS -w '%{http_code}' "https://web.archive.org/web/${ts}id_/${base_url}" -o "$tmp" || true)
      if [ "$http_code" = "200" ] && [ "$(wc -c < "$tmp" | tr -d ' ')" -gt 500 ] && ! is_bad_capture "$tmp"; then
        mv "$tmp" "$raw_file"
        source="wayback"
        snapshot_ts="$ts"
        fetch_status="ok"
        got=1
        break
      fi
      rm -f "$tmp"
    done <<< "$cdx"
  fi

  # Fallback to live URL when Wayback does not provide a usable capture.
  if [ "$got" -eq 0 ]; then
    tmp=$(mktemp)
    http_code=$(curl -L --max-time 30 -sS -w '%{http_code}' "$base_url" -o "$tmp" || true)
    if [ "$http_code" = "200" ] && [ "$(wc -c < "$tmp" | tr -d ' ')" -gt 500 ] && ! is_bad_capture "$tmp"; then
      mv "$tmp" "$raw_file"
      source="live"
      snapshot_ts="-"
      fetch_status="ok"
      got=1
    else
      rm -f "$tmp"
    fi
  fi

  if [ "$got" -eq 1 ]; then
    sanitize_html "$raw_file" "$page_file"
  else
    cat > "$page_file" <<HTML
<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><title>Capture Unavailable</title></head>
<body>
<h1>Capture Unavailable</h1>
<p>This source could not be recovered from Wayback or live host at mirror time.</p>
<p>Title: ${title}</p>
<p>Original URL: <code>${base_url}</code></p>
</body></html>
HTML
  fi

  printf "%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n" \
    "$id" "$category" "$title" "$url" "$source" "$snapshot_ts" "$page_rel" "$fetch_status" >> "$MANIFEST"

  printf "[%s/??] %s | %s | %s\n" "$id" "$category" "$title" "$fetch_status"
done < "$TARGETS_TSV"

{
  cat <<'HTML'
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>External Sources Closure Archive</title>
  <style>
    body { font-family: Georgia, "Times New Roman", serif; margin: 2rem auto; max-width: 980px; line-height: 1.45; padding: 0 1rem; }
    table { width: 100%; border-collapse: collapse; margin-top: 1rem; }
    th, td { border: 1px solid #ddd; padding: 0.5rem; vertical-align: top; font-size: 0.95rem; }
    th { background: #f4f4f4; text-align: left; }
    code { background: #f3f3f3; padding: 0.1rem 0.25rem; border-radius: 4px; }
  </style>
</head>
<body>
  <h1>External Sources Closure Archive</h1>
  <p>Local copies mirrored from story/essay/quote links. Outbound links in source pages were removed in copied pages for closure.</p>
  <table>
    <thead>
      <tr>
        <th>#</th>
        <th>Category</th>
        <th>Title</th>
        <th>Local Copy</th>
        <th>Source</th>
        <th>Snapshot Timestamp</th>
        <th>Status</th>
      </tr>
    </thead>
    <tbody>
HTML

  awk -F '\t' 'NR>1 {
    printf "      <tr><td>%s</td><td>%s</td><td>%s</td><td><a href=\"%s\">open</a></td><td>%s</td><td><code>%s</code></td><td>%s</td></tr>\n", $1, $2, $3, $7, $5, $6, $8
  }' "$MANIFEST"

  cat <<'HTML'
    </tbody>
  </table>
</body>
</html>
HTML
} > "$INDEX_HTML"

awk -F '\t' 'NR>1{t++; if($8=="ok")ok++; if($8=="missing")ms++; if($5=="wayback")wb++; if($5=="live")lv++;} END{printf("total=%d ok=%d missing=%d wayback=%d live=%d\n", t, ok, ms, wb, lv)}' "$MANIFEST"
