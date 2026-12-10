# API gaps: @mongodb-js/assistant-sdk / assistant-ui

Status: in progress, not yet pushed, same as `MIGRATION.md`. Citations to
`MIGRATION.md` won't resolve until both files are committed and pushed
together.

Everything below was verified directly against the installed packages
(`node_modules/@mongodb-js/assistant-sdk@0.1.1`, `@mongodb-js/assistant-ui`)
and the current branch's code.

Split into three categories, because they call for different action:

- **A, gaps in the packages themselves**: worth raising with the
  assistant-sdk/assistant-ui team.
- **B, Compass hasn't fully adopted what the SDK already offers**: our
  follow-up work, not a package limitation.
- **C, a real bug this surfaced**: found during this review, not yet fixed.

## A. Gaps in the packages themselves

### A1. `entrypoint` has no exported type-safe enum

`AssistantOptions.entrypoint` and `ResponseRequest.entrypoint` are both
typed as plain `string`
([assistant.d.mts:19](node_modules/@mongodb-js/assistant-sdk/build/assistant.d.mts#L19),
[mcp.d.mts:709](node_modules/@mongodb-js/assistant-sdk/build/mcp.d.mts#L709)).
The comment says "the server rejects unknown entrypoints and enforces
their privacy requirements", but that's a runtime 400, not a compile
error. A typo (`'prompt-respons'`) compiles cleanly and only fails the
first time a user sends a message. There's no exported union of valid
values to import and reuse, unlike `Surface` (see A2), which does ship
a `KnownSurface` union.

### A2. `Surface` is intentionally open, with no "did you mean" guard

`type Surface = KnownSurface | (string & NonNullable<unknown>)`
([mcp.d.mts:2-6](node_modules/@mongodb-js/assistant-sdk/build/mcp.d.mts#L2-L6)),
explicitly so a new surface doesn't need an SDK release. Reasonable
trade-off, but it means passing a _valid-but-wrong_ known surface (e.g.
`'compass'` where `'data-explorer'` was meant) compiles and runs fine,
nothing catches it, because any string is accepted by design. See C1 for
where this bit us concretely.

### A3. No way to confirm the server actually honored a privacy override

`PrivacyOptions.sensitiveStorage`/`store` are sent on every request, but
nothing in `AssistantClient`/`Assistant`'s return values confirms the
server applied them rather than its own per-entrypoint defaults, no echo
field, no event. Only confirmed in this branch that requests with these
options set still succeed; not that storage behavior actually differs
from a request without them. Same applies to `traceInstructions`/
`traceToolArguments`/etc. under `PrivacyOptions`, all fire-and-forget.
