# Prism — Skill Spec

Prism declares feature flags once with a schema and a fallback, reads them through one runtime that any provider can feed through an adapter, and renders them with typed bindings for React, Vue, Solid and Svelte. The skills teach agents to use subscriptions instead of copied values, keep provider SDK calls inside adapters, and verify the provider against the declarations.

## Domains

| Domain                      | Description                                                                           | Skills                                                             |
| --------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Declaring flags             | Schemas, fallbacks, provider keys and the types derived from declarations.            | declare-flags                                                      |
| Running flags               | The runtime lifecycle, contexts, subscriptions, live updates and failures.            | prism-runtime                                                      |
| Reading flags in components | The React, Vue, Solid and Svelte bindings over one runtime.                           | react-flags, vue-flags, solid-flags, svelte-flags                  |
| Connecting providers        | Adapters that read a provider SDK or API, existing or new.                            | write-adapter, launchdarkly-adapter, posthog-adapter, http-adapter |
| Testing and verifying       | Tests for code that reads flags, and checks of the provider against the declarations. | test-flags, check-provider-flags                                   |
| Inspecting flags            | Seeing and overriding flags during development.                                       | flag-devtools                                                      |
| Adopting Prism              | Moving an application from provider SDK calls to Prism, and between providers.        | migrate-to-prism                                                   |

## Skill Inventory

| Skill                | Type      | Domain             | Package                            | Failure modes |
| -------------------- | --------- | ------------------ | ---------------------------------- | ------------- |
| declare-flags        | core      | flag-definitions   | packages/core                      | 6             |
| prism-runtime        | core      | runtime            | packages/core                      | 8             |
| write-adapter        | core      | providers          | packages/core                      | 6             |
| test-flags           | core      | testing            | packages/core                      | 5             |
| migrate-to-prism     | lifecycle | adoption           | packages/core                      | 5             |
| react-flags          | framework | framework-bindings | packages/react                     | 7             |
| vue-flags            | framework | framework-bindings | packages/vue                       | 5             |
| solid-flags          | framework | framework-bindings | packages/solid                     | 5             |
| svelte-flags         | framework | framework-bindings | packages/svelte                    | 5             |
| launchdarkly-adapter | core      | providers          | packages/adapters/launchdarkly-web | 5             |
| posthog-adapter      | core      | providers          | packages/adapters/posthog          | 5             |
| http-adapter         | core      | providers          | packages/adapters/http             | 5             |
| flag-devtools        | core      | tooling            | packages/devtools                  | 5             |
| check-provider-flags | core      | testing            | packages/check                     | 6             |

## Failure Mode Inventory

### declare-flags (6 failure modes)

| #   | Mistake                                     | Priority | Source                                       |
| --- | ------------------------------------------- | -------- | -------------------------------------------- |
| 1   | Casting or annotating flag values           | HIGH     | docs/flags.md, docs/typescript.md            |
| 2   | A transform that changes the type           | HIGH     | docs/schemas.md#transforms-and-defaults      |
| 3   | Asynchronous or non-JSON schemas            | HIGH     | docs/schemas.md#what-cannot-be-a-flag-schema |
| 4   | Renaming the property to match the provider | HIGH     | docs/flags.md#provider-keys                  |
| 5   | A fallback that turns the feature on        | MEDIUM   | docs/flags.md#fallbacks                      |
| 6   | Mutating a value                            | MEDIUM   | docs/flags.md#values-are-json                |

### prism-runtime (8 failure modes)

| #   | Mistake                                       | Priority | Source                             |
| --- | --------------------------------------------- | -------- | ---------------------------------- |
| 1   | One runtime shared by server requests         | CRITICAL | docs/server-rendering.md           |
| 2   | Polling `get()` instead of subscribing        | HIGH     | docs/runtime.md#handles            |
| 3   | Expecting `subscribe` to replay               | HIGH     | docs/runtime.md#handles            |
| 4   | Volatile fields in the context                | HIGH     | docs/context.md                    |
| 5   | Unhandled `start` and commands before `start` | HIGH     | docs/runtime.md#lifecycle          |
| 6   | Creating the runtime inside a component       | HIGH     | docs/runtime.md#where-to-create-it |
| 7   | Refreshing on every SDK event by hand         | MEDIUM   | docs/updates.md                    |
| 8   | Treating a failed read as fatal               | MEDIUM   | docs/errors.md                     |

### write-adapter (6 failure modes)

