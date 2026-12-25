# Explicit Resource Management Recipes

Practical patterns for automatic cleanup and flat control flow across Node.js and Web APIs.

## 1. Making Your Own Classes Disposable

For greenfield classes without an existing API name clash, put the disposal logic in plain `.dispose()` / `.asyncDispose()` methods (reserving those names) and have `[Symbol.dispose]()` / `[Symbol.asyncDispose]()` call them. That lets callers outside `using` / `await using` contexts invoke `guard.dispose()` or `await client.asyncDispose()` directly without square-bracket symbol syntax. Always guard against double-disposal (idempotency):

```ts
class MutexGuard {
  #release: () => void;
  #released = false;

  constructor(release: () => void) {
    this.#release = release;
  }

  dispose(): void {
    if (this.#released) return;
    this.#released = true;
    this.#release();
  }

  [Symbol.dispose](): void {
    this.dispose();
  }
}

// Automatic cleanup with `using`
function criticalSection(lock: Mutex): void {
  using _ = lock.acquire();
  // Lock is released deterministically on return or throw
}

// Manual cleanup in contexts that cannot use `using`
const guard = lock.acquire();
guard.dispose();
```

For async resources, apply the same pattern with `asyncDispose()`:

```ts
class DbSession {
  #closed = false;

  async asyncDispose(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    await this.#closeConnection();
  }

  [Symbol.asyncDispose](): Promise<void> {
    return this.asyncDispose();
  }
}
```

## 2. Wrapping Non-Disposable APIs with `adopt()`

Use `DisposableStack.adopt(value, onDispose)` (or `AsyncDisposableStack.adopt`) so legacy handles, timers, stream locks, or `AbortController`s clean up automatically without implementing `Symbol.dispose`:

```ts
// Hedged mirror fetch: return the fastest successful response and abort the rest
async function fetchFastest(
  urls: string[],
  timeoutMs = 5_000
): Promise<string> {
  using stack = new DisposableStack();
  const { signal } = stack.adopt(new AbortController(), (controller) =>
    controller.abort()
  );
  const combinedSignal = AbortSignal.any([
    signal,
    AbortSignal.timeout(timeoutMs),
  ]);

  // `return await` is load-bearing here: returning without `await` exits the
  // scope immediately, aborting every fetch before it can complete.
  return await Promise.any(
    urls.map(async (url) => {
      const res = await fetch(url, { signal: combinedSignal });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      return await res.text();
    })
  );
}
```

> **Why `return await` is required:** Without `await`, `fetchFastest` returns the pending `Promise` and immediately exits its block scope, running `stack[Symbol.dispose]()` (`controller.abort()`) before any `fetch()` finishes. Awaiting `Promise.any(...)` keeps `stack` alive until the fastest mirror succeeds (then aborts the slower in-flight requests) or all fail/time out.

```ts
// Wrap a ReadableStream reader lock until browsers/runtimes ship Symbol.dispose on it
async function readUntil(
  stream: ReadableStream<string>,
  stopAt: string
): Promise<void> {
  using stack = new DisposableStack();
  const reader = stack.adopt(stream.getReader(), (r) => r.releaseLock());

  while (true) {
    const { done, value } = await reader.read();
    if (done || value === stopAt) return;
    console.log(value);
  }
}
```

## 3. Standalone Cleanup Actions with `defer()`

When cleanup is not tied to a single returned handle (e.g., metrics, temp dir removal, rollback hooks), use `defer()`:

```ts
import fs from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

async function withTempWork<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  await using stack = new AsyncDisposableStack();
  const dir = await fs.mkdtemp(join(tmpdir(), 'job-'));
  stack.defer(() => fs.rm(dir, { recursive: true, force: true }));

  return await fn(dir);
}
```

## 4. Node.js `FileHandle` with `await using`

Node.js `FileHandle` (`node:fs/promises`) implements `[Symbol.asyncDispose]()`. Note the two distinct `await` keywords: the right-hand side awaits opening; `await using` awaits closing on scope exit.

```ts
import fs from 'node:fs/promises';

async function readHeader(path: string): Promise<Buffer> {
  await using file = await fs.open(path, 'r');
  const buf = Buffer.alloc(64);
  await file.read(buf, 0, buf.length, 0);
  return buf;
} // file[Symbol.asyncDispose]() is awaited here, even if read() throws
```

