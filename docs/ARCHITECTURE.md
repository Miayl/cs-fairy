# Architecture & Stack – cs-fairy

## Constraints

Browser-only, platform-independent, lightweight, touch-friendly on PC and iPad,
modular and maintainable. `README.md` and this file stay concise; detailed
feature specs live in [`REQUIREMENTS.md`](./REQUIREMENTS.md) and code.

## Stack

| Area | Decision |
|---|---|
| Language / build | TypeScript strict, Vite |
| UI / styling | Svelte 5 runes, CSS custom properties, responsive layout |
| Grid & canvas | SVG/DOM interactions; Canvas 2D for pixel analysis/rectification |
| State & undo | Domain transition functions + local history (max 30) |
| Local persistence | IndexedDB via `idb`, image blobs as `Blob`s |
| Transfers | `.csfairy` ZIP via `fflate`; optional Supabase Free sync |
| OCR / matching | Tesseract.js in a lazy Web Worker; in-browser symbol matching |
| PWA / offline | `vite-plugin-pwa` (Workbox generateSW, prompt updates), variant manifest |
| Quality | Vitest, Playwright/Firefox + Chromium E2E incl. PWA offline tests, optional Waterfox smoke test, Biome |

## Modules

- `src/domain` – pure project/grid/floss/marking/statistics/export models and actions.
- `src/features` – Projects, Editor steps, Language, Theme and Sync UI.
- `src/lib` – storage, transfer, sync, i18n, crypto, image analysis, PDF/XSD
  export, changelog helpers, security validation and shared type/error helpers.
- `src/content` – bundled, bilingual changelog release data.
- `src/ui` – reusable components (icons, dialog/viewport helpers).

## Local data & trash

- **Local-first:** IndexedDB is the source of truth; every edit saves
  immediately. Step changes are UI-only (`cs-fairy.active-step:<id>`), without
  version/history/outbox changes. The last selected chart image per step
  (Images, Grid, Assignment, Marking) is also UI-only and stored under
  `cs-fairy.selected-chart:<projectId>:<step>` so tab switches/reloads keep
  the selection; Images highlights the last opened chart card. Sidebar and
  legend visibility are local UI preferences (`cs-fairy.show-floss-sidebar`,
  `cs-fairy.show-legend-images`); the seen changelog version is stored as
  `cs-fairy.changelog.seen-version` and changelog data is bundled in
  `src/content/changelog.ts` (no network request). Narrow/coarse-pointer
  headers show
  language and theme icon dropdowns directly via the `DisplayMenu`, and editor
  toolbars stay sticky with collapsible hint sections.
- **Stores (`APP_DATABASE_VERSION = 5`):** `projects`, `projectHistory`,
  `imageBlobs` (indexed by project), `rectifiedImages`, `syncOutbox` (indexed
  by project), `projectTrash`.
- **Projects:** `Project` carries `revision`, `updatedAt` and schema version;
  names are trimmed and unique case-insensitively. Undo/redo history stays
  local (30 entries) and is excluded from archives and sync.
- **Statistics data:** `Project.markingActivity` keeps one compact
  `{ date, marked, unmarked }` entry per active local day; invalid/duplicate
  entries are normalized, legacy projects default to an empty list, and
  totals/remaining stitches are derived from complete chart grids and markings.
- **Trash:** `deleteProject` archives project state, history and original
  image blobs locally (latest 3, source `local`/`remote`, kept for 30 days)
  unless `{ archive: false }`. Restore assigns a unique name, bumps
  `updatedAt`/`revision`, restores everything atomically and removes the trash
  entry; expired entries are purged. Trash is local-only.
- **Origins:** browser data is origin-bound; moving hosts requires `.csfairy`
  export/import or Supabase sync.

## PWA & offline

- `vite-plugin-pwa` generates the manifest and Workbox service worker; the
  client registers it manually (CSP-safe, production only). Updates use
  `registerType: 'prompt'` with `skipWaiting: false` and `clientsClaim: true`:
  a waiting worker is offered in an in-app banner and activates/reloads only
  after **Reload now**. After **Later**, background checks pause until startup
  or the project overview (which has a 30-minute prompt cooldown). Otherwise
  update checks run at startup, when the app returns to the foreground or
  reconnects (throttled to once every 15 minutes), and every 30 minutes while
  visible and online.