| #   | Mistake                                             | Priority | Source                                                |
| --- | --------------------------------------------------- | -------- | ----------------------------------------------------- |
| 1   | Owning the SDK client                               | HIGH     | docs/writing-an-adapter.md#contract, docs/adapters.md |
| 2   | Pushing values on change                            | HIGH     | docs/writing-an-adapter.md#contract                   |
| 3   | Returning the fallback or validating in the adapter | HIGH     | docs/adapters.md#rules-every-adapter-follows          |
| 4   | Throwing for one key                                | HIGH     | docs/writing-an-adapter.md#contract                   |
| 5   | Recording exposures on read                         | MEDIUM   | docs/details.md#tracking-exposures                    |
| 6   | Leaking listeners                                   | MEDIUM   | src/createFlagAdapter.ts                              |

### test-flags (5 failure modes)

| #   | Mistake                                     | Priority | Source                                   |
| --- | ------------------------------------------- | -------- | ---------------------------------------- |
| 1   | Mocking the hooks                           | HIGH     | docs/testing.md                          |
| 2   | Declaration keys where provider keys belong | HIGH     | packages/adapters/memory/src/memory.ts   |
| 3   | Leaking state between tests                 | HIGH     | docs/overrides.md#precedence-and-release |
| 4   | Key-based hooks without a provider          | MEDIUM   | docs/troubleshooting.md                  |
| 5   | Asserting before the read lands             | MEDIUM   | docs/runtime.md#lifecycle                |

### migrate-to-prism (5 failure modes)

| #   | Mistake                                         | Priority | Source                                                      |
| --- | ----------------------------------------------- | -------- | ----------------------------------------------------------- |
| 1   | Keeping per-call defaults                       | HIGH     | docs/flags.md#fallbacks                                     |
| 2   | Renaming flags in the provider to match code    | HIGH     | docs/flags.md#provider-keys                                 |
| 3   | Losing experiment data silently                 | HIGH     | docs/details.md#tracking-exposures                          |
| 4   | Casting values carried over from the SDK        | MEDIUM   | docs/typescript.md                                          |
| 5   | Identifying through the SDK after the migration | MEDIUM   | docs/context.md#identify-ordering, docs/adapters/posthog.md |

### react-flags (7 failure modes)

| #   | Mistake                                     | Priority | Source                                     |
| --- | ------------------------------------------- | -------- | ------------------------------------------ |
| 1   | Mirroring a flag into state                 | HIGH     | docs/react.md#rendering-behavior           |
| 2   | Reading a handle during render              | HIGH     | docs/runtime.md#reading-outside-components |
| 3   | No `Register` augmentation                  | HIGH     | docs/typescript.md#registering-your-prism  |
| 4   | Starting or disposing in a shared component | HIGH     | docs/react.md                              |
| 5   | Spreading the `useFlags` object             | HIGH     | docs/react.md#useflags                     |
| 6   | Selectors that build a new object           | MEDIUM   | docs/react.md#useflag                      |
| 7   | Key-based hooks without a provider in tests | MEDIUM   | docs/troubleshooting.md                    |

### vue-flags (5 failure modes)

| #   | Mistake                              | Priority | Source               |
| --- | ------------------------------------ | -------- | -------------------- |
| 1   | Copying a value into a ref           | HIGH     | docs/vue.md#behavior |
| 2   | Calling composables outside setup    | HIGH     | docs/vue.md          |
| 3   | No `Register` augmentation           | HIGH     | docs/typescript.md   |
| 4   | Starting or disposing in a component | MEDIUM   | docs/vue.md#setup    |
| 5   | Key-based reads without a provider   | MEDIUM   | docs/vue.md          |

### solid-flags (5 failure modes)

| #   | Mistake                                       | Priority | Source                                |
| --- | --------------------------------------------- | -------- | ------------------------------------- |
| 1   | Copying a value into a signal                 | HIGH     | docs/solid.md                         |
| 2   | Destructuring props or reading accessors once | HIGH     | docs/solid.md#reading-flags           |
| 3   | No `Register` augmentation                    | HIGH     | docs/typescript.md                    |
| 4   | Primitives outside an owner                   | MEDIUM   | docs/solid.md                         |
| 5   | Key-based reads without a provider            | MEDIUM   | docs/solid.md#status-and-the-instance |

### svelte-flags (5 failure modes)

| #   | Mistake                                  | Priority | Source                                 |
| --- | ---------------------------------------- | -------- | -------------------------------------- |
| 1   | Copying a value into state               | HIGH     | docs/svelte.md#reading-flags           |
| 2   | Key-based stores in modules or handlers  | HIGH     | docs/svelte.md#reading-flags           |
| 3   | No `Register` augmentation               | HIGH     | docs/typescript.md                     |
| 4   | A store bound to a stale prop key        | MEDIUM   | docs/svelte.md#keys-from-props         |
| 5   | Key-based reads without `setPrism` above | MEDIUM   | docs/svelte.md#status-and-the-instance |

### launchdarkly-adapter (5 failure modes)

