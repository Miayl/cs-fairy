# cs-fairy

Cross stitch fairy – a browser-based application that digitizes paper
cross-stitch charts.

## Requirements

- Node.js ≥ 22
- Yarn 1.22 (`yarn --version`)

## Features

- **Projects:** create, open, rename and delete projects; names are unique
  (trimmed, case-insensitive), and colliding imports become `Name (2)`,
  `Name (3)`, …
- **Local-first:** every change is saved immediately to IndexedDB, survives
  reloads and works without any backend.
- **Undo/redo:** buttons and `Ctrl/Cmd+Z` / `Ctrl/Cmd+Shift+Z`, persisted with
  the latest 30 actions per project.
- **Project archives (`.csfairy`):** export/import project state, original
  images and cached rectified images as a versioned ZIP (undo history stays
  local and is not exported). Import
  conflicts offer **Als Kopie importieren** (new IDs) or **Ersetzen** (with a
  second confirmation).
- **Optional Supabase sync:** email/password auth, masked URL and anon key
  inputs with one eye toggle, local-first outbox with offline fallback and
  backoff, last-write-wins sync with tombstones, and a persisted switch
  between **Lokal** and **Supabase** mode; `.csfairy` remains the independent
  backup.
- **Workflow:** freely switchable, repeatable **Bilder**, **Raster**,
  **Zuordnung** and **Markieren** steps; switching steps is local UI-only
  navigation (no undo entry, project update or sync triggered).
- **Images:** import charts and legends via file picker or drag & drop
  (HEIC/HEIF converts to PNG); fullscreen zoom/pan, type switch, reorder and
  remove.
- **Raster:** place, move and reset grid corners with overlay and loupe; edit
  columns/rows with automatic initial suggestion; move/add thick 10-step lines
  with derived thin lines and labels; colorblind-friendly wave, intersection
  and boundary editing; reset and legacy-grid compatibility.
- **Straightening:** non-destructive in-browser **Begradigen** from the grid
  geometry (perspective, waves, intersections, boundary offsets, warp mesh);
  switchable original/straightened views; rectified PNGs are cached in
  IndexedDB and reused across reloads and in Raster, Zuordnung and Markieren.
- **Zuordnung:** assign cells to the active floss (auto-creating flosses),
  reference-based in-browser symbol matching with adjustable threshold,
  candidate review tiles (accept/dismiss, **Alle verwerfen** with trash icon,
  Enter key accepts), a **3/4-Stich** mode for diagonally
  split cells (selectable diagonal, per-triangle assignment, triangle-cropped
  candidates and removal), **Entfernen** mode, right-click removal of any
  assigned cell/triangle (right-drag still pans) and a colorblind-friendly cell
  legend.
- **Floss list (Garne):** add/edit/remove with stitch type, count, brand,
  numbers and blend number; duplicate entries with identical stitch type,
  count, brand, number and blend number are rejected; deleting a floss asks for
  confirmation (including assigned cell count); newly added flosses become
  active immediately; search (including icon name), filters, sorting and reset; icon editor with similarity suggestions,
  259 bundled vector symbols (including bold uppercase letters, a slanted bold
  H, a double-W, filled-triangle arrows, a witch hat and custom symbols).
- **Legend extraction:** select the legend region, brand, stitch type and
  symbol column; in-browser OCR (lazy Tesseract worker) recognizes numbers and
  symbol crops; review new/existing flosses, merge or dismiss candidates,
  inspect recoverable discards, and undo/redo everything.
- **Markieren:** chart view with toggleable grid/straightened overlay; click
  cells to toggle finished marks, right-click a cell on desktop to remove its
  mark (right-drag still pans), use **Flächenmodus** to drag-paint an area or
  **Entfernen** to clear marks by click/drag, click a floss in the sidebar to
  highlight its assigned cells (click it again to deselect; no active floss
  allowed in this step), with colorblind-friendly patterned legend (blue hatch
  for finished marks, vermillion dashed outline for the active floss),
  undo/redo, persistence, archive and sync support.
