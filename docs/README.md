# cs-fairy

Local-first browser app for digitizing paper cross-stitch charts.

**Local-only version (GitHub Pages):** <https://miayl.github.io/cs-fairy/> — runs without cloud sync; projects are stored locally in the browser.

> **Keep local data safe:** Projects live only in this browser profile at this origin (IndexedDB); there is no automatic cloud backup. Clearing site data or browser storage, private/incognito windows, another browser, another device, or a different origin/URL loses access. Export projects regularly as `.csfairy` files from the project list (**Export**) and keep the files outside the browser; restore them with **Import project**.

## Quick start

Requires Node.js ≥ 22 and Yarn 1.22.

```bash
yarn install
yarn dev       # http://localhost:5173
yarn build     # production build in dist/
yarn preview   # serve dist/ locally
```

## Features

- **Local-first:** every edit saves immediately to IndexedDB; undo/redo
  (30 steps) stays local.
- **Trash:** the last 3 deleted projects (local or remote deletion, kept for
  30 days) keep images and history and can be restored below the project list.
- **Images & Grid:** import charts/legends (HEIC/HEIF converts to PNG);
  rename images and add descriptions/comments; guided four-phase grid editing
  workflow (corners, bold lines, intersections, wave points) with a highlighted
  straighten action in the image toolbar, automatic grid suggestion. Corners
  and thick lines move only in explicit **Move** mode after selecting them by
  tap/click; wave and intersection points also require selection before
  dragging. Selecting any target shows the magnifier right away.
- **Straighten & Marking:** non-destructive rectification with cached PNGs;
  toggle, paint or erase finished cells, 3/4 split triangles and highlight the
  active floss.
- **Statistics:** totals and remaining stitches, daily/monthly/yearly marking
  bars with custom ranges starting at the first marked stitch, average, streaks
  and per-chart progress.
- **PDF export:** one PDF for the project with a vector legend (all project
  flosses grouped by stitch type with up to 4 per row, using
  symbol/extracted icons) that shares page 1 with the first chart when space
  allows, and one page per chart image: vector generated clean symbol grid (or
  straightened image as per-chart choice) or straightened image.
- **XSD export:** the whole project can be exported as one Pattern Maker XSD
  file; the visual **Layout ändern** editor in the Images tab (shown when there
  is more than one chart image) arranges labelled image boxes freely on a grid
  board (palette with actual Anchor/DMC thread colours when known, symbols,
  full and split stitches). The XSD export button is enabled after the first
  assignment; each chart image not yet fully assigned shows an incomplete-XSD
  hint.
- **Assignment & Flosses:** 3/4 stitches, symbol matching with candidates,
  unassigned-cell count and highlight, OCR legend extraction, 266 vector
  symbols, filters and icon editor (bundled symbols, extracted icons, 16 color presets or free color swatch). Flosses can be activated and deactivated
  in both Assignment and Marking.
- **Touch & iPad:** touch painting, one-finger pan, pinch zoom, coarse-pointer
  targets, collapsible floss sidebar, sticky editor toolbars, direct flag and
  theme-icon dropdowns on touch and responsive tablet layout.
- **Languages:** English (default) and German via header flag buttons.
- **Appearance:** Dark (default) and light via header sun/moon buttons.
- **Help:** A `?` button in the header opens the language-matching wiki user guide for the project overview or the active editor step.
- **Changelog:** The footer version opens a bundled, bilingual changelog dialog with the current release highlighted and older releases collapsible; it works offline and shows a small new-changes indicator after version updates.
- **Sync & backups:** optional Supabase sync with conflict resolution and
  `.csfairy` export/import.
- **PWA & offline:** installable standalone app; app shell, OCR assets and HEIC
  decoder are cached after the first online load, so local editing, HEIC
  import, OCR legend extraction and `.csfairy` export work offline. Updates use
  a user-confirmed in-app prompt.

## PWA & offline