## 5. Transactional Construction / Ownership Transfer with `move()`

If initializing multiple resources inside a constructor or factory fails partway through, `using stack` cleans up already-acquired resources. On success, `stack.move()` transfers ownership out without firing disposers prematurely:

```ts
class DualConnection {
  #primary: Connection;
  #secondary: Connection;
  #disposables: AsyncDisposableStack;

  private constructor(
    primary: Connection,
    secondary: Connection,
    disposables: AsyncDisposableStack
  ) {
    this.#primary = primary;
    this.#secondary = secondary;
    this.#disposables = disposables;
  }

  static async open(
    primaryUrl: string,
    secondaryUrl: string
  ): Promise<DualConnection> {
    await using stack = new AsyncDisposableStack();
    const primary = stack.use(await connect(primaryUrl));
    const secondary = stack.use(await connect(secondaryUrl));
    // If connect(secondaryUrl) throws, `primary` is automatically disposed.
    // On success, move ownership to the instance:
    return new DualConnection(primary, secondary, stack.move());
  }

  async asyncDispose(): Promise<void> {
    await this.#disposables.disposeAsync();
  }

  [Symbol.asyncDispose](): Promise<void> {
    return this.asyncDispose();
  }
}
```

## 6. Clean Up Only on Failure with `move()`

When a function acquires several resources and then runs operations that can fail, register each resource on a stack as you go and `move()` the stack out at the end. If any step throws, the stack disposes everything acquired so far. On success, `move()` empties the stack, so nothing is cleaned up and the caller takes ownership. Try this pattern whenever setup can fail partway through.

```ts
// BAD: one catch for every failure, written only to undo setup. If close()
// or rm() throws, the original error is lost.
async function startSession(url: string): Promise<Session> {
  const dir = await fs.mkdtemp(join(tmpdir(), 'session-'));
  let conn: Connection | undefined;
  try {
    conn = await connect(url);
    await conn.authenticate();
    await conn.send({ init: dir });
    return new Session(conn, dir);
  } catch (err) {
    await conn?.close();
    await fs.rm(dir, { recursive: true, force: true });
    throw err;
  }
}

// GOOD: cleanup sits next to each acquisition, no catch is needed, and a
// failing disposer is reported through SuppressedError
async function startSession(url: string): Promise<Session> {
  await using stack = new AsyncDisposableStack();
  const dir = stack.adopt(await fs.mkdtemp(join(tmpdir(), 'session-')), (dir) =>
    fs.rm(dir, { recursive: true, force: true })
  );
  const conn = stack.use(await connect(url));
  await conn.authenticate();
  await conn.send({ init: dir });
  // Session keeps the moved stack and disposes it when the session ends
  return new Session(conn, dir, stack.move());
}
```

## 7. `using` and `await using` in Loops

Loop-scoped `using` / `await using` disposes each yielded resource at the end of **every iteration** (even on `break` or `continue`):

```ts
import fs from 'node:fs/promises';

async function* openAll(pattern: string) {
  for await (const path of fs.glob(pattern)) {
    yield await fs.open(path, 'r');
  }
}

for await (await using file of openAll('*.txt')) {
  console.log(await file.readFile('utf8'));
} // `file` closes after each iteration
```

All four combinations are valid and distinct:

- `for (using x of y)` — sync iteration, sync disposal per iteration
- `for await (using x of y)` — async iteration, sync disposal per iteration
- `for (await using x of y)` — sync iteration, awaited disposal per iteration
- `for await (await using x of y)` — async iteration, awaited disposal per iteration

## 8. Inspecting `SuppressedError`

When both the body and disposal throw (or multiple disposers throw), `SuppressedError` chains them without losing any error:

```ts
try {
  using r1 = {
    [Symbol.dispose]() {
      throw new Error('r1 cleanup failed');
    },
  };
  using r2 = {
    [Symbol.dispose]() {
      throw new Error('r2 cleanup failed');
    },
  };
  throw new TypeError('Primary failure');
} catch (err) {
  if (err instanceof SuppressedError) {
    // err.error      -> Error('r1 cleanup failed')   (disposed last)
    // err.suppressed -> SuppressedError
    //   .error       -> Error('r2 cleanup failed')   (disposed first)
    //   .suppressed  -> TypeError('Primary failure') (original body error)
  }
}
```
