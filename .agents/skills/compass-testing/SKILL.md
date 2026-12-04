---
name: compass-testing
description: How to write and run tests in the Compass monorepo. Use when writing, updating, running, or debugging unit/component tests (*.spec.ts, *.spec.tsx), or when reviewing test changes. Covers npm test invocation, --grep filtering, and React Testing Library / Redux testing principles.
---

# Testing in Compass

- Follow the official testing guidelines for Redux and React Testing Library.
- Ensure tests are meaningful, maintainable, and cover edge cases.
- Avoid false positive tests.

## Running tests

To run tests for a specific file in a package:

```bash
# From the package directory
cd packages/<package-name>
npm test src/path/to/file.spec.ts

# Or from the monorepo root
npm test -w @mongodb-js/<package-name> src/path/to/file.spec.ts
```

To filter tests by description (describe/it blocks) within all test files:

```bash
npm test -- --grep="test description pattern"
```

Note: Use `--grep="pattern"` with equals sign, not `--grep "pattern"` with a space.

## Testing components, not the store

Follow the guiding principles from Redux and Testing Library. See [Redux Guiding Principles](https://redux.js.org/usage/writing-tests#guiding-principles) and [Testing Library Guiding Principles](https://testing-library.com/docs/guiding-principles/).

The tests should resemble the way the software is used, not the way it's implemented.

- Prefer integration tests with everything working together (React + Redux) over unit tests of individual reducers or selectors.
- Avoid testing or asserting on Redux internals (store state, selector calls, hook usage). Focus on user-visible behavior.
- Avoid writing dedicated unit tests for every reducer, selector, or action creator; in many cases they are implementation details already covered by integration tests.

To ease testing fully integrated Compass components, use the helper methods built on top of Testing Library that handle required wiring when rendering components inside plugins. See the docs at [Compass Testing Library helpers documentation](https://github.com/mongodb-js/compass/tree/main/configs/testing-library-compass).

```tsx
// ❌ Asserting on Redux store internals
render(<ItemList />);
userEvent.click(screen.getByText(/buy milk/i));
expect(store.getState().items.selectedId).toBe('1');

// ✅ Asserting on what the user sees
render(<ItemList />);
userEvent.click(screen.getByText(/buy milk/i));
expect(screen.getByRole('heading')).toHaveTextContent(/buy milk/i);
```
