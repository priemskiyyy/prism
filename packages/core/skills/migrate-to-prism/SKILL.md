---
name: migrate-to-prism
description: "Use when moving an application from direct LaunchDarkly,
  PostHog or other feature flag SDK calls to Prism, or from one flag
  provider to another: replacing LaunchDarkly's useFlags, useLDClient and
  variation calls or PostHog's useFeatureFlagEnabled and getFeatureFlag with
  typed declarations and Prism hooks, keeping provider key names,
  preserving exposure tracking, and switching providers behind a flag."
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

Read declare-flags and prism-runtime first, and the binding skill for your framework (react-flags, vue-flags, solid-flags or svelte-flags). The goal: every flag read goes through one typed declaration, and the provider SDK appears in exactly one place, the adapter.

## Setup

Inventory every flag read before changing anything:

```sh
rg -n "useFlags\(|useLDClient|\.variation\(|withLDConsumer|useFeatureFlag(Enabled|VariantKey|Payload)|isFeatureEnabled|getFeatureFlag(Payload)?\(" src
```

For each hit, record the provider key, the default passed at the call site, and the type the code expects. That list becomes the declarations.

## Core Patterns

### Declare every flag once, with its provider key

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

The property is the name code uses; `key` is the provider's. LaunchDarkly's React SDK camel-cases keys by default (`new-composer` becomes `newComposer`), so naming properties the same way keeps existing destructuring working. Each call-site default becomes the one `fallback`; when call sites disagree, choose the safe value (off for rollouts, the most restrictive limit) and remove the others.

### Replace LaunchDarkly's `useFlags`

Before:

```tsx no-check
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

`useFlags()` keeps the destructuring call site, with the same camel-cased names, and re-renders only for the flags the component reads, now typed from the schemas and with any provider behind it. Values are never `undefined`, so `?.` and inline defaults go away.

### Replace PostHog's hooks and calls

Before:

```tsx no-check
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

The payload's shape is checked by the schema instead of a cast; a payload that does not match serves the fallback and reports a `VALIDATION` error on the flag. With PostHog, the adapter's `resources` say which part of which PostHog flag each provider key reads (see the posthog-adapter skill).

### Keep the SDK client, move it behind the adapter

The application still creates, starts and closes the SDK client; only reads move. The LaunchDarkly adapter takes a `@launchdarkly/js-client-sdk` 4.x client and the PostHog adapter an initialized `posthog-js` instance (see launchdarkly-adapter and posthog-adapter). Calls to `flags.context(...)` replace `client.identify(...)` for LaunchDarkly. For PostHog, keep `posthog.identify(...)` and call `flags.context(...)` after it.

Migrate incrementally: Prism reads through the same client the old SDK reads, so components can move one at a time. Remove the old React provider once nothing reads through it.

### Preserve experiment exposures

Prism's LaunchDarkly, PostHog, Statsig and Unleash reads record no evaluation events, so declared flags that a user never sees stay out of experiment results. Where an experiment relies on the SDK's own events (LaunchDarkly evaluation events, PostHog `$feature_flag_called`), record them where the user sees the variation:

```tsx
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

`exposeInboxLayout` makes the SDK's tracking call: `client.variation("inbox-layout", "classic")` for LaunchDarkly, `posthog.getFeatureFlag("inbox-layout")` for PostHog. The listener runs again when the value changes, because the user then sees a new variation. `subscribe` does not replay, so the effect records the current details first. Import the call rather than taking it as a prop, so the effect runs again only when the runtime changes; with a callback from props or context, React 19.2 projects wrap `recordExposure` in `useEffectEvent`.

### Switch providers behind a flag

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

Both adapters map the same context type, and the definitions, components and context stay the same; nothing else knows which provider answered. Before flipping, run `checkFlags` against the new provider (check-provider-flags) so missing keys, archived flags and payloads that fail the schema show up in CI instead of as silent fallbacks. To switch a running page without a reload, give the provider a new runtime (react-flags, "Swap the runtime").

## Common Mistakes

### HIGH: Keeping per-call defaults

Leaving `client.variation("new-composer", true)` in one component and `false` in another means the same flag falls back differently in different places. The declaration's `fallback` is the only default; delete call-site defaults as each read moves. Source: docs/flags.md#fallbacks.

### HIGH: Renaming flags in the provider to match code

Renaming provider flags during a migration breaks every client still on the old SDK, and loses provider history. Keep provider names and map them with `key` (or PostHog `resources`). Source: docs/flags.md#provider-keys.

### HIGH: Losing experiment data silently

Moving reads from `useFlags` or `useFeatureFlagEnabled` to Prism removes the SDK's automatic exposure events. If experiment dashboards drop to zero after the migration, add explicit exposure calls where the variation is shown. Source: docs/details.md#tracking-exposures.

### MEDIUM: Casting values carried over from the SDK

`useFlag("uploads") as Limits` or `?? defaultLimits` copied from old code hides schema problems. Write the schema; the type and the fallback follow. Source: docs/typescript.md.

### MEDIUM: Identifying through the SDK after the migration

With LaunchDarkly, a remaining `client.identify(...)` races Prism's identify ordering; switch the context with `flags.context(...)` only. With PostHog, the opposite holds: `posthog.identify` stays and must run before `flags.context`, or reads fail with `CONTEXT_CONFLICT`. Source: docs/context.md#identify-ordering, docs/adapters/posthog.md.

## Completion

- The inventory search finds no direct SDK flag reads outside the adapter setup and explicit exposure calls.
- Every declared flag reads `resolved` in the running app (devtools or `handle.details.get().resolution`); `missing` points at a wrong `key` or resource.
- `checkFlags` reports no problems for the provider in use, and for the next one before a switch.
- Experiment exposure counts match their pre-migration level.
