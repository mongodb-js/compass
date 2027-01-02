## Working in this repository

### Layout

npm workspaces monorepo managed with lerna. Shared tooling lives in `configs/`, everything else in `packages/`:

- **App shells:** `compass` (Electron desktop app) and `compass-web` (browser build embedded in Atlas Data Explorer).
- **Plugins:** feature packages such as `compass-crud`, `compass-aggregations`, and `compass-indexes`. `compass-workspaces` hosts them as tabs. See the [`compass-app-registry` README](./packages/compass-app-registry/README.md) for plugins, services, and app registries.
- **Services:** packages such as `compass-logging`, `compass-telemetry`, and `compass-preferences-model` expose `*Locator`s from a `/provider` entry point. Plugins receive them through the second argument of `registerCompassPlugin`, narrowing `DataServiceLocator<...>` to the methods they use.
- **Data access:** `data-service` wraps the Node.js driver. Plugins should run operations through it and import only types from `mongodb`.
- **UI:** `compass-components` is the only package that may depend on `@leafygreen-ui/*` or `@emotion/*` (enforced by eslint). Import UI from there and define `css()` styles at module scope.

### Desktop and web

New workspace tabs and modals must be registered in both `compass/src/app/components/workspace.tsx` and `compass-web/src/entrypoint.tsx`. Code reachable from `compass-web` cannot use Electron, IPC, or Node.js built-ins. Gate desktop-only features behind a preference that `compass-web` disables in `DEFAULT_COMPASS_WEB_PREFERENCES`.

### Commands

The Node.js and npm versions are set in the root `package.json` `engines` field and enforced by `engine-strict`. Use `-w packages/<dir>`, since several package names differ from their folders.

```bash
npm run check -w packages/<dir>    # typecheck, eslint, prettier, depcheck
npm run reformat -w packages/<dir> # eslint --fix and prettier --write
npm run check-changed              # changed packages plus repo-wide checks
```

- Unit tests load monorepo dependencies from `src`, so they need no compile step.
- `typecheck` reads dependency types from `dist`, so run `npm run bootstrap` first, and recompile any dependency whose types you change.
- `check-changed` compares against `origin/HEAD`; if that is missing, run `git remote set-head origin -a`.
- `check-changed` skips dependents. If you change a package's public types, recompile it and run `check` on the packages that use it.
- `depcheck` version alignment, `check-logids`, and `check-leafygreen-dependency-usage` run only from the root `precheck`, so `check -w packages/<dir>` misses them.
- `npm start` (desktop) and `npm run start-web` (web sandbox) bundle from source and need only `npm install`.
- `npm start` rebuilds native modules for Electron and compiles the webpack config, so the first start is slow. If node unit tests then fail loading them, run `npm run node-rebuild`.
- `npm install` downloads fonts and the csfle library from MongoDB servers, and tests that start a server download `mongod`. If these fail with a network error, report it rather than mocking around it.

For running and writing unit and E2E tests, see the `compass-testing` skill.

### Conventions

- **New packages:** `npm run create-workspace` is interactive, so ask the user to run it.
- **Logging:** every `mongoLogId()` must be unique and in the Compass range. `npm run check-logids` validates this and prints the next free ID.
- **Telemetry:** add the event type, with doc comments, to `packages/compass-telemetry/src/telemetry-events.ts` and to the `TelemetryEvent` union at the bottom. Don't edit or regenerate `docs/tracking-plan.md`: CI regenerates it after merging to `main`.
- **Feature flags:** add them to `FEATURE_FLAG_DEFINITIONS` in `packages/compass-preferences-model/src/feature-flags.ts`. Read them with `usePreference('name')` in components and `preferences.getPreferences()` in store code.
- **Dependencies:** versions must match across workspaces, as enforced by `npm run depcheck`.
- **Legacy patterns:** `compass-crud` and `compass-serverstats` still use Reflux. Don't extend it or copy it into new code; use Redux.
- **CI:** most tests run on Evergreen. See `.evergreen/AGENTS.md` before changing CI config.

## Performance Red Flags

- Spot inefficient loops and algorithmic issues
- Check for memory leaks and resource cleanup

## Code Quality Essentials

- Functions should be focused and appropriately sized
- Use clear, descriptive naming conventions
- Ensure proper error handling throughout
- Suggest changes to improve code readability and maintainability

### Comments

- Comments should be concise and explain the "why", not the "what".
- Only add a comment if it adds value: a constraint, a rejected alternative, or a link to an external resource.
- When reviewing, if a comment explains what the code does, suggest making the code self-documenting instead.
- TODO comments must include a ticket number, e.g. `TODO(COMPASS-1234): ...`.

✅ Records a rejected alternative:

```tsx
// We use ipc.callQuiet instead of ipc.call because we already
// print debugging messages below
void ipc?.callQuiet?.(event, data);
```

✅ Records a constraint that isn't visible from here (including a link to the resource that documents the constraint):

```tsx
// Currently, the server does not support batched inserts for FLE2:
// https://jira.mongodb.org/browse/SERVER-66315
// We check for this specific error and re-try inserting documents one by one.
if (bulkWriteError.code === 6371202) {
```

✅ Records non-obvious behaviour of a dependency:

