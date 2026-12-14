---
name: prism-runtime
description: "Use when creating or driving the Prism feature flag runtime
  (@priemskiyyy/prism): new Prism({ flags, adapter, updates, timeout }),
  start, switching the context on sign-in or workspace change, refresh,
  dispose, the status observable, flag handles with get, subscribe and
  details, flags.values, live updates, local overrides, PrismError handling,
  one runtime per request on a server, or reading flags outside components
  in routers, API clients and analytics."
metadata:
  purpose: "Teach the lifecycle of one Prism runtime: when it reads, how context switches reset flags, how code outside components observes values through subscriptions instead of polling, and how failures surface without breaking the page."
  type: core
  library: "@priemskiyyy/prism"
  library_version: "0.1.0"
sources:
  - src/Prism.ts
  - priemskiyyy/prism:docs/runtime.md
  - priemskiyyy/prism:docs/context.md
  - priemskiyyy/prism:docs/updates.md
  - priemskiyyy/prism:docs/overrides.md
  - priemskiyyy/prism:docs/errors.md
  - priemskiyyy/prism:docs/details.md
  - priemskiyyy/prism:docs/server-rendering.md
requires:
  - declare-flags
---

# The Prism runtime

Read the declare-flags skill first: the runtime takes the definitions it describes.

`new Prism(options)` owns the current values, the context, the adapter session and the status. It is the single source of truth: components, routers and API clients observe it; only the application starts and disposes it.

## Setup

```ts
// src/flags.ts
import { Prism, flag } from "@priemskiyyy/prism";
import { http } from "@priemskiyyy/prism-http";
import { z } from "zod";

export type AppContext = { userId: string; workspaceId: string };

const EvaluationsResponse = z.record(
  z.string(),
  z.union([
    z.object({ value: z.json(), variant: z.string().optional() }),
    z.object({ error: z.string() }),
  ]),
);

export const flags = new Prism({
  flags: {
    composer: flag(z.boolean(), { fallback: false, key: "new-composer" }),
    uploads: flag(z.object({ maxFiles: z.number().int().min(1) }), {
      fallback: { maxFiles: 1 },
    }),
  },
  adapter: http<AppContext>({
    request: async ({ context, keys, signal }) => {
      const response = await fetch("/api/flags", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ context, keys }),
        signal,
      });

      return EvaluationsResponse.parse(await response.json());
    },
  }),
});
```

```ts
// src/main.ts
import { flags } from "src/flags";

flags
  .start({ context: { userId: "user-1", workspaceId: "acme" } })
  .catch(reportError);
```

Constructing opens nothing and reads nothing. `start` opens the adapter, identifies the context and reads every flag; until that read lands, every flag holds its fallback. The context type comes from the adapter, so `start` and `context` accept only that shape. The response is untrusted, so parse it before returning it; the http-adapter skill maps failed responses to error codes. Create one runtime per browser or mobile app, at module scope; one per request on a server.

| Option    | Meaning                                                                      |
| --------- | ---------------------------------------------------------------------------- |
| `flags`   | The definitions                                                              |
| `adapter` | Where values come from: an adapter package, or your own (write-adapter)      |
| `updates` | `(context, refresh) => unsubscribe`, bound to each context. See Live updates |
| `timeout` | Milliseconds before a read fails with `TIMEOUT`. Defaults to 10 000          |

## Core Patterns

### Switch the context with the whole object

```ts
import { flags } from "src/flags";

type User = { id: string; workspaceId: string };

export const signIn = (user: User) =>
  flags.context({ userId: user.id, workspaceId: user.workspaceId });

export const switchWorkspace = (user: User, workspaceId: string) =>
  flags.context({ userId: user.id, workspaceId });
```

`context(next)` replaces the context; there is no partial update. A different context resets every flag to its fallback with the resolution `pending`, clears every override, identifies the new context, aborts any read for the old one and reads again. Listeners hear the reset and the new values as two batches, so no screen ever shows the previous user's values under the new user. An equal context, compared as JSON, joins the read in flight instead.

### Observe flags outside components with subscriptions

```ts
import { flags } from "src/flags";

const composer = flags.flag("composer");

export const trackComposer = (track: (enabled: boolean) => void) => {
  track(composer.get());

  return composer.subscribe(track);
};
```

