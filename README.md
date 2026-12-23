# cs-fairy

Cross stitch fairy – a browser-based application that digitizes paper
cross-stitch charts.

## Requirements

- Node.js ≥ 22
- Yarn 1.22 (`yarn --version`)

## Current status

- Projects can be created, opened, renamed and deleted.
  Project names are unique (trimmed, case-insensitive): creating or renaming a
  project to an existing name is rejected with a message. When an imported
  project's name already exists, it is automatically adjusted with `(2)`,
  `(3)`, … depending on the copies already present.
- Every change is saved locally in IndexedDB and survives a reload.
- Undo/redo is available as buttons and keyboard shortcuts (`Ctrl/Cmd+Z`,
  `Ctrl/Cmd+Shift+Z`); the history is persisted locally as well and keeps the
  latest 30 actions per project.
- Projects can be exported as a single `.csfairy` file and imported on another
  device without sync. The archive contains the project state, all original
  image blobs and the undo/redo history (latest 30 actions) in a versioned ZIP
  container. If the imported project ID already exists locally, a dialog offers
  **Als Kopie importieren** (new project and image IDs, history preserved) or
  **Ersetzen**; replacing requires a second explicit confirmation because it
  permanently deletes the local project, its images and history. Imported
  projects with a colliding name are renamed to `Name (2)`, `Name (3)`, ….
- **Optional Supabase cloud sync:** configure a Supabase project URL and
  anon/publishable key plus email/password login (registration included). The
  app stays local-first: every input saves immediately in IndexedDB and an
  outbox queues snapshot/history/image sync. If Supabase is unreachable or
  paused, editing continues locally, the status button shows queued changes and
  retries use backoff; when the backend returns, pending work and remote
  changes are reconciled automatically (images are content-addressed and
  downloaded on demand). Local-only mode works without any configuration. The
  header status button in the project overview and editor opens the sync
  settings; `.csfairy` remains the independent backup format.
  In the sync dialog the **Speichermodus** can be switched between **Lokal** and
  **Supabase** at any time. Switching to local keeps credentials, session and
  pending outbox entries; local edits continue to queue and are pushed when
  switching back to Supabase. The choice is persisted locally
  (`cs-fairy.sync-mode`); with a stored Supabase config the default is
  Supabase, without config local-only.
- The process steps in the UI are **Bilder**, **Raster**, **Zuordnung** and
  **Markieren**; they are freely switchable and repeatable.
