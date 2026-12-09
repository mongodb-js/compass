# Assistant SDK migration spike

Status: in progress, not yet pushed/reviewed.

See [`API_GAPS.md`](API_GAPS.md) for the API-gaps record: gaps in the SDK
packages themselves, gaps in how fully Compass adopted them, and one real
bug this review found.

## Why

Compass talks to the Knowledge Server through two separate, hand-rolled
implementations: the production "MongoDB Assistant" chat drawer
(`@ai-sdk/react` + a custom transport) and NL-to-MQL/aggregation generation
(a direct `streamText` call in `compass-generative-ai`). This spike tests
whether both can be replaced by the shared, cross-surface
`@mongodb-js/assistant-sdk` + `@mongodb-js/assistant-ui` packages instead,
recording any gaps in those packages' APIs along the way. It's split into
two milestones:

- **M5-5** — a second Assistant drawer built on the new SDK, with Compass
  tools and the Atlas sign-in card, behind a feature flag.
- **M5-6** — NL-to-MQL (find/aggregation generation) running through the
  same SDK client, behind the same flag.

Both are gated by the `enableAiAssistantSdk` feature flag (`stage:
development`, default **off**), so none of this affects default Compass
behavior until someone opts in.

## M5-5 — second Assistant drawer

New package-local folder: `packages/compass-assistant/src/assistant-sdk/`

| File                           | Purpose                                                                                                                                                                                                    |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `compass-ai-assistant-sdk.tsx` | `CompassAiAssistantSdkProvider` (plugin, builds one `Assistant` in `activate()`) + `CompassAiAssistantSdkDrawer` (renders `AssistantChat`, with the Atlas connection status bar passed in as its `banner`) |
| `create-assistant-sdk.ts`      | Builds the `AssistantClient`/`Assistant` for the chat drawer: `entrypoint: 'prompt-response'`, wires Compass tools via `toolsController.getActiveAssistantTools()`                                         |
| `atlas-sign-in-tool-card.tsx`  | Renders the `atlas-connection-error-debugger` tool call as an inline Atlas sign-in prompt                                                                                                                  |

### Atlas sign-in status bar (reused from the production drawer)

`CompassAiAssistantSdkDrawer` now passes `AtlasConnectionStatus`
(`compass-assistant/src/components/atlas-connection-status.tsx`) — the same
"signed in as [user] / Disconnect Atlas" header bar the production drawer
shows, gated by the same `enableAtlasConnectionErrorDebuggerTool` preference
— into `AssistantChat`'s own `banner` prop ("Shown above the conversation,
such as a sign-in state"), rather than rendering it as a sibling. No new
component was written: this is a Compass-authored UI piece (built on
`useAtlasSignInStatus`/`useAtlasLoginActions` from `atlas-service`, not on
`@mongodb-js/assistant-ui`/`@mongodb-js/assistant-sdk` at all), so reusing it
is a Compass-side change, not something that needs to change in either SDK
package.

An earlier version of this rendered `AtlasConnectionStatus` as a plain
sibling above `ViaProvider`/`AssistantChat` inside `DrawerSection`. That
broke `AssistantChat`'s own layout contract ("Fills its container" — it
expects to own 100% of its parent's height and size its internal scroll
region accordingly); the extra sibling's height wasn't accounted for, so the
drawer needed an extra outer scroll to reveal the top of the chat (its own
header / new-chat control), and dragging the message list to scroll behaved
inconsistently. Using the dedicated `banner` prop instead fixes both,
since `AssistantChat` lays out the banner and the scrollable transcript
itself.

**Undocumented coupling this relies on:** `AtlasConnectionStatus` reads
`useAtlasAdminApi()` from `compass-assistant-provider.tsx`'s own
`AssistantActionsContext` — a context owned by the _production_ drawer's
provider, not the spike's own `AiAssistantSdkContext`. This works today only
because `CompassAiAssistantSdkProvider` happens to always be mounted as a
descendant of `CompassAssistantProvider` in both `home.tsx` and
`entrypoint.tsx`. If the spike were ever mounted without that ancestor (a
standalone test, a future embed), this would throw
(`'No AtlasAdminApiService available in this context'`). Recorded in
`API_GAPS.md` rather than fixed, since properly decoupling it means giving
the spike its own `atlasAdminApiServiceLocator` wiring — a larger change
than reusing the existing component as-is.

