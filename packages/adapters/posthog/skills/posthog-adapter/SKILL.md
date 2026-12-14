---
name: posthog-adapter
description: "Use when connecting Prism to PostHog feature flags with
  @priemskiyyy/prism-posthog: resources that read a flag's enabled state,
  variant or JSON payload under a provider key, identifying in posthog-js
  before switching the Prism context, CONTEXT_CONFLICT, sign-out with
  reset, flag reloads and $feature_flag_called exposures."
metadata:
  purpose: "Teach how to read PostHog flags through Prism, with resources mapping provider keys to the enabled state, variant or payload of a PostHog flag, and posthog-js owning the identity that Prism checks."
  type: core
  library: "@priemskiyyy/prism-posthog"
  library_version: "0.1.0"
sources:
  - src/posthog.ts
  - priemskiyyy/prism:docs/adapters/posthog.md
requires:
  - "@priemskiyyy/prism#prism-runtime"
---

# PostHog

Read prism-runtime first. The application initializes `posthog-js` and owns identity: the adapter never calls `identify`, it checks that PostHog identifies the user the context names. Reads use `getFeatureFlagResult` with `send_event: false` and refresh whenever PostHog reloads flags.

## Setup

```ts
// src/posthog.ts
import posthogJs from "posthog-js";
import { Prism, flag } from "@priemskiyyy/prism";
import { posthog } from "@priemskiyyy/prism-posthog";
import { z } from "zod";

export type AppContext = { userId: string; plan: "free" | "pro" };

posthogJs.init("phc_project_key", { api_host: "https://eu.i.posthog.com" });

export const flags = new Prism({
  flags: {
    composer: flag(z.boolean(), { fallback: false, key: "new-composer" }),
    layout: flag(z.enum(["classic", "split"]), { fallback: "classic" }),
    limits: flag(z.object({ maxFiles: z.number().int().min(1) }), {
      fallback: { maxFiles: 1 },
    }),
  },
  adapter: posthog({
    client: posthogJs,
    userId: ({ userId }: AppContext) => userId,
    resources: {
      "new-composer": { flag: "new-composer", select: "enabled" },
      layout: { flag: "inbox-layout", select: "variant" },
      limits: { flag: "inbox-layout", select: "payload" },
    },
  }),
});
```

| Option      | Meaning                                                        |
| ----------- | -------------------------------------------------------------- |
| `client`    | Your initialized PostHog instance                              |
| `userId`    | Maps your context to the `distinct_id` it belongs to           |
| `resources` | For each provider key, the PostHog flag and which part to read |

`resources` is keyed by the provider key: the declaration's `key` when it has one (`"new-composer"`), its property name otherwise (`layout`). One PostHog flag can feed several Prism flags, like the variant and the payload of `inbox-layout` above.

| `select`  | Value                               |
| --------- | ----------------------------------- |
| `enabled` | Whether the flag is enabled         |
| `variant` | The multivariate flag's variant key |
| `payload` | The flag's JSON payload             |

Every selection reports PostHog's variant as the flag's `variant`. A flag PostHog does not return, or a selection without a value (a payload on a variant without one), reads `missing`.

## Core Patterns

### Identify in PostHog, then switch the context

```ts
import posthogJs from "posthog-js";
import { flags } from "src/posthog";
import type { AppContext } from "src/posthog";

type User = { id: string; plan: AppContext["plan"] };

export const signIn = async (user: User) => {
  posthogJs.identify(user.id);
  await flags.context({ userId: user.id, plan: user.plan });
};

export const signOut = async () => {
  posthogJs.reset();
  await flags.context({ userId: posthogJs.get_distinct_id(), plan: "free" });
};
```

A read whose context maps to a different `distinct_id` than PostHog reports fails with `CONTEXT_CONFLICT`. The check compares identities, not the flags PostHog has cached: between `identify` and PostHog's reload, reads return the cached flags, and the reload then refreshes the runtime. To switch from one signed-in user to another, `reset()` before `identify`, so the cache is empty and flags read their fallbacks until the new user's flags arrive. After `reset`, the anonymous context uses the new anonymous `distinct_id`. Start the runtime the same way: identify (or read the anonymous id) first, then `flags.start({ context })`.

### Record `$feature_flag_called` where the flag is seen

Reads send no events, so declared flags a user never sees stay out of experiment results. Call `posthogJs.getFeatureFlag("inbox-layout")` where the variation is rendered, once the flag reads `resolved`, from a subscription to the handle's `details` rather than an effect that watches hook values (react-flags, Record an exposure).

## Common Mistakes

### HIGH: Resources keyed by property name when the flag has a `key`

Wrong:

```ts no-check
resources: { composer: { flag: "new-composer", select: "enabled" } }
// with composer: flag(z.boolean(), { fallback: false, key: "new-composer" })
```

Correct:

```ts no-check
resources: { "new-composer": { flag: "new-composer", select: "enabled" } }
```

The adapter looks resources up by the provider key, so the first version fails every read with `INVALID_CONFIGURATION` "Declare a PostHog resource for the flag". Either key the resource by `key`, or drop `key` from the declaration and let the resource map the name. Source: src/posthog.ts.

### HIGH: Switching the context before identifying

`await flags.context({ userId: user.id })` followed by `posthogJs.identify(user.id)` makes the first read fail with `CONTEXT_CONFLICT` and the status show `error` until PostHog's reload refreshes it. Identify first. Source: docs/adapters/posthog.md#one-identity-at-a-time.

### HIGH: Reading with `isFeatureEnabled` or `useFeatureFlagEnabled`

Direct reads bypass schemas, fallbacks and the identity check, and send `$feature_flag_called` events from wherever they run (PostHog deduplicates repeats of the same response). Read with the binding; call `getFeatureFlag` only to record an exposure. Source: docs/adapters/posthog.md#how-it-works.

### MEDIUM: Selecting `enabled` for a multivariate flag

`enabled` is `true` for every variant. Declare an enum flag with `select: "variant"` to branch on the variant. Source: docs/adapters/posthog.md#resources.

### MEDIUM: Calling `reloadFeatureFlags` and `flags.refresh()` together

PostHog's reload already refreshes the runtime through `onFeatureFlags`, so a `flags.refresh()` next to it reads twice. Call `posthogJs.reloadFeatureFlags()` when PostHog should evaluate again; the runtime follows. Source: src/posthog.ts.

## Completion

- Every declared flag has a resource under its provider key, and reads `resolved` after `start`.
- The status never shows `CONTEXT_CONFLICT` through sign-in, sign-out and account switches.
- No direct PostHog flag reads remain outside exposure calls.