- Build variant (`src/lib/pwa/config.ts`): without Supabase env **Cross Stitch
  Fairy Local** (purple icons), with both env values **Cross Stitch Fairy
  Cloud** (blue icons). Manifest name and short name match; icons live under
  `public/icons/{local,cloud}/`. Relative `start_url`/`scope` support
  `/cs-fairy/` and root hosts.
- Precache includes the app shell, variant icons, OCR worker/core/English model
  and lazy HEIC decoder chunk. No runtime cache route touches Supabase
  requests; navigation fallback serves `index.html`.
- `navigator.storage.persist()` is best-effort at startup. `.csfairy` exports
  and optional cloud sync remain the backup paths. Push, background sync,
  share target and File System Access API are out of scope.

## Optional Supabase sync

- **Config:** `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` at dev/build start
  (`.env.local`); validated, never editable in the UI or stored in
  `localStorage`. Requires HTTPS (HTTP only for localhost) and rejects
  credentials/query/fragment components plus `sb_secret_` and service-role
  keys. Dev/build fail before bundling if any `VITE_*` value contains a secret
  key, so it cannot be embedded in the public bundle. On GitHub Pages
  (`github.io` / `*.github.io`) the config is ignored and only local mode is
  available (`getCloudSyncAvailability` in `supabase-config.ts`).
- **Client:** `@supabase/supabase-js` is imported lazily only when config
  exists; email/password auth with persisted sessions.
- **Schema (`supabase/schema.sql`):** `public.projects` (per-user RLS,
  `revision`, `updated_at`, `deleted_at` tombstone, compressed `project_json`),
  `public.project_images`, private `project-images` bucket with per-user folder
  policies, `file_size_limit` 50 MB and allowed MIME types, 60 s authenticated
  statement timeout, Realtime publication for `projects`, and a service-only
  `storage_cleanup_queue` with `claim_expired_projects` plus an auth-user
  deletion trigger for Storage cleanup. Named `CHECK` constraints bound IDs,
  names, revisions, JSON sizes, MIME types, file sizes, hashes, queue attempts
  and user-scoped storage paths (`NOT VALID` keeps upgrades migration-safe for
  legacy rows while enforcing all new writes).
- **Outbox & repository:** `SyncedProjectRepository` wraps the local repository,
  saves locally first and enqueues `project:<id>`, `image:<id>` or
  `delete:<id>` jobs. Outbox records coalesce work, track attempts/errors, and
  keep a `restore` flag across later edits.
- **Payloads:** undo history is never uploaded. Inline image data URLs are
  replaced by asset refs and stored as compressed content-addressed blobs under
  `<userId>/project-assets/<projectId>/<sha256>.json.gz`; project JSON is
  gzip+Base64 compressed. Images use `<userId>/<imageId>.<ext>`. Storage IDs
  and paths, image MIME types and gzip output sizes are validated/limited;
  images/assets are capped at the Supabase Free 50 MB per-file limit and
  compressed project JSON at 32 MB. Remote projects are normalized before
  local storage. Uploaded asset hashes are cached locally; equal remote
  `updated_at`+`revision` skips upserts.
- **Sync flow:** drain outbox → fetch metadata pages (500) → reconcile local
  projects/images → download newer/missing project content and images. Pending
  delete jobs stop reconcile/pull from resurrecting a deleted project.
- **Conflicts:** a local sync base (`cs-fairy.sync-base:<userId>:<projectId>`)
  detects remote changes or tombstones against pending local edits. Conflicted
  projects pause until the user chooses **Cloud version**, **Local version**, or
  **Keep both** (cloud at original ID, local as uniquely named copy with new
  IDs). Remote deletions and local deletes enter trash; restore force-upserts
  `deleted_at: null` to revive the cloud row.
- **Triggers:** start, login, `online`, `visibilitychange`, window `focus`,
  `pageshow`, manual **Sync now**, Supabase Realtime hints on `public.projects`
  (`VITE_SUPABASE_REALTIME=off` disables), plus a 60 s visible-tab poll.
  Network failures use outbox retry/backoff and show offline/pending status;
  connection errors are logged to the console too.
- **Realtime:** `postgres_changes` acts only as a change hint; RLS-protected
  REST pulls remain the source of truth.
- **Open editor:** when `dataVersion` changes for the open project, the editor
  locks mutations and shows **Reload** (re-read local IndexedDB) or **Save as
  copy** (new IDs, queued upload, then reload original); remote deletions offer
  back to projects. No extra cloud requests.