`get()` returns the current value and never fetches. `subscribe(fn)` calls `fn` on each later change and returns the unsubscribe function; it does not replay, so read `get()` first when the current value matters. Listeners run once per read batch, after every flag is installed, so a listener that reads another flag sees the same read. In components, use the framework binding instead (react-flags, vue-flags, solid-flags, svelte-flags); they subscribe for you.

| Observable        | `get()` returns                                    | Use it for                            |
| ----------------- | -------------------------------------------------- | ------------------------------------- |
| `flags.flag(key)` | the value                                          | one flag                              |
| `handle.details`  | `{ value, resolution, variant?, error? }`          | loading states, analytics, errors     |
| `flags.values`    | every flag by declaration key, one frozen snapshot | code that needs several flags at once |
| `flags.status`    | `{ state, refreshing, error? }`                    | readiness, reporting, retry           |

A `values` listener runs for every flag's change; subscribe to a handle when one flag is enough. Handles are created once per runtime, so `flags.flag(key)` is cheap to call anywhere.

### Gate routes and requests on current values

```ts
import { flags } from "src/flags";

export const uploadLimit = () => flags.flag("uploads").get().maxFiles;

export const canOpenComposer = () => flags.flag("composer").get();
```

Reading `get()` at the moment of the decision is correct in a router guard, an API client or an event handler: the value is always the current one. Rendering is different, because nothing re-renders when the value changes; use a subscription or a binding there.

### Wait for flags only where it matters

```ts
import { flags } from "src/flags";

await flags.start({ context: { userId: "user-1", workspaceId: "acme" } });
```

Awaiting `start` is right in a server request, a test or a CLI. In a browser, render right away: fallbacks are valid values, and `details.resolution === "pending"` marks the few places that need a skeleton.

### Refresh after an action that changes flags

```ts
import { flags } from "src/flags";

export const upgradePlan = async (upgrade: () => Promise<void>) => {
  await upgrade();
  await flags.refresh();
};
```

`refresh()` resolves once a read that started after the call has been applied, so it is a barrier. Reads are deduplicated: `start`, `context`, `refresh`, provider change events and `updates` all funnel into one read at a time, and a burst costs at most one extra read. The LaunchDarkly, PostHog, Statsig, Unleash, ConfigCat and OpenFeature adapters refresh on their SDK's change events; do not add a refresh for those. GrowthBook, HTTP and memory have no change events and need `updates` or `refresh()`.

### Keep flags current with `updates`

```ts
import { Prism } from "@priemskiyyy/prism";
import { memory } from "@priemskiyyy/prism-memory";
import { definitions } from "src/flags";
import type { AppContext } from "src/flags";

export const flags = new Prism({
  flags: definitions,
  adapter: memory<AppContext>({ values: () => ({}) }),
  updates: (context, refresh) => {
    const events = new EventSource(
      `/api/flags/stream?workspace=${context.workspaceId}`,
    );

    const onVisible = () => {
      if (document.visibilityState === "visible") {
        refresh();
      }
    };

    events.addEventListener("flags-changed", refresh);
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      events.close();
      document.removeEventListener("visibilitychange", onVisible);
    };
  },
});
```

The runtime calls `updates` for each context once it is started, and calls the returned cleanup before the next context and on `dispose`, so a per-workspace channel follows context switches. `refresh` never throws. A timer is an `updates` function too. For a Simulcast realtime channel, use `simulcastUpdates` from `@priemskiyyy/prism-simulcast`.

### Override one flag locally

```ts
import { flags } from "src/flags";

const release = flags.flag("composer").override(true);

release();
```

Until `release()`, the flag reads `true` with the resolution `override`. The override passes through the schema (a rejected value throws `VALIDATION` and changes nothing), lives only in this runtime, works before `start`, and is cleared by a context switch. Releasing an override that a newer one replaced does nothing. Keep URL-driven overrides out of production builds or behind an allow list; they bypass targeting.

### Handle failures without breaking the page

```ts
import { flags } from "src/flags";

flags.status.subscribe((status) => {
  if (status.error !== undefined) {
    console.warn("Flags could not be read", status.error.code);
  }
});

flags.flag("uploads").details.subscribe(({ resolution, error }) => {
  if (resolution === "error") {
    console.warn("Flag rejected", error?.message);
  }
});
```