| #   | Mistake                                                 | Priority | Source                                     |
| --- | ------------------------------------------------------- | -------- | ------------------------------------------ |
| 1   | Calling `client.identify` yourself                      | HIGH     | docs/adapters/launchdarkly.md#how-it-works |
| 2   | Reading through `variation` or `allFlags` in components | HIGH     | docs/adapters/launchdarkly.md#exposures    |
| 3   | Camel-cased keys from the React SDK                     | HIGH     | docs/flags.md#provider-keys                |
| 4   | Closing the client before the runtime                   | MEDIUM   | docs/adapters/launchdarkly.md#lifecycle    |
| 5   | Polling or refreshing on a timer                        | MEDIUM   | docs/adapters/launchdarkly.md#how-it-works |

### posthog-adapter (5 failure modes)

| #   | Mistake                                                     | Priority | Source                                          |
| --- | ----------------------------------------------------------- | -------- | ----------------------------------------------- |
| 1   | Resources keyed by property name when the flag has a `key`  | HIGH     | src/posthog.ts                                  |
| 2   | Switching the context before identifying                    | HIGH     | docs/adapters/posthog.md#one-identity-at-a-time |
| 3   | Reading with `isFeatureEnabled` or `useFeatureFlagEnabled`  | HIGH     | docs/adapters/posthog.md#how-it-works           |
| 4   | Selecting `enabled` for a multivariate flag                 | MEDIUM   | docs/adapters/posthog.md#resources              |
| 5   | Calling `reloadFeatureFlags` and `flags.refresh()` together | MEDIUM   | src/posthog.ts                                  |

### http-adapter (5 failure modes)

| #   | Mistake                            | Priority | Source                                        |
| --- | ---------------------------------- | -------- | --------------------------------------------- |
| 1   | Dropping the signal                | HIGH     | docs/adapters/http.md#the-request             |
| 2   | Filling in fallbacks on the server | HIGH     | docs/adapters/http.md#the-response            |
| 3   | Authorizing from the context       | HIGH     | docs/adapters/http.md#a-server-endpoint       |
| 4   | Returning the response unvalidated | MEDIUM   | docs/adapters/http.md#validating-the-response |
| 5   | Declaration keys in the response   | MEDIUM   | docs/adapters/http.md#the-response            |

### flag-devtools (5 failure modes)

| #   | Mistake                                           | Priority | Source                             |
| --- | ------------------------------------------------- | -------- | ---------------------------------- |
| 1   | Shipping the panel to customers                   | CRITICAL | docs/devtools.md#in-production     |
| 2   | A hand-written flag debug UI                      | HIGH     | docs/devtools.md#what-it-shows     |
| 3   | Changing provider flags to test a variant locally | HIGH     | docs/devtools.md#what-it-shows     |
| 4   | Two inspectors for one runtime                    | MEDIUM   | docs/devtools.md#tanstack-devtools |
| 5   | Never unmounting outside React                    | MEDIUM   | docs/devtools.md#any-framework     |

### check-provider-flags (6 failure modes)

| #   | Mistake                               | Priority | Source                                |
| --- | ------------------------------------- | -------- | ------------------------------------- |
| 1   | Using the client-side key             | HIGH     | docs/testing.md#checking-the-provider |
| 2   | Hand-written resources in the check   | HIGH     | docs/testing.md#checking-the-provider |
| 3   | Mocking the provider API in this test | HIGH     | docs/testing.md                       |
| 4   | Failing when the secret is absent     | MEDIUM   | docs/testing.md#checking-the-provider |
| 5   | Filtering problems away               | MEDIUM   | src/checkFlags.ts                     |
| 6   | EU or self-hosted instances           | MEDIUM   | docs/testing.md#checking-the-provider |

## Tensions

| Tension                        | Skills                                                    | Agent implication                                                                                                             |
| ------------------------------ | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Reads without exposures        | migrate-to-prism ↔ launchdarkly-adapter ↔ posthog-adapter | An agent that replaces SDK reads without adding explicit exposure calls silently empties experiment results.                  |
| Who owns identity              | launchdarkly-adapter ↔ posthog-adapter                    | Applying one adapter's rule to the other either races identify (LaunchDarkly) or fails reads with CONTEXT_CONFLICT (PostHog). |
| useFlags scope across bindings | react-flags ↔ vue-flags ↔ solid-flags ↔ svelte-flags      | Carrying the React habit to other bindings makes components update for unrelated flags unless they select or read one flag.   |

## Cross-References

| From             | To                   | Reason                                                                          |
| ---------------- | -------------------- | ------------------------------------------------------------------------------- |
| test-flags       | check-provider-flags | Unit tests fix values; the provider check catches drift those tests cannot see. |
| write-adapter    | test-flags           | A new adapter is verified with the conformance suite and the mock adapter.      |
| migrate-to-prism | check-provider-flags | A provider switch is safe once the new provider passes the check.               |
| prism-runtime    | flag-devtools        | Overrides and status from the runtime are what the panel shows and changes.     |

