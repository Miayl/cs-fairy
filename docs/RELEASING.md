# Releasing

Releases are built from version tags on `main` by `.github/workflows/release.yml`.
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
  2. Update `package.json` and merge the PR into `main`.
  3. Create and push the matching annotated tag `v<version>` from that commit
     (see Release steps).
- Do not bump the version after a release: otherwise `main`, GitHub Pages and
  local builds would advertise a version that has no release yet.

## Release steps

1. Update `version` in `package.json` in a pull request and merge it into `main`.
2. Wait for CI to pass on `main`.
3. Create and push an annotated tag from the merged `main` commit:

   ```bash
   git tag -a v0.2.0 -m "v0.2.0"
   git push origin v0.2.0
   ```

4. The release workflow verifies that the tag matches `package.json` and
   points to a commit on `main`, runs checks, unit tests, E2E tests and the
   production build, then publishes a GitHub Release with generated notes and
   `cs-fairy-v0.2.0.zip` (the static `dist/` output). A failing check prevents
   the release from being published.

## Repository setup

- Actions must be enabled. The release workflow requests `contents: write`;
  repository defaults can stay read-only.
- Release builds intentionally run **without cloud sync**: no Supabase
  environment variables are injected and `.env.local` is ignored, so the built
  app starts in local-only mode. Do not add Supabase variables to the release
  workflow unless cloud sync should be included in published builds.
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
