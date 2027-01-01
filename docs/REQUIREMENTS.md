# Requirements – cs-fairy

## Goal

Browser-based application for digitizing paper embroidery patterns
(cross-stitch patterns or embroidery patterns). Use on PC and tablet; primary focus is
initially on Firefox and Chromium-based browsers.

## Basic model

- Users can create **projects**.
- A project goes through the steps **Images → Grid → Assignment → Marking → Statistics → Export**.
- Every process step can be repeated (steps can be run or entered again). Switching
  between steps is pure local navigation: it creates no undo action, changes neither
  `updatedAt` nor `revision`, is not queued in the sync outbox, and does not trigger a
  Supabase sync; the last selected step is remembered locally under
  `cs-fairy.active-step:<projectId>`.
- The selected chart image is remembered locally per project and step for
  **Images**, **Grid**, **Assignment** and **Marking** under
  `cs-fairy.selected-chart:<projectId>:<step>`, so it survives switching tabs
  and reloading without changing project state; in Images the last viewed
  chart image is highlighted.
- Paper charts can consist of **multiple images**.

## Storage & editing

- **Language:** The UI supports **English** (default) and
  **German**. It can be switched at any time via a language switch with flags in the
  header of the project overview and the editor; the selection is stored locally under
  `cs-fairy.language` and restored on the next launch. Imported/legacy project content
  and symbol names may remain German.
- **Appearance:** Dark is the default; a light theme can be selected at any time
  via sun/moon buttons in the header of the project overview and the editor.
  The selection is stored locally under `cs-fairy.theme` and restored on the
  next launch.
- **User guide:** A `?` icon in the header opens the matching English or German
  wiki user guide in a new tab: the general overview guide on the project page,
  or the guide for the active editor step (Images, Grid, Assignment, Marking,
  Statistics or Export).
