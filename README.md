# cs-fairy

Cross stitch fairy – a browser-based application that digitizes paper
cross-stitch charts.

## Requirements

- Node.js ≥ 22
- Yarn 1.22 (`yarn --version`)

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

## Documentation

- [`REQUIREMENTS.md`](./REQUIREMENTS.md) – functional requirements (German)
- [`ARCHITECTURE.md`](./ARCHITECTURE.md) – stack and architecture decisions (German)
- [`AGENTS.md`](./AGENTS.md) – working rules (German)