- **Raster** currently supports:
  - Setting, moving, resetting and magnifying the four grid corners with a
    toggleable overlay; grid lines, handles and labels are rendered as SVG and
    interacted with via pointer/keyboard events.
  - Raster dimensions with **Spalten** before **Zeilen**, each with a dedicated
    column/row icon and orientation tooltip. Changing the size resets the
    thick lines to the default 10-step positions.
  - Automatic initial column/row suggestion from the chart image after the four
    grid corners are placed: the rectified grid region is analyzed for regular
    grid lines (robust against symbols inside cells), the suggestion is shown
    with its column/row counts, applied automatically only to an untouched
    10×10 grid, and can always be applied manually or adjusted in the fields.
  - Continuously movable thick 10-step grid lines, including adding and
    removing vertical/horizontal thick lines (toolbar order: **Horizontal**,
    **Vertikal**).
  - Inner thick line labels outside the grid showing whole-number cell
    counts: above vertical lines, left of horizontal lines. Thin grid lines
    redistribute proportionally between the outer border and manually moved
    thick lines; each block's whole-number cell count is derived from the
    nearest cell boundary of its geometric position, with small systematic
    drift snapped to the usual 10-cell block steps, so mixed block sizes
    (for example a 3-row edge block followed by 10-row blocks) keep consistent
    thin-line counts and labels, and lines are clipped to the deformed outer
    frame (including boundary offsets and waves).
  - Two color-coded editing layers with a colorblind-friendly Okabe-Ito
    palette, one visible at a time (last choice stored locally): blue local
    wave handles on clicked thick lines or on the outer border blocks
    (double-click removes one; border waves stay within their 10-step block)
    and vermillion handles for shared thick-line intersections plus free
    boundary endpoint nodes. Boundary movement bends connected thick lines and
    the outer border.
  - Non-destructive image straightening (**Begradigen**): the chart image is
    rectified in-browser on a Canvas from the current grid geometry —
    perspective corners, moved thick lines, local waves, curves, intersection
    shifts, boundary offsets/waves and the warp mesh — while the original
    image blob remains untouched. The straightened view uses a uniform grid
    and is read-only in Raster; later steps also show the straightened chart.
    A view toggle switches between the editable **Originalansicht** and the
    cached **Begradigte Ansicht** without recalculating unchanged geometry.
    The generated rectified PNG is cached persistently in IndexedDB
    (`rectifiedImages`, keyed by image ID with its grid geometry key) and is
    reused without recomputation across reloads and in **Raster**,
    **Zuordnung** and **Markieren**; an in-memory LRU cache keeps view
    switches instant. Only changed grid geometry or a missing cache triggers a
    new calculation.
  - Reset clears waves, curves, intersections, boundary offsets/waves and the
    legacy 3×3 warp mesh. Older stored mesh/curve data is still loaded,
    rendered and normalized for compatibility.
  - Toggleable overlay and magnification loupe while placing corners or
    aligning lines; thin and thick grid lines get bolder with zoom (up to a
    capped stroke width) so they stay clearly visible against the enlarged
    chart. Keyboard and pointer editing remain available on the original view.
  - **Zuordnung** works on the rectified chart with a uniform cell grid:
    clicking a cell assigns it to the active floss (selecting/bolding flosses in
    the sidebar); clicking without an existing floss creates one automatically.
    The first assigned cell's symbol crop is saved as the floss icon. Every
    manually clicked cell becomes a recognition reference of its own, so
    additional manual clicks run recognition for their symbols too and the
    candidate list is the union of matches across all manual references.
    Similar cells are found in-browser by normalized cell-patch comparison and
    shown as dashed candidates; the adjustable similarity threshold (default
    80 %, saved in the project) controls matching. After clicking a reference
    cell, the candidate dialog opens automatically whenever candidates are
    found. If no candidates are found, the dialog stays closed and the main view
    shows **Keine Kandidaten gefunden.** Candidates are reviewed only
    in the separate dialog as a grid of symbol tiles: tapping a tile marks it
    for dismissal, and one general accept button accepts all unmarked
    candidates while dismissing the marked ones; the main view also offers
    **Kandidaten ansehen** (to reopen the dialog) and the **Entfernen** mode for
    assigned cells.
    Assigned cells of other flosses stay visible while a floss is active, with
    a color legend in a colorblind-friendly Okabe-Ito-based palette: blue
    (solid outline) = active floss, reddish purple (solid outline) = other
    flosses, vermillion (dashed outline) = candidates. Manually adding further
    cells to the active floss stays possible in the main view.
    The **Entfernen** mode removes clicked assigned cells from the active
    floss again (including their recognition reference); removed cells can
    reappear as candidates for the remaining references.
- **Garne aus Legendenbild extrahieren (Key legend extraction):** The floss sidebar opens a dialog for extracting
  flosses from a key image. Drag a rectangle around the legend table, choose
  one brand per scan, a default stitch type (Cross, editable per candidate
  before accepting) and whether the symbol column is left or right. The
  selected photo region is kept at natural resolution (no resampling for
  typical photos), deskewed when needed and table lines are removed. For
  boxed symbols the in-browser detector locates the square symbol cells across
  multiple columns/panels (line-segment rectangle detection), crops each
  adjacent number cell, cleans noise components and runs two numeric OCR
  passes (single block + sparse text, digit/plus whitelist) whose readings are
  reconciled; a per-box single-line pass catches common 6/0 confusions.
  Box sizes are grouped by total area so text loops do not hide the real
  symbol boxes, and boxes are ordered row by row from left to right so both
  columns/right-hand panels are recognized in reading order. Unboxed clean
  legends use a fallback line parser. OCR runs
  locally in a Web Worker (Tesseract.js is lazy-loaded; the model is fetched on
  the first scan). The key preview supports zoom (buttons, wheel,
  double-click), panning (right-drag/two-finger drag) and rectangular legend
  region selection. Each row yields a number, an optional second blend number
  and a cropped
  symbol icon. Candidates are reviewed in two separate sections: **Neue
  Garne** can be accepted/dismissed, with numbers, blend number and stitch
  type editable first; **Bereits vorhanden** matches existing flosses by
  brand + number set and/or symbol icon similarity; icon features are
  normalized to the symbol's ink bounding box so the same symbol cropped from
  a chart cell and from a key legend still matches despite different margins,
  scale or background. Merging fills missing
  numbers/brand; adding or replacing a symbol icon requires explicit
  checkbox confirmation. Detected symbol boxes that the recognition could not
  assign a number to are not silently lost: they appear under **Automatisch
  verworfen** as larger row previews (symbol + number field) with the discard
  reason, while manually dismissed candidates are listed with their preview
  and metadata. Clicking a preview opens a detail view with a large image and
  all available data. Dismissed candidates stay suppressed on rescan, but can
  be removed from the dismissed list (also from the detail view) so the next
  scan offers them again. Candidates, discards, edits, acceptances, merges and
  dismissals are undoable and persisted.
- **Markieren** currently shows the chart with the toggleable grid/straightened
  overlay; its marking features are still a placeholder.
