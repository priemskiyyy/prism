---
name: launchdarkly-adapter
description: "Use when reading LaunchDarkly feature flags on the web with
  @priemskiyyy/prism-launchdarkly-web: passing your LaunchDarkly client,
  mapping the user and workspace to a LaunchDarkly context, secure mode,
  switching users, recording experiment exposures, and shutting down. Not
  for moving an app off the LaunchDarkly React SDK (migrate-to-prism) or
  reading flags in components (react-flags)."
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

Read prism-runtime first. The adapter takes a `@launchdarkly/js-client-sdk` 4.x client, which the application creates, starts and closes. The adapter identifies through it, reads `allFlags()`, and refreshes on the SDK's `change` event. For React Native, `@priemskiyyy/prism-launchdarkly-react-native` takes a `ReactNativeLDClient` the same way, without `hash`.

## Rules

- Create, start and close the client yourself, and pass it as `client` (Setup).
- Declare LaunchDarkly flag keys with `key` (Setup).
- Switch users with `flags.context`, never `client.identify` (Switch the context through Prism).
- Call `client.variation` only to record an exposure, where the variation is shown (Record exposures where the flag is seen).
- Await `flags.dispose()` before `client.close()` (Close in order).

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

- Declarations use LaunchDarkly flag keys as provider keys: `flag(z.boolean(), { fallback: false, key: "new-composer" })`.
- Keys LaunchDarkly does not serve read `missing`.

## Core Patterns

### Switch the context through Prism

Use this whenever the signed-in user or workspace changes.

```ts
import { flags } from "src/launchdarkly";

export const switchWorkspace = (userId: string, workspaceId: string) =>
  flags.context({ userId, workspaceId });
```

- Prism identifies each new context with `noTimeout` and `sheddable: false`, so a switch is never dropped.
- It commits values only for the latest context.
- An identify can end as `error`, `timeout` or `shed`. That read then fails with `EVALUATION_FAILED` or `TIMEOUT`, and the next read retries it.

### Turn on secure mode

Use this when the LaunchDarkly project requires secure mode hashes.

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

- The server computes the hash from the same LaunchDarkly context.
- The adapter passes it to `identify`.

### Record exposures where the flag is seen

Use this for experiments: `allFlags()` sends no evaluation events, so reads never count a user as exposed.

```ts
import { client, flags } from "src/launchdarkly";

export const recordComposerExposure = () => {
  const { details } = flags.flag("composer");

  const recordExposure = () => {
    if (details.get().resolution !== "resolved") {
      return;
    }

    client.variation("new-composer", false);
  };

  recordExposure();

  return details.subscribe(recordExposure);
};
```

- Declared flags a user never sees stay out of experiment results.
- Call `client.variation(key, fallback)` where the variation is rendered, once the flag reads `resolved`.
- Use a subscription to the handle's `details`, never an effect that watches hook values. In React, see Record an exposure in react-flags.
- Call it where the composer is shown; the returned function unsubscribes.

### Close in order

Use this when the application shuts the flags down, such as on sign-out of a single-page app.

```ts
import { client, flags } from "src/launchdarkly";

export const shutdownFlags = async () => {
  await flags.dispose();
  await client.close();
};
```

- Dispose the runtime first, so no identify is left running against a closed client.

## Common Mistakes

### HIGH: Calling `client.identify` yourself

Wrong:

```ts
import { client } from "src/launchdarkly";

export const signIn = (userId: string) =>
  client.identify({ kind: "user", key: userId });
```

Correct:

```ts
import { flags } from "src/launchdarkly";

export const signIn = (userId: string, workspaceId: string) =>
  flags.context({ userId, workspaceId });
```

A direct identify changes what `allFlags()` returns behind Prism's back. The runtime keeps the old context, so values for one user can commit under another's context, and the stale-response guard cannot help. Source: docs/adapters/launchdarkly.md#how-it-works.

### HIGH: Reading through `variation` or `allFlags` in components

Wrong:

```tsx
import { client } from "src/launchdarkly";

export const Composer = () => {
  const modern = client.variation("new-composer", false);

  return modern ? <p>New</p> : <p>Classic</p>;
};
```

Correct:

```tsx
import { useFlag } from "@priemskiyyy/prism-react";

export const Composer = () => {
  const modern = useFlag("composer");

  return modern ? <p>New</p> : <p>Classic</p>;
};
```

`client.variation("new-composer", false)` in render bypasses schemas, fallbacks and subscriptions, and records an exposure on every render. Read with the binding, and call `variation` only to record an exposure. Source: docs/adapters/launchdarkly.md#exposures.

### HIGH: Camel-cased keys from the React SDK

Wrong:

```ts
import { flag } from "@priemskiyyy/prism";
import { z } from "zod";

export const definitions = {
  newComposer: flag(z.boolean(), { fallback: false }),
};
```

Correct:

```ts
import { flag } from "@priemskiyyy/prism";
import { z } from "zod";

export const definitions = {
  newComposer: flag(z.boolean(), { fallback: false, key: "new-composer" }),
};
```

`launchdarkly-react-client-sdk` exposes `newComposer`, but the JS SDK and the adapter use the flag key `new-composer`. Declare the real key with `key`, or every flag reads `missing`. Source: docs/flags.md#provider-keys.

### MEDIUM: Closing the client before the runtime

`client.close()` while Prism is identifying makes that identify fail, and reports an error status. Await `flags.dispose()` first. Source: docs/adapters/launchdarkly.md#lifecycle.

### MEDIUM: Polling or refreshing on a timer

The adapter already refreshes on LaunchDarkly's `change` event, whether the SDK streams or polls. Extra `flags.refresh()` timers only repeat reads. Source: docs/adapters/launchdarkly.md#how-it-works.

## Completion

- Declared flags read `resolved` after `start`. A `missing` flag has a wrong key, or is not served to client-side SDKs: enable "SDKs using Client-side ID" on the flag.
- Search for `client.identify` and `variation(`: they appear only in the adapter setup and the exposure calls. Replace other reads with the binding, and identifies with `flags.context`.
- Change a flag in LaunchDarkly: the page updates without a reload. If it does not, check that the client was started and is the one passed as `client`.