- Install via **Install app** in the footer or the browser install action
  (Chromium); iOS/Safari uses Share → **Add to Home Screen**. Firefox desktop
  cannot install PWAs and shows alternative guidance.
- Without Supabase configuration the build is **Cross Stitch Fairy Local**
  (purple icon); with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` it is
  **Cross Stitch Fairy Cloud** (blue icon). Display name and short name match;
  both use relative `start_url`/`scope`.
- A PWA is bound to its origin: local and cloud installations keep separate
  IndexedDB data. Move projects with `.csfairy` export/import or Supabase sync.
- The service worker precaches the app shell, OCR worker/model and HEIC
  decoder; Supabase API, Auth, Storage and Realtime requests are never cached.
  Updates wait for **Reload now** (or **Later**), so nothing reloads during
  editing.
- Persistent storage via `navigator.storage.persist()` is best-effort; keep
  `.csfairy` exports as backups. Push notifications, background sync, share
  target and File System Access API are intentionally not included.

## Supabase sync (optional)

1. Create a Supabase project and run [`supabase/schema.sql`](../supabase/schema.sql)
   in the SQL editor (tables, RLS, private `project-images` bucket with
   50 MB/MIME limits, 30-day cleanup queue, Realtime).
2. Under **Authentication → Providers**, keep **Email** enabled; disable
   **Confirm email** for private use without confirmation mails.
3. Copy `.env.example` to `.env.local`, set `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY`, then restart `yarn dev` or rebuild. Never use the
   service-role/secret key in the app; dev/build abort before bundling if a
   `VITE_*` variable contains one.
4. Add your app origin under **Authentication → URL Configuration** and sign in
   via the **Synchronisation** dialog.
5. Deploy the cleanup Edge Function:
   `supabase functions deploy cleanup-expired --no-verify-jwt`.
6. Store the `sb_secret_...` key in Vault as `cs_fairy_cleanup_key` and
   schedule the daily cleanup Cron job (`pg_cron` + `pg_net`), as shown in
   [`supabase/README.md`](../supabase/README.md), so expired tombstones and
   deleted accounts lose their Storage files too.

Connection settings are env-only and not editable in the UI. For public hosts,
disable new sign-ups after creating your account, keep RLS and schema
constraints enabled, and keep `service_role` keys only in Supabase/Vault,
never in the app bundle or repository. Enable MFA on the Supabase/GitHub
accounts.

Behavior:

- Local-first: IndexedDB is the source of truth; saves enter a persistent
  outbox and never block editing. Undo/redo history stays local.
- Compressed project JSON and compressed inline assets sync separately; cloud
  tombstones and Storage files are cleaned after 30 days.
- Conflicts pause the project with **Cloud version**, **Local version**, or
  **Keep both**; remote deletions go to trash and can be restored. Details:
  [`REQUIREMENTS.md`](./REQUIREMENTS.md).
- GitHub Pages runs local-only. Supabase Free pauses projects after ~7 days of
  inactivity; keep `.csfairy` exports as independent backups.
- Security: TLS, provider-managed encryption at rest, private buckets and RLS;
  not end-to-end encrypted (admins/`service_role` can read synced data). CSP
  allows only the configured Supabase origin.

## Hosting

`dist/` is static; serve it from any HTTPS host (Cloudflare Pages, Netlify,
Vercel, GitHub Pages, nginx, Caddy, …). No rewrite rules are needed. The build
emits `dist/_headers` with the CSP and HTTP hardening headers for
Netlify/Cloudflare-style hosts; configure equivalent headers on other hosts
(including `frame-ancestors 'none'` and HSTS). GitHub Pages can only use the
meta CSP. Web Crypto (`crypto.subtle`) and sync asset hashing require HTTPS.

The official deployment is <https://miayl.github.io/cs-fairy/>, published from
`main` by `.github/workflows/deploy-pages.yml` (GitHub Pages source: GitHub
Actions; repository must be public or on a plan with private Pages). The
workflow builds with `BASE_PATH=/cs-fairy/` and without Supabase configuration,
so the deployed app is local-only; local dev and `yarn preview` stay at `/`.
GitHub Pages deploys no longer wait for a separate release; tags only create
GitHub Releases with the static ZIP.

Each origin has its own IndexedDB. Move projects between origins via `.csfairy`
export/import or Supabase sync. Plain `http://<LAN-IP>` is unsuitable for sync.

