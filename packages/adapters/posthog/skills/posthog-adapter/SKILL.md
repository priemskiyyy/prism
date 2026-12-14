---
name: posthog-adapter
description: "Use when reading PostHog feature flags with
  @priemskiyyy/prism-posthog: mapping flags to a PostHog flag's enabled
  state, variant or JSON payload, signing users in and out, switching
  accounts, fixing CONTEXT_CONFLICT errors, reloading flags, and recording
  experiment exposures. Not for moving an app off PostHog's own hooks
  (migrate-to-prism) or reading flags in components (react-flags)."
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

Read prism-runtime first. The application initializes `posthog-js` and owns identity. The adapter never calls `identify`; it checks that PostHog identifies the user the context names. Reads use `getFeatureFlagResult` with `send_event: false`, and refresh whenever PostHog reloads flags.

## Rules

- Give every declared flag a resource under its provider key (Setup).
- Call `posthogJs.identify` before `flags.context` or `flags.start` (Identify in PostHog, then switch the context).
- Call `reset()` before identifying a different signed-in user (Identify in PostHog, then switch the context).
- Call `getFeatureFlag` only to record an exposure, where the variation is shown (Record `$feature_flag_called` where the flag is seen).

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

- `resources` is keyed by the provider key: the declaration's `key` when it has one (`"new-composer"`), its property name otherwise (`layout`).
- One PostHog flag can feed several Prism flags, like the variant and the payload of `inbox-layout` above.
- Start the runtime after identifying: identify, or read the anonymous id, first, then call `flags.start({ context })`.

| `select`  | Value                               |
| --------- | ----------------------------------- |
| `enabled` | Whether the flag is enabled         |
| `variant` | The multivariate flag's variant key |
| `payload` | The flag's JSON payload             |

- Every selection reports PostHog's variant as the flag's `variant`.
- A flag PostHog does not return reads `missing`. So does a selection without a value, such as a payload on a variant that has none.

## Core Patterns

### Identify in PostHog, then switch the context

Use this on sign-in, sign-out and account switches.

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

- A read whose context maps to a different `distinct_id` than PostHog reports fails with `CONTEXT_CONFLICT`.
- The check compares identities, not the flags PostHog has cached. Between `identify` and PostHog's reload, reads return the cached flags, and the reload then refreshes the runtime.
- To switch from one signed-in user to another, call `reset()` before `identify`. The cache is then empty, and flags read their fallbacks until the new user's flags arrive.
- After `reset`, the anonymous context uses the new anonymous `distinct_id`, as `signOut` shows.

### Record `$feature_flag_called` where the flag is seen

Use this for experiments: reads send no events, so declared flags a user never sees stay out of experiment results.

```ts
import posthogJs from "posthog-js";
import { flags } from "src/posthog";

export const recordLayoutExposure = () => {
  const { details } = flags.flag("layout");

  const recordExposure = () => {
    if (details.get().resolution !== "resolved") {
      return;
    }

    posthogJs.getFeatureFlag("inbox-layout");
  };

  recordExposure();

  return details.subscribe(recordExposure);
};
```

- Call `posthogJs.getFeatureFlag("inbox-layout")` where the variation is rendered, once the flag reads `resolved`.
- Use a subscription to the handle's `details`, never an effect that watches hook values. In React, see Record an exposure in react-flags.
- The returned function unsubscribes.

## Common Mistakes

### HIGH: Resources keyed by property name when the flag has a `key`

Wrong:

```ts
import posthogJs from "posthog-js";
import { Prism, flag } from "@priemskiyyy/prism";
import { posthog } from "@priemskiyyy/prism-posthog";
import { z } from "zod";
import type { AppContext } from "src/posthog";

export const flags = new Prism({
  flags: {
    composer: flag(z.boolean(), { fallback: false, key: "new-composer" }),
  },
  adapter: posthog({
    client: posthogJs,
    userId: ({ userId }: AppContext) => userId,
    resources: { composer: { flag: "new-composer", select: "enabled" } },
  }),
});
```

Correct:

```ts
import posthogJs from "posthog-js";
import { Prism, flag } from "@priemskiyyy/prism";
import { posthog } from "@priemskiyyy/prism-posthog";
import { z } from "zod";
import type { AppContext } from "src/posthog";

export const flags = new Prism({
  flags: {
    composer: flag(z.boolean(), { fallback: false, key: "new-composer" }),
  },
  adapter: posthog({
    client: posthogJs,
    userId: ({ userId }: AppContext) => userId,
    resources: { "new-composer": { flag: "new-composer", select: "enabled" } },
  }),
});
```

The adapter looks resources up by the provider key, so the Wrong version fails every read with `INVALID_CONFIGURATION` "Declare a PostHog resource for the flag". Either key the resource by `key`, or drop `key` from the declaration and let the resource map the name. Source: src/posthog.ts.

### HIGH: Switching the context before identifying

Wrong:

```ts
import posthogJs from "posthog-js";
import { flags } from "src/posthog";
import type { AppContext } from "src/posthog";

type User = { id: string; plan: AppContext["plan"] };

export const signIn = async (user: User) => {
  await flags.context({ userId: user.id, plan: user.plan });
  posthogJs.identify(user.id);
};
```

Correct:

```ts
import posthogJs from "posthog-js";
import { flags } from "src/posthog";
import type { AppContext } from "src/posthog";

type User = { id: string; plan: AppContext["plan"] };

export const signIn = async (user: User) => {
  posthogJs.identify(user.id);
  await flags.context({ userId: user.id, plan: user.plan });
};
```

The Wrong order makes the first read fail with `CONTEXT_CONFLICT`. The status shows `error` until PostHog's reload refreshes it. Identify first. Source: docs/adapters/posthog.md#one-identity-at-a-time.

### HIGH: Reading with `isFeatureEnabled` or `useFeatureFlagEnabled`

Wrong:

```tsx
import { useFeatureFlagEnabled } from "posthog-js/react";

export const Composer = () => {
  const modern = useFeatureFlagEnabled("new-composer");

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

Direct reads bypass schemas, fallbacks and the identity check. They also send `$feature_flag_called` events from wherever they run, though PostHog deduplicates repeats of the same response. Read with the binding, and call `getFeatureFlag` only to record an exposure. Source: docs/adapters/posthog.md#how-it-works.

### MEDIUM: Selecting `enabled` for a multivariate flag

`enabled` is `true` for every variant. Declare an enum flag with `select: "variant"` to branch on the variant. Source: docs/adapters/posthog.md#resources.

### MEDIUM: Calling `reloadFeatureFlags` and `flags.refresh()` together

PostHog's reload already refreshes the runtime through `onFeatureFlags`, so a `flags.refresh()` next to it reads twice. Call `posthogJs.reloadFeatureFlags()` when PostHog should evaluate again; the runtime follows. Source: src/posthog.ts.

## Completion

- Every declared flag reads `resolved` after `start`. A read that fails with `INVALID_CONFIGURATION` names the flag that has no resource under its provider key; add one.
- Sign in, sign out and switch accounts in the running app: the status never shows `CONTEXT_CONFLICT`. If it does, move `posthogJs.identify` or `reset` before the `flags.context` call.
- Search for `isFeatureEnabled`, `getFeatureFlag` and `useFeatureFlag`: they appear only in exposure calls. Replace other reads with the binding.
