# Architecture & Stack – cs-fairy

## Constraints

- Browser-based, platform-agnostic and lightweight application.
- Use on PC and tablet; primary focus initially on Firefox.
- Built modularly and maintainably.

## Stack

| Area | Decision |
|---|---|
| Language | TypeScript (strict) |
| Build | Vite |
| UI | Svelte 5 |
| Styling | CSS with custom properties (responsive, touch-friendly) |
| Canvas/Interaction | SVG/DOM for grid, overlay and pointer events; Canvas 2D for non-destructive image rectification |
| Heavy computation | Currently Canvas 2D pixel mapping in the browser; Web Worker / OffscreenCanvas planned as optimization |
| Image recognition | Entirely in the browser, behind a replaceable interface |
| OCR legend | Tesseract.js lazy in a Web Worker, preprocessing via Canvas 2D |
| State & Undo/Redo | Custom domain modules + command/history pattern |
| Local persistence | IndexedDB (images as blobs) |
| Project transfer | `.csfairy` ZIP (manifest.json, project.json, images/, optional rectified/) with `fflate` |
| Cloud sync | Supabase Free (Auth, Postgres, Storage) |
| PWA | Manifest + service worker |
| Tests | Vitest (unit), Playwright with Firefox (E2E), optional Waterfox smoke test |
| Quality | TypeScript strict, lint/format tool |

## Sync & Storage

- **Localization:** `src/lib/i18n.svelte.ts` holds the active language as a
  Svelte rune (`en` as default, `de` selectable, persisted in
  `localStorage` under `cs-fairy.language`). `t('German key')` reads
  the active language reactively and returns the English translation from the
  central table or the German source text; domain labels
  (`getProjectStepLabel`, `getFlossBrandLabel`,
  `formatFlossStrandCount`) use the same mechanism.
  `LanguageControl.svelte` provides the flag-based language switch in the
  headers of the project overview and editor.
- **Local-first:** IndexedDB is the local source. Every input is saved locally
  immediately. Merely switching process steps is excluded: `EditorView`
  keeps the active step as local UI state
  (`cs-fairy.active-step:<projectId>` in `localStorage`) and dispatches no
  `setActiveStep` action; therefore `updatedAt`/`revision`, undo history,
  outbox and Supabase sync remain untouched. The historical field
  `Project.activeStep` is kept for old projects/archives but is no longer
  updated in the UI.
- **Synchronization:** Optional background sync with Supabase Cloud (Free);
  the `@supabase/supabase-js` client is loaded dynamically only when a
  configuration is stored (separate chunk). Without configuration the app
  remains purely local.
- **Auth:** Supabase Auth with email/password (sign-in and sign-up);
  later OAuth providers can be added via the same Supabase client session.
  Each user sees only their own projects via RLS.
- **Data split:** Project state (without undo/redo history) in Postgres
  (`public.projects`), images in the private storage bucket `project-images`
  plus metadata in `public.project_images`; the undo/redo history remains
  local in IndexedDB.
- **Payload guidelines:** Large or derived data belongs in blob/storage
  storage instead of project JSON; list queries load only metadata,
  large JSONB payloads are transferred compressed and loaded per project.
  The binding checkpoints are in `AGENTS.md` under
  "Datenmengen & Sync-Performance".
- **Conflict handling:** Single-user scenario with last-write-wins based on
  `updatedAt`, tombstones for deletions and locally unique names; can later be
  replaced by conflict copies/CRDTs if needed.
- **Free tier limits:** 1 GB file storage, 500 MB database,
  max. 50 MB per file; pause after approx. 7 days of low activity with
  restoration in the dashboard (currently 1 year window). `.csfairy` remains
  an independent backup. Details under "Supabase Cloud Sync".

## Supabase Cloud Sync (optional)

- **Schema (`supabase/schema.sql`):**
  - `public.projects`: `user_id`, `project_id`, `name`, `revision`,
    `updated_at`, `deleted_at` (tombstone), `project_json` (JSONB); unique
    `(user_id, project_id)`, RLS `auth.uid() = user_id`. The former column
    `history_json` is removed via `alter table … drop column if exists`;
    undo/redo history remains purely local.
  - `public.project_images`: `user_id`, `project_id`, `image_id`, `mime_type`,
    `size`, `sha256`, `storage_path`; unique `(user_id, image_id)`, RLS as
    above.
  - Private bucket `project-images` with storage policies on
    `storage.foldername(name)[1] = auth.uid()`; storage under
    `<userId>/<imageId>.<ext>` as well as compressed, content-addressed
    symbol/preview assets under
    `<userId>/project-assets/<projectId>/<sha256>.json.gz`.
  - `schema.sql` additionally raises `statement_timeout` of the role
    `authenticated` to 60 s (Supabase default 8 s) and reloads the
    PostgREST configuration.
