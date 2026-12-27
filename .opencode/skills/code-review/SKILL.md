---
name: Code Review
description: Review changed code for simplifications, maintainability and performance without losing behavior, then verify with lint, typecheck, unit, E2E, PWA tests and a production build.
---

# Code Review

Review the relevant changes (usually the uncommitted diff, or the revision/scope
named by the user) with these priorities:

1. **Simplification** — remove duplicated logic, redundant state, unnecessary
   abstractions or verbose branches while keeping every existing feature and
   user-visible behavior.
2. **Maintainability** — improve naming, types, small helpers, constants and
   concise comments; keep UI texts available in German and English and update
   documentation when behavior changes.
3. **Performance** — avoid unnecessary per-frame work, duplicate observers or
   layout reads, and expensive CSS effects on scrolling/zoomed views; keep
   touch/iPad interactions smooth.

Follow `AGENTS.md` in the repository (approval rules, language conventions,
German/English UI texts, touch/iPad requirements).

Apply focused, behavior-preserving improvements, then verify the final state
with all available checks:

```bash
yarn lint
yarn typecheck
yarn test
yarn test:e2e
yarn test:e2e:pwa
VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= yarn build
```

Also run `git diff --check` and review `git status`. Fix any regressions before
reporting. Summarize the improvements and the test results. Do not commit or
push unless the user explicitly asks.