Supporting changes:

- `compass-preferences-model/src/feature-flags.ts` — adds `enableAiAssistantSdk`.
- `compass-assistant/src/index.tsx` — exports the new provider/drawer.
- `compass/src/app/components/home.tsx` + `workspace.tsx` — mounts it on desktop, alongside the real drawer.
- `compass-web/src/entrypoint.tsx` — mounts it in Data Explorer, alongside the real drawer.
- `compass-generative-ai/src/tools-controller.ts` — adds `getActiveAssistantTools()`, the same 4 tools as the existing `getActiveTools()` reshaped for the SDK's `AssistantTool[]` type (this duplicates ~130 lines; see `API_GAPS.md`'s B1 for why that's not actually forced by the SDK's shape, just not deduplicated yet).

### Bug fix this surfaced (shared infra, not spike-specific)

`compass-components/src/components/drawer-portal.tsx` — `DrawerSection`'s
unmount effect removed its toolbar registration but never reset the
`prevProps` ref used to skip redundant re-registration. After React Strict
Mode's simulated unmount→remount, the registration effect believed nothing
had changed and never re-registered — so the drawer's toolbar icon silently
never appeared. Fixed by resetting `prevProps.current = undefined` on
unmount. This affects every drawer in Compass, not just this one; other
drawers "self-heal" because their props happen to change on the next
render, which is why this had never been noticed before.

## M5-6 — NL-to-MQL through the SDK client

New folder: `packages/compass-generative-ai/src/assistant-sdk/`

| File                      | Purpose                                                                                                                                                                             |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create-nlq-assistant.ts` | `createNlqAssistantClient()`/`createNlqAssistant()` — the SDK construction logic, extracted out of `AtlasAiService` so it's not entangled with the service's caching/lifecycle code |

`atlas-ai-service.ts` changes:

- `getQueryFromUserInput`/`getAggregationFromUserInput` now dispatch on
  `preferences.getPreferences().enableAiAssistantSdk`:
  - **on** → `generateQueryUsingAssistantSdk` — one `Assistant` per
    namespace (`connectionId/db.collection`), cached in `nlqAssistants`,
    `entrypoint: 'natural-language-to-mql'`, `includeHistory: false` (every
    prompt already carries full context, only the SDK's own thread identity
    is reused).
  - **off** (default) → `generateQueryUsingLegacyStreamText` — the original
    direct `streamText` call, unchanged from before this branch, with its
    own `nlqThreads` thread-id cache.
- `gen-ai-prompt.ts` — `metadata.sensitiveStorage` changed `string → boolean`,
  because the SDK's `privacy.sensitiveStorage` field requires a real
  `boolean`. The legacy path still needs a string on the wire (OpenAI's
  `metadata` object only accepts string values), so `gen-ai-response.ts` now
  re-stringifies it at that boundary (`sensitiveStorage ? 'true' : 'false'`)
  instead of relying on the shared type to already be a string.

**This was incomplete before this change**: the SDK migration had replaced
the legacy path outright, with no flag check anywhere, so every NL-to-MQL
request went through the new client unconditionally regardless of
`enableAiAssistantSdk`. It's now a real either/or dispatch, with the
original implementation fully intact as the default path.

## Feature flag naming

Also renamed every `*Spike*` identifier introduced by this branch to drop
"spike" wording (`CompassAssistantSdkSpikeProvider` →
`CompassAiAssistantSdkProvider`, etc. — the flag itself,
`enableAiAssistantSdk`, was renamed earlier and is unaffected). Purely
cosmetic, no behavior change.

## Testing

### Automated

```bash
cd packages/compass-generative-ai && npx mocha   # 363 passing, 2 pre-existing
                                                  # failures in tools-host.spec.ts,
                                                  # unrelated to this branch
                                                  # (confirmed identical on
                                                  # committed HEAD via git stash)
