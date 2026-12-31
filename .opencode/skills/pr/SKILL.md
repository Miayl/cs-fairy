---
name: PR
description: Push the current non-release branch and open a pull request against main using the project's title prefixes and a consistent PR description structure.
---

# PR

Create a non-release pull request from the current branch following
`AGENTS.md`. For releases that bump `package.json`, use the `Release` skill
instead.

## Steps

1. **Check the branch and working tree**
   - Confirm the current branch is not `main` and is not a `release/*` branch.
   - Check `git status --short`; the working tree must be clean. Do not
     create, amend or push uncommitted changes as part of this skill unless
     the user explicitly asks for that.
   - Fetch the base branch and inspect the commits to include:
     `git fetch origin main`, then
     `git log --oneline origin/main..HEAD` and
     `git diff --stat origin/main...HEAD`.
   - If there are no commits ahead of `origin/main`, stop and report.

2. **Check PR conventions**
   - Look for a pull request template under `.github/` and follow it if one
     exists.
   - Choose the title prefix according to `AGENTS.md`:
     - `Feature:` for new features or capabilities
     - `Bugfix:` for changes that only fix existing behavior
     - Never use `Release:` here; that prefix is reserved for version bumps
   - Keep the title in English, concise, with no trailing period, for example
     `Feature: Add in-app changelog`.

3. **Prepare verification**
   - Run `git diff --check`.
   - If checks were not already run for the current changes, run the relevant
     project checks (`yarn lint`, `yarn typecheck`, `yarn test`, plus build/E2E/
     PWA checks when relevant per `AGENTS.md`) before opening the PR.
   - Record only checks that were actually run.

4. **Use the standard PR description**
   - Write the body in English with these sections:

     ```markdown
     ## Summary

     ### New features
     - Concise user-facing summary of new functionality

     ### Improvements
     - Concise summary of changes to existing behavior

     ### Bug fixes
     - Concise summary of fixed issues

     ## Verification
     - `yarn lint`
     - `yarn typecheck`
     - `yarn test`
     ```

   - Keep only the `###` subsections that apply and delete unused headings.
     Use 1–3 crisp bullets per subsection focused on what changed and why;
     avoid implementation detail, raw commit lists and large code dumps.
   - If a change fits multiple categories, put it in the dominant one rather
     than duplicating it.
   - In `## Verification`, list the exact checks actually run. If no automated
     checks were run, say so explicitly with the reason.
   - Add `## Notes` only when there is something a reviewer must know, such as
     a breaking change, migration step, follow-up or manual testing note.
   - Reference an issue (`Closes #...`) only when one exists.

5. **Push and open the PR**
   - Push the current branch:
     `git push -u origin <current-branch>` (required by the requested PR).
   - Check for an existing open PR for this branch; if one exists, report or
     update it instead of creating a duplicate.
   - Open a PR against `main` (unless the user specified another base) with
     the chosen title and body using the available GitHub integration/CLI.
   - Report the PR URL to the user.

## Notes

- Do not merge the PR, create tags or change the version; those belong to the
  merge/release workflow.
- Keep PR descriptions short and crisp; follow any repository PR template
  when present.
