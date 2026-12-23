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
  **Markieren**; they are freely switchable and repeatable.
- **Raster** currently supports:
  - Setting, moving, resetting and magnifying the four grid corners with a
    toggleable overlay; grid lines, handles and labels are rendered as SVG and
    interacted with via pointer/keyboard events.
  - Grid dimensions with **Spalten** before **Zeilen**, each with a dedicated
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
  - Two color-coded editing layers, one visible at a time (last choice stored
    locally): blue local wave handles on clicked thick lines or on the outer
    border blocks (double-click removes one; border waves stay within their
    10-step block) and green handles for shared thick-line intersections plus
    free boundary endpoint nodes. Boundary movement bends connected thick
    lines and the outer border.
  - Non-destructive image straightening (**Begradigen**): the chart image is
    rectified in-browser on a Canvas from the current grid geometry —
    perspective corners, moved thick lines, local waves, curves, intersection
    shifts, boundary offsets/waves and the warp mesh — while the original
    image blob remains untouched. The straightened view uses a uniform grid
    and is read-only in Raster; later steps also show the straightened chart.
    A view toggle switches between the editable **Originalansicht** and the
    cached **Begradigte Ansicht** without recalculating unchanged geometry.
    The in-memory LRU cache survives step and project-overview navigation;
    only changed geometry (or a full page reload) triggers a new calculation.
  - Reset clears waves, curves, intersections, boundary offsets/waves and the
    legacy 3×3 warp mesh. Older stored mesh/curve data is still loaded,
    rendered and normalized for compatibility.
  - Toggleable overlay and magnification loupe while placing corners or
    aligning lines; thin and thick grid lines get bolder with zoom (up to a
    capped stroke width) so they stay clearly visible against the enlarged
    chart. Keyboard and pointer editing remain available on the original view.
- **Zuordnung** and **Markieren** currently show the chart with the toggleable
  grid overlay (and straightened view when enabled); their editing features
  are still placeholders.
- Floss entries can already be added, edited and removed with a stitch type,
  brand and optional numeric number, shown in the sidebar.
- Chart and key images can be imported (file picker or drag & drop), viewed
  fullscreen with zoom (buttons, mouse wheel or double-click; pan by
  right-click drag or two-finger drag), switched between chart/key, reordered,
  and removed. Key images are reference-only. HEIC/HEIF files are converted
  losslessly to PNG at full resolution on import using a lazy-loaded decoder.
- Not implemented yet: cropped partial edge cells, symbol assignment/recognition,
  marking/area mode, PWA/offline support and cloud sync.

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