## Subsystems & Reference Candidates

| Skill                | Subsystems                                | Reference candidates                                                             |
| -------------------- | ----------------------------------------- | -------------------------------------------------------------------------------- |
| prism-runtime        | —                                         | errors (references/errors.md), server rendering (references/server-rendering.md) |
| launchdarkly-adapter | web SDK, React Native SDK (planned skill) | —                                                                                |
| test-flags           | memory adapter, mock adapter              | —                                                                                |

## Remaining Gaps

| Skill                             | Question                                                               | Status |
| --------------------------------- | ---------------------------------------------------------------------- | ------ |
| openfeature-adapter               | Write the openfeature adapter skill.                                   | open   |
| openfeature-web-adapter           | Write the openfeature-web adapter skill.                               | open   |
| launchdarkly-react-native-adapter | Write the launchdarkly-react-native adapter skill.                     | open   |
| growthbook-adapter                | Write the growthbook adapter skill.                                    | open   |
| statsig-adapter                   | Write the statsig adapter skill.                                       | open   |
| unleash-adapter                   | Write the unleash adapter skill.                                       | open   |
| configcat-adapter                 | Write the configcat adapter skill.                                     | open   |
| simulcast-updates                 | Write the skill for live updates through @priemskiyyy/prism-simulcast. | open   |
| vue-flags                         | Check Vue and Svelte single-file component examples by machine.        | open   |

## Recommended Skill File Structure

- **Core skills:** declare-flags, prism-runtime, write-adapter, test-flags, launchdarkly-adapter, posthog-adapter, http-adapter, flag-devtools, check-provider-flags
- **Framework skills:** react-flags, vue-flags, solid-flags, svelte-flags
- **Lifecycle skills:** migrate-to-prism
- **Composition skills:** simulcast-updates (planned)
- **Reference files:** prism-runtime (errors, server rendering)

## Composition Opportunities

| Library                              | Integration points                                | Composition skill needed?         |
| ------------------------------------ | ------------------------------------------------- | --------------------------------- |
| Simulcast                            | Live updates through @priemskiyyy/prism-simulcast | yes — simulcast-updates (planned) |
| TanStack Devtools                    | prismDevtoolsPlugin in a TanStack pane            | no — covered by flag-devtools     |
| Zod, Valibot, ArkType, Effect Schema | Standard Schema flag declarations                 | no — covered by declare-flags     |

## Coverage and batch history

### Batch 1 — 2026-12-13, all packages 0.1.0, source revision 481fd81

- **Scope:** 14 skills across core, the four bindings, the LaunchDarkly web, PostHog and HTTP adapters, devtools and the provider check. The memory adapter is taught inside test-flags and the setup examples. The other adapters and the Simulcast integration are planned entries.
- **Sources:** every claim was read against the package sources and docs; adapter behavior (provider keys in `read`, PostHog resource lookup by provider key, LaunchDarkly identify options, Svelte context rules) was confirmed in the source files listed in each skill.
- **Decisions:**
  - Prerequisites in another package use the consumer form `@priemskiyyy/prism#<skill>`, because `requires` resolves bare names within the owning package only.
  - Solid examples carry `/** @jsxImportSource solid-js */` so Intent checks them against Solid's JSX types; the skill says a Solid project sets this in tsconfig instead.
  - The devtools setup example references `vite/client` so `import.meta.env.DEV` is typed, matching docs/devtools.md.
  - Wrong-pattern examples that depend on an SDK the reader may not have are marked `no-check`; every correct pattern is checked.
- **Checks:**
  - `intent maintainer validate`: 14 skill files pass.
  - Every ts and tsx fence (82) also compiled under strict options (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`) against the workspace sources with the bindings registered; 0 diagnostics. Mutations (a misspelled key, a wrong field, a misspelled Solid prop, a broken import between examples) were reported.
  - The test-flags and write-adapter examples ran under vitest (7 tests). Serving values under the declaration key instead of the provider key made the test fail, confirming the provider-key guidance.
  - An independent review of every claim against the sources corrected 16 statements: error-code boundaries (`INVALID_CONTEXT` vs `VALIDATION`, adapter `open`/`dispose` errors), which adapters refresh on their own, PostHog's identity check versus its flag cache, Svelte server-rendering subscriptions, Solid's owner error, devtools override release, exposures that re-record on value changes, and `PROTOCOL` for a malformed HTTP envelope. docs/devtools.md and docs/adapters/posthog.md were corrected with them.
- **Remaining work:** the planned adapter and Simulcast skills; machine checks for Vue and Svelte single-file component examples.
