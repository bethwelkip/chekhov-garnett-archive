#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
MANIFEST="$ROOT_DIR/site/closure/manifest.tsv"
TMP_OUT="/tmp/closure_manifest_retry.tsv"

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

printf "id\tcategory\ttitle\toriginal_url\tsource\tsnapshot_ts\tlocal_page\tfetch_status\n" > "$TMP_OUT"

while IFS=$'\t' read -r id category title original_url source snapshot_ts local_page fetch_status; do
  if [ "$id" = "id" ]; then
    continue
  fi

  if [ "$fetch_status" != "missing" ]; then
    printf "%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n" "$id" "$category" "$title" "$original_url" "$source" "$snapshot_ts" "$local_page" "$fetch_status" >> "$TMP_OUT"
    continue
  fi

  base_url="${original_url%%#*}"
  raw_path="$ROOT_DIR/site/closure/raw/$(basename "$local_page")"
  page_path="$ROOT_DIR/site/closure/$local_page"

  recovered=0
  cdx=""
  for _try in 1 2 3; do
    cdx=$(curl -fsSLG 'https://web.archive.org/cdx/search/cdx' \
      --data-urlencode "url=$base_url" \
      --data 'output=txt' \
      --data 'fl=timestamp,statuscode,mimetype' \
      --data 'filter=mimetype:text/html' \
      --data 'limit=25' \
      --data 'sort=descending' || true)
    [ -n "$cdx" ] && break
    sleep 1
  done

  if [ -n "$cdx" ]; then
    while IFS=' ' read -r ts sc mt; do
      [ -z "${ts:-}" ] && continue
      tmp=$(mktemp)
      http_code=""
      for _ftry in 1 2; do
        http_code=$(curl -L --max-time 20 -sS -w '%{http_code}' "https://web.archive.org/web/${ts}id_/${base_url}" -o "$tmp" || true)
        [ "$http_code" = "200" ] && break
      done
      if [ "$http_code" = "200" ] && [ "$(wc -c < "$tmp" | tr -d ' ')" -gt 500 ] && ! is_bad_capture "$tmp"; then
        mv "$tmp" "$raw_path"
        sanitize_html "$raw_path" "$page_path"
        source="wayback-retry"
        snapshot_ts="$ts"
        fetch_status="ok"
        recovered=1
        break
      fi
      rm -f "$tmp"
    done <<< "$cdx"
  fi

  if [ "$recovered" -eq 1 ]; then
    echo "recovered: $id $title"
  else
    echo "still-missing: $id $title"
  fi

  printf "%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n" "$id" "$category" "$title" "$original_url" "$source" "$snapshot_ts" "$local_page" "$fetch_status" >> "$TMP_OUT"
done < "$MANIFEST"

mv "$TMP_OUT" "$MANIFEST"
awk -F '\t' 'NR>1{t++; if($8=="ok")ok++; if($8=="missing")ms++; if($5=="wayback-retry")r++;} END{printf("total=%d ok=%d missing=%d recovered_by_retry=%d\n", t, ok, ms, r)}' "$MANIFEST"