- In **Zuordnung** and **Markieren** the header offers **Legendenbilder
  einblenden/ausblenden**. The key images appear in a sticky side panel next to
  the working view (selectable if multiple), with zoom controls, mouse-wheel /
  double-click zoom and right-drag panning so legend entries stay readable
  while assigning or marking. The visibility preference is stored locally and
  kept when switching between both steps.
- Floss entries (**Garne** in the UI) can already be added, edited and removed
  with a stitch type,
  a count (positive whole number, default **2**, 0 is rejected), brand, optional
  numeric number and optional second blend number, shown in the sidebar (summary
  as e.g. `Cross · 2 Fäden`; the form field stays **Anzahl Fäden**). Once
  cells are assigned, each floss entry also shows how many cells are assigned
  to it (hidden while the count is zero). The sidebar sticks inside the viewport
  and only its floss list scrolls independently when many flosses exist. Above
  the list, a search field (stitch type, brand, number and blend number),
  categorical filters for stitch type and strand count, the **Nur ohne
  Kästchen** checkbox (only flosses with zero assigned cells), and a sort
  select (default, stitch type, number, or stitch type + number; numbers sort
  numerically, entries without a number come last) plus **Zurücksetzen** help
  manage long lists; the header badge then shows `visible / total`. The add
  form uses a compact two-column grid (blend number and button span the full
  width) so the list keeps enough height for several entries. Each
  floss entry has an **Icon bearbeiten** button: the dialog compares the
  extracted icon with the built-in vector library of 216 curated common
  cross-stitch symbols — including digits 0–9 and uppercase letters A–Z as
  chart symbols — (SVG paths generated from Noto fonts under OFL 1.1, so
  rendering and matching no longer depend on installed system fonts) and shows
  the 5 most similar suggestions plus a searchable categorized symbol overview.
  A chosen symbol is stored as `symbolId` while the extracted `symbolIcon` stays
  untouched and continues to be used for key extraction matching;
  **Extrahiertes Icon verwenden** restores the original display. Legacy saved
  `unicodeSymbol` values are migrated to `symbolId` on load.
- Chart images (**Stickvorlagen**) and key/legend images (**Legendenbilder**) can be imported (file picker or drag & drop), viewed
  fullscreen with zoom (buttons, mouse wheel or double-click; pan by
  right-click drag or two-finger drag), switched between chart/key, reordered,
  and removed. Legend images serve as reference and as legend source for floss
  extraction. HEIC/HEIF files are converted
  losslessly to PNG at full resolution on import using a lazy-loaded decoder.
- Not implemented yet: cropped partial edge cells, stitching/marking/area mode
  and PWA/offline support.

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
- Project JSON/history (`history.json` equivalent, max 30 actions) and original
  image blobs are pushed to Supabase. Before the upsert, `project_json` and
  `history_json` are gzip-compressed and stored as a JSONB wrapper
  (`{ "__csFairyGzip": "<base64>" }`), which keeps large embedded preview/data
  URLs and repeated history patches from hitting PostgreSQL statement timeouts;
  older uncompressed rows remain readable and are rewritten compressed on the
  next push. Images live in the private `project-images` bucket under
  `<userId>/<imageId>.<ext>`; metadata is stored in `project_images`. Downloads
  restore missing local blobs.
- When Supabase is unreachable the status button shows **Offline · N ausstehend**
  and the outbox retries with exponential backoff (also on `online`, visibility
  changes, a 30 s poll and **Jetzt synchronisieren**). Work in the app is never
  blocked. Authentication uses Supabase email/password sessions.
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
├── history.json    # undo/redo history, latest 30 actions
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
  state, history and rectified cache entries are written atomically. Importing
  an existing project ID
  never overwrites silently: the user chooses **Als Kopie importieren** or
  **Ersetzen**, and replacing asks for a second confirmation.
- Undo/redo history is bounded to the latest 30 actions both in the app and in
  archives; older entries are dropped when recording, loading or importing.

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
  project upsert:** the app compresses `project_json` and `history_json` before
  pushing so large data-URL previews/history patches shrink substantially.
  If the error persists, check the project's `.csfairy`/JSON size for many
  unique embedded images; a minimal test project helps isolate a pure
  network/configuration issue from a payload-size issue.
- **`Zeitüberschreitung` / „konnte nicht zu Supabase übertragen werden“:** the
  request took longer than the configured timeout (60 s for project/image
  transfers). Check the browser Network tab, whether the Supabase project is
  paused, and how large the project is (many key-legend preview data URLs can
  make the JSON payload large). A minimal project can help distinguish a
  network/configuration problem from a payload size problem. Project listing
  only requests lightweight metadata and loads `project_json`/`history_json`
  per project on demand, so large project bodies do not weigh down every sync.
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
