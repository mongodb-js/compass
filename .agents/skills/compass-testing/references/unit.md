# Unit / integration tests

## Running

```bash
# From the package directory
cd packages/<package-name>
npm test src/path/to/file.spec.ts

# Or from the monorepo root (the path is still relative to the package).
# Use the folder, since several package names differ from their folders
npm test -w packages/<package-name> src/path/to/file.spec.ts

# Filter by describe/it title (from the package directory)
npm test -- --grep="test description pattern"
```

The `--` is required; without it npm consumes `--grep` itself.

## Test components, not the store

Follow the [Redux](https://redux.js.org/usage/writing-tests#guiding-principles) and [Testing Library](https://testing-library.com/docs/guiding-principles/) guiding principles. The end user doesn't know or care that Redux is used, so Redux code is usually an implementation detail that doesn't need its own tests.

- Prefer integration tests with everything working together (React + Redux) over unit tests of individual reducers or selectors.
- Don't assert on Redux internals (store state, selector calls, hook usage). Assert on user-visible behavior.
- Don't write dedicated tests for every reducer, selector, or action creator; integration tests usually cover them.

To render fully wired Compass plugins, use the helpers built on top of Testing Library in [`@mongodb-js/testing-library-compass`](https://github.com/mongodb-js/compass/tree/main/configs/testing-library-compass). They handle the plugin, service, and store wiring.

- Import `render`, `screen`, `userEvent`, and the rest from `@mongodb-js/testing-library-compass`; eslint bans `@testing-library/*`.
- Use `createPluginTestHelpers` for plugins and `renderWithActiveConnection` when a connection is needed.
- Pass `preferences` in the render options to set feature flags.

```tsx
// ❌ Asserting on Redux store internals
render(<ItemList />);
userEvent.click(screen.getByText(/buy milk/i));
expect(store.getState().items.selectedId).to.equal('1');

// ✅ Asserting on what the user sees
render(<ItemList />);
userEvent.click(screen.getByText(/buy milk/i));
expect(screen.getByRole('heading')).to.contain.text('buy milk');
```
