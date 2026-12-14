---
name: migrate-to-prism
description: "Use when moving an app from LaunchDarkly, PostHog or another
  feature flag SDK to Prism (@priemskiyyy/prism), or from one flag provider
  to another: finding every flag read, turning call-site defaults into typed
  declarations, replacing the SDK's React hooks and variation calls with
  Prism hooks, keeping provider flag names, keeping experiment exposures,
  and switching providers behind a flag. Not for writing an adapter for a
  new provider (write-adapter)."
metadata:
  purpose: "Guide an incremental migration from provider SDK calls scattered through components to one set of typed Prism declarations, keeping call sites, provider keys and experiment exposures intact, so a later provider switch changes only the adapter."
  type: lifecycle
  library: "@priemskiyyy/prism"
  library_version: "0.1.0"
sources:
  - priemskiyyy/prism:docs/adapters.md
  - priemskiyyy/prism:docs/adapters/launchdarkly.md
  - priemskiyyy/prism:docs/adapters/posthog.md
  - priemskiyyy/prism:docs/react.md
requires:
  - declare-flags
  - prism-runtime
---

# Migrating to Prism

Read declare-flags and prism-runtime first, and the binding skill for your framework: react-flags, vue-flags, solid-flags or svelte-flags. The goal: every flag read goes through one typed declaration, and the provider SDK appears in exactly one place, the adapter.

## Rules

- Inventory every flag read before changing anything (Setup).
- Declare each flag once, keeping the provider's flag name in `key` (Declare every flag once, with its provider key).
- Move reads one component at a time; the SDK client stays and moves behind the adapter (Keep the SDK client, move it behind the adapter).
- Record the SDK's exposure where the variation is shown, from a subscription to the flag's details (Preserve experiment exposures).
- Run `checkFlags` against the next provider before switching to it (Switch providers behind a flag).

## Setup

Inventory every flag read before changing anything:

```sh
rg -n "useFlags\(|useLDClient|\.variation\(|withLDConsumer|useFeatureFlag(Enabled|VariantKey|Payload)|isFeatureEnabled|getFeatureFlag(Payload)?\(" src
```

For each hit, record three things: the provider key, the default passed at the call site, and the type the code expects. That list becomes the declarations.

## Core Patterns

### Declare every flag once, with its provider key

Use the inventory to write one declaration per provider flag.

```ts
// src/flags/definitions.ts
import { flag } from "@priemskiyyy/prism";
import type { FlagDefinitions } from "@priemskiyyy/prism";
import { z } from "zod";

export const definitions = {
  newComposer: flag(z.boolean(), { fallback: false, key: "new-composer" }),
  contactLimit: flag(z.number().int().min(0), {
    fallback: 500,
    key: "contact-limit",
  }),
  inboxLayout: flag(z.enum(["classic", "split"]), {
    fallback: "classic",
    key: "inbox-layout",
  }),
  uploadLimits: flag(z.object({ maxFiles: z.number().int().min(1) }), {
    fallback: { maxFiles: 1 },
    key: "upload-limits",
  }),
} satisfies FlagDefinitions;
```

- The property is the name code uses; `key` is the provider's.
- LaunchDarkly's React SDK camel-cases keys by default (`new-composer` becomes `newComposer`), so naming properties the same way keeps existing destructuring working.
- Each call-site default becomes the one `fallback`.
- When call sites disagree, choose the safe value, such as off for rollouts and the most restrictive limit, and remove the others.

### Replace LaunchDarkly's `useFlags`

Use this for components that read through `useFlags` or `useLDClient`.

Before:

```tsx
import { useFlags, useLDClient } from "launchdarkly-react-client-sdk";

export const Composer = () => {
  const { newComposer, contactLimit } = useFlags();
  const client = useLDClient();
  const layout = client?.variation("inbox-layout", "classic");

  return newComposer ? (
    <p>
      {layout}, {contactLimit} contacts
    </p>
  ) : (
    <p>Classic</p>
  );
};
```

