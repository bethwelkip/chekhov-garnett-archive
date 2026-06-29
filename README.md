# Chekhov Stories Archive

Reading-first static site built from the local Chekhov archive. The original mirrored HTML remains in
`site/`, while the generated reader UI lives at the repo root and is rebuilt from modular data files.

## Included

- Core Garnett set: `site/garnett.htm` + `site/001.htm` ... `site/201.htm`
- Additional ibiblio Chekhov story pages (non-play list from `site/chekhov.html`)
- Reminiscences/conversations: `site/gorky.htm`, `site/kuprin.htm`, `site/bunin.htm`
- Quotes/essays hubs from provided archives in `site/resources/`
- External-link closure mirror (Wayback-first) in `site/closure/`
- Supplemental non-Chekhov page: `site/oblomov.htm`
- Local navigation page: `site/library.html`

## Build the Reader

```bash
node scripts/build-reader.mjs
```

This regenerates:

- `index.html`
- `stories/`
- `archive/`
- `resources/`
- `assets/`
- `data/`

The raw source archive under `site/` is left intact and can still be inspected directly.

## Local read

```bash
python3 -m http.server 8000
```

Open:

- `http://localhost:8000/`
- `http://localhost:8000/stories/index.html`
- `http://localhost:8000/archive/index.html`
- `http://localhost:8000/resources/index.html`

Raw archive pages are still available, for example:

- `http://localhost:8000/site/library.html`
- `http://localhost:8000/site/closure/index.html`

## External Link Closure Mirror

- Build/rebuild mirror from extracted targets: `scripts/mirror_external_sources.sh`
- Retry unresolved captures only: `scripts/backfill_missing_closure.sh`
- Source-page outbound links are stripped in `site/closure/pages/*.html`

## Refresh core 201 mirror

```bash
./sync.sh
```

## Source attribution

See `SOURCE.md` and `CATALOG.md`.
