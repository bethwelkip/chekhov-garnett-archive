# Chekhov Stories Archive (Garnett Layout)

Local archive of the ibiblio Constance Garnett Chekhov collection pages, preserving original relative-link layout.

## What this repo contains

- `site/garnett.htm`: the collection index page
- `site/*.htm`: the linked story pages (three-digit filenames)
- `sync.sh`: re-sync script to fetch/update files from ibiblio
- `SOURCE.md`: source attribution and copyright note

## Sync or refresh files

```bash
./sync.sh
```

Optionally choose a different output directory:

```bash
./sync.sh site
```

## Quick local preview

From this repo root:

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000/site/garnett.htm`.

## Publish to GitHub

```bash
git remote add origin <your-repo-url>
git push -u origin main
```
