---
name: Release
description: Prepare a release pull request from main changes since the last release by choosing the next SemVer bump, creating a release/* branch, updating package.json and the bilingual changelog, verifying, and opening a Release PR.
---

# Release

Prepare the next release from `main` following `AGENTS.md` and
`docs/RELEASING.md`.

## Steps

1. **Inspect state and changes since the last release**
   - Ensure the working tree is clean and the release is based on an
     up-to-date `origin/main`; fetch refs and tags
     (`git fetch origin main --tags`).
   - Find the last release tag
     (`git tag --list 'v*' --sort=-v:refname | head -1`). Compare it with the
     current `package.json` version; if no release tag exists yet, use the
     current `package.json` version as baseline.
   - Review the changes since that release:
     `git log --oneline <lastTag>..origin/main` and
     `git diff --stat <lastTag>..origin/main`. Identify user-visible features,
     improvements and fixes; ignore release/merge metadata and internal-only
     refactors unless they affect users.
2. **Choose the SemVer bump and create the branch**
   - Follow `docs/RELEASING.md`:
     - **patch**: bug fixes, small UI/text corrections, performance work or
       dependency maintenance with no new feature
     - **minor**: new backwards-compatible features or capabilities
     - **major**: incompatible changes to project, archive, export or sync
       behavior
   - Compute the next version from the last version and use the branch name
     `release/<major>.<minor>.<patch>` (format `release/*.*.*`).
   - Create the branch from `origin/main` only if the working tree is clean and
     the branch does not already exist, for example:
     `git switch --create release/<version> origin/main`.
   - If there are no changes since the last release or the branch already
     exists, stop and report instead of forcing a bump.
3. **Update the release files**
   - `package.json`: set `version` to the new SemVer version.
   - `src/content/changelog.ts`: add a new entry at the top with the new version
     and today's local date (`YYYY-MM-DD`). Write concise, user-facing bullets
     in both English and German, grouped under the existing `added`,
     `improved` and `fixed` categories; omit empty categories and keep older
     entries unchanged.
   - Do not modify other files unless explicitly requested.
4. **Verify**
   - Run `yarn lint`, `yarn typecheck` and `yarn test` (the changelog unit test
     requires an entry matching the current `package.json` version, newest
     first).
   - Run `VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= yarn build` and check for
     new warnings per `AGENTS.md`.
   - Run `git diff --check` and inspect `git status`.
5. **Commit**
   - Stage only `package.json` and `src/content/changelog.ts`.
   - Commit with the project convention:
     `Release: Update package.json (v<version>)`.
6. **Push and open the pull request**
   - Push the `release/<version>` branch to `origin` (this is required to open
     the requested PR).
   - Open a PR against `main` titled
     `Release: Update package.json (v<version>)`.
   - Use the same PR body structure as all other PRs, kept short and crisp:

     ```markdown
     ## Summary
     - Version bump to v<version> (<patch|minor|major>) for changes since v<last>

     ### New features
     - Concise summary of included new functionality

     ### Improvements
     - Concise summary of included improvements

     ### Bug fixes
     - Concise summary of included fixes

     ## Verification
     - `yarn lint`
     - `yarn typecheck`
     - `yarn test`
     - `VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= yarn build`
     ```

   - Keep only the `###` subsections that apply and delete unused headings;
     keep each subsection to 1–3 crisp bullets.
   - Add `## Notes` only when needed (for example release caveats).
   - Report the PR URL. Do not merge the PR or create tags; the auto-tag and
     release workflows handle that after merge.

## Notes

- Keep commits and PR titles in English with the `Release:` prefix according
  to `AGENTS.md`.
- Changelog entries are curated user-facing release notes, not raw commit
  lists; both languages are required and the newest entry must stay on top.
- Never push the release branch or open the PR if verification fails; fix the
  release files first.