- **Legend reference panel:** show/hide legends in Zuordnung and Markieren
  in a sticky, zoomable and pannable side panel.

## Future features

- **Raster:** handling cropped partial edge cells and partial cells.
- **PWA/offline app shell:** manifest and service worker.
- **Sync:** optional conflict copies instead of last-write-wins.

## Installation

```bash
yarn install
```

## Development

```bash
yarn dev
```

Starts the dev server with hot reload (by default at
`http://localhost:5173`).

## Supabase cloud sync (optional)

The app works fully local without Supabase. To sync projects between devices:

1. Create a (free) Supabase project, preferably in an EU region.
2. Open the Supabase SQL editor and run [`supabase/schema.sql`](./supabase/schema.sql)
   once. It creates `public.projects`, `public.project_images`, RLS policies for
   both tables and the private `project-images` Storage bucket with per-user
   folder policies.
3. In **Authentication → Providers**, keep **Email** enabled. For private use
   without confirmation mails, disable **Confirm email** (sign-up then logs in
   directly). Leave Sign-ups enabled if you want to create your account in the
   app; otherwise create the user in the Supabase dashboard.
4. In **Project Settings → API**, copy the **Project URL** and the
   **anon/publishable key** (never the service-role/secret key) into the app's
   **Synchronisation** dialog and sign in with email/password.

Optionally copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` /
`VITE_SUPABASE_ANON_KEY` to prefill the dialog on first use. Clearing the config
in the app stores an explicit local opt-out.

How it behaves:

- IndexedDB is always the local source of truth; every save also updates a
  persisted outbox in IndexedDB (`syncOutbox` store). Saving the same project
  repeatedly coalesces to one pending entry; image blobs are queued once.
- Project JSON (without local undo/redo history) and original image blobs are
  pushed to Supabase. Before the upsert, inline image data URLs (symbol icons,
  legend previews) are extracted and gzip-compressed into a content-addressed
  Storage blob under `<userId>/project-assets/<projectId>/<sha256>.json.gz`;
  `project_json` keeps small asset placeholders plus the compressed JSONB
  wrapper (`{ "__csFairyGzip": "<base64>", "__csFairyAssets": "<sha256>" }`).
  Already uploaded asset hashes are remembered locally and not written to
  Storage again. On pull the assets are downloaded and restored, and older
  uncompressed rows remain readable. Pulled/imported projects start with an
  empty local undo history. Images live in the private `project-images` bucket
  under `<userId>/<imageId>.<ext>`; metadata is stored in `project_images`.
  Downloads restore missing local blobs. Rapid local edits are debounced for
  1 s before syncing, no-op upserts (same remote `updated_at` and `revision`)
  are skipped, and the background poll runs every 60 s only while the tab is
  visible.
- When Supabase is unreachable the status button shows **Offline · N ausstehend**
  and the outbox retries with exponential backoff (also on `online`, visibility
  changes, a 60 s visible-tab poll and **Jetzt synchronisieren**). Work in the
  app is never blocked. Authentication uses Supabase email/password sessions.
- Remote changes are pulled on login, start, profile/visibility changes and
  periodically. Conflicts use simple last-write-wins based on the project's
  `updatedAt`; tombstones (`deleted_at`) propagate deletions. Incoming project
  names are made unique with `(2)`, `(3)`, … if they collide locally.
- **Free-tier caveat:** Free projects pause after roughly a week of low
  activity (warning e-mails are sent; data stays and can be resumed in the
  dashboard within the restore window, currently one year). A few sync requests
  per day keep it active; use `.csfairy` exports as independent backups. Paid
  Supabase plans are never paused for inactivity.
- `@supabase/supabase-js` is loaded lazily only when a Supabase config exists,
  so the local-only app keeps its smaller initial bundle. Cached rectified
  images are treated as derived local/archive data and are not uploaded to
  Supabase; another device computes them once and caches them locally.

## Project archive format (`.csfairy`)

Exported projects are ZIP containers (built with `fflate`) with a versioned
manifest and plain JSON/binary entries:

```text
my-project.csfairy
├── manifest.json   # format, formatVersion, appVersion, exportedAt, project summary, entries
├── project.json    # Project state (schemaVersion, grids, flosses, assignments, ...)
├── images/
│   ├── 001-<imageId>.png
│   └── ...
└── rectified/      # optional cached straightened images for the current grid geometry
    └── 001-<imageId>.png
