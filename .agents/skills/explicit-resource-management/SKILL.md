---
name: explicit-resource-management
description: >-
  Guides JavaScript and TypeScript refactoring to use Explicit Resource
  Management (`using`, `await using`, `DisposableStack`, `AsyncDisposableStack`,
  `Symbol.dispose`, `Symbol.asyncDispose`, and `SuppressedError`) for automatic
  cleanup and flatter code. Use whenever writing or refactoring code that opens
  file handles, locks, streams, timers, network connections, database
  transactions, `AbortController`s, temporary files, or any `try...finally`
  cleanup boilerplate.
metadata:
  tags: resource-management, using, await-using, disposablestack, cleanup, raII, flatten
---

# Explicit Resource Management

Set up **automatic, scope-bound cleanup** wherever and whenever possible. Just as Promise chains flattened callback pyramids and `async`/`await` flattened `.then()` chains, `using` and `await using` flatten nested `try...finally` blocks out of your control flow.

## Core Principle: Flatten Code Through Automatic Cleanup

Each historical control-flow shift removed a layer of indentation:

1. **Callbacks** → nested pyramids
2. **Promises** → flattened pyramids into `.then()` / `.finally()` chains
   - **`Promise.withResolvers()`** → removes the nested `new Promise((resolve, reject) => { ... })` executor indentation when exposing `resolve`/`reject` externally
3. **`async`/`await`** → flattened chains, _except_ `try...finally` still forced indentation for every resource
4. **`using` / `await using`** → removes `try...finally` nesting so acquisition, business logic, and guaranteed LIFO cleanup sit at the same indentation level

```ts
// BEFORE: nested try...finally to avoid leaking r1 if r2 acquisition or r1.close() fails
const r1 = await openPrimary();
try {
  const r2 = await openSecondary(r1);
  try {
    return await processBoth(r1, r2);
  } finally {
    await r2.close();
  }
} finally {
  await r1.close();
}

// AFTER: flat, deterministic, LIFO disposal (r2 disposed before r1)
await using r1 = await openPrimary();
await using r2 = await openSecondary(r1);
return await processBoth(r1, r2);
```

## Decision Guide

| Situation                                                            | Use                                                                                                                               |
| :------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------- |
| Object has `[Symbol.dispose]()`                                      | `using resource = acquire();`                                                                                                     |
| Object has `[Symbol.asyncDispose]()`                                 | `await using resource = await acquire();`                                                                                         |
| Optional resource (`null` or `undefined`)                            | `using resource = maybeAcquire();` (nullish values are safely ignored)                                                            |
| Side-effect context / lock where value isn't referenced              | `using _ = acquireLock();`                                                                                                        |
| Third-party / legacy resource without `Symbol.dispose`               | `using stack = new DisposableStack();` + `stack.adopt(val, cleanup)`                                                              |
| Standalone cleanup callback (not tied to a value)                    | `stack.defer(() => cleanup())` (or `AsyncDisposableStack` for async)                                                              |
| Conditional acquisition (`if`/`else`) or factory returning ownership | `DisposableStack` / `AsyncDisposableStack` + `stack.move()`                                                                       |
| Custom class owning external resources                               | Define `.dispose()` / `.asyncDispose()` (when no API clash) and delegate `[Symbol.dispose]()` / `[Symbol.asyncDispose]()` to them |

## Key Mechanics & Guarantees

- **Reverse-order (LIFO) disposal:** Multiple `using` / `await using` declarations in the same scope dispose in reverse order of declaration (`r2`, then `r1`), so dependent resources tear down before their parents.
- **Sequential async disposal:** `await using` awaits each `[Symbol.asyncDispose]()` sequentially before running the next disposer.
- **Fallback behavior:** `await using` checks `[Symbol.asyncDispose]` first and falls back to `[Symbol.dispose]` wrapped as `async () => { obj[Symbol.dispose](); }`—any promise returned by `[Symbol.dispose]()` is **not** awaited.
- **Acquiring inline with stacks:** Always wrap acquisition inside `stack.use(acquire())` or `stack.adopt(acquire(), fn)` on a single line—never acquire into a `const` first and register later, or an intervening throw will leak the resource.
- **Greenfield class API design:** For new classes without an existing naming conflict, put the cleanup logic in plain `.dispose()` / `.asyncDispose()` methods (reserving those names on the public API) and have `[Symbol.dispose]()` / `[Symbol.asyncDispose]()` forward to them. That lets callers in contexts without `using` clean up with `resource.dispose()` or `await resource.asyncDispose()` instead of bracketed symbol calls (`resource[Symbol.dispose]()`).
- **Errors are preserved via `SuppressedError`:** If the body throws _and_ one or more disposers throw, nothing is swallowed. Each later error wraps the earlier error in a [`SuppressedError`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SuppressedError) (`err.error` = later disposal error, `err.suppressed` = earlier error).

## Pitfalls to Avoid

- **Closure / return escape (use-after-dispose):** A `using` variable disposes when its declaring block or function returns. Never return a closure or export that touches a `using` resource after the scope exits; if the caller owns the lifetime, return a `DisposableStack.move()` or let the caller declare `using`.
- **Load-bearing `return await`:** In an `async` function with `using` or `await using`, `return promise` exits the scope _before_ the promise settles, triggering disposal immediately. Always write `return await promise` when the async operation still needs the resource (the same rule as `try...finally`).
- **No destructuring:** `using { a } = getPair()` is invalid syntax. Bind the whole object (`using pair = getPair()`), or register individual handles on a `DisposableStack`.
- **Valid scopes only:** Permitted in blocks, functions, module top-level, and `for` / `for...of` / `for await...of` initializers—not at classic script top-level or directly inside `switch` without `{ ... }`.
- **Implicit `await` tick:** Declaring any `await using` in a scope guarantees at least one `await` on scope exit, even if the initialized value is `null` or `undefined`.
- **Forgetting `using`:** Using `const` instead of `using` skips automatic disposal silently. Prefer linting/type checks where available, and keep cleanup attached directly at acquisition sites.

## Runtime & Compatibility Notes

Per MDN Browser Compatibility Data:

- **Node.js:** `24.0.0+` (`using`, `await using`, `DisposableStack`, `AsyncDisposableStack`)
- **Browsers:** Chrome/Edge `134+`, Firefox `141+`, Safari `27.3+`
- **Other runtimes:** Deno `2.2.10+` (`using` since `1.37`), Bun `1.3.0+` (`using`/`await using` since `1.0.23`)
- **TypeScript:** Supported natively since TS 5.2+ (downlevels when targeting older ECMAScript versions; note that Node.js native type stripping requires Node 24+ runtime support for raw `using` syntax).

## References

- [references/recipes.md](references/recipes.md) — Practical patterns (`adopt`, `defer`, `move`, Node `FileHandle`, `AbortController`, `for await (await using ...)`, `SuppressedError` inspection)
- [MDN: JavaScript resource management](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Resource_management)
- [MDN: `using`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/using) & [`await using`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/await_using)
- [MDN: `DisposableStack`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/DisposableStack) & [`AsyncDisposableStack`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/AsyncDisposableStack)
- [MDN: `SuppressedError`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SuppressedError)
- [V8 Blog: Explicit Resource Management](https://v8.dev/features/explicit-resource-management)