A failed read rejects the waiting promises, keeps every current value and moves the status to `error`; the next successful read makes it `ready` again. A provider value that fails its schema puts only that flag in the `error` resolution with a `VALIDATION` error naming the check and path; the flag keeps its fallback. Every error a read reports is a `PrismError` with a stable `code`. Read [errors and recovery](references/errors.md) before writing retry logic or mapping codes.

### Dispose when the owner goes away

```ts
import { flags } from "src/flags";

export const shutDown = async (closeClient: () => Promise<void>) => {
  await flags.dispose();
  await closeClient();
};
```

Dispose in tests, on hot module replacement and at the end of a server request. Await `dispose()` before closing an SDK client the adapter uses. Components and providers never dispose the runtime. After `dispose`, `start`, `context` and `refresh` reject with `DISPOSED`.

## Common Mistakes

### CRITICAL: One runtime shared by server requests

A module-level `flags` started per request on a server lets one request's context switch reset the flags another request is rendering, and can render one user's flags for another. Create a runtime per request, await `start`, dispose in `finally`. Read [server rendering](references/server-rendering.md) before rendering on a server or hydrating. Source: docs/server-rendering.md.

### HIGH: Polling `get()` instead of subscribing

Wrong:

```ts
import { flags } from "src/flags";

const showComposer = (enabled: boolean) => {
  document.body.toggleAttribute("data-composer", enabled);
};

setInterval(() => {
  showComposer(flags.flag("composer").get());
}, 1_000);
```

Correct:

```ts
import { flags } from "src/flags";

const composer = flags.flag("composer");

const showComposer = (enabled: boolean) => {
  document.body.toggleAttribute("data-composer", enabled);
};

showComposer(composer.get());

const stop = composer.subscribe(showComposer);
```

Polling misses changes between ticks and runs forever; the subscription runs exactly once per change and stops with `stop()`. It does not replay, so apply the current value first. The same holds in components: render through the binding's hook or store instead of mirroring a flag into state, and subscribe to the handle or the status instead of acting on a hook value in an effect. Source: docs/runtime.md#handles.

### HIGH: Expecting `subscribe` to replay

`handle.subscribe(fn)` does not call `fn` with the current value. Code that initializes only inside the listener stays empty until the first change. Read `get()`, then subscribe. Source: docs/runtime.md#handles.

### HIGH: Volatile fields in the context

Wrong: `flags.context({ userId, workspaceId, requestedAt: Date.now() })`. Every field is part of equality, so each call becomes a context switch: flags reset to their fallbacks, overrides clear and a new read starts. Keep the context to stable targeting attributes; call `refresh()` when only provider-side data changed. Source: docs/context.md.

### HIGH: Unhandled `start` and commands before `start`

`start`, `context` and `refresh` return promises that reject with the read's error. Give a fire-and-forget call a `catch`. `context` and `refresh` before `start` reject with `NOT_STARTED`; call `start` where the first context is known, and call it again (it behaves like `context`) rather than guarding. Source: docs/runtime.md#lifecycle.

### HIGH: Creating the runtime inside a component

A `new Prism(...)` in a component body creates a new, never-started runtime on every render and loses every subscription. Create it at module scope or in the entry file and hand it to the binding's provider. Source: docs/runtime.md#where-to-create-it.

### MEDIUM: Refreshing on every SDK event by hand

LaunchDarkly, PostHog, Statsig, Unleash, ConfigCat and OpenFeature adapters already refresh on their SDK's change event. An extra listener that calls `refresh()` doubles reads at best. Use `updates` only for sources the adapter does not know about. Source: docs/updates.md.

### MEDIUM: Treating a failed read as fatal

The page keeps working on the current values. Report `status.error`, retry with backoff if the provider goes quiet, and show the user something only when a blocked action depends on the flag. Source: docs/errors.md.

## Completion

- `flags.status.get().state` is `ready` after `start` resolves, and each important flag's `details.get().resolution` is `resolved`; `missing` means the provider has no such key (check `handle.providerKey`).
- Every subscription created outside a component is unsubscribed by its owner.
- A context switch in the running app shows fallbacks or skeletons for the new user, never the old user's values.
- Server code creates and disposes a runtime per request.

## References

- Read [errors and recovery](references/errors.md) before mapping `PrismError` codes, retrying failed reads or reporting per-flag errors.
- Read [server rendering](references/server-rendering.md) before rendering flags on a server, passing values to the client or hydrating without a flash.
