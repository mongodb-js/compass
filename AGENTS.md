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

Requires Node.js >=24.23 and npm >=11.16 (`engine-strict`). Use `-w packages/<dir>`, since several package names differ from their folders.

```bash
npm run check -w packages/<dir>    # typecheck, eslint, prettier, depcheck
npm run reformat -w packages/<dir> # eslint --fix and prettier --write
npm run check-changed              # changed packages plus repo-wide checks
```

- Unit tests load monorepo dependencies from `src`, so they need no compile step.
- `typecheck` reads dependency types from `dist`, so run `npm run bootstrap` first, and recompile any dependency whose types you change.
- `check-changed` compares against `origin/HEAD`; if that is missing, run `git remote set-head origin -a`.
- `npm start` (desktop) and `npm run start-web` (web sandbox) bundle from source and need only `npm install`.
- `npm start` rebuilds native modules for Electron. If node unit tests then fail loading them, run `npm run node-rebuild`.
- `npm install` downloads fonts and the csfle library from MongoDB servers, and tests that start a server download `mongod`. If these fail with a network error, report it rather than mocking around it.

For running and writing unit and E2E tests, see the `compass-testing` skill.

### Conventions

- **New packages:** `npm run create-workspace` is interactive, so ask the user to run it.
- **Logging:** every `mongoLogId()` must be unique and in the Compass range. `npm run check-logids` validates this and prints the next free ID.
- **Telemetry:** add the event type, with doc comments, to `packages/compass-telemetry/src/telemetry-events.ts` and to the `TelemetryEvent` union at the bottom. Then run `npm run update-tracking-plan`.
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

- Comments should be clear and concise. They should explain the "why", not the "what".
- Before adding comments, consider if they provide additional value - i.e. record a constraint or a rejected alternative,
  or provide link to an external resource. Do not add comments if they are not bringing additional value.
- When reviewing - if a comment explains what the code does, consider if the code can be improved to make it self-documenting so that the comment can be removed.
- TODO comments are ok to use for tracking follow-up work, but they should include ticket number - e.g. `TODO(COMPASS-1234): ...`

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

- Refer to official documentation and best practices for React.js, Redux and Node.js. If you see anti-patterns, highlight them and provide links to the relevant official documentation.
- Encourage modern JavaScript/TypeScript features and syntax where applicable (e.g. for-of loops, nullish coalescing for Javascript; utility types or satisfies for Typescript..).

### Respect component and dependency public APIs

When styling or customizing third-party components (e.g. LeafyGreen) or other dependencies, always use their public API (`className`, `style`, documented props, and documented extension points). Don't target internal DOM elements or undocumented internals — this creates fragile coupling to implementation details that can break silently when the library updates.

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

- Follow React patterns and naming conventions when designing components, “think in React”.
  Be careful when using hooks, make sure that all dependencies are listed for callbacks / memos / effect.
- Be especially careful when adding effects—remember that [you might not need an effect](https://react.dev/learn/you-might-not-need-an-effect).
- If you're reaching for a useReducer hook, consider if it's time to move this state and business logic to a Redux store instead.

#### Avoid non-primitive values in render

Defining non-primitive values in render (in function body or as component props) nullifies all memoization benefits.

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

The same applies to non-primitive properties constructed inside Redux `connect` functions—they remove any benefits of granular connections.

```ts
// ❌ Creates new array on every render, breaks memoization
export default connect((state) => ({
  activeItems: state.items.filter((item) => item.isActive),
}))(MyComponent);

// ✅ Use memo to ensure the same array instance is returned if the items haven't changed
const MyComponent = ({ items }) => {
  const activeItems = useMemo(
    () => items.filter((item) => item.isActive),
    [items]
  );
};

export default connect((state) => ({
  items: state.items,
}))(MyComponent);
```

### Redux

- The store state should be normalized, minimal, and based around the data you’re storing, not components.
- Be especially vigilant deciding whether something is state or a derived value produced from multiple existing sources
- As much state as possible should be calculated in reducers, reducers should own the state shape
- Store actions should be modeled around events, should not be dispatched in batches, and should handle all complex feature logic, especially the one requiring state and service access, instead of doing this in UI directly

#### Not all state belongs in Redux

Not all state belongs in the Redux store - see [redux - organizing state FAQ](https://redux.js.org/faq/organizing-state#do-i-have-to-put-all-my-state-into-redux-should-i-ever-use-reacts-usestate-or-usereducer).

State should go in Redux when:

- Other parts of the application care about this data
- You need to be able to create further derived data based on this original data
- The same data is being used to drive multiple components
- There is value in being able to restore this state to a given point in time (i.e., time travel debugging)
- You want to cache the data (i.e., use what's in state if it's already there instead of re-requesting it)
- You want to keep this data consistent while hot-reloading UI components (which may lose their internal state when swapped)

If none of these apply, local component state is likely more appropriate.

## MongoDB Specifics

### Performance antipatterns

- Warn about db.stats() performance implications, especially in connection with freeStorage: 1. Provide a reference to the official MongoDB documentation.

## Compass Specifics

- We're trying to stick to Redux style guide as close as possible, with two exceptions

### Compass doesn’t use a single Redux store to manage the whole application state.

### Use `connect` instead of Redux hooks inside feature modules

Components inside feature module boundaries must use the `connect` function to access store data, not Redux hooks like `useSelector` or `useDispatch`.

The `connect` function introduces a deliberate level of indirection, allowing you to write presentational-style components that receive all their values as props without being specifically dependent on Redux. This aligns with the React guidelines for building components (see [Thinking in React](https://react.dev/learn/thinking-in-react)).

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

Shared components in `packages/compass-components` define the baseline design system.
Avoid adding new props or configuration options to a shared component to satisfy a one-off request for a visual change. If a new feature requires a different look and feel, bring up the discrepancy and ask for feedback on how to move forward.

## Commits and pull requests

When drafting git commit messages or GitHub pull requests for this repository, follow the conventions described in `COMMIT_MESSAGES.md`.
