# Releasing

Releases are built from version tags on `main` by `.github/workflows/release.yml`.
`.github/workflows/auto-tag.yml` runs on pushes to `main` and creates the
matching tag automatically after the release checks pass.
CI (`.github/workflows/ci.yml`) runs on pull requests and pushes to `main`.

## Versioning

- SemVer tags with a `v` prefix: `v0.1.0`, `v0.2.0`, `v1.0.0`.
- `package.json` `version` is the source of truth; the tag must equal `v<version>`.
- Suffixes create prereleases, for example `v0.2.0-rc.1`.

## When to bump the version

- Keep `package.json` `version` at the last released version between releases.
  Commits merged to `main` afterwards do not bump it; the app displays the
  version together with the exact build commit (for example
  `v1.2.2 · abc1234`).
- Bump `version` only in the release-preparation PR, before creating the tag:
  1. Choose the next SemVer from the changes since the last release:
     - **patch**: bug fixes, small UI/text corrections, performance work
     - **minor**: new backwards-compatible features
     - **major**: incompatible changes to project, archive or sync behavior
     - optional prerelease suffix such as `-rc.1`
  2. Update `package.json` and the changelog entry in
     `src/content/changelog.ts`, then merge the PR into `main`.
  3. The auto-tag workflow runs the release checks and creates/pushes the
     matching annotated tag `v<version>` from that commit; it then dispatches
     the release workflow (see Release steps).
- Do not bump the version after a release: otherwise `main`, GitHub Pages and
  local builds would advertise a version that has no release yet.

## Release steps

1. Update `version` in `package.json` and add the matching bilingual release
   entry at the top of `src/content/changelog.ts` (curated user-facing changes
   grouped into `added`, `improved` and `fixed`) in a pull request and merge it
   into `main`. Unit tests require an entry for the current package version.
2. Wait for CI to pass on `main`.
3. On every push to `main` (and manual `workflow_dispatch`), the auto-tag
   workflow (`auto-tag.yml`) reads `package.json` and exits early if the tag
   `v<version>` already exists. Otherwise it runs typecheck, lint, unit tests,
   E2E tests (including PWA tests) and the production build. If a check fails,
   no tag is created; fix the problem and push again (or rerun the workflow).
4. After all checks pass, the auto-tag workflow creates and pushes the
   annotated tag `v<version>` on that commit and dispatches `release.yml` for
   the tag. The dispatch step is required because tags pushed with the default
   `GITHUB_TOKEN` do not trigger tag-push workflows.
5. The release workflow verifies that the tag matches `package.json` and
   points to a commit on `main`, runs checks, unit tests, E2E tests (including
   PWA tests) and the production build, then publishes a GitHub Release with generated notes and
   `cs-fairy-v<version>.zip` (the static `dist/` output). A failing check
   prevents the release from being published.

Manual fallback:

- Create and push an annotated tag from `main`:

  ```bash
  git tag -a v0.2.0 -m "v0.2.0"
  git push origin v0.2.0
  ```

- Retry the release workflow for an existing tag (for example after a
  transient failure):

  ```bash
  gh workflow run release.yml --ref v0.2.0
  ```

## Repository setup

- Actions must be enabled. The auto-tag workflow requests `contents: write`
  (to create tags) and `actions: write` (to dispatch the release workflow); the
  release workflow requests `contents: write` for publishing. Repository
  defaults can stay read-only.
- Use a tag ruleset for `v*` with **Restrict updates**, **Restrict deletions**
  and **Block force pushes** enabled, but leave **Restrict creations**
  disabled: the built-in `GITHUB_TOKEN` is not available as a ruleset bypass
  actor. If tag creation must also be restricted, install a dedicated GitHub
  App with Contents/Actions write permissions, add it to the bypass list and
  have the auto-tag workflow use its short-lived token.
- If a tag was already pushed but the release workflow failed, the tag is
  consumed: fix the issue, bump `package.json` to the next version and merge it
  to `main`; the auto-tag workflow then creates the new tag.
- Release builds intentionally run **without cloud sync**: no Supabase
  environment variables are injected and `.env.local` is ignored, so the built
  app starts in local-only mode and installs as **Cross Stitch Fairy Local**
  (purple icon). Builds with both Supabase variables install as the blue
  **Cross Stitch Fairy Cloud** variant; display and short name match. PWA data
  stays bound to its origin. Do not add Supabase variables to the release workflow unless cloud
  sync should be included in published builds.
- Require the CI workflow on `main` with a branch ruleset where available.
- Actions minutes for private repositories count against the plan quota; CI
  cancels superseded runs.

## GitHub Pages

Every push to `main` (and manual `workflow_dispatch`) runs
`.github/workflows/deploy-pages.yml`: checks, lint, unit tests and build, then
deploys `dist/` to <https://miayl.github.io/cs-fairy/>. The build sets
`BASE_PATH=/cs-fairy/` and injects no Supabase configuration, so the deployed
app is local-only. Until the next release-preparation PR bumps `package.json`,
Pages shows the last released version plus the deployed commit hash.
Repository Settings → Pages → Source must be **GitHub Actions**; the repository
must be public or on a plan that allows Pages for private repositories. Local
`yarn dev` and `yarn preview` stay at `/`.

## Visibility and hosting

- Releases in a private repository are visible only to collaborators. If the
  repository later becomes public, existing tags, releases and assets become
  public too.
- No hosting or deployment workflow is configured yet. The release ZIP contains
  the static `dist/` files for any HTTPS host. Cloud sync is not included in
  release builds; a future hosted build with sync would need explicit Supabase
  configuration and auth origin setup.