- **Touch & iPad:** All controls are operable by touch. Tapping works for
  workflow steps, dialog buttons, grid corners, assignment cells and marking
  cells; image views support one-finger pan and two-finger pinch zoom.
  On coarse-pointer devices Undo/Redo remain reachable as a single floating
  bottom-right pair (44 px targets, safe-area aware) while the duplicate header
  buttons are hidden. Grid
  handles/corners use finger-friendly hit areas, and **Area mode** / **Remove**
  in Marking can be painted by touch drag. Coarse-pointer devices receive
  larger touch targets (44 px controls), form inputs use 16 px text to prevent
  iOS/iPadOS focus zoom, and layouts adapt to iPad portrait/landscape without
  horizontal overflow. Header controls and workflow step tabs use a compact
  layout so all steps remain visible without horizontal scrolling on iPad
  portrait and mini widths. In Assignment and Marking the floss sidebar remains
  beside the canvas on tablet widths (including portrait) and can be collapsed
  via the arrow button in its header; an accent-colored **Garne** edge handle
  restores it. The state is remembered locally under
  `cs-fairy.show-floss-sidebar`; the active floss remains visible as a compact
  status pill in the toolbars. Grid, Assignment and Marking keep their toolbars
  sticky while editing long charts, with long hints (and legends) collapsible.
  In Grid the next corner is shown as a visible progress step (for example
  **Corner 2 of 4**), image/size and view controls are grouped, and advanced
  warp tools (waves, intersections, reset) live in a collapsible **Fine
  adjustment** panel; the detection suggestion uses a clear primary **Apply
  suggestion** action. On coarse/narrow layouts the language flag and theme
  icon are shown directly as 44 px dropdown buttons in the header; tapping
  each opens its selection list. On desktop the controls stay inline in the
  editor header and remain visible across all workflow step switches, while
  the compact touch controls also stay reachable after switching steps. On touch devices floss actions and secondary
  image-card actions (move, delete) are available through an always-visible
  **…** menu while primary actions
  (select floss, edit, fullscreen) stay visible; deleting a floss uses an
  in-app confirmation dialog that notes how many assigned cells are removed.
  Dialogs share the same fixed-header/fixed-footer pattern with a scrolling
  body, stacked full-width touch footer actions, explicit initial focus and
  focus return to the trigger; status feedback uses `aria-live` and project
  messages appear as a toast. Semantic design tokens define readable
  success/warning/danger colors and surfaces for both themes, and typography
  and spacing follow shared font-size and spacing scales. Project cards open
  from the whole card area, and
  deletion asks in a dedicated dialog with trash/restore information. The XSD
  layout dialog keeps header and actions fixed while only its board scrolls,
  and a compact preview of the current XSD arrangement is shown next to
  **Change layout**. Statistics use readable labels (at least 0.8 rem), offer
  **Today**/**All time** quick ranges, visible chart scroll arrows/fades for
  horizontal scrolling, and a collapsible daily list without an inner scroll
  trap. The add-floss control sits at the top and the compact floss list keeps
  more flosses visible without scrolling far down.
- **Keyboard & ARIA:** Undo and redo buttons support `Ctrl/Cmd+Z`,
  `Ctrl/Cmd+Shift+Z` and `Ctrl/Cmd+Y`; shortcuts are ignored while typing in
  inputs. A visible **Kürzel** button in the editor and the `?` key open the
  keyboard shortcut help (closed with `Esc`), and focus returns to the
  trigger after closing. Status feedback consistently uses
  `role="status"` with `aria-live="polite"`; errors use `role="alert"` with
  `aria-live="assertive"`.
- **Every input is saved.**
- **Changelog:** The footer version button opens a bundled, bilingual changelog
  dialog with the current release expanded and highlighted, older releases
  collapsible, localized dates, changes grouped by added/improved/fixed, and
  links to the matching commit and GitHub releases. It works offline without
  network requests. After a version change since the locally stored seen
  version, a dot marks the footer button until opened. The current
  `package.json` version must have a changelog entry (unit-tested).
- **PWA & offline:** Production builds ship a web app manifest and service
  worker. Builds without Supabase configuration are named **Cross Stitch Fairy
  Local** (purple icon with LOCAL badge); builds with
  `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are **Cross Stitch Fairy
  Cloud** (blue icon with CLOUD badge). Display name and short name are
  identical. `start_url`/`scope` are
  relative so `/cs-fairy/` and root hosts work. A PWA is bound to its origin;
  local and cloud installations keep separate IndexedDB data. The footer
  **Install app** button triggers the browser prompt when available and
  otherwise shows platform guidance (iOS/Safari, Firefox desktop, other
  browsers); standalone installations hide it. After the first online load
  the service worker precaches the app shell, variant icons, OCR
  worker/WASM/model and HEIC decoder, so local editing, HEIC import, OCR
  legend extraction and `.csfairy` export work offline. Supabase API, Auth,
  Storage and Realtime requests are never cached. Updates never reload
  automatically: a status banner offers **Reload now** or **Later**, and the
  waiting worker activates only after confirmation. After **Later**, the banner
  stays hidden and background update checks pause until the next app start or
  until returning to the project overview; in the project overview the prompt
  reappears at most once every 30 minutes. Update checks run at startup, when
  the app returns to the foreground or reconnects (throttled to once every 15
  minutes), and every 30 minutes while visible and online. Persistent storage is
  requested best-effort via `navigator.storage.persist()`; `.csfairy` exports
  and optional cloud sync remain the backup paths. Push notifications,
  background sync, share target and File System Access API are out of scope.
- **Unique project names:** Project names are trimmed and compared
  case-insensitively. Creating or renaming to an already used name is rejected with an
  error message. If the name of an imported project collides with an existing name,
  it is automatically given a suffix `(2)`, `(3)` etc. – depending on the existing
  copies (also for “Import as copy”).
- **Undo and redo:** There are undo and redo buttons for every input.
  The history is limited to the **last 30 actions** per project
  (undo and redo stacks); older entries are discarded or truncated when loading
  existing projects. The history remains purely local and is not part of
  export/import or Supabase sync.
- **Project export/import:** Projects can be exported from the project overview as a
  single `.csfairy` file and imported on another device without sync.
  - **Format:** ZIP container with `manifest.json` (`format: "cs-fairy-project"`,
    `formatVersion`, export timestamp, app version, project overview,
    entry directory with image paths, MIME type, size and optional
    SHA-256 checksum), `project.json` (complete project state with
    existing `schemaVersion`) and `images/` (original image blobs without
    Base64 detour). The local undo/redo history is not exported; old
    archives with `history.json` remain readable, and the history is ignored in that case.
    New optional fields/entries can be added without increasing the version;
    incompatible changes increase `formatVersion`. Archives with a newer
    format or project version are rejected with a clear message.
  - **Import:** rejects files over 512 MB before reading and inspects ZIP
    metadata before decompression (maximal 1 GB unpacked, 128 archive
    entries, 50 project images, 32 MB per image); checks format, version,
    safe paths, safe project/image IDs, image MIME types, size limits,
    checksums and image references, normalizes imported project collections
    and strips unsafe or external image/icon URLs (inline icons must be
    bounded PNG/JPEG/WebP data URLs), and atomically writes the project, empty
    local history and images to IndexedDB. Imported projects start without undo
    history.
  - **ID conflict:** If the project ID already exists, a dialog appears with
    **Import as copy** (new project and image IDs including
    rewritten references; history starts empty) and **Replace**.
    **Replace** requires a second explicit confirmation with a note that the local
    project including images and local history will be permanently deleted.
- **Synchronization (optional):** Projects can be synchronized between devices via
  **Supabase Cloud** (free tier). Connection settings are read at startup from
  `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (e.g. `.env.local`), are
  not editable in the UI, and reject the service-role/secret key. Sign-in via
  email/password (including registration) uses the Supabase client.
  - **Local-only on GitHub Pages:** On `github.io` / `*.github.io` hosts,
    Supabase environment configuration is ignored, only local storage is
    available, the Cloud mode button is disabled, the sign-in/registration
    form is hidden, and the sync dialog shows a notice that Cloud sync is not
    supported there. Without Supabase environment configuration, the Cloud
    button is disabled and sign-in/registration is hidden as well (local
    development shows the `.env.local` hint instead).
  - **Local-first & queue:** IndexedDB remains the local source; every
    input is saved locally immediately and additionally queued in a persistent
    outbox (`syncOutbox`). Repeated saves of the same
    project are consolidated, images are queued once. If Supabase is
    unreachable or paused, the app continues working locally; the
    sync status shows pending changes, retry attempts run with
    backoff (additionally on online/visibility/focus changes, page restore and
    Supabase Realtime change hints, plus 60 s poll only when the tab is visible
    and “Sync now”). Brief successive
    local changes are bundled via a 1 s debounce before
    being written.
  - **Remote updates in an open editor:** When a sync pull changes or deletes
    the currently open project, `EditorView` locks the controller (blocking
    edits, undo/redo and image imports) and shows a banner offering **Reload**
    or **Save as copy**. Reload re-reads the project from local IndexedDB;
    saving a copy uses `createProjectCopy`, queues it for upload, then reloads
    the updated project (or returns to the project list after remote deletion).
    This adds no extra Supabase requests.
  - **Transmission:** Only the project state (without local undo/redo history)
    is mirrored into `public.projects`; embedded data URL assets (symbol icons,
    legend previews) are first extracted and stored as separate compressed,
    content-addressed storage blobs under
    `<userId>/project-assets/<projectId>/<sha256>.json.gz`; asset hashes already
    successfully uploaded are remembered locally and not written to storage again.
    The JSONB columns themselves are stored gzip-compressed/Base64 as a wrapper with
    an optional asset reference (uncompressed legacy rows remain readable). Cloud
    downloads, storage IDs/paths and gzip decompression enforce validation and
    size limits; oversized, path-unsafe or corrupt payloads are rejected before
    being stored locally. A project
    upsert is skipped if the remote state already carries the same timestamp and
    the same revision (no unnecessary no-op write). Original images are stored in the
    private storage bucket `project-images` under `<userId>/<imageId>.<ext>` with
    metadata in `public.project_images`. On sign-in/startup/refresh,
    remote changes including referenced assets are loaded, missing images are
    downloaded, and locally missing or newer projects are uploaded.
    Images and compressed asset blobs are capped at the Supabase Free
    50 MB per-file limit on upload and download; compressed project JSON is
    capped at 32 MB. The bucket enforces the same 50 MB limit and an allowed
    MIME-type list server-side. `supabase/schema.sql` additionally raises the
    `statement_timeout` of role `authenticated` to 60 s (default 8 s) and
    reloads PostgREST; the old `history_json` column is removed so that the
    project upsert no longer rewrites large history values.
  - **Retention & cleanup:** Deleted projects remain as `deleted_at`
    tombstones for 30 days (local trash entries expire after 30 days as well,
    while still keeping at most the 3 most recent). The scheduled
    `supabase/functions/cleanup-expired` Edge Function calls the service-only
    `claim_expired_projects` RPC to atomically enqueue image files and the
    project-assets folder in `storage_cleanup_queue`, delete the expired
    database rows and then remove Storage objects in bounded, paginated
    batches. Deleting an auth user enqueues the user's whole Storage folder
    because the database cascade does not delete Storage objects. The cleanup
    function requires a server secret bearer key from `SUPABASE_SECRET_KEYS`
    (legacy fallback: `SUPABASE_SERVICE_ROLE_KEY`) and is never exposed to the
    client.
  - **Encryption/trust model:** Cloud sync relies on HTTPS/TLS transport,
    Supabase provider-managed encryption at rest, private buckets and per-user
    RLS. No client-side/end-to-end encryption is implemented: Supabase admins,
    `service_role` access and the project owner can technically read synced
    images and project data. The CSP only allows the configured Supabase origin
    in `connect-src`; builds without configuration stay at `'self'`.
    Dev/preview and generated `_headers` add HTTP-only hardening
    (`frame-ancestors 'none'`, `X-Frame-Options: DENY`, HSTS, `nosniff`,
    `Referrer-Policy`, `Permissions-Policy`).
  - **Schema & cleanup hardening:** `supabase/schema.sql` enforces bounded,
    format-checked project/image/queue metadata (IDs, names, revisions,
    compressed JSON size, MIME allowlist, file size, SHA-256, user-scoped
    storage paths, attempts) for direct REST writes. The cleanup Edge Function
    pins `@supabase/supabase-js@2.121.0` with a Deno lockfile, compares hashed
    bearer tokens in constant time, drops invalid queue rows, retries failed
    rows up to 5 attempts and dead-letters/removes them afterwards.
  - **Conflicts/deletions:** Pending local edits are compared against the last
    synced remote base (`cs-fairy.sync-base:<userId>:<projectId>`). If the
    remote project changed or was deleted meanwhile, sync registers a conflict
    for that project and skips it until the user chooses **Use cloud version**,
    **Upload local version**, or **Keep both** (adopt cloud at the original ID
    and save the local version as a uniquely named copy with new IDs).
    Tombstones (`deleted_at`) propagate deletions when there is no local
    conflict. Colliding remote names are made locally unique with `(2)`,
    `(3)` etc. Deleted local projects are marked remotely as tombstones.
  - **Free-tier note:** Supabase pauses free projects after about 7 days of
    low activity (warning emails; data is retained and can be resumed in the
    dashboard within the recovery window – currently 1 year). The Free plan
    includes 50 MB per file, 1 GB Storage and 500 MB database, but no automatic
    backups; `.csfairy` exports remain independent backups.
  - **Configuration/secrets:** The Supabase URL and anon/publishable key are
    read exclusively at startup from `VITE_SUPABASE_URL` /
    `VITE_SUPABASE_ANON_KEY` (for example in `.env.local`); they are not
    stored in `localStorage` and cannot be edited in the UI. Dev/build fail
    before bundling if any `VITE_*` value contains an `sb_secret_` or
    service-role key, so secrets never land in the public bundle. The client is
    loaded dynamically only when both values are present and valid; the Cloud
    URL must use HTTPS (HTTP only for localhost) and must not contain
    credentials, query parameters or fragments. On
    GitHub Pages (`github.io` / `*.github.io`) the configuration is ignored
    and Cloud sync is unavailable; the sync dialog explains this and offers
    only local storage.
  - **Storage mode switchable:** In the sync dialog, you can switch between **Local** and
    **Supabase**. The mode is persisted locally
    (`cs-fairy.sync-mode`); if an environment configuration is present,
    Supabase is the default, without configuration local. In local mode,
    credentials, sign-in and pending outbox entries are retained, but nothing
    is synchronized; local changes continue to be queued and are automatically
    transferred when switching back to Supabase.

## 1. Images

- Select local image files and add them to the project (at most 50 images per
  project, including chart images and legends; at most 32 MB per image).
  Direct imports enforce file-size, dimension and pixel-count limits before
  decoding/HEIC conversion, and normalize MIME types through the shared image
  allowlist (unknown types are rejected; project normalization also drops
  invalid stored MIME types).
- Each image can have an optional **display name** (falls back to the original
  file name) and an optional **description/comment**; both can be edited in
  the image card, are kept in the project (archive/sync), shown on the card
  and in the fullscreen view, and display names are used in image selectors,
  lists and statistics.
- Images can be rotated non-destructively in 90° steps (clockwise or
  counterclockwise) directly on the image card and in the fullscreen view. The
  rotation is undoable, stored in the project (archive/sync), and applied
  consistently to previews, Grid, Assignment, Marking, legend extraction and
  export; existing grid geometry stays attached to the rotated image content.
- Images are distinguished into two types:
  - **Chart images:** Serve as the basis for Grid, Assignment and Marking.
  - **Legends:** Serve as a reference (e.g. the original legend) and for
    extracting flosses from the legend. They are neither marked nor
    edited.

## 2. Grid

The grid consists of several sub-steps:

1. **Choose grid corners:** Select the corners of the grid on an image.
2. **Create grid:** Specify the number of rows and columns. Image detection
   provides an initial suggestion that is applied automatically to an untouched
   grid. The **Apply suggestion** button is only offered initially or after
   setting corners when the columns or rows field is empty; manual size entries
   suppress it until a size field is cleared.
3. **Move thick lines:** Chart images consist of 10×10 blocks that are
   separated by thick lines. The thick lines of the suggestion can be
   moved.
4. **Wave lines:** Since images may be warped, the lines can be
   bent/waved. In wave mode, wave points and intersection points must be
   selected by tap/click before they can be dragged.

Moving grid corners and thick lines requires activating **Move**; the target
must then be selected by tap/click before dragging (keyboard arrow movement
also requires Move mode and a selected line). The magnifier appears as soon as
a corner, thick line, wave point or intersection point is selected. Hiding the
overlay keeps the selected mode and selection, so showing it again resumes the
same state. When zoomed in, the numbers of visible thick lines stay pinned to
the top and left edges of the image viewport so orientation is preserved
without covering cells.

Straightening: Depending on image quality, straightening the image in several
steps is necessary. After steps 1, 3 and 4 the image is straightened (not after
step 2).

## 3. Assignment

- **Create floss:** A floss is assigned to a cell
  by clicking a symbol on a cell.
- **Floss details:**
  - Stitch type: Cross (default), Half, 3/4 and other existing
    stitch types (extensible).
  - Optional: number and optional second number for blends (e.g. 310 + 379).
  - **Strand count:** Positive whole number, default **2**; **0** is not allowed.
  - **Uniqueness:** If stitch type, strand count, brand, number and
    blend number are identical, no new floss is created; creation is rejected
    with a notice.
- **Symbol detection:** Automatically running image detection marks similar
  symbols and shows them as candidates.
  - The threshold is adjustable and defaults to **80 %**.
  - Changes to the threshold are saved.
  - Incorrect candidates can be removed.
  - Accepted candidates are marked as associated cells.
- **Manual assignment:** Cells can also be added manually.
- **Active floss display:** Assignment and Marking show the active floss
  identically with its symbol, stitch type, optional number(s) and strand
  count as a compact number with a strand icon; the brand and the word
  “strands” are omitted visually, while the strand count keeps its accessible
  full label.
- **Floss selection:** Opening a project starts without an active floss.
  Clicking a floss in the sidebar activates it for assignment and marking;
  clicking the active floss again deactivates it (also after reloading a
  project). The sidebar scrolls the active floss into view when the active
  selection changes. With no active floss, clicking an already assigned cell or
  triangle activates the floss assigned there; clicking an unassigned cell
  creates a new floss as before.
- **Unassigned overview:** Assignment shows how many cells are not yet fully
  assigned. A toggle highlights those cells in the image; for split cells only
  the missing triangle half is highlighted.
- **3/4 stitches (split cells):** Dedicated **3/4 stitch** mode; no separate
  diagonal selection is needed. Clicking/tapping near a cell corner assigns the
  triangle anchored at that corner (top-left, top-right, bottom-left or
  bottom-right) to the active floss; the complementary triangle of the same
  diagonal remains free for another floss. Full cells and partial cells are
  mutually exclusive, and a conflicting diagonal replaces existing assignments
  of the cell. Symbol detection uses the respective triangular crop and shows
  candidates with triangle indication; **Remove** removes clicked halves
  individually.
- **Remove mode:** There is a mode to remove assigned cells from the active
  floss again by click. On PC, right-clicking an assigned cell or triangle removes
  the assignment directly (also for a different floss); right-click dragging continues to pan
  the view.
- **Extract flosses from legend:** In the floss sidebar, a button opens a dialog
  for legends.
  - Drag a legend area rectangle in the legend (also for photographed,
    slightly skewed legends; automatic skew correction and
    table line removal before detection). Legend preview with zoom
    (buttons, mouse wheel, double-click) and panning (right-click drag, one
    finger, or two fingers). On touch devices one-finger panning never draws a
    scan region; activate **Mark region** first to draw the scan rectangle, after
    which panning resumes automatically.
  - One brand per scan; stitch type defaults to Cross and is editable
    per candidate before applying. Symbol column selectable left or right.
  - OCR runs locally in the browser in a Web Worker; the library, WASM core
    and recognition model are bundled with the app and served from the same
    origin (no third-party CDN requests; the app enforces a Content-Security
    Policy).
  - For each recognized row, number, optional blend number and a
    symbol crop are suggested as a candidate. Photographed legends with multiple
    columns/boxes and framed symbols are also recognized: symbol boxes are found
    as rectangles, the number fields beside them read individually (numeric OCR passes
    with digit whitelist, including single-box check against 6/0 confusion) and
    merged. Candidates appear row by row from left to
    right and then from top to bottom, so that the right column or right side is also
    fully captured. Legends without symbol boxes use the previous row parser as a fallback.
  - Candidates can be accepted or dismissed (dismissed ones remain hidden on
    a new scan and appear as cards with preview and details). Dismissed
    candidates can be removed from the list; this removes the suppression and
    the entry gets another chance as a candidate on the next scan.
  - Automatically discarded entries: If box-based detection finds a symbol box
    but cannot read a number (number field too narrow, no digits in the crop
    or OCR without number), the entry is shown in the **Automatically discarded**
    section with row preview (symbol and number field) and reason instead of
    silently disappearing. Dismissed candidates and automatically discarded entries
    can be viewed by clicking the preview in a detail view with a large image and all
    details; the lists are stored with the project and support undo/redo.
  - Matching against existing flosses via brand + numbers and/or symbol image;
    existing matches appear separately. The symbol image comparison crops
    the symbols to their ink area before comparison, so that the same
    symbol from chart image (cell crop) and legend is recognized as a match despite
    differing border, scale or offset – even if the existing floss does not yet
    have a number. During merging, missing numbers/brand are added; a missing or
    differing symbol icon is only adopted or replaced after explicit confirmation.
  - **Show legends:** In Assignment and Marking, a reference bar with legends can be
    shown and hidden next to the working view (multiple images selectable,
    zoom via buttons/mouse wheel/double-click, panning via right-click drag); visibility is
    remembered locally.
  - Candidates, edits, acceptances, merges and dismissals support
    undo/redo and are saved locally.
- **Sidebar:** Shows the flosses used so far. Deleting a floss is
  confirmed beforehand; if cells are assigned to the floss, the dialog also states
  their number and that they will be removed. A floss's icon is the first clicked
  cell. Stitch type, strand count in compact form
  (e.g. “Cross · 2” with a strand icon) and optional number are visible there at a glance;
  the form fields are still called “Strand count”. Above the
  list is a compact search across stitch type, brand, number, blend number and
  icon name; categorical filters by stitch type and strand count, the option
  “Only without cells” for flosses without assigned cells, and a
  sorting option (Default, Stitch type, Number, Stitch type & number; numbers
  numeric, entries without number last) with reset live in a collapsible
  filter panel. The add-floss form is collapsible at the top of the sidebar
  on desktop and iPad; it starts expanded for an empty project and collapsed
  when flosses already exist. The creation form is compact and two-column.
  Floss cards use compact single-row layout where space allows so more entries fit into the
  sidebar at once; on touch devices the action buttons are shown on the
  active floss. As soon as cells are assigned to the floss,
  the entry also shows the number of assigned cells
  (e.g. “3 cells”); with 0 assignments the row is omitted.
  Newly created flosses (manually or via legend import) automatically become
  the active floss. The sidebar remains within the viewport height
  (sticky) and only the floss list scrolls independently with many flosses; wheel
  scrolling at the end of the list does not jump to the whole page.
- **Edit icon:** Via the “Edit icon” button on the floss entry, the displayed
  symbol can be replaced. A dialog shows the 5 most similar symbol
  suggestions from a bundled vector symbol library with 266
  symbols (common cross-stitch characters as well as digits 0–9, uppercase letters A–Z
  and bold uppercase letters as chart symbols; matching against the extracted icon, including
  similarity value) and a searchable symbol overview grouped by categories, plus 16 color presets and a free color picker as icon alternatives.
  Matching normalizes position, size, aspect differences, background/contrast
  and noise and tolerates rotations up to ±30°, so tilted, filled or
  low-contrast legend crops still rank the intended symbol first.
  The symbols are rendered as their own SVG paths and are
  independent of installed system fonts. A selected symbol is used as the
  display icon (`symbolId`); the extracted icon remains stored unchanged internally
  in `symbolIcon` and continues to be used for matching
  during extraction from the legend. “Use extracted icon” restores the
  original display. Via “Export extracted icons”, all stored extracted icons can be
  downloaded as JSON for the development workflow for vectorization and
  library maintenance.
  Older stored Unicode characters are automatically migrated to the
  matching symbol ID on load.

## 4. Marking

- After assignment, you can switch to the Marking step.
- Clicking a floss entry in the sidebar highlights the associated
  cells; clicking the active floss again deselects it, so that
  no floss can be active during Marking either.
- Clicking a cell marks it in color as “finished stitched”; clicking
  again removes the mark. On PC, right-clicking a cell removes its
  mark (right-click dragging still pans).
- **3/4 stitch mode:** Dedicated split mode; clicking near a cell corner
  marks the triangle anchored at that corner (top-left, top-right,
  bottom-left or bottom-right) as finished. Clicking the triangle again or
  right-clicking it removes only that triangle. The complementary triangle
  remains free for another mark, and the marked-cell count counts unique
  cells.
- **Remove mode:** There is a mode to remove marks by click or a
  dragged stroke across multiple cells; a full-cell removal also clears
  split-triangle marks in that cell.
- **Area mode:** There is a mode to draw an area; the
  swept cells are marked as finished (dragging with the mouse button held).
  Sweeping a full cell replaces conflicting split-triangle marks in that cell.
- **Parking:** A floss can be parked as an active thread on an unmarked cell
  assigned to it or not assigned to any floss; cells assigned to another floss
  are not valid parking targets. With an active floss, the **Park** mode toggles
  a distinct diamond marker on the selected chart image; tapping another valid
  cell moves the parking spot and tapping the same cell removes it. Parked
  flosses are listed per chart in the **Garne / Geparkt** switch of the floss
  sidebar with row/column position, selection and unpark action. Removing a
  floss or image, reassigning a cell to another floss, or changing the grid
  cleans up invalid parking entries, and parking is undoable and part of
  export/sync. An optional setting **Advance parked floss automatically**
  (off by default) moves a parked floss after its cell is marked to the next
  unmarked assigned cell in row-major order (left to right within a row,
  then top to bottom), or removes the parked state when no such cell remains.

## 5. Statistics

- The **Statistics** step summarizes all chart images with a complete grid:
  marked stitches, remaining stitches, total stitches, completion percentage,
  a progress bar and progress per chart image when there are several.
- Marking activity is recorded per local calendar date with newly marked and
  removed stitch counts. Statistics show today's marked stitches, a bar chart
  switchable between days, months and years, custom start/end ranges per scale
  and all recorded days as a list. The standard ranges span at most the last
  14 days, 12 months or 5 years, but never start before the first marked
  stitch; custom ranges can cover any period from the first marked stitch to
  the current date; the end selection may extend up to the current day + 14
  days, the current month + 12 months or the current year + 5 years.
- Additional metrics: active days (days with newly marked stitches), average
  marked stitches per active day, current and longest streak, best day and an
  estimate of remaining active days at the current average.
- Undo/redo reverts marking actions together with their daily activity.
  Projects created before statistics tracking still show totals and progress
  from their stored markings; daily history starts with new marking actions.

## 6. Export

- The **Export** step exports all chart images as **one PDF**. Additionally,
  the whole project can be exported as one **Pattern Maker XSD file** (`.xsd`):
  all chart images with a grid are arranged using the saved **XSD layout**
  edited in the Images tab via **Layout ändern**: a dialog shows every chart
  image as a labelled preview box on a grid board; tap/click a box and then a
  cell to move it (tapping an occupied cell swaps places), and rows/columns
  can be added. Positions (`xsdImagePositions`) are saved with the project;
  newly added images are appended below the current layout, so the default is
  a vertical stack. Grid blocks use the widest chart per column and tallest
  chart per row; charts align top-left inside their block. The project
  flosses become the palette (brand, number, optional blend number, strands and
  the actual Anchor/DMC thread colour and name when the number is known;
  otherwise a deterministic generated colour and the symbol/stitch name),
  assigned full cells become full stitches and split 3/4 cells become quarter
  stitches; unassigned cells remain empty. The XSD button is only enabled once at least one cell has been
  assigned. Each chart image that does not yet have a complete, fully assigned
  grid shows a hint line that the XSD is incomplete.
- If enough space remains for a readable grid (minimum cell size), **page 1
  contains the legend together with the first chart image**; otherwise the
  legend occupies page 1 alone. Remaining chart images follow on further pages.
- The legend lists **all flosses of the project**, grouped into separate
  **stitch-type categories** in the fixed stitch-type order, with numeric
  sorting by number inside each category and up to **4 flosses per row**.
  Icons use the assigned vector symbol first, otherwise the extracted symbol
  image, otherwise the floss text fallback.
- For each chart page: if the chart image has a complete grid and **every cell
  is assigned** (full cells or complementary 3/4-stitch halves), the chart
  defaults to a generated clean grid with major grid lines and the assigned
  symbols/triangles; per chart image the user can alternatively choose the
  **straightened (rectified) image** in the Export step. If assignment is
  incomplete, the page contains the straightened image.
- Chart images without a complete grid are skipped in the Export step with a
  hint to finish the grid first.

## Current implementation status

### Implemented

- **Projects & storage:** Create, open, rename, delete with
  unique, trimmed and case-insensitively compared
  project names (duplicates on creation/renaming are rejected); local
  storage in IndexedDB including history; undo/redo via button and
  keyboard (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`, `Ctrl/Cmd+Y`) plus visible
  shortcut help (`?` / **Kürzel** button; `Esc`, arrow keys and
  Delete/Backspace for grid editing), limited to the last 30
  actions. Deleted projects (local or remote) are archived locally with
  project state, history and images; the trash keeps the 3 most recently
  deleted projects for 30 days and offers restore (reviving the project in
  Supabase sync). Each trash entry shows the remaining days until permanent
  deletion; entries with 3 or fewer days left are highlighted with an
  “expires soon” label and warning styling.
  Export as `.csfairy` file (versioned manifest, project state,
  original images; without history) and import with checks, atomic writing
  and conflict dialog (**Import as copy** with newly assigned IDs or
  **Replace** with a second safety confirmation); imported projects start
  with empty local history. Colliding import names automatically receive
  `(2)`, `(3)` etc.
  - **Supabase Cloud sync (optional):** Connection settings read exclusively
    from `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` at startup (not
    editable in the UI); email/password sign-in and registration; status
    display in project overview and editor; local IndexedDB + persistent
    outbox with consolidation and backoff; per-project sync badges (synchronized,
    pending count, error, conflict) and image upload/download progress/errors;
    direct “Sync now” button in the editor; push/pull of project state (without
    history) and images via `public.projects`, `public.project_images` and the
    private bucket `project-images` (50 MB/MIME limits); RLS policies, schema
    and cleanup queue in `supabase/schema.sql`; 30-day tombstone/Storage
    cleanup via `supabase/functions/cleanup-expired`; tombstones, unique names,
    and a conflict dialog offering **Cloud version**, **Local version** or
    **Keep both** (local copy) when local and remote changes diverge;
    `.csfairy` remains an independent backup.
- **Images:** Import via file selection or drag & drop, chart image/legend type,
  sorting, removing, non-destructive 90° rotation on the card and in fullscreen
  view, fullscreen view with zoom and pan, overlay,
  HEIC/HEIF conversion to PNG, legends as reference and extraction source.
- **Grid:**
  - Set/move/reset grid corners, magnifier and toggleable
    overlay.
  - Column/row count (columns first) with column/row icons and
    tooltips; default values and 10-unit grid lines.
  - Automatic initial suggestion for columns/rows from the chart image crop
    rectified using the grid corners (line analysis despite symbols);
    automatic application only for an untouched 10×10 default grid, manual
    adjustment possible at any time. The **Apply suggestion** button is shown
    only initially or when corners are set and the columns or rows field is
    empty; manual size entries suppress it.
  - Move, add, delete thick lines every 10; whole
    cell labels outside the grid (via vertical, left of horizontal lines); thin lines distributed proportionally between the frame and
    moved thick lines, with integer cell boundaries per block derived from the position
    (also for mixed block sizes such as
    3 rows followed by 10 rows; small systematic drift is
    rounded to multiples of 10) and clipped at the deformed frame.
  - Guided four-phase toolbar: **1 Set corners**, **2 Bold lines**,
    **3 Intersections**, **4 Wave points**. Phases 2–4 and straightening are
    enabled after all four corners are set; the active phase's hint is shown
    on its own line above the buttons, followed by phase-specific actions.
    The highlighted **Straighten** action (including reset and original /
    straightened view toggle once active) sits with the image-view controls
    on the right side of the canvas toolbar and stays available in every phase.
  - Two layers in colorblind-friendly Okabe-Ito colors: blue local
    wave points on thick lines and frame blocks (double-click deletes)
    as well as vermilion intersections and free border nodes; newly created
    wave points are selected immediately, and local reset is available.
  - Non-destructive image straightening via tiled canvas from corners/perspective,
    moved thick lines, local waves/curves, intersections,
    border shifts/waves and warp mesh (preferring a Web Worker with
    `OffscreenCanvas`, falling back to tiled main-thread rendering; bounded
    per-tile source crops avoid full-size pixel copies). Toggleable editable
    original view and read-only straightened view; phase tabs remain
    available in the straightened view to return to editing, and the
    straightened
    PNG is stored in IndexedDB (`rectifiedImages`) matching the grid geometry,
    kept in memory (LRU) and reused in Grid,
    Assignment and Marking without recalculation. Above 200 % zoom, the visible
    straightened area is rendered as a bounded high-resolution crop from the
    original source and overlaid, preserving sharpness up to the maximum 800 %
    zoom without enlarging the stored rectified PNG. Assignment and Marking
    always use the straightened view so cell overlays and clicks match the
    chart grid, even while the grid's straightening toggle stays off.
    Optionally it is exported/imported in the `.csfairy` archive; only changed
    geometry or missing cache triggers a new calculation.
  - Compatibility with older stored 3×3 mesh/curve data
    (normalization on load, shared reset).
- **Assignment:**
  - View of the chart image with straightened, uniform cell grid;
    clicking a cell assigns it to the active floss (without floss,
    a new floss is automatically created); the symbol crop of the first
    cell is stored as the floss icon. Manually adding further
    cells to the active floss is possible.
  - **3/4 stitches:** Dedicated **3/4 stitch** mode with two diagonals; clicks
    assign only the clicked triangle half (`GridCellRef.part`), the
    opposite half of the same diagonal remains available for another floss,
    full cells and other diagonals replace existing assignments of the
    cell. Overlay draws triangle polygons, detection extracts separate
    12×12 features per triangle (with diagonal distance) and compares only the same
    triangle position; candidates show triangle indication and cropped
    preview, **Remove** hits the clicked half.
  - **Symbol detection & candidates:** Every manually clicked cell triggers
    symbol detection as its own reference; the candidates are the
    union of the hits of all manually clicked references.
    Symbol detection in the browser via normalized cell image comparisons,
    adjustable stored threshold (default 80 %), dashed
    candidates and separate candidate window with symbol previews,
    coordinates and similarity. Tapping marks a candidate for
    dismissal, a general Accept button (focused on opening,
    also triggerable via the Enter key) accepts all unmarked and
    dismisses the marked ones; additionally **Dismiss all** dismisses all
    candidates at once. After clicking a reference cell, the candidate window
    opens automatically as soon as candidates were found; if no candidates
    are found, it stays closed and the hint “No candidates
    found.” appears in the main view. Accepting/dismissing is exclusively possible in the
    candidate window; the main view offers only “Review
    candidates” (for reopening) and the Remove mode.
  - **Colors & Remove mode:** All assigned cells of other flosses
    remain visible (reddish purple), while the active floss is marked blue and candidates
    are marked dashed vermilion (colorblind-friendly
    Okabe-Ito-based palette); a color legend explains the colors. The
    **Remove** mode removes assigned cells again from the
    active floss by click (including detection reference); removed cells are
    dismissed as candidates for that floss so they do not immediately reappear.
    Right-clicking an assigned cell or triangle removes the assignment directly
    (via the respective floss, also without an active mode and for another
    floss) in an undoable action.
  - **Flosses & sidebar:** Create, edit and delete (with prior
    confirmation, including a note about associated cells deleted as well) with stitch type,
    strand count (default 2, only whole numbers ≥ 1, 0 not allowed), brand
    as well as optional number and optional blend number. Entries show
    stitch type, strand count in short form (e.g. “Cross · 2 strands”), brand/numbers
    and – if assigned – the number of assigned cells (“N cells
    assigned”). Above the list are a search across stitch type, brand,
    number, blend number and icon name, filters by stitch type and strand count, the option
    “Only without cells” as well as a sorting option (Default, Stitch type, Number,
    Stitch type & number; numbers numeric, entries without number last) with
    reset; the header count shows `visible / total` when options are active.
    The creation form is compact and two-column; the list scrolls independently with many
    flosses within the sticky sidebar. Duplicate flosses with
    identical stitch type, strand count, brand, number and blend number are
    not created; the creation form then shows a notice. Also on automatic creation from a cell or during
    legend extraction, an existing matching floss is used instead or no duplicate is
    created.
  - **Icon editing & vector library:** “Edit icon” shows the 5
    most similar suggestions from the bundled vector symbol library (266
    symbols, incl. digits 0–9, uppercase letters A–Z and bold uppercase letters)
    and a searchable,
    category-grouped overview; the symbols are rendered as their own
    SVG paths and are independent of system fonts. A chosen
    symbol is used as the display icon (`symbolId`), the extracted icon
    remains stored in `symbolIcon` for legend matching; “Use extracted
    icon” restores the original display. “Export extracted
    icons” downloads all extracted icons as JSON for the
    development workflow.
  - **Straightened images:** Persistent cache in IndexedDB
    (`rectifiedImages`: image ID, grid key, PNG blob), reuse
    in Grid/Assignment/Marking, optional export/import as
    `rectified/…` entries incl. `entries.rectifiedImages` in the `.csfairy` archive
    (old archives remain readable, old readers ignore the extra files).
  - **Legend extraction:** Dialog from the sidebar with
    legend selection, rectangle selection of the legend, one brand per scan,
    default stitch type (editable per candidate) and symbol column option;
    preprocessing with skew correction and table line removal,
    lazily loaded Tesseract.js OCR in a Web Worker, row parser for
    numbers/blend numbers and symbol crops; candidates with editing,
    accepting, dismissing, separate matching (brand + numbers and/or
    symbol similarity) and merging with confirmed icon adoption.
    Dismissed and automatically discarded entries remain viewable with preview, reason
    and detail view; dismissed candidates can be released again for a
    new scan.
  - **Development workflow vector symbols:** Exported icons are
    vectorized via Python/potrace and checked in a local review page (name,
    category, accept/dismiss, name suggestions via vector similarity);
    a manual editor allows removing, drawing and lines,
    re-vectorizing the edited canvas as well as restoring the
    original path. Accepted symbols end up in `custom-symbols.ts` and are
    available to the app as their own library.

- **Marking:** For each chart image, the finished marked cells are
  stored in `Project.markings` (full cells and split triangles, normalized and
  deduplicated). A click on a cell toggles the mark; in the **3/4 stitch
  mode**, a click near a cell corner toggles the triangle anchored there; in
  **Area mode**, the swept cells are marked as finished while dragging with an
  interpolated line and applied in an undoable action; in **Remove mode**,
  marks are removed by click or dragged stroke in an undoable action, as well as by
  right-clicking a cell (right-click dragging continues to pan the
  view). Colorblind-friendly and additionally distinguishable without color
  information: finished cells are blue hatched (`#0072B2`),
  the cells of the floss selected in the sidebar are tinted and outlined dashed
  vermilion (`#D55E00`); cells that are both keep the blue hatch above the tint
  and the dashed outline above the hatch. The color legend explains both. In the Marking view,
  the active floss can be deselected by clicking again (no floss active
  possible), in Assignment the previous selection behavior is retained.
  Marks are saved locally,
  support undo/redo and are transferred with the project state via `.csfairy` and Supabase.
  When removing or converting a chart image, the associated marks are cleaned up.
- **Statistics:** Dedicated project tab with overall marked/remaining/total
  stitches and progress, per-day marking activity (last 14 days and recorded
  history), active days, average per active day, streaks, best day,
  remaining-active-days estimate and per-chart progress. Daily activity is
  stored compactly in `Project.markingActivity` (sorted `{date, marked,
  unmarked}` entries per active local date), normalized on load, included in
  undo/redo and transferred with project sync/export/import.
- **Export:** Dedicated Export tab generates one PDF for all chart images:
  page 1 is the legend (all project flosses grouped into separate stitch-type
  categories with up to 4 entries per row; vector symbol > extracted icon image
  > text fallback) combined with the first chart image when there is enough
  room for a readable grid, otherwise legend and chart pages are separate.
  Each chart page is a generated clean grid when all cells are assigned
  (default, or straightened image per chart choice; including 3/4 split
  triangles), or the straightened image otherwise. Generated grids and the
  legend are written as vector PDF content (lines, paths, Helvetica text) and
  stay sharp at any zoom; extracted bitmap icons are embedded as lossless
  Flate-compressed RGB images, while straightened image pages are rendered
  with Canvas 2D at 200 DPI. If vector text cannot be encoded (for example
  unsupported Unicode characters), the affected generated-grid page falls
  back to Canvas 2D at 300 DPI. Chart images without a complete grid are
  skipped with a hint. The whole project can also be exported as one Pattern
  Maker XSD file (`.xsd`) with palette, symbols, full stitches and quarter
  stitches; the button requires at least one assigned cell and each chart
  image that is not yet complete and fully assigned shows an incomplete-XSD
  hint.

- **PWA & offline:** Installable Local/Cloud PWA variants with distinct names,
  icons and theme colors; relative manifest scope for GitHub Pages and root
  hosts; Workbox precache of app shell, OCR/HEIC assets and variant icons;
  prompt-based update banner with user-confirmed reload; install button with
  platform guidance; best-effort persistent storage; Chromium/Firefox PWA
  tests covering offline start, HEIC import, OCR scan, export and updates.