```tsx
// bsonSerialize returns a Buffer which may be a view into a pooled allocation.
// Wrap in a fresh Uint8Array so that .buffer covers exactly this frame.
return new Uint8Array(headerBytes);
```

❌ Restates the code — delete both of these:

```tsx
// Getter thunk to access the telemetry service from extra args
function getTelemetry(): AppThunkAction<TelemetryService> {
  return (_dispatch, _getState, { telemetry }) => telemetry;
}

// Connected SettingsProvider component
const SettingsProviderInner: React.FunctionComponent<
```

## Best practices

- Follow the official React, Redux, and Node.js best practices. Point out anti-patterns with links to the relevant docs.
- Prefer modern JavaScript and TypeScript features, such as `for...of`, nullish coalescing, utility types, and `satisfies`.

### Respect component and dependency public APIs

Customize third-party components, such as LeafyGreen, only through their public API: `className`, `style`, and documented props. Targeting internal DOM elements couples the code to implementation details that can break silently on upgrade.

```tsx
// :x: Coupling to internal DOM structure of a third-party component
const codeStyles = css({
  '& pre': {
    maxHeight: '40vh',
    overflowY: 'auto',
  },
});
<Code className={codeStyles}>...</Code>;

// :white_check_mark: Style through the component's public className prop
const codeStyles = css({
  maxHeight: '40vh',
  overflow: 'auto',
});
<Code className={codeStyles}>...</Code>;
```

### Testing

When writing, running, or reviewing tests, follow the `compass-testing` skill in `.agents/skills/compass-testing/SKILL.md`.

### React

- Follow React patterns and naming conventions ("think in React"). List every dependency of callbacks, memos, and effects.
- Be careful adding effects: [you might not need an effect](https://react.dev/learn/you-might-not-need-an-effect).
- If you're reaching for `useReducer`, consider moving that state and logic to a Redux store instead.

#### Avoid non-primitive values in render

Creating objects, arrays, or functions during render, in the function body or as props, defeats memoization.

```tsx
// ❌ Inline object/array props break memoization of child components
const MyComponent = ({ userId }) => {
  return (
    <MemoizedChild
      options={['edit', 'delete']}
      onClick={() => handleClick(userId)}
    />
  );
};

// ✅ Memoize or define outside render
const options = ['edit', 'delete'];

const MyComponent = ({ userId }) => {
  const handleItemClick = useCallback(() => handleClick(userId), [userId]);

  return <MemoizedChild options={options} onClick={handleItemClick} />;
};
```

The same applies to values derived inside `connect`: a new array on every store update re-renders the component.

```ts
// ❌ Creates a new array on every store update
export default connect((state) => ({
  activeItems: state.items.filter((item) => item.isActive),
}))(MyComponent);

// ✅ Connect the source data and derive it with useMemo
const MyComponent = ({ items }) => {
  const activeItems = useMemo(
    () => items.filter((item) => item.isActive),
    [items]
  );
  // ...
};

export default connect((state) => ({
  items: state.items,
}))(MyComponent);
```

### Redux

Follow the [Redux style guide](https://redux.js.org/style-guide/), with the Compass exceptions below.

- Keep store state normalized, minimal, and shaped around the data, not the components.
- Be vigilant about whether something is state or a value derived from existing state.
- Let reducers own the state shape and compute as much of it as possible.
- Model actions as events, don't dispatch them in batches, and keep complex feature logic, especially logic that needs state or services, in thunks instead of the UI.

#### Not all state belongs in Redux

Put state in Redux when other parts of the app use it, several components share it, you derive data from it, you want to cache it, want to restore it with time-travel debugging, or want to keep it across hot reloads. Otherwise, use local component state. See the [Redux FAQ](https://redux.js.org/faq/organizing-state#do-i-have-to-put-all-my-state-into-redux-should-i-ever-use-reacts-usestate-or-usereducer).

## MongoDB Specifics

### Performance antipatterns

- Warn about the cost of `db.stats()`, especially with `freeStorage: 1`, and link to the [MongoDB documentation](https://www.mongodb.com/docs/manual/reference/command/dbStats/).

## Compass Specifics

### Redux exceptions

Compass differs from the Redux style guide in two ways:

- **No single store:** plugins keep their own Redux stores instead of sharing one for the whole app.
- **`connect`, not hooks:** components inside feature modules use `connect`, not `useSelector` or `useDispatch`. This keeps them presentational: they receive everything as props and don't depend on Redux directly (see [Thinking in React](https://react.dev/learn/thinking-in-react)).

```ts
// ❌ Don't do this inside a feature module
import { useSelector } from 'react-redux';

const MyComponent = () => {
  const data = useSelector((state) => state.something);
  // ...
};

// ✅ Do this instead
import { connect } from 'react-redux';

const MyComponent = ({ data }) => {
  // ...
};

export default connect((state) => ({
  data: state.something,
}))(MyComponent);
```

### Shared components should have a single look and feel

Shared components in `packages/compass-components` define the design system. Don't add props or options to them for a one-off visual change. If a feature needs a different look and feel, raise the discrepancy and ask how to proceed.

## Commits and pull requests

Follow `COMMIT_MESSAGES.md` for commit messages and pull requests.