```

- `manifest.json` identifies the container with `format: "cs-fairy-project"` and
  `formatVersion: 1`; `entries.images` lists each image with its archive path,
  MIME type, byte size and optional SHA-256 checksum. `entries.rectifiedImages`
  (optional) lists cached straightened images with `imageId`, `gridKey`
  (`getRectificationKey`), path, size and checksum.
- `project.json` carries the existing `Project.schemaVersion` and is normalized
  and validated on import; unknown or newer format/schema versions are rejected
  with a clear message. Optional fields and extra entries may be added later
  without breaking older readers, while breaking changes bump `formatVersion`.
- `images/…` stores the original image bytes unmodified (no Base64 overhead).
  `rectified/…` stores cached straightened PNGs for the current grid geometry;
  importing restores them so subsequent Raster/Zuordnung/Markieren views reuse
  them without recomputation. Older archives without this optional entry remain
  readable, and older readers ignore the extra files.
- On import, archive paths, sizes and checksums are validated; images, project
  state and rectified cache entries are written atomically, starting with an
  empty local undo history. Legacy archives containing `history.json` remain
  readable (the history is ignored). Importing an existing project ID
  never overwrites silently: the user chooses **Als Kopie importieren** or
  **Ersetzen**, and replacing asks for a second confirmation.
- Undo/redo history is bounded to the latest 30 actions and stored locally
  only; it is not included in `.csfairy` archives or Supabase sync.

## Troubleshooting Supabase sync

- **Table/bucket errors:** rerun [`supabase/schema.sql`](./supabase/schema.sql) in
  the SQL editor; it is idempotent and also grants explicit table permissions.
  If Supabase reports a missing table in the schema cache, reload the API
  schema cache in the dashboard or wait briefly.
- **`new row violates row-level security policy` / `permission denied`:** make
  sure the SQL script ran completely and that Email auth is enabled; signed-in
  users only access rows/files under their own `user_id`/folder.
- **`Bucket not found` / storage 403:** the private bucket `project-images`
  and its storage policies from the SQL script must exist. Do not make the
  bucket public.
- **`Invalid API key` / login errors:** use the Project URL (no `/rest/v1`
  suffix) and the anon/publishable key, never the service-role/secret key.
  For confirmed-email projects either confirm the user, disable confirmation,
  or let the admin auto-confirm the user.
- **`canceling statement due to statement timeout` (Postgres `57014`) on the
  project upsert:** the app extracts inline image data URLs into a separate
  compressed Storage blob and compresses `project_json` before pushing. Rerun
  [`supabase/schema.sql`](./supabase/schema.sql) to drop the legacy
  `history_json` column and raise the `authenticated` role's
  `statement_timeout` from Supabase's 8 s default to 60 s (and reload the
  PostgREST config). If the error persists, check the project's `.csfairy`/JSON
  size; a minimal test project helps isolate a pure network/configuration issue
  from a payload-size issue.
- **Disk IO budget warning / large `pg_stat_statements` totals:** the counters
  are cumulative since the last stats reset and can still show old calls with
  `history_json` or inline data URLs. After rerunning the schema and updating
  the app, reset or filter the stats to a recent interval before judging usage.
  The app keeps history local, moves inline assets to Storage, debounces rapid
  edits (1 s), skips no-op project upserts and polls only every 60 s while the
  tab is visible. The temp-writing function-catalog query comes from the
  Supabase dashboard/AI tooling, not from the app.
- **`Zeitüberschreitung` / „konnte nicht zu Supabase übertragen werden“:** the
  request took longer than the configured timeout (60 s for project/image
  transfers). Check the browser Network tab, whether the Supabase project is
  paused, and how large the project is (many legend preview data URLs can
  make the JSON payload large). A minimal project can help distinguish a
  network/configuration problem from a payload size problem. Project listing
  only requests lightweight metadata and loads `project_json` per project on
  demand, so large project bodies do not weigh down every sync.
- The Sync dialog shows the last Supabase error message (including details and
  hints); browser devtools → Network and Supabase → Logs show the failing
  request.

## Vector symbol curation (development)

Extracted raster symbol icons can be traced into vector candidates, reviewed
locally and added to the custom vector symbol library:

1. In the floss sidebar click the download button **Extrahierte Icons
   exportieren** to download `cs-fairy-extracted-icons.json` (all flosses that
   have an extracted `symbolIcon`, including flosses whose display already uses
   a bundled symbol).
2. Run the vectorizer on that export (or on a folder of PNG/JPG icon crops):

```bash
yarn symbols:vectorize ~/Downloads/cs-fairy-extracted-icons.json --category "Eigene Symbole"
yarn symbols:review
```

`symbols:vectorize` requires Python 3 with `numpy`, `Pillow` and `fontTools`
plus `potrace` on `PATH`. It estimates the paper background from non-ink
pixels, cleans noise/speckles with a relative component filter, smooths the
outline with blur, median and morphological closing/opening, traces each symbol
with smoothed Potrace curves, normalizes it into the 64×64 symbol viewBox and
writes review data to `.symbol-review/` (ignored by git). Open the printed local URL
(`http://127.0.0.1:4318/`), edit names, choose an existing or new category,
mark candidates as accepted or rejected, and click **Akzeptierte übernehmen**
to write them to `src/lib/symbols/custom-symbols.ts`. Each candidate shows a
vector-similarity-based **name suggestion** from the existing symbol library
(e.g. „Pfeil unten links“, „Ungleich“, „Buchstabe N“) that can be applied with
one click. With **Bearbeiten** each
candidate can be refined manually on a 64-scaled canvas: **Entfernen** paints
white to remove bulges, **Zeichnen** paints black freehand and **Linie** draws
straight black lines (adjustable brush size, undo, reset to original).
**Anwenden & neu vektorisieren** re-traces the edited canvas with `potrace`
while preserving the 64 viewBox coordinates; **Original wiederherstellen**
restores the first traced path. The app automatically loads these custom
symbols together with the built-in library. The extracted `symbolIcon` matching
data remains untouched.

