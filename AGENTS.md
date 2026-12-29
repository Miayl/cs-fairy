# Working Rules for This Project

## Git

- Commits may be created at any time when sensible (e.g. after completed,
  verified changes).
- Push only after an explicit instruction from the user.
- Other writing Git operations (`merge`, `rebase`, `reset`, `checkout`,
  `clean`, …) only on an explicit request from the user.
- When asked to open a PR, prefix the title according to the change:
  - `Feature:` for new features
  - `Bugfix:` for bug fixes only
  - `Release:` for releases that bump the version in `package.json`
- Keep PR descriptions short and crisp; structure them meaningfully when
  useful for readability.

## Communication

- Always describe what you intend to do before acting.

## Language

- Code comments, `docs/README.md`, `docs/REQUIREMENTS.md`,
  `docs/ARCHITECTURE.md` and `AGENTS.md` are in English.
- `docs/README.md` and `docs/ARCHITECTURE.md` must stay short and crisp: focus
  on orientation, quick start and key decisions. Use compact bullets instead of
  long prose and leave detailed behavior/specs to `docs/REQUIREMENTS.md` or code.
- UI text supports English (default) and German, selectable via the language
  switcher in the app header.

## Architecture & Engineering

- The application is platform-independent, lightweight, and runs in the
  browser.
- High, sensible software engineering standards apply (readability, tests,
  typing, clear interfaces, reasonable dependencies).
- Modular structure: domain, application logic, and UI are separated, and
  individual modules are easy to replace or extend.
- Code must be maintainable: prefer simple solutions, avoid unnecessary
  complexity, and use consistent structure and naming.
- Use code comments only where they explain purpose, assumptions, or
  non-obvious decisions – do not overdo it or repeat the code.

## Data Volumes & Sync Performance

- Do not embed large or derived data (image bytes, rendered/straightened
  images, previews, icons) in `project_json`/`history_json` unnecessarily;
  store it in IndexedDB blobs or Supabase Storage, with only IDs/metadata in
  project JSON. For new features, check whether data URLs can be moved out or
  referenced.
- Keep history small: at most 30 actions per direction, no full project
  snapshots or large data URLs per patch when a compact patch/reference
  solution is possible.
- Keep Supabase queries lean: list queries only with metadata and required
  columns, load large JSONB columns only per project, paginate, and compress
  large payloads before upload.
- New sync operations need a reasonable timeout, understandable error
  messages, retries via outbox/backoff, and must never block local work
  (local-first).
- Test storage/sync/export changes with large payloads and long histories;
  preserve compatibility with uncompressed legacy rows and older archives.
- Do not bloat `.csfairy` archives unnecessarily as an independent backup;
  keep derived caches optional.
- For every new feature, check: does it increase project JSON, history, or
  Supabase payloads? Should it live in blob/storage instead? Does it need
  compression, pagination, a timeout, or cleanup logic?

## Build & Warnings

- Run `yarn build` after changes and check its output for warnings.
- Avoid build warnings where possible; resolve new Svelte/Vite warnings instead
  of ignoring them. The known Vite chunk-size warning must not hide new
  warnings.

## UI

- Prioritize high usability on both PC (mouse/keyboard) and touch devices:
  clear, self-explanatory controls, large and easy-to-hit targets (at least
  comfortable touch sizes on coarse pointers), visible active/selected states,
  responsive layouts without horizontal overflow, and keyboard-accessible
  interactions.
- Use icons for buttons where common and sensible (e.g. close, delete,
  rename, fullscreen).
- Icon-only buttons need `aria-label` and `title` so the original text is
  preserved as a tooltip and for screen readers.
- Choose colorblind-friendly colors (e.g. Okabe-Ito palette) with sufficient
  contrast to the background.
- New symbol shapes for the vector symbol library: show a preview first and
  create them only after explicit confirmation.
- Distinguish states and markings not only by color, but additionally by
  shape, border style (solid/dashed), pattern, or label.
- When adding or changing color coding, update the corresponding legend or
  hint text as well.