After:

```tsx
import { useFlag, useFlags } from "@priemskiyyy/prism-react";

export const Composer = () => {
  const { newComposer, contactLimit } = useFlags();
  const layout = useFlag("inboxLayout");

  return newComposer ? (
    <p>
      {layout}, {contactLimit} contacts
    </p>
  ) : (
    <p>Classic</p>
  );
};
```

- `useFlags()` keeps the destructuring call site, with the same camel-cased names.
- It re-renders only for the flags the component reads, typed from the schemas, with any provider behind it.
- Values are never `undefined`, so `?.` and inline defaults go away.

### Replace PostHog's hooks and calls

Use this for components that read through `useFeatureFlagEnabled`, `useFeatureFlagPayload` or `getFeatureFlag`.

Before:

```tsx
import { useFeatureFlagEnabled, useFeatureFlagPayload } from "posthog-js/react";

export const Uploads = () => {
  const enabled = useFeatureFlagEnabled("new-composer");
  const limits = useFeatureFlagPayload("upload-limits") as
    { maxFiles: number } | undefined;

  return enabled ? <p>{limits?.maxFiles ?? 1} files</p> : null;
};
```

After:

```tsx
import { useFlag } from "@priemskiyyy/prism-react";

export const Uploads = () => {
  const enabled = useFlag("newComposer");
  const maxFiles = useFlag("uploadLimits", (limits) => limits.maxFiles);

  return enabled ? <p>{maxFiles} files</p> : null;
};
```

- The schema checks the payload's shape instead of a cast.
- A payload that does not match serves the fallback and reports a `VALIDATION` error on the flag.
- With PostHog, the adapter's `resources` say which part of which PostHog flag each provider key reads (see the posthog-adapter skill).

### Keep the SDK client, move it behind the adapter

Use this to plan the order of the migration: the application keeps creating, starting and closing the SDK client; only reads move.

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
    context: ({ userId }: AppContext) => ({ kind: "user", key: userId }),
  }),
});
```

- The LaunchDarkly adapter takes a `@launchdarkly/js-client-sdk` 4.x client (see launchdarkly-adapter). The PostHog adapter takes an initialized `posthog-js` instance (see posthog-adapter).
- For LaunchDarkly, calls to `flags.context(...)` replace `client.identify(...)`. For PostHog, keep `posthog.identify(...)` and call `flags.context(...)` after it.
- Prism reads through the same client the old SDK reads, so components can move one at a time.
- Remove the old React provider once nothing reads through it.

### Preserve experiment exposures

Use this where an experiment relies on the SDK's own events, such as LaunchDarkly evaluation events or PostHog `$feature_flag_called`. Prism's LaunchDarkly, PostHog, Statsig and Unleash reads record no evaluation events, so declared flags that a user never sees stay out of experiment results.

```tsx
// src/LayoutExposure.tsx
import { useEffect } from "react";
import { usePrism } from "@priemskiyyy/prism-react";
import { exposeInboxLayout } from "src/experiments";

export const LayoutExposure = () => {
  const details = usePrism().flag("inboxLayout").details;

  useEffect(() => {
    const recordExposure = () => {
      if (details.get().resolution !== "resolved") {
        return;
      }

      exposeInboxLayout();
    };

    recordExposure();

    return details.subscribe(recordExposure);
  }, [details]);

  return null;
};
```

- `exposeInboxLayout` makes the SDK's tracking call: `client.variation("inbox-layout", "classic")` for LaunchDarkly, or `posthog.getFeatureFlag("inbox-layout")` for PostHog.
- The listener runs again when the value changes, because the user then sees a new variation.
- `subscribe` does not replay, so the effect records the current details first.
- Import the call rather than taking it as a prop, so the effect runs again only when the runtime changes. With a callback from props or context, React 19.2 projects wrap `recordExposure` in `useEffectEvent`.

### Switch providers behind a flag

Use this to move from one provider to the next without changing components.

```ts
import { Prism } from "@priemskiyyy/prism";
import type { FlagAdapter } from "@priemskiyyy/prism";
import { definitions } from "src/flags";
import type { AppContext } from "src/flags";

