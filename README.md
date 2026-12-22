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
- The process steps (Images, Gridding, Tracing, Marking) are freely switchable
  and repeatable. The Images step is implemented. Gridding currently supports
  setting and moving the four grid corners and rows/columns per chart image,
  with a toggleable overlay (corners and grid) and a magnification loupe while
  placing corners; moving thick lines, line warping and straightening follow
  later. Tracing and Marking show the chart with the toggleable grid overlay
  but their editing features are still placeholders.
- Floss entries can already be added, edited and removed with a stitch type,
  brand and optional numeric number, shown in the sidebar.
- Chart and key images can be imported (file picker or drag & drop), viewed
  fullscreen with zoom (buttons, mouse wheel or double-click; pan by
  right-click drag or two-finger drag), switched between chart/key, reordered,
  and removed. Key images are reference-only. HEIC/HEIF files are converted
  losslessly to PNG at full resolution on import using a lazy-loaded decoder.
- Not implemented yet: thick grid lines, line warping, straightening, symbol
  recognition, marking and cloud sync.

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

## Documentation

- [`REQUIREMENTS.md`](./REQUIREMENTS.md) – functional requirements (German)
- [`ARCHITECTURE.md`](./ARCHITECTURE.md) – stack and architecture decisions (German)
- [`AGENTS.md`](./AGENTS.md) – working rules (German)