- **Status & image transfers:** `projectSyncStates` is derived from outbox
  items (pending count/errors); `imageTransfers` tracks original image uploads
  (XHR upload progress) and downloads (streamed `fetch`) with bytes, progress
  and errors. Project cards show sync badges and active/error transfer lines;
  `SyncControl` lists detailed progress; `EditorView` includes a direct
  **Sync now** button next to the status control.
- **UI:** `SyncControl` shows status/mode/auth/manual sync; the Cloud mode
  button is disabled when no config is available or Cloud sync is unsupported,
  and sign-in/registration is hidden in those cases. On GitHub Pages a notice
  explains that Cloud sync is not supported and only local storage is
  available. Global `SyncConflictDialog` handles conflicts and unresolved
  banners; ProjectsView shows trash below the project list. Connection
  settings are not shown.
- **Limits & retention:** last-write-wins only applies after an explicit
  conflict choice; open editors never merge remote changes live. Tombstones
  older than 30 days and their Storage files are removed by the scheduled
  `supabase/functions/cleanup-expired` Edge Function (bounded batch, paginated
  Storage listing; invalid queue rows are dropped, failures retry up to 5 times
  and are then dead-lettered; the exact `@supabase/supabase-js@2.121.0` version
  is pinned with `supabase/functions/deno.lock`); deleted auth users queue
  their whole folder. Free projects pause after ~7 days of inactivity;
  `.csfairy` remains the independent backup.
- **Trust model:** TLS plus Supabase provider-managed encryption at rest, RLS
  and private buckets; no client-side/E2E encryption. Supabase admins,
  `service_role` and the project owner can technically read synced content.

## Project archives (`.csfairy`)

- ZIP with `manifest.json` (`format: "cs-fairy-project"`, `formatVersion: 1`,
  entries, sizes, optional SHA-256), `project.json`, original `images/` and
  optional cached `rectified/` PNGs. Undo history is excluded; legacy
  `history.json` archives import with empty history.
- Import checks archive size before reading and inspects ZIP metadata before
  decompression (512 MiB archive / 1 GiB unpacked / 128 entries / 50 project
  images, 32 MiB per image), then validates versions, paths, safe
  project/image IDs, image MIME types, checksums and references. The project
  is normalized (stripping external/unsafe icon URLs and malformed entries)
  before atomic IndexedDB import.
- ID conflicts offer **Import as copy** (new project/image IDs, rewritten
  references) or **Replace** with confirmation. Unique names use `(2)`, `(3)`, ….

## Images & recognition

- Original images stay unchanged; image headers are dimension-checked before
  full decoding. Straightening maps the current grid geometry bilinearly in
  bounded Canvas 2D tiles (preferring an `OffscreenCanvas` Web Worker with a
  main-thread tiled fallback), so no full-size source/output pixel copy is
  allocated. Results are capped at 3200 px / 4 MP. Assignment and Marking
  always display the straightened result. Above 200 % zoom a detail layer
  renders the visible straightened area directly from the original source in
  cached, bounded tiles at zoom resolution, keeping high zoom levels (up to
  800 %) sharp without storing larger rectified images; SVG sources fall back
  to tiled main-thread crops.
  Results are cached in an in-memory LRU and persisted in `rectifiedImages`
  keyed by image ID + geometry key; Supabase does not sync these derived
  caches.
- OCR uses lazy Tesseract.js workers over selected legend regions; worker,
  LSTM WASM core and English model (`@tesseract.js-data/eng`) are copied from
  `node_modules` into `public/ocr/` by `scripts/sync-ocr-assets.mjs` and served
  same-origin (no CDN requests). `index.html` enforces a CSP whose connect-src
  is derived only from the configured Supabase origin at build/dev time
  (`'self'` alone when unconfigured, no wildcard fallback); worker-src
  allows `'self' blob:` for the CSP-safe offline `heic-to/csp` HEIC decoder
  worker. HEIC/HEIF uploads are converted to PNG before storage so browsers
  without native HEIC support can display and process them.
  Candidates are reviewed/merged/dismissed.
- Symbol matching normalizes 12×12 grayscale cell features and compares them
  against manually assigned reference cells (cosine similarity, default
  threshold 80 %, adjustable), including triangle features for 3/4 stitches.
- Grid suggestion uses ridge profiles/DFT on rectified crops and only applies
  to untouched default grids; manual editing remains possible.

## UI, touch & accessibility

