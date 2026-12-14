---
name: launchdarkly-adapter
description: "Use when connecting Prism to LaunchDarkly on the web with
  @priemskiyyy/prism-launchdarkly-web: passing an application-owned
  @launchdarkly/js-client-sdk 4.x client, mapping the context to a single
  or multi LDContext, secure mode hashes, switching contexts through Prism
  instead of client.identify, change events, exposures and closing the
  client."
metadata:
  purpose: "Teach how to read LaunchDarkly flags through Prism with the application owning the client, Prism owning identify, and exposures recorded explicitly where a variation is shown."
  type: core
  library: "@priemskiyyy/prism-launchdarkly-web"
  library_version: "0.1.0"
sources:
  - src/launchdarkly.ts
  - priemskiyyy/prism:docs/adapters/launchdarkly.md
requires:
  - "@priemskiyyy/prism#prism-runtime"
---

# LaunchDarkly on the web

Read prism-runtime first. The application creates, starts and closes the LaunchDarkly client; the adapter identifies through it, reads `allFlags()` and refreshes on the SDK's `change` event. For React Native, `@priemskiyyy/prism-launchdarkly-react-native` takes a `ReactNativeLDClient` the same way, without `hash`.

## Setup

```ts
// src/launchdarkly.ts
import { createClient } from "@launchdarkly/js-client-sdk";
import { Prism } from "@priemskiyyy/prism";
import { launchdarkly } from "@priemskiyyy/prism-launchdarkly-web";
import { definitions } from "src/flags";
import type { AppContext } from "src/flags";

export const client = createClient("client-side-id", {
  kind: "user",
  key: "anonymous",
  anonymous: true,
});

export const flags = new Prism({
  flags: definitions,
  adapter: launchdarkly({
    client,
    context: ({ userId, workspaceId }: AppContext) => ({
      kind: "multi",
      user: { key: userId },
      organization: { key: workspaceId },
    }),
  }),
});

export const startFlags = async (context: AppContext) => {
  await client.start();
  await flags.start({ context });
};
```

| Option    | Meaning                                                                    |
| --------- | -------------------------------------------------------------------------- |
| `client`  | Your LaunchDarkly client                                                   |
| `context` | Maps your context to an `LDContext`, a single kind or a multi-context      |
| `hash`    | Optional. Returns the secure mode hash for a context, synchronously or not |

Declarations use LaunchDarkly flag keys as provider keys: `flag(z.boolean(), { fallback: false, key: "new-composer" })`. Keys LaunchDarkly does not serve read `missing`.

## Core Patterns

### Switch the context through Prism

```ts
import { flags } from "src/launchdarkly";

export const switchWorkspace = (userId: string, workspaceId: string) =>
  flags.context({ userId, workspaceId });
```

Prism identifies each new context with `noTimeout` and `sheddable: false`, so a switch is never dropped, and commits values only for the latest context. An identify that ends as `error`, `timeout` or `shed` fails that read (`EVALUATION_FAILED` or `TIMEOUT`), and the next read retries it.

### Secure mode

```ts
import { launchdarkly } from "@priemskiyyy/prism-launchdarkly-web";
import type { LaunchDarklyClient } from "@priemskiyyy/prism-launchdarkly-web";
import type { AppContext } from "src/flags";

export const secureAdapter = (
  client: LaunchDarklyClient,
  fetchHash: (context: AppContext) => Promise<string>,
) =>
  launchdarkly({
    client,
    context: ({ userId }: AppContext) => ({ kind: "user", key: userId }),
    hash: fetchHash,
  });
```

The server computes the hash from the same LaunchDarkly context; the adapter passes it to `identify`.

### Record exposures where the flag is seen

`allFlags()` sends no evaluation events, so reads never count a user as exposed, and declared flags a user never sees stay out of experiment results. Call `client.variation(key, fallback)` where the variation is rendered, once the flag reads `resolved`, from a subscription to the handle's `details` rather than an effect that watches hook values (react-flags, Record an exposure).

### Close in order

```ts
import { client, flags } from "src/launchdarkly";

export const shutdownFlags = async () => {
  await flags.dispose();
  await client.close();
};
```

Dispose the runtime first, so no identify is left running against a closed client.

## Common Mistakes

### HIGH: Calling `client.identify` yourself

Wrong:

```ts no-check
await client.identify({ kind: "user", key: user.id });
```

Correct:

```ts no-check
await flags.context({ userId: user.id, workspaceId: user.workspaceId });
```

A direct identify changes what `allFlags()` returns behind Prism's back: the runtime keeps the old context, so values for one user can commit under another's context and the stale-response guard cannot help. Source: docs/adapters/launchdarkly.md#how-it-works.

### HIGH: Reading through `variation` or `allFlags` in components

`client.variation("new-composer", false)` in render bypasses schemas, fallbacks and subscriptions, and records an exposure on every render. Read with the binding (`useFlag("composer")`), and call `variation` only to record an exposure. Source: docs/adapters/launchdarkly.md#exposures.

### HIGH: Camel-cased keys from the React SDK

`launchdarkly-react-client-sdk` exposes `newComposer`; the JS SDK and the adapter use the flag key `new-composer`. Declare the real key with `key`, or every flag reads `missing`. Source: docs/flags.md#provider-keys.

### MEDIUM: Closing the client before the runtime

`client.close()` while Prism is identifying makes that identify fail and reports an error status. Await `flags.dispose()` first. Source: docs/adapters/launchdarkly.md#lifecycle.

### MEDIUM: Polling or refreshing on a timer

The adapter already refreshes on LaunchDarkly's `change` event, whether the SDK streams or polls. Extra `flags.refresh()` timers only repeat reads. Source: docs/adapters/launchdarkly.md#how-it-works.

## Completion

- Declared flags read `resolved` after `start`; `missing` means the key is wrong or the flag is not served to client-side SDKs ("SDKs using Client-side ID" must be enabled on the flag).
- No `client.identify` or `variation` reads remain outside the adapter and exposure calls.
- Changing a flag in LaunchDarkly updates the page without a reload.
