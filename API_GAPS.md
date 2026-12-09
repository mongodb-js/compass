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

### A3. No isolation between concurrent `Assistant` instances' tools

Tools are supplied per `Assistant` via `prepareTurn`'s returned `tools`
array, but each tool's `execute` closure still reads/writes whatever
ambient host state it was given at construction time; the SDK has no
concept of scoping or sandboxing that state per-assistant. Host state is
host state, so this isn't necessarily the SDK's to fix, but it's the
structural reason two independently-created `Assistant`s in the same app
(the production drawer and the spike drawer) can collide when they share
a mutable host object. See the shared `ToolsController` instance under
"Carried over" below.

### A4. No way to confirm the server actually honored a privacy override

`PrivacyOptions.sensitiveStorage`/`store` are sent on every request, but
nothing in `AssistantClient`/`Assistant`'s return values confirms the
server applied them rather than its own per-entrypoint defaults, no echo
field, no event. Only confirmed in this branch that requests with these
options set still succeed; not that storage behavior actually differs
from a request without them. Same applies to `traceInstructions`/
`traceToolArguments`/etc. under `PrivacyOptions`, all fire-and-forget.

### A5. `AssistantChat`'s layout contract is a comment, not an API

`AssistantChat`'s doc comment says it "Fills its container; the host
provides the drawer, modal, or fullscreen shell"
([assistant-ui index.d.mts:53-58](node_modules/@mongodb-js/assistant-ui/build/index.d.mts#L53-L58)),
and the right way to add content above the conversation is its `banner`
prop. Nothing enforces this at runtime: rendering a sibling element
before it instead (which this branch initially did, see
`MIGRATION.md`) silently breaks its internal scroll-region sizing, with
no warning. Low severity once you've read the comment, but a one-line
JSDoc is the only thing standing between "correct" and "subtly broken
scrolling."

## B. Compass hasn't fully adopted what the SDK already offers

### B1. The duplication between `getActiveTools()`/`getActiveAssistantTools()` isn't forced

Previously recorded as "~130 lines duplicated, not deduplicated yet."
Re-checked against the actual types: `ToolExecutionContext` (the second
argument to `AssistantTool.execute`) exposes `toolCallId`, `threadId`,
and `signal`
([mcp.d.mts:769-776](node_modules/@mongodb-js/assistant-sdk/build/mcp.d.mts#L769-L776))
— the same shape of information the `ai` package's tool `execute(args, options)`
gives `getActiveTools()` ([tools-controller.ts:144](packages/compass-generative-ai/src/tools-controller.ts#L144)).
So the duplication isn't an SDK limitation; it's two different field
names (`requiresApproval` vs `needsApproval`), two different schema
wrappers (`z.toJSONSchema(...)` vs `jsonSchema(...)`), and a different
container shape (array vs record). A shared internal tool-definition
builder, mapped to each shape at the two call sites, is feasible, this
was wrongly filed as "blocked," it's just not done.

### B2. Connection-scoping doesn't use the SDK's own `Metadata`/`messageMetadata` mechanism

The SDK's README documents a first-class pattern for exactly this
problem ("Message Metadata" section,
[README.md:104-131](node_modules/@mongodb-js/assistant-sdk/README.md#L104-L131)):
declare a `Metadata` type on the client, return it from `prepareTurn`,
and every tool call's `execute` receives it as `context.messageMetadata`
— no registry needed. Its own example is literally
`createAssistantClient<{ connectionId?: string }>(...)`.

Neither `create-assistant-sdk.ts` nor `create-nlq-assistant.ts` uses this
— both call `createAssistantClient`/`createAssistant` with the default
`unknown` metadata type, and `getActiveAssistantTools({ connectionId })`
instead binds a single `connectionId` via closure at tool-creation time
([tools-controller.ts:207-211](packages/compass-generative-ai/src/tools-controller.ts#L207-L211)).
That works today because exactly one connection is ever active, but it
reinvents, with a closure, something the SDK already provides a cleaner
primitive for, and can't support per-call connection routing the way
`messageMetadata` would if the spike ever needs multiple simultaneous
connections' tools.

### B3. `onEvent`'s payload is a fully-typed, documented catalog, we just don't use it

Previously recorded (wrongly) as "SDK's own telemetry not wired to
Compass's `track()`, event names/payloads aren't yet registered." That
undersold it: `AssistantEvent` is a complete discriminated union,
`AssistantSdkEventPayload` (`Assistant Prompt Submitted`, `Response
Generated/Failed/Stopped`, `New Chat Started`, `Tool Call Finished`,
`Tool Approval Shown/Decided`, `Feedback Submitted`) and
`AssistantUiEventPayload` (`Link Clicked`, `Item Copied`, `Promotion
Shown/Clicked`, `Assistant Opened/Closed`, `Fullscreen Toggled`), each
with a precise payload shape
([mcp.d.mts:512-597](node_modules/@mongodb-js/assistant-sdk/build/mcp.d.mts#L512-L597)).
There is no missing catalog to wait on. Both `create-assistant-sdk.ts`
and `create-nlq-assistant.ts` currently just do
`logger.debug(`Assistant SDK event: ${event.name}`, event)`, the only
remaining work is mapping these onto `compass-telemetry`'s own
`TrackFunction`/event union, which is pure wiring, not blocked by
anything upstream.

### B4. "Assistant Opened"/"Assistant Closed" are never emitted at all

The event catalog's own comment says these two are emitted by "the host
[because it] owns the drawer or modal"
([mcp.d.mts:585-586](node_modules/@mongodb-js/assistant-sdk/build/mcp.d.mts#L585-L586)).
`AssistantChat` auto-tracks `Fullscreen Toggled`, link clicks, item
copies, and promotion views internally (confirmed by reading the bundled
`assistant-ui` source, it calls `assistant.track(...)` directly for
each of those), but it has no way to know about `DrawerSection`'s
open/closed or active-tab state, so it can't track Opened/Closed itself.
Checked directly: there are zero `.track(` calls anywhere under
`packages/compass-assistant/src/assistant-sdk/`. The spike drawer has
never emitted these two events, not "not wired to telemetry yet" like
B3, but **never called at all**, silently, because nothing surfaced the
requirement.

### B5. `@mongodb-js/assistant-sdk/testing` isn't used anywhere

The package ships a dedicated testing module,
`createMockAssistant()`/`createFakeAssistantServer()`
([testing/index.d.mts](node_modules/@mongodb-js/assistant-sdk/build/testing/index.d.mts)),
documented in the README's "Testing" section, specifically so hosts can
unit-test `Assistant` usage against a scripted in-memory server instead
of the real backend. Checked: no `.spec.*` file anywhere touches
`compass-ai-assistant-sdk.tsx`, `create-assistant-sdk.ts`, or
`atlas-sign-in-tool-card.tsx`. The "zero test coverage for the M5-5
drawer" gap isn't a case of there being no good way to test it, there's
a purpose-built harness for exactly this, unused.

## C. A real bug this review surfaced

### C1. Both SDK clients hardcode `surface: 'compass'`, including in Data Explorer

`create-assistant-sdk.ts:28` and `create-nlq-assistant.ts:21` both pass
`surface: 'compass'` unconditionally. The SDK's own `SURFACES` list
includes a dedicated `'data-explorer'` value, and documents "the backend
maps these exactly to the origins for storage and tracing defaults"
([mcp.d.mts:2-4](node_modules/@mongodb-js/assistant-sdk/build/mcp.d.mts#L2-L4)).

Now that the drawer is wired into
`packages/compass-web/src/entrypoint.tsx` for Data Explorer, this is a
live correctness bug: every SDK request from Data Explorer is attributed
to the `'compass'` surface, with whatever storage/tracing defaults the
backend applies to desktop Compass, not the ones meant for Data Explorer.

The two affected call sites belong to two different subsystems with two
different pairs of mount sites, so the fix is two separate small changes,
not one:

- **Chat drawer** (`create-assistant-sdk.ts`): `CompassAiAssistantSdkProvider`
  is what calls it, and it's mounted in exactly two places,
  `packages/compass/src/app/components/home.tsx` (desktop) and
  `packages/compass-web/src/entrypoint.tsx` (web). `workspace.tsx` only
  renders the sibling `CompassAiAssistantSdkDrawer` component, which
  doesn't construct the SDK client, confirmed via grep, it's not a
  surface-threading site; an earlier draft of this doc wrongly listed it.
  `appNameForPrompt` is the only per-platform value the provider
  currently takes, and it's display text, reusing it as a routing key
  would be fragile if the wording ever changes, so this needs its own
  `surface` prop instead.
- **NL-to-MQL** (`create-nlq-assistant.ts`): called from `AtlasAiService`,
  constructed once in `compass-generative-ai/src/provider.tsx`'s
  `AtlasAiServiceProvider`. This one already has the exact precedent to
  follow: `AtlasAiServiceProvider` takes an
  `apiURLPreset: 'private-api' | 'cloud'` prop, set to `'private-api'` at
  `packages/compass/src/app/components/entrypoint.tsx:81` (desktop) and
  `'cloud'` at `packages/compass-web/src/entrypoint.tsx:136` (web), a
  `surface` prop threaded the same way is the natural fix.

**Not fixed in this pass**, flagging it here rather than changing it
silently, since it touches both `packages/compass-assistant` and
`packages/compass-generative-ai` plus both mount sites.

## Carried over from `MIGRATION.md` (still accurate, listed here for completeness)

- No distinct backend entrypoint for the SDK-spike drawer's chat traffic,
  shares `'prompt-response'` with the production drawer, so the two
  are indistinguishable in backend metrics.
- The spike drawer and the production drawer share one `ToolsController`
  instance (see A3), whichever calls `setActiveTools`/`setContext` last
  wins if both are open at once.
- compass-web's `AtlasCloudAuthService` is an unimplemented stub
  (`COMPASS-10993`), so the Atlas sign-in card/status bar can't complete
  a real sign-in there, independent of anything in this spike.
- No automated regression test for the `drawer-portal.tsx` Strict Mode
  remount bug fixed this branch.
- `AtlasConnectionStatus` (the Atlas sign-in status bar added to the spike
  drawer) reads `useAtlasAdminApi()` from the _production_ drawer's
  `AssistantActionsContext`, not anything SDK-related, it works only
  because `CompassAiAssistantSdkProvider` happens to always mount inside
  `CompassAssistantProvider` today. Unenforced, untested; see
  `MIGRATION.md`'s "Atlas sign-in status bar" section for the full
  explanation.