## Build & Preview

```bash
yarn build
yarn preview
```

- `yarn build` creates the production files in `dist/`.
- `yarn preview` starts a local server for the built output.

## Checks & Formatting

```bash
yarn check   # TypeScript and Svelte type checking
yarn lint    # lint and format check with Biome
yarn format  # format code with Biome
```

## Tests

```bash
yarn test        # run unit tests once
yarn test:watch  # run unit tests in watch mode
```

### Browser tests

End-to-end tests use Playwright with Firefox:

```bash
yarn playwright install firefox
yarn test:e2e
```

An optional smoke test runs the same flow against an installed Waterfox or
Firefox via geckodriver:

```bash
yarn test:e2e:waterfox
```

The Waterfox script looks for `/opt/waterfox/waterfox`, `waterfox` or `firefox`
and `geckodriver` in `PATH`. Override the binaries with `WATERFOX_BINARY` (or
`FIREFOX_BINARY`) and `GECKODRIVER`. Both browser test commands start the dev
server automatically when it is not already running.

## Documentation

- [`REQUIREMENTS.md`](./REQUIREMENTS.md) – functional requirements (German)
- [`ARCHITECTURE.md`](./ARCHITECTURE.md) – stack and architecture decisions (German)
- [`AGENTS.md`](./AGENTS.md) – working rules (German)