cd packages/compass-assistant && npx mocha       # 395 passing
cd packages/compass-components && npx mocha      # 493 passing
cd packages/compass-preferences-model && npx mocha  # 110 passing
cd packages/compass-web && npx mocha             # 74 passing
```

`packages/compass` needs Electron (`npm run test-electron`) — not run
headlessly here; `home.tsx`/`workspace.tsx` changes were verified via
`tsc --noEmit` and `eslint` only (both clean).

Key new/changed test coverage in `atlas-ai-service.spec.ts`:

- Original `getQueryFromUserInput`/`getAggregationFromUserInput` tests
  restored to exercise the **legacy** path exactly as before (default flag
  state).
- New nested `describe('with enableAiAssistantSdk enabled', ...)` per
  function, covering the request shape sent through the SDK client and that
  one `Assistant` is cached per namespace.

**Gap:** no automated test reproduces the Strict-Mode remount bug fixed in
`drawer-portal.tsx` — the existing 21 passing tests don't simulate React's
double-invoke behavior. Only manually verified (see below). Also: none of
`compass-ai-assistant-sdk.tsx`/`create-assistant-sdk.ts` has any automated
coverage at all, despite the SDK shipping a purpose-built test harness for
exactly this (`@mongodb-js/assistant-sdk/testing`) — see `API_GAPS.md`'s B5.

### Manual

**M5-5 (desktop):**

1. Quit Compass. Edit `~/Library/Application Support/MongoDB Compass Dev Local/AppPreferences/General.json`, set `"enableAiAssistantSdk": true`.
2. Launch Compass, connect to a cluster.
3. Confirm a "MongoDB Assistant (AI SDK)" drawer icon appears in the right rail.
4. Send a chat message, confirm a real response.
5. Trigger a tool call needing Atlas (if signed out) and confirm the sign-in card works.
6. Confirm the "signed in as [user] / Disconnect Atlas" bar appears at the top of the drawer once signed in, and that "Disconnect Atlas" actually signs out (with the confirmation modal).

**M5-5 (Data Explorer / compass-web sandbox):**

1. `cd packages/compass-web && npm start` — opens `http://localhost:7777` automatically.
2. The sandbox hardcodes `enableAtlasSignIn: false`/`enableAtlasConnectionErrorDebuggerTool: false`
   (`sandbox/sandbox-preferences.ts`), so flip the flags live from the
   browser console instead of editing a preferences file:
   ```js
   window[
     Symbol.for('@compass-web-sandbox-preferences-access')
   ].savePreferences({ enableAiAssistantSdk: true });
   ```
3. Connect to a local/reachable cluster through the sandbox's connection form.
4. Confirm a "MongoDB Assistant (AI SDK)" drawer icon appears alongside the
   production one.
5. Send a chat message, confirm a real response and that Compass tools work
   the same as on desktop.
6. **Known limitation:** the Atlas sign-in card/status bar can't be
   exercised for real here even with `enableAtlasSignIn: true` — compass-web's
   `AtlasCloudAuthService` is an unimplemented stub (`COMPASS-10993`), so
   `signIn()` won't complete a real OAuth flow in the sandbox.

**M5-6, flag off (default):**

1. Leave `enableAiAssistantSdk` unset/false (or don't touch `General.json` at all).
2. Open a collection → Query Bar → "Ask AI" → generate a query.
3. DevTools Network tab: confirm the request still goes out exactly as before (no `createAssistant`/`X-Client-Thread-Id`-via-SDK behavior change) — this is the regression check that the fallback truly is the original code path.

**M5-6, flag on:**

1. Set `enableAiAssistantSdk: true` as above.
2. Repeat the "Ask AI" / aggregation-builder-AI flow.
3. DevTools Network tab: confirm `X-Assistant-Entrypoint: natural-language-to-mql` and a successful response via the new client.
4. Ask a second query on the same collection, then a different collection — confirm (via logs or behavior) that the per-namespace `Assistant` cache is being reused/recreated as expected.

## API gaps

See [`API_GAPS.md`](API_GAPS.md).
