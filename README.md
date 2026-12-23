# cs-fairy

Cross stitch fairy – a browser-based application that digitizes paper
cross-stitch charts.

## Requirements

- Node.js ≥ 22
- Yarn 1.22 (`yarn --version`)

## Current status

- Projects can be created, opened, renamed and deleted.
- Every change is saved locally in IndexedDB and survives a reload.
- Undo/redo is available as buttons and keyboard shortcuts (`Ctrl/Cmd+Z`,
  `Ctrl/Cmd+Shift+Z`); the history is persisted locally as well.
- The process steps in the UI are **Bilder**, **Raster**, **Zuordnung** and
  **Markieren**; they are freely switchable and repeatable. The Bilder step is
  implemented. Raster currently supports setting and moving the four grid
  corners, rows/columns (marked with row and column icons and orientation
  tooltips) and continuously movable thick 10-step grid lines per
  chart image (including adding and removing vertical or horizontal thick lines
  as needed) in two color-coded layers: placing local blue wave handles on a
  clicked thick line or on the outer grid border (multiple per line or edge are
  possible; on the border each handle bends only the 10-step block containing
  it, between adjacent thick lines or grid corners, and double-click removes
  one) or moving shared intersections of
  perpendicular thick lines and their free endpoint nodes at the grid border
  with green node handles. Thin grid lines are redistributed proportionally
  between the outer border and manually moved thick lines, so each block keeps
  its nominal cell count without manual thin-line correction. Each inner thick
  line shows its nominal whole-number cell count outside the grid: above for
  vertical lines and on the left for horizontal lines. The image can be
  straightened non-destructively from the grid geometry (perspective, moved
  thick lines, local line waves/curves, crossing shifts and the warp mesh);
  the straightened view is read-only in Raster; a separate view toggle switches
  between the editable original view and the cached straightened view without
  recalculating unchanged geometry. The straightened view is also used by the
  later steps. The layer switcher shows
  only one layer at a time and remembers the last used layer locally. Existing
  3×3 mesh and curve data from older projects is still loaded and rendered; all
  of it is cleared together with the wave points and intersections by the reset
  action. Raster also offers a toggleable overlay
  (corners and grid) and a magnification loupe while placing corners or
  aligning grid lines; straightening follows later. Zuordnung and Markieren
  show the chart with the toggleable grid overlay but their editing features
  are still placeholders.
- Floss entries can already be added, edited and removed with a stitch type,
  brand and optional numeric number, shown in the sidebar.
- Chart and key images can be imported (file picker or drag & drop), viewed
  fullscreen with zoom (buttons, mouse wheel or double-click; pan by
  right-click drag or two-finger drag), switched between chart/key, reordered,
  and removed. Key images are reference-only. HEIC/HEIF files are converted
  losslessly to PNG at full resolution on import using a lazy-loaded decoder.
- Not implemented yet: straightening, symbol assignment/recognition, marking
  and cloud sync.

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