- **Configuration (`src/lib/sync/supabase-config.ts`):** URL + anon key in
  `localStorage` (`cs-fairy.supabase-sync`) or optionally via
  `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY`; validation of URL/key,
  rejection of `sb_secret_` and service-role JWTs; `null` marker for
  explicit removal.
- **Outbox (`syncOutbox` in `database.ts`, version 3):** Persistent
  records `project:<id>`, `image:<imageId>`, `delete:<projectId>` with
  `token`, `attempts`, `lastError`, index `by-projectId`. Saving the same
  project/image is coalesced; `enqueueDelete` removes open project/image
  work and creates a tombstone job; `removeIfCurrent`/`markAttempt` check
  the token so changes saved during a running sync are not lost;
  `clearProject` removes jobs after remote deletion.
- **Repository decorator (`synced-project-repository.ts`):** Wraps the
  local IndexedDB repository; write operations (`saveEditorState`,
  `importProject`, `putImageBlob`, `deleteProject`) save locally first and
  then enqueue outbox entries. The sync manager itself writes back via the
  raw repository so pulls do not create new jobs.
- **Sync service (`supabase-sync-service.svelte.ts`):**
  - **Storage mode:** `mode: 'local' | 'supabase'` is persisted in
    `localStorage` (`cs-fairy.sync-mode`); the default is Supabase as soon as
    a configuration exists, otherwise local. `setMode('local')` stops
    retries/poll sync (status `local-only`), keeps the session and outbox
    and continues collecting local changes; `setMode('supabase')` triggers
    a sync immediately. `saveConfig` activates Supabase, `clearConfig`
    switches to local. `requestSync`/`queueChanged`/`runSync`/`syncNow`
    respect the mode.
  - Reactive status (`local-only`, `connecting`, `signed-out`, `syncing`,
    `synced`, `pending`, `offline`, `error`), `pendingCount`, `lastSyncAt`,
    `lastError`, `dataVersion`.
  - Lazy import of `@supabase/supabase-js`; auth session monitored;
    email/password login, sign-up, logout.
  - Timeouts (15 s for queries, 60 s for project/image transfers),
    retry backoff (2 s → 30 s), events `online`/`visibilitychange`,
    60-s poll only with a visible tab and manual `syncNow`; offline errors
    set `offline` and let the app keep working locally. Local changes
    (`queueChanged`) are debounced by 1 s so rapid edit sequences trigger
    only one project upsert; changes during a running sync are also caught up
    debounced afterwards.
  - `pushProject` checks the remote row's `updated_at` and `revision`
    before upload: if the remote state is newer or exactly equal (timestamp +
    revision, e.g. after a retry of an already committed upsert), the upsert
    is skipped. Uploaded asset refs are remembered per user/project in
    `localStorage` (`cs-fairy.sync-asset:<userId>:<projectId>`); if the
    same content-addressed asset blob is already uploaded, the repeated
    storage upsert is omitted.
  - `sync-json.ts` extracts embedded `data:image/...` data URLs
    (extracted symbol icons, legend previews) recursively from the
    project state, replaces them with `__csFairyAsset:<sha256>` sentinels and
    stores the unique assets gzip-compressed as a separate storage blob under
    `<userId>/project-assets/<projectId>/<assetSha256>.json.gz`.
    `project_json` is then compressed via gzip+Base64 to
    `{ \"__csFairyGzip\": \"…\", \"__csFairyAssets\": \"<sha256>\" }`
    (still JSONB); on read the assets are loaded from storage and the
    sentinels replaced with the data URLs again.
    Uncompressed legacy rows remain readable; local undo/redo history is
    neither uploaded nor downloaded. This prevents large JSONB payloads
    and Postgres statement timeouts (`57014`) during project upsert.
  - `performSync`: drain outbox (delete tombstone, image upload to storage +
    `project_images` upsert, project upsert with conflict check against remote
    `updated_at`), load remote state paginated (500-item pages), reconcile local
    projects/images (queue missing/newer ones), pull remote state: first only
    the light project metadata list
    (`project_id`, `name`, `revision`, `updated_at`, `deleted_at`) is loaded;
    `project_json` is only fetched individually per project
    when missing locally or newer remotely (prevents statement timeouts
    from large JSONB columns in list queries). Tombstones delete local
    projects (older than tombstone) and clean up the outbox; more recent
    remote projects win by `updatedAt`; referenced symbol assets
    are loaded from storage and rehydrated before saving;
    name collisions are resolved via `makeUniqueProjectName`; missing images are downloaded
    and normalized to the project MIME type. Images not yet present in
    project metadata (race between `putImageBlob` and `addImage`)
    remain in the outbox (`pushImage` returns `false`) and are uploaded on the
    next run.
  - `dataVersion` triggers a reload of the project list in `ProjectsView`.