- **Raster move mode:** corners and thick lines are non-interactive by default.
  Activating **Move** enables selection; first tap/click selects a corner or
  thick line, only the selected target can then be dragged (or moved with
  arrow keys). In wave mode, wave points, boundary wave points, intersections
  and boundary intersections likewise require selection before dragging. The
  magnifier appears immediately on selection for all of these targets. Hiding
  the overlay preserves the active mode and selection. Add/delete modes,
  Escape and layer changes clear the active selection or mode.
- `ImageViewport` supports mouse/right-drag pan, wheel/button zoom, and touch:
  one-finger pan, two-finger pinch zoom, and touch sweeps for marking modes.
  Grid touch handles use larger hit tolerances (22 px). Browser page pinch and
  double-tap zoom are disabled outside image views; only `ImageViewport`
  handles pinch zoom.
- Responsive two-column tablet layout for Assignment/Marking down to ~700 px;
  coarse-pointer media queries enlarge controls and use 16 px inputs to avoid
  iOS zoom.
- Colorblind-friendly Okabe-Ito palette with shapes/patterns/borders: finished
  marks blue hatched `#0072B2`, active floss tinted vermilion with a dashed
  outline `#D55E00` (outline above hatch when both apply), grid wave points blue
  and intersections vermilion. Color rules are in `../AGENTS.md`.
- i18n: English default, German switchable via header flags; German source
  keys map to English in `src/lib/i18n.svelte.ts` (`cs-fairy.language`).
- Theme: dark default, light switchable via header sun/moon buttons; CSS
  variables follow `data-theme` (`cs-fairy.theme`).
- PDF export: Generated grids and legend are vector PDF pages built by
  `src/lib/pdf/vector-page.ts` (SVG symbol paths converted to even-odd PDF
  paths, lines/rectangles, standard Helvetica text via WinAnsi); extracted
  bitmap icons are embedded as lossless Flate RGB image XObjects, deduplicated
  across pages. Straightened chart pages and vector fallbacks (for unsupported
  text glyphs) use Canvas 2D at 200/300 DPI; `src/lib/pdf/pdf-builder.ts`
  wraps content streams and Flate RGB images into a minimal PDF. One PDF
  contains the legend and all exportable chart images; if the first chart fits
  below or beside the legend with a minimum readable cell size, both share
  page 1 (`src/lib/pdf/layout.ts`), otherwise the legend gets its own page.
  Each chart page uses the rectified image unless all cells of that image are
  assigned, in which case a clean grid is generated by default (with a
  per-chart choice in the Export step to use the straightened image instead;
  including split 3/4 triangles).
- XSD export: the whole project can be downloaded as one Pattern Maker `.xsd`
  file built by `src/lib/xsd/xsd-writer.ts` (binary layout,
  palette/formats/settings and XOR-encoded stitches) and mapped from the
  project in `src/lib/xsd/chart-xsd.ts` (floss brands/numbers/blends, symbols,
  all chart grids arranged according to the project's saved
  `xsdImagePositions` (free row/column placements edited in the Images-tab
  layout dialog; missing images append below), full cells and split quarter
  stitches; currently no joints such as backstitches/french knots).
  `src/domain/project/xsd-layout.ts` validates placements, resolves effective
  positions and is also used by project normalization and actions.
  `src/lib/xsd/floss-colors.ts` maps numeric DMC and Anchor floss numbers to
  their published thread colours/names (DMC data from MakeBead's CC BY 4.0
  chart; Anchor data from Stitchmate's public Anchor color chart); unknown
  numbers, Riolis and other brands fall back to deterministic generated
  colours.
  The XSD export button is enabled after the first assigned cell; each chart
  image without a complete, fully assigned grid shows an incomplete-XSD hint.

## Known limits / planned

- PWA installations are origin-bound; local and cloud variants are separate
  installations, and persistent storage is best-effort.
- Open editors show a lock/reload banner instead of live-merging remote changes.
- GitHub Pages can only set CSP/referrer policies via HTML meta tags, not
  response headers such as `frame-ancestors`/HSTS. Dev/preview servers and the
  generated `dist/_headers` (Netlify/Cloudflare Pages) send the full HTTP
  security headers including `frame-ancestors 'none'`, HSTS, `nosniff` and
  `Permissions-Policy`; other hosts should configure equivalent headers.
  Supabase sessions use `localStorage` (protected by the CSP and strict
  project/asset validation).