### Tailscale Serve (private HTTPS)

[Tailscale Serve](https://tailscale.com/kb/1242/tailscale-serve) exposes
`dist/` only to your tailnet over HTTPS. Never use `tailscale funnel`.

1. Install Tailscale on all devices and sign in to the same tailnet
   (Arch/CachyOS: `sudo pacman -S --needed tailscale`).
2. In the Tailscale admin under **DNS**, enable **MagicDNS** and **HTTPS
   Certificates**; optionally name the machine `cs-fairy` before first use.
3. Build and serve from the repository root (root is required for directories;
   rebuilt files in `dist/` are picked up automatically):
   ```bash
   yarn build
   sudo tailscale serve --bg "$PWD/dist"
   sudo tailscale serve status
   ```
4. Add the resulting `https://…ts.net` origin to Supabase URL Configuration.
   Installing from this HTTPS origin creates the **Cloud** PWA (blue icon)
   bound to that origin; rebuild with the Supabase variables when serving it.

Start manually (default):

```bash
sudo systemctl start tailscaled   # start
sudo systemctl stop tailscaled    # stop
```

Enable boot autostart, or return to manual:

```bash
sudo systemctl enable --now tailscaled
sudo systemctl disable --now tailscaled
```

`--bg` and login state persist across restarts; the device is unreachable while
the computer or `tailscaled` is stopped or asleep.

## Project archives (`.csfairy`)

ZIP with `manifest.json`, `project.json`, original `images/` and optional cached
`rectified/` PNGs. History is excluded (legacy `history.json` is ignored).
Import validates versions, paths, sizes and checksums; existing projects offer
**Import as copy** or **Replace** (confirmed). See
[`ARCHITECTURE.md`](./ARCHITECTURE.md) for the format.

## Development

```bash
yarn typecheck   # TypeScript/Svelte checks
yarn lint        # Biome check
yarn format      # Biome auto-format
yarn test        # unit tests
yarn test:watch  # unit tests in watch mode
```

## Browser tests

E2E tests run with Playwright against **Firefox** and **Chromium** with a mocked Supabase backend:

- **Firefox (desktop)**
- **Chromium (desktop)**
- **iPad portrait / touch layout** (820×1180, touch input) – covered by the Playwright projects in both Firefox and Chromium
- **Waterfox/Firefox smoke test** – optional, local

```bash
yarn playwright install firefox chromium
yarn test:e2e
yarn test:e2e:pwa       # production PWA: offline HEIC/OCR, update prompt
yarn test:e2e:waterfox   # optional smoke test (WATERFOX_BINARY/FIREFOX_BINARY/GECKODRIVER)
```

Vector symbols:

```bash
yarn symbols:vectorize ~/Downloads/cs-fairy-extracted-icons.json --category "Custom symbols"
yarn symbols:review   # http://127.0.0.1:4318/
```

Requires Python 3 with `numpy`, `Pillow`, `fontTools` and `potrace` in `PATH`;
accepted symbols are written to `src/lib/symbols/custom-symbols.ts`.

## Documentation

- [`REQUIREMENTS.md`](./REQUIREMENTS.md) – functional specification
- [`ARCHITECTURE.md`](./ARCHITECTURE.md) – stack and key decisions
- [`RELEASING.md`](./RELEASING.md) – CI, tags and GitHub releases
- [`AGENTS.md`](../AGENTS.md) – working rules
- [Test grid preview](./preview/testraster.svg) – sample legend and generated grid

## License

Released under the [MIT License](../LICENSE).