- **UI (`src/features/sync/SyncControl.svelte`):** Status button in
  project overview and editor header; modal dialog with
  toggle **Local / Supabase** (persisted, Supabase disabled without configuration),
  status, pending changes, last sync,
  Supabase configuration, email/password sign-in, sign-up, sign-out,
  "Sync now" and "Remove configuration". URL and
  anon/publishable key are masked by default and shown in plain text only via a
  shared eye icon (including the URL in the status line); browser-native eye
  icons in password fields are hidden via CSS. Error messages and success status are shown directly in the dialog;
  in local mode a note explains that pending
  changes are transferred when switching to Supabase.
- **Tests:** Unit tests for outbox, configuration validation and repository
  decorator; Playwright E2E with mocked Supabase API (Auth, PostgREST,
  Storage) for configuration/login, offline queue with backoff fallback,
  pull/push of projects and images.
- **Limits:** Conflicts are last-write-wins; an editor that is currently open
  does not apply remote changes to the same project live into local
  storage, but on the next load. Paused Free projects require
  "Resume project" in the dashboard; until then the app continues working locally.

## Project export & import (`.csfairy`)

- **Format (`src/lib/project-transfer/project-archive.ts`):** ZIP container with
  `manifest.json`, `project.json`, `images/<number>-<imageId>.<ext>`
  and optionally `rectified/<number>-<imageId>.<ext>` for cached
  rectified PNGs. Local undo/redo history is not part of the archive;
  old archives with `history.json` remain readable and are imported without history. The manifest carries `format: "cs-fairy-project"`,
  `formatVersion: 1`, `exportedAt`, `appVersion`, a project envelope (`id`,
  `name`, `schemaVersion`, `revision`) as well as `entries` with the paths to
  project, images and optionally `rectifiedImages` (image ID,
  `gridKey`, MIME type, size, optional SHA-256 checksum via WebCrypto).
  Images are stored as raw bytes with compression level 0; JSON files
  are compressed normally. Archives without `rectifiedImages` remain readable;
  older readers ignore the optional additional files.
- **Versioning & extensibility:** `formatVersion` versions the
  container, `Project.schemaVersion` the project state. The decoder checks the
  container first, rejects newer format versions and then applies the
  project schema validation. Optionally added manifest fields or
  additional entries may be ignored by older readers; breaking
  changes increase `formatVersion`. Validation checks safe relative paths,
  duplicate entries, size limits (512 MiB archive, 1 GiB unpacked, max. 2048
  images), JSON sizes, unique image IDs and consistency of
  manifest, project state and image files; import always starts with an
  empty local history.
- **Export (`project-export.ts`):** `exportProjectToArchive` loads the
  image blobs and optionally the cached rectified images via the
  repository and builds the archive; `downloadProjectArchive` triggers the browser download with a
  sanitized filename (`<project>-<date>.csfairy`).
- **Import (`project-import.ts`):** `decodeProjectArchiveFile` reads and
  validates the file. `importProjectArchive` writes the original IDs in
  `new`/`replace` mode, and in `copy` mode a copy created via
  `createProjectCopy`: new project ID, new image IDs and rewritten references in
  grids, assignments, candidates/discards (`<imageId>:legend-…` prefixes);
  timestamps/revision are set anew, local history starts empty.
- **Repository (`src/lib/storage`):** `ProjectRepository.importProject` writes
  project, empty local history and image blobs in one IndexedDB transaction. Without
  `replaceExisting` it throws `ProjectAlreadyExistsError`; with
  `replaceExisting` all old image blobs of the project (including
  orphans), history and project are deleted first. Image IDs that already belong to another
  project are rejected. `getHistory`/`saveEditorState` trim
  histories to 30 entries.
- **Undo/Redo limit (`src/lib/history/project-history.ts`):**
  `MAX_HISTORY_ENTRIES = 30`; `recordHistoryEntry`, `undoProject`, `redoProject`
  and `limitHistory` keep `past` and `future` at max. 30 entries. The
  controller stores history only locally; export/import and Supabase sync
  contain no history entries.
