---
name: compass-testing
description: How to write and run tests in the Compass monorepo — unit/component tests (mostly *.spec.ts / *.spec.tsx) and end-to-end tests in packages/compass-e2e-tests (*.test.ts, webdriver.io). Use when writing, updating, running, or debugging any Compass test, deciding whether a change needs an e2e test, or reviewing test changes.
---

# Testing in Compass

Compass has two groups of automated tests:

- **Unit / integration tests** — mostly `*.spec.ts(x)` (some `*.test.ts`), usually next to the code (some packages use `test/`). Mocha + React Testing Library. See [references/unit.md](references/unit.md).
- **E2E tests** — `packages/compass-e2e-tests/tests/**/*.test.ts`. webdriver.io + mocha, run against real desktop Compass or compass-web. See [references/e2e.md](references/e2e.md).

Read the reference for the kind of test you're touching before writing or running it.

## Principles (both kinds)

> The more your tests resemble the way your software is used, the more confidence they can give you.

- Assert on what the user sees and does, not on implementation details (Redux state, selector calls, hook usage).
- Tests should be meaningful and cover edge cases. Avoid false positives — make sure a test fails when the behavior it covers breaks.

## Which tests a change needs

- Most changes: integration-style unit tests of the feature's components with their real store.
- Any sizable new feature (e.g. one that covers project goals): at least an e2e test for the happy path. Adding one is very strongly recommended for any new feature.
- Changes gated behind a Pholiota experiment: e2e runs against a real non-prod Atlas environment, so enabling the experiment can break existing e2e tests. See the experiments section in [references/e2e.md](references/e2e.md).

## Running tests across packages

```bash
# One package
npm run test -w packages/<package-name>
npx lerna run test --scope @mongodb-js/<package-name>

# Only packages changed since main
npm run test-changed

# Changed packages one at a time, pausing on failure so you can fix and continue
npm run changed test -- --interactive [--force-all]
```