export const createFlags = (adapters: {
  current: FlagAdapter<AppContext>;
  next: FlagAdapter<AppContext>;
  useNext: boolean;
}) =>
  new Prism({
    flags: definitions,
    adapter: adapters.useNext ? adapters.next : adapters.current,
  });
```

- Both adapters map the same context type. The definitions, components and context stay the same, and nothing else knows which provider answered.
- Before flipping, run `checkFlags` against the new provider (check-provider-flags). Missing keys, archived flags and payloads that fail the schema then show up in CI instead of as silent fallbacks.
- To switch a running page without a reload, give the provider a new runtime (the swapping runtimes reference of react-flags).

## Common Mistakes

### HIGH: Keeping per-call defaults

Wrong:

```ts
import { client } from "src/launchdarkly";

client.variation("new-composer", true);
client.variation("new-composer", false);
```

Correct:

```ts
import { flag } from "@priemskiyyy/prism";
import { z } from "zod";

export const definitions = {
  newComposer: flag(z.boolean(), { fallback: false, key: "new-composer" }),
};
```

Two call sites with different defaults make the same flag fall back differently in different places. The declaration's `fallback` is the only default; delete call-site defaults as each read moves. Source: docs/flags.md#fallbacks.

### HIGH: Renaming flags in the provider to match code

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

The Wrong declaration only works after the provider flag `new-composer` is renamed to `newComposer`. That rename breaks every client still on the old SDK, and loses provider history. Keep provider names and map them with `key`, or with PostHog `resources`. Source: docs/flags.md#provider-keys.

### HIGH: Losing experiment data silently

Wrong:

```tsx
import { useFlag } from "@priemskiyyy/prism-react";

export const Inbox = () => {
  const layout = useFlag("inboxLayout");

  return layout === "split" ? <p>Split inbox</p> : <p>Classic inbox</p>;
};
```

Correct:

```tsx
import { useFlag } from "@priemskiyyy/prism-react";
import { LayoutExposure } from "src/LayoutExposure";

export const Inbox = () => {
  const layout = useFlag("inboxLayout");

  return (
    <>
      <LayoutExposure />
      {layout === "split" ? <p>Split inbox</p> : <p>Classic inbox</p>}
    </>
  );
};
```

Moving reads from `useFlags` or `useFeatureFlagEnabled` to Prism removes the SDK's automatic exposure events. If experiment dashboards drop to zero after the migration, add explicit exposure calls where the variation is shown (Preserve experiment exposures). Source: docs/details.md#tracking-exposures.

### MEDIUM: Casting values carried over from the SDK

`useFlag("uploads") as Limits` or `?? defaultLimits` copied from old code hides schema problems. Write the schema; the type and the fallback follow. Source: docs/typescript.md.

### MEDIUM: Identifying through the SDK after the migration

With LaunchDarkly, a remaining `client.identify(...)` races Prism's identify ordering, so switch the context with `flags.context(...)` only. With PostHog, the opposite holds: `posthog.identify` stays and must run before `flags.context`, or reads fail with `CONTEXT_CONFLICT`. Source: docs/context.md#identify-ordering, docs/adapters/posthog.md.

## Completion

- Rerun the inventory search from Setup: it finds no direct SDK flag reads outside the adapter setup and the explicit exposure calls. Move each remaining hit to a Prism hook or handle.
- In the running app, every declared flag reads `resolved` in the devtools or in `handle.details.get().resolution`. A `missing` resolution points at a wrong `key` or resource; fix the declaration.
- `checkFlags` reports no problems for the provider in use, and for the next one before a switch. Fix each problem it lists before flipping.
- Experiment exposure counts match their pre-migration level. If a count drops, add the exposure component where that variation is shown.
