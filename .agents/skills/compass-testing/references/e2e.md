# E2E tests

All e2e tests live in `packages/compass-e2e-tests`, powered by [webdriver.io](https://webdriver.io/docs/api) and mocha. Spec files in `tests/` are grouped by feature, usually one per Compass tab or area (`collection-indexes-tab.test.ts`, `connection-form.test.ts`, ...).

## Running

Run from `packages/compass-e2e-tests`:

```bash
# Desktop, one spec file. The filter must match the whole basename
# (tests/**/<filter>.{test,spec}.ts; glob allowed) — substrings like
# `rename` match nothing and fail with "No tests to run"
npm test -- --test-filter=collection-rename

# Exclude specs with a leading !
npm test -- --test-filter='collection-*' --test-filter='!collection-import'

# compass-web sandbox. test-web wraps a nested `npm run test web`, so flags
# need a second `--` or npm silently drops them (and runs the whole suite)
npm run test-web -- -- --test-filter=collection-rename

# Reuse servers you started yourself, stop on first failure
npm run start-servers
npm run test-noserver -- --test-filter=collection-rename
npm run test-noserver-nocompile -- --test-filter=...   # also skip recompiling assets
npm run stop-servers
```

By default `npm test` compiles Compass and starts and stops the local test servers itself. Pass `--no-compile` on repeat runs when nothing outside the e2e package changed. Desktop runs also rebuild native modules for Electron, which breaks Node.js unit tests until `npm run node-rebuild`; pass `--no-native-modules` to skip that.

Debug artifacts land in `packages/compass-e2e-tests/.log` (`npm run clean` deletes it):

- `screenshots/` — failure screenshots
- `compass-log.<name>.log` — Compass application log
- `render.<name>.json` — renderer console log
- `chromedriver.*.log`, `webdriver/` — driver logs; `electron-*.log` — Electron logs (desktop only)

## Writing a test

Start from a sibling spec in `tests/` for the `init` / `screenshotIfFailed` / `cleanup` lifecycle.

- **Reuse before writing.** `helpers/commands/` has dozens of browser commands (navigation, connecting, sidebar, modals, CodeMirror, LeafyGreen combobox/select, toasts...), all available on `browser.*`. A new reusable command goes in its own file there and gets exported from `helpers/commands/index.ts`. Helpers only one spec needs stay in that spec.
- **Selectors** live in `helpers/selectors.ts` and are built on `data-testid`. Add the test id to the component and the selector here; don't put inline CSS/XPath selectors in specs.
- **Seed data** with `helpers/mongo-clients.ts` (`createDummyCollections`, `createNumbersCollection`, ...) rather than through the UI, unless the UI flow is what's under test.
- **Desktop vs web.** Use `skipForWeb(this, reason)` / `TEST_COMPASS_WEB` from `helpers/compass.ts`, or `isTestingWeb()` / `isTestingWebAtlasCloud()` from `helpers/test-runner-context.ts`, to gate runtime-specific tests.
- **Preferences / feature flags.** Use `browser.setFeature(name, value)` (from `helpers/commands/preferences.ts`) to turn a preference or feature flag on for a test.
- **Wait, don't sleep.** Use webdriver waits (`waitForDisplayed`, `waitUntil`, `browser.waitForOpenModal`) instead of fixed delays. The default waitFor timeout is 2 minutes, so a missing element fails slowly instead of flaking fast.

## CI coverage

The e2e matrix covers every supported OS (Windows, Ubuntu, RHEL, macOS), all major supported MongoDB versions, and the web runtime, both standalone (the compass-web sandbox) and inside MMS.

Most e2e tests run on every PR commit but **don't block merging**. If you're unsure, wait for them to pass before merging. The `e2e-coverage-*` tasks are, however, required for publishing desktop releases.

These **don't run on PRs**:

- compass-web integrated in MMS (common spec)
- GeoSharded cluster spec (compass-web in MMS)
- EoL MongoDB versions spec
- Some expensive desktop hosts (currently Intel macOS)

If your change touches these areas, run the relevant tests locally or start a manual Evergreen patch with those tasks.

## Experiments (Pholiota)

E2E runs against a real non-prod Atlas Cloud environment, so turning an experiment on there can break existing tests.

- Check that the e2e suite passes with the experiment enabled. Locally: `npm run test-web -- -- --test-in-atlas-cloud` (web) or `npm test -- --test-with-atlas-user` (desktop), with `--atlas-cloud-environment=dev|qa|staging|prod` (default `qa`). These create real Atlas users, orgs, projects and clusters.
  - Both fail at startup unless `ATLAS_CLOUD_TEST_UTILS` is set: a base64-encoded JSON object of Atlas test-utility endpoints and test-user settings (shape: `ATLAS_CLOUD_TEST_UTILS` in `helpers/test-runner-context.ts`). In CI it comes from the Evergreen project variable `atlas_cloud_test_utils` (`.evergreen/functions.yml`); ask the team for the value rather than reconstructing it, and never commit it.
  - Some specs also need `E2E_TESTS_ATLAS_*` variables (connection strings, X.509/IAM credentials; see `.evergreen/functions.yml`).
- Consider also gating the change behind a Compass feature flag so tests can control it with `setFeature`.
- The feature still needs its own e2e tests; don't just make the existing ones ignore it.