- **UI (`ProjectsView.svelte`):** Export button per project card, import button
  with hidden file input (`.csfairy`) in the header. On
  ID collision a modal `<dialog>` opens the conflict dialog with **Import as
  copy**, **Replace** and **Cancel**; **Replace** switches to a
  second warning level (**Yes, replace permanently** / **Back**), which points
  to permanent deletion of the local project including images and local history.
- **Unique project names (`src/domain/project/project-name.ts`):**
  `projectNameKey` normalizes trimmed and lowercased;
  `isProjectNameTaken` checks for collisions (optionally with excluded
  project ID) and is used when creating (`ProjectsView`) and renaming
  (`EditorView`). `makeUniqueProjectName` determines the next free copy
  name for colliding import names (`Name (2)`, `Name (3)`, …; existing
  `(n)` suffixes are continued instead of nested). `importProjectArchive`
  adjusts the name before writing; on replacing, the project's own ID
  is excluded from the collision check.

## Image recognition

- Runs entirely in the browser (Web Worker), no server dependency.
- Replaceable recognition interface; initially similarity comparison
  of normalized cell crops.
- Threshold 80 % by default, adjustable and saved.
- Symbol assignment (`src/lib/image/symbol-recognition.ts`): The rectified image
  is split into uniform cells, the inner area of each cell is normalized to
  a 12×12 grayscale feature (mean subtraction, L2 normalization) and
  compared via cosine similarity with the reference cells of the active floss.
  For 3/4 stitches, the analysis additionally extracts four masked
  triangle features per cell (with distance to the diagonal); a partial cell
  (`GridCellRef.part`: `topLeft`/`topRight`/`bottomLeft`/`bottomRight`)
  compares only the same triangle position. `gridCellKey` contains the
  triangle specification, `gridCellRefsConflict` allows only the complementary halves
  of the same diagonal and excludes full cells as well as changing diagonals.
  Each manually clicked cell or triangle is stored in
  `referenceCells` as its own reference; candidates are unified across
  all references (highest similarity per cell/part).
  Candidates above the
  stored threshold are excluded as soon as they are assigned or
  dismissed; the icon of a floss is a PNG crop of the first
  assigned cell (clipped to the triangle for partial cells). `EditorView` sums the `cells` per floss across all
  `assignments` and passes the assignment counts to `FlossSidebar`, which
  shows "N cells" in the floss entry for values > 0.
  `flossIdentityKey` (`src/domain/project/model.ts`) normalizes stitch type,
  strand count, brand, number and blend number; `addFloss`,
  `acceptKeyFlossCandidates` and `assignGridCells` reject duplicate identities
  or use the existing floss when automatically creating one from a cell.
  On duplicate input, `FlossSidebar` shows "A floss with these details already exists." and creates no entry. Newly created
  flosses (manually in `EditorView.addFloss` or via
  `acceptKeyFlossCandidates`) are immediately set as `activeFlossId`. Before
  removing a floss, `FlossSidebar` asks for confirmation via dialog
  (including the number of assigned cells that will be removed with the floss).
  `FlossSidebar` is sticky (`top: 1rem`) limited to `calc(100vh - 2rem)`;
  header, extraction button and form stay in place while `.floss-list`
  scrolls independently with `overflow-y: auto`, `min-height: 0` and
  `overscroll-behavior: contain` (static on narrow viewports with `max-height: 70vh`).
  The filter/sort logic is in `src/domain/project/floss-list.ts`:
  `filterAndSortFlosses` filters by stitch type and strand count, with
  `unassignedOnly` additionally for flosses without assigned cells (based on the
  `assignedCellCounts` passed through from `EditorView`), searches stitch type,
  brand, number, blend number and the name of the selected library icon
  (case-insensitive, all
  search terms must match) and sorts stably by stitch type
  (order from `STITCH_TYPES`), number (numerically, blend number as
  tie-breaker, entries without number last) or both. The sidebar keeps
  search, filters and sorting as local state; "Reset" restores the
  default; the creation form is two-column (`Blend number` and
  button across full width) so the list retains enough height despite filter tools;
  creating and editing share the field group
  `FlossFormFields.svelte`. With active options the header count shows
  `visible / total`.
  Icon editing (`FlossIconEditorDialog.svelte`): The bundled
  vector symbol library `src/lib/symbols/stitch-symbols.ts` contains 259 cross-stitch symbols grouped by
  category – including digits 0–9
  (`Numbers`), uppercase letters A–Z, bold uppercase letters A–Z, a slanted
  bold H and a double W (`Letters`)
  as well as short arrows in eight directions and arrows with filled triangle in eight
  directions (`Arrows`), filled/outline slanted
  capsules, rings with slanted stem, slanted branches (also mirrored), a
  filled circle with slanted line, a ring with slanted bar, three-pronged,
  triangle-stem-bar shapes and a filled double triangle
  (`Geometry & Shapes`) as well as a witch's hat (`Weather & Objects`)
  as chart symbols – with
  stable IDs (`uXXXX`/`ueXXX`),
  legacy character mapping, names and normalized SVG paths in a
  64×64 viewBox. The paths were generated from Noto Sans Symbols 2, Noto Sans Symbols,
  Noto Sans Math and Noto Sans / Noto Sans Bold (SIL Open Font License 1.1, see
  `src/lib/symbols/OFL.txt`); uniform scaling preserves
  relative size differences. `StitchSymbolSvg.svelte` renders them as inline
  SVG. `stitch-symbol-matching.ts` draws paths via `Path2D` onto a
  64-unit canvas and compares the features content-normalized with `icon-matching.ts`
  – independent of system fonts; the 5 most similar suggestions
  appear next to the searchable overview. Selection/deselection run via
  `updateFloss` (`symbolId`), which exclusively sets or clears the display field
  `Floss.symbolId`; `Floss.symbolIcon` remains unchanged as the extracted
  icon for legend matching. Repository
  normalization migrates older `unicodeSymbol` values via the character mapping
  to `symbolId` and removes the legacy field. Sidebar and active floss
  prefer `symbolId` only for display.
  Development workflow for custom vector symbols: The floss sidebar offers
  "Export extracted icons" (`src/lib/images/extracted-icons-export.ts`)
  and downloads all flosses with `symbolIcon` as JSON (`cs-fairy-extracted-icons.json`,
  incl. `flossId`, name, stitch type, brand, numbers and data URL; even when
  the display already uses `symbolId`). Potrace invocation, SVG path/transform extraction
  and viewBox transformation are bundled in `scripts/symbol_trace_common.py`.
  `scripts/vectorize-symbol-icons.py` takes this JSON or image folders, estimates the
  paper background from non-ink pixels, smooths via Gaussian blur (1.6 px), filters small
  noise components relative to the largest symbol component (paper specks
  disappear, intended dots remain), additionally smooths the binary mask with
  median and morphological closing/opening (5-pixel kernel), vectorizes with
  `potrace` (`--turdsize 24`, `--alphamax 1.34`, `--opttolerance 1.5`), normalizes the paths into the
  64×64 viewBox and writes candidates to `.symbol-review/review.json`.
  `scripts/symbol-review-server.mjs` serves the local review page
  `scripts/symbol-review.html` (accept/dismiss, edit name,
  category selection from existing library categories via
  `/api/categories` or creation of a new category), provides via
  `/api/library-symbols` the paths/names of the existing library and shows
  per candidate a name suggestion computed by vector similarity
  (16×16 features as in icon matching, threshold 45 %, one click adopts
  the name), and a manual vector editor: The candidate is rendered onto a 384-unit canvas (64 viewBox × 6);
  tools "Remove" (white brush), "Draw" (black
  freehand brush) and "Line" (straight black line) with brush size,
  undo and original reset edit the raster representation. POST
  `/api/candidates/:id/retrace` sends the canvas as PNG to
  `scripts/retrace-symbol-icon.py`, which re-vectorizes with `potrace` without renewed
  bounding-box normalization in the 64-unit coordinate system; the first
  path is preserved as `originalPath` (`/restore-original` restores it).
  "Apply accepted" writes the selection to
  `src/lib/symbols/custom-symbols.ts`. Their `CUSTOM_STITCH_SYMBOLS` are mixed
  into `STITCH_SYMBOLS` and are thus available for suggestions, overview and
  display. The review folder is gitignored.
  The candidate window shows the candidates as a grid of symbol previews (for
  partial cells with clipped triangle preview and triangle label); tapping
  marks them for dismissal, the general accept button (focused on open, also
  triggerable by Enter in the dialog) resolves
  accept/dismiss in a single undoable `resolveSymbolCandidates`
  action; **Dismiss all** (trash icon) dismisses all candidates
  in the same action. Accepting/dismissing is only available in the candidate window.
  The **3/4 stitch** mode in `AssignmentViewer` reveals a diagonal selector
  (`\`/`/`); `GriddingCanvas` returns the local
  cell coordinates for the click position, `cellPartFromPoint` determines
  the half and `handleCellClick` assigns only that partial cell. In **Remove** mode,
  a click removes the clicked half specifically (`isPointInCellPart`),
  the overlay layer draws triangles as `<polygon>`.
  After a reference click, `AssignmentViewer` sets an auto-open flag; an
  effect opens the dialog element via `showModal()` as soon as evaluation is
  ready and `candidateList.length > 0`. With an empty candidate list
  the window stays closed and the main view shows "No candidates
  found." (`candidateEvaluationReady`). **Remove** mode uses the undoable action
  `unassignGridCells`, which removes cells from `cells` and `referenceCells`
  and cleans up empty assignments without discard history. The same effect is
  available via right-click: `ImageViewport` reports `onstagerightclick` only after
  a pointerup without movement (right-click dragging remains panning),
  `GriddingCanvas` passes the cell and local point to `handleCellRightClick`,
  and `AssignmentViewer` searches all image assignments for the matching
  full cell or the hit triangle half (`isPointInCellPart`) and
  removes it via the associated floss. In the view,
  all assignments of the image are rendered: active floss blue
  (`cell-assigned`, #0072B2), other flosses red-violet (`cell-assigned-other`,
  #CC79A7) and candidates dashed vermilion (`cell-candidate`, #D55E00)
  in a colorblind-friendly Okabe-Ito-based palette; the
  color legend in the assignment step explains them. Candidates are additionally
  distinguishable from solid-outlined assignments by their dashed border.
- **Marking (`MarkingStep.svelte`, `ChartOverlayViewer.svelte`,
  `GriddingCanvas.svelte`):** The project state stores per
  chart image full cells in `Project.markings` (`ImageMarking[]`);
  `normalizeMarkings` cleans old/invalid entries on load (parts
  are reduced to full cells, duplicates/empty images removed).
  The undoable actions `toggleMarkedCell` (single cell),
  `markGridCells` (area sweep) and `unmarkGridCells` (remove mode or
  right-click) maintain the markings; `removeImage` and `setImageKind` to
  a non-chart image clean them up. The view uses
  `createChartImageView` like grid/assignment and renders the cells via
  the new overlay layer in `GriddingCanvas`: fully marked cells blue
  hatched (`cell-marked`, #0072B2), the cells of the floss selected via
  `activeFlossId` outlined dashed vermilion (`cell-marking-highlight`,
  #D55E00, also for triangle parts). The sidebar remains visible for floss selection; a
  click on a floss highlights its assigned cells; in the
  Marking view, clicking again deselects the active floss
  (`FlossSidebar` prop `allowDeselect`, `selectedFlossId` does not fall
  back to the first floss there, so `activeFlossId` can be null).
  `ChartOverlayViewer` knows three tools: `toggle` (click toggles the
  marking), `area` (area mode) and `erase` (remove mode). The
  marking layer is colorblind-friendly and additionally distinguishable
  by pattern: finished cells use a blue hatching `<pattern>`
  (`#0072B2`, `cell-marked`), the cells of the active floss a dashed
  vermilion outline (`#D55E00`, `cell-marking-highlight`). For
  both sweep tools, `GriddingCanvas` provides pointer sweep callbacks
  (`onCellSweepStart`/`Move`/`End`, completion via window pointerup);
  `ChartOverlayViewer` interpolates between cell positions via
  Bresenham line, shows the stroke as preview (with `erase`, hit
  cells are hidden immediately) and commits it on release as one
  `markGridCells` or `unmarkGridCells` action. Right-click on PC is
  reported by `ImageViewport` as `onstagerightclick` only after a pointerup without movement
  (right-click dragging remains panning) and
  removes the marking of the hit cell. The markings are
  part of the normal project state and are therefore carried along via `.csfairy` and
  Supabase sync.
- Legend reference in assignment/marking (`LegendImagesPanel.svelte`):
  EditorView toggles an optional
  sidebar with the key images in the header of both work steps (`cs-fairy.show-legend-images` in
  `localStorage`). The panel uses `ImageViewport`/`ZoomControls` for zoom and
  pan, loads the key images via repository blobs and offers a selection
  when there are multiple legends.
- Legend extraction (`src/lib/image/key-legend-recognition.ts`):
  The legend region marked by the user is rounded to whole source pixels and
  (except for very large regions > 2200 px) used without
  downscaling, binarized via Otsu threshold, slightly deskewed via
  projection variance (approx. ±8°), table lines are removed via
  long dark row/column runs and OCR runs via dynamically
  loaded Tesseract.js in a Web Worker. The preview uses
  `ImageViewport`/`ZoomControls` with zoom and pan; the
  rectangle selection lies as an overlay over the image stage.
- Box-based legends: `detectSymbolBoxes` closes small gaps in the
  binary mask, extracts horizontal/vertical line segments, clusters them
  and finds rectangular symbol boxes via matching side lines. Candidates
  are filtered by aspect ratio and grouped by similar size;
  the group with the largest total area is chosen so text/digit
  loops do not displace the real (larger) symbol boxes. The boxes
  are sorted row by row from left to right (reading order) so
  right-hand columns/pages are also captured correctly. For each box, the
  number area up to the next box of the same row (or limited) is
  cropped, small noise components are removed, the digits are
  tightly cropped and collected on a number sheet. Two OCR runs
  (PSM 6 and 11, whitelist `0-9+`) are reconciled per box (leading zero
  or longer digit sequence preferred). Additionally, a single-box run (PSM 13) reads
  each crop separately; a 0->6 correction with higher confidence catches the
  typical 6/0 confusion.
  The symbol icon is clipped from the
  interior of the found box. Boxes without a readable number are
  returned in `discarded` with a reason (`number-area-too-small`, `number-unreadable`,
  `no-number-recognized`), symbol crop and a wider row crop (`previewImage`, symbol plus number field)
  and shown in the dialog under "Automatically discarded" as cards with
  detail view (large image, reason, details). Manually dismissed
  candidates also appear as cards with an enlargable preview and
  metadata; "Remove" deletes the dismissed candidate (action
  `removeDismissedKeyFlossCandidates`), so the row is no longer suppressed via the dismissed ID
  on a rescan and can be suggested as a candidate again. For legends without
  symbol boxes, the previous OCR line parser remains as fallback;
  each mode uses its own OCR worker so parameters do not mix.
- Floss matching (`src/domain/project/floss-matching.ts`): matching via
  brand + normalized number set as well as symbol icon similarity
  (`src/lib/image/icon-matching.ts`). The icon features are cropped to the dark ink area
  in the 64-unit working image, resampled to 16×16 and mean-centered normalized,
  so offset, scale and paper/cell background between chart and legend crop
  are compensated. Additionally, a background value is estimated as the median of a
  ring around the rough ink bounding box and subtracted
  before feature generation; paper texture and slight shadows distort the symbol shape
  much less as a result. Matches
  are shown separately in the dialog as "Already present"; missing
  numbers/brand are supplemented via merge plan, a missing/deviating
  symbol icon only with confirmed checkbox (`includeSymbolIcon`). Project model:
  `Floss.number2`, `Project.keyFlossCandidates` (incl. `dismissed`,
  normalization/migration) and `Project.keyFlossDiscards` (automatically
  discarded boxes with reason, symbol crop and row preview,
  migration to `[]`);
  Undoable actions `setKeyFlossCandidates` (optionally also sets the
  discards per key image), `updateKeyFlossCandidate`, `dismissKeyFlossCandidates`,
  `removeDismissedKeyFlossCandidates` (deletes dismissed entries so they
  are suggested again on the next scan), `acceptKeyFlossCandidates`,
  `mergeKeyFlossCandidate`.
- Floss model: `Floss.count` is a positive integer (default 2, 0 is
  invalid); `normalizeFlossCount` sets missing/invalid values on load
  and in key extraction to 2, while `updateFloss`/`updateKeyFlossCandidate`
  silently ignore invalid values (0, negative, non-integer).
  Candidates show and edit the strand count before adoption; accepted
  candidates carry it over into the new floss. In summary rows (sidebar,
  existing floss, dismissed candidate) the short form
  `formatFlossStrandCount` is used ("1 strand" / "2 strands"), while the
  form fields are still called "Strand count". In the UI the
  entries are consistently called "floss/flosses"; `Floss`/`flosses` remain internal
  code identifiers.
- Grid suggestion (`src/lib/image/grid-detection.ts`): The grid crop rectified bilinearly
  based on the four grid corners is analyzed in grayscale.
  Narrow dark lines are separated from wide symbols/fills via ridge profiles
  (contrast to the
  transverse neighbors); after square detrending, a DFT with harmonic sum formation yields the
  cell count, preferring divisors over harmonics. The
  suggestion is only applied automatically to an untouched 10×10 default grid
  and remains manually adjustable.

## Grid geometry & image rectification

- The grid domain (`src/domain/gridding`) models corners, columns/rows,
  thick 10-unit lines with nominal cell boundaries derived from position
  (rounded to integers; small systematic drift is rounded to usual
  10-unit block spacings so mixed block sizes like 3 rows
  followed by 10 rows get consistent thin lines and labels),
  proportional thin lines, local waves/curves, crossing shifts,
  edge nodes/waves and the older 3×3 warp mesh.
- Rectification (`src/lib/image/rectify.ts`) is non-destructive: The
  original image blob remains unchanged. For each output pixel, the
  current grid geometry (including waves/curves/crossings/edge and mesh)
  is mapped onto the source image and sampled bilinearly. Image blobs are loaded
  in the views via the shared resource `image-blob-resource.svelte.ts`
  (object URL, loading/error state, cleanup); grid, overlay and
  assignment views use the shared controller
  `chart-image-view.svelte.ts` for selection, loading and rectification cache.
  `src/lib/image/image-loading.ts` bundles the loading of image URLs and blobs.
- The rectified view is displayed with a uniform grid and
  reused in grid, assignment and marking. Results are kept via
  `primeRectifiedImageCache`/`renderRectifiedImageCached` in an in-memory LRU cache
  keyed by image ID + full grid geometry and additionally persisted in the IndexedDB store `rectifiedImages` (key
  `imageId`, fields `gridKey`, `blob`, `createdAt`).
  `chart-image-view.svelte.ts` checks the memory cache first when needed,
  then loads a matching persistent entry (`gridKey` == current
  `getRectificationKey`) and only recomputes if the entry is missing/outdated;
  the result is saved asynchronously. `importProject` writes
  supplied `rectifiedImages` in the same transaction, `deleteProject`/
  `deleteImageBlob` remove them; project export includes only matching
  entries (current `gridKey`, complete corners) in the `.csfairy` archive.
  Supabase deliberately does not sync these derived images.
- The grid view remembers locally whether original or rectified view
  is active; the rectification itself is persisted in project state and is
  undo/redo-capable.

## Color coding & accessibility

- UI markings use a colorblind-friendly Okabe-Ito-based
  palette and are additionally distinguished by shape/border style.
- Grid: local wave points blue (`#0072B2`, while dragging `#005A8E`),
  crossings/edge nodes vermilion (`#D55E00`, while dragging `#B34700`) with
  white ring/dot; the layer toggles show the same colors.
- Assignment: active floss blue (`#0072B2`), other flosses red-violet
  (`#CC79A7`) with solid border, candidates vermilion (`#D55E00`) with
  dashed border; the color legend shows the symbols.
- The binding rules for new/changed colors are in `AGENTS.md`.

## Planned module structure

- `src/domain` – pure domain models and logic (projects, grid, flosses/`Floss`)
- `src/features` – feature modules (Images, Grid, Assignment, Marking)
- `src/lib` – infrastructure (persistence, project transfer, sync, image recognition, geometry/image)
- `src/ui` – reusable UI components

## Touch & iPad support

- `ImageViewport` handles touch pointer events with `touch-action: none`:
  single-finger touch pans the zoomed image, a tap activates the stage, and
  two touch pointers pinch-zoom around the current centroid (distance ratio
  relative to pinch start). Right-click/drag-pan behavior for mouse remains
  separate.
- `GriddingCanvas` supports touch taps/drags for corner markers, major lines,
  wave/intersection handles (via pointer events and window-level drag
  tracking) with a larger 22 px line hit tolerance for touch pointers. When
  `onCellSweepStart` is active (Marking **Area mode**/**Remove**),
  `ImageViewport` disables touch panning and forwards touch pointerdown to
  the grid cell sweep callbacks, so touch drags paint cells instead of moving
  the image; normal mode keeps touch panning and taps toggle cells.
- Coarse-pointer media queries enlarge `.button`, icon buttons, inputs,
  checkboxes, language flags, floss rows and grid handles to usable touch
  targets. Inputs use `font-size: 1rem` (16 px) to avoid automatic zoom on
  iPadOS/iOS. The viewport meta tag includes `viewport-fit=cover` and
  `-webkit-text-size-adjust: 100%` avoids orientation text inflation.
  In Assignment/Marking the editor keeps a compact two-column layout (canvas
  plus floss sidebar) down to tablet portrait widths (switch to single-column
  only at ≤700 px), and only the sidebar scrolls internally. For tablet widths
  and coarse pointers the floss list and filter tools are ordered before the
  key-extraction button and add form (`order` in `FlossSidebar.svelte`), while
  the list remains height-capped and scrollable, so existing flosses are
  immediately visible and selectable without scrolling the page far down.
  Dialogs switch to single-column layouts on narrow widths.
- E2E touch coverage (`tests/e2e/touch.spec.ts`) runs with `hasTouch` at an
  iPad-sized viewport and checks touch taps for project creation, grid corners,
  assignment, marking toggles, pinch zoom and touch-drag area marking, plus no
  horizontal overflow.
