---
name: prism-runtime
description: "Use when creating, starting or stopping the feature flag runtime
  with @priemskiyyy/prism: switching flags on sign-in or a workspace change,
  refreshing after an action, keeping flags live, overriding a flag locally,
  handling failed reads, reading or watching flags outside components in
  routers, API clients and analytics, or creating one runtime per server
  request. Not for declaring flags (declare-flags) or reading them in
  components (react-flags, vue-flags, solid-flags, svelte-flags)."
metadata:
  purpose: "Teach the lifecycle of one Prism runtime: when it reads, how context switches reset flags, how code outside components observes values through subscriptions instead of polling, and how failures surface without breaking the page."
  type: core
  library: "@priemskiyyy/prism"
  library_version: "0.1.2"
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

`new Prism(options)` owns the current values, the context, the adapter session and the status. It is the single source of truth. Components, routers and API clients observe it; only the application starts and disposes it.

## Rules

- Create one runtime at module scope in a browser or mobile app, and one per request on a server (Setup, and the CRITICAL mistake).
- Start it once, where the first context is known, and catch the returned promise (Setup).
- Switch users or workspaces with `flags.context(...)` and the whole context object (Switch the context with the whole object).
- Outside components, read `get()` at the moment of a decision and `subscribe` to react to a change; never poll (Gate routes and requests on current values).
- React to failures with one `flags.status.subscribe` at the entry; the page keeps its current values (Handle failures without breaking the page).
- Dispose only where the owner goes away: tests, hot module replacement and the end of a server request (Dispose when the owner goes away).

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

export const definitions = {
  composer: flag(z.boolean(), { fallback: false, key: "new-composer" }),
  uploads: flag(z.object({ maxFiles: z.number().int().min(1) }), {
    fallback: { maxFiles: 1 },
  }),
};

export const flags = new Prism({
  flags: definitions,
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

Constructing opens nothing and reads nothing. `start` opens the adapter, identifies the context and reads every flag. Until that read lands, every flag holds its fallback. The context type comes from the adapter, so `start` and `context` accept only that shape. The response is untrusted, so parse it before returning it; the http-adapter skill maps failed responses to error codes.

| Option    | Meaning                                                                                                    |
| --------- | ---------------------------------------------------------------------------------------------------------- |
| `flags`   | The definitions                                                                                            |
| `adapter` | Where values come from: an adapter package, or your own (write-adapter)                                    |
| `updates` | `(context, refresh) => unsubscribe`, bound to each context. See [live updates](references/live-updates.md) |
| `timeout` | Milliseconds before a read fails with `TIMEOUT`. Defaults to 10 000                                        |

Every observable below has `get()` and `subscribe(listener)`:

| Observable        | `get()` returns                                    | Use it for                            |
| ----------------- | -------------------------------------------------- | ------------------------------------- |
| `flags.flag(key)` | the value                                          | one flag                              |
| `handle.details`  | `{ value, resolution, variant?, error? }`          | loading states, analytics, errors     |
| `flags.values`    | every flag by declaration key, one frozen snapshot | code that needs several flags at once |
| `flags.status`    | `{ state, refreshing, error? }`                    | readiness, reporting, retry           |

A `values` listener runs for every flag's change, so subscribe to a handle when one flag is enough. Handles are created once per runtime, so `flags.flag(key)` is cheap to call anywhere.

## Core Patterns

### Switch the context with the whole object

Use this on sign-in, sign-out and every workspace or account change.

```ts
import { flags } from "src/flags";

type User = { id: string; workspaceId: string };

export const signIn = (user: User) =>
  flags.context({ userId: user.id, workspaceId: user.workspaceId });

export const switchWorkspace = (user: User, workspaceId: string) =>
  flags.context({ userId: user.id, workspaceId });
```

- `context(next)` replaces the context; there is no partial update.
- A different context resets every flag to its fallback with the resolution `pending` and clears every override. It then identifies the new context, aborts any read for the old one and reads again.
- Listeners hear the reset and the new values as two batches, so no screen ever shows the previous user's values under the new user.
- An equal context, compared as JSON, joins the read in flight instead.

### Observe flags outside components with subscriptions

Use this when code outside components must react to a flag, such as analytics or a module that configures a client.

```ts
import { flags } from "src/flags";

const composer = flags.flag("composer");

export const trackComposer = (track: (enabled: boolean) => void) => {
  track(composer.get());

  return composer.subscribe(track);
};
```

- `get()` returns the current value and never fetches.
- `subscribe(fn)` calls `fn` on each later change and returns the unsubscribe function. It does not replay, so read `get()` first when the current value matters.
- Listeners run once per read batch, after every flag is installed, so a listener that reads another flag sees the same read.
- In components, use the framework binding instead (react-flags, vue-flags, solid-flags, svelte-flags); it subscribes for you.

### Gate routes and requests on current values

Use this in a router guard, an API client or an event handler that decides once.

```ts
import { flags } from "src/flags";

export const uploadLimit = () => flags.flag("uploads").get().maxFiles;

export const canOpenComposer = () => flags.flag("composer").get();
```

- Reading `get()` at the moment of the decision is correct there: the value is always the current one.
- Rendering is different, because nothing re-renders when the value changes. Use a subscription or a binding there.

### Wait for flags only where it matters

Use this in a server request, a test or a CLI, where the code cannot continue on fallbacks.

```ts
import { flags } from "src/flags";

await flags.start({ context: { userId: "user-1", workspaceId: "acme" } });
```

- In a browser, render right away: fallbacks are valid values.
- `details.resolution === "pending"` marks the few places that need a skeleton.

### Refresh after an action that changes flags

Use this after an action that changes what the provider answers, such as a plan upgrade.

```ts
import { flags } from "src/flags";

export const upgradePlan = async (upgrade: () => Promise<void>) => {
  await upgrade();
  await flags.refresh();
};
```

- `refresh()` resolves once a read that started after the call has been applied, so it is a barrier.
- Reads are deduplicated: `start`, `context` and `refresh` funnel into one read at a time. Provider change events and `updates` join that queue too, and a burst costs at most one extra read.

| Adapters                                                        | Refresh on provider changes     | What to add              |
| --------------------------------------------------------------- | ------------------------------- | ------------------------ |
| LaunchDarkly, PostHog, Statsig, Unleash, ConfigCat, OpenFeature | Yes, on the SDK's change events | Nothing                  |
| GrowthBook, HTTP, memory                                        | No, they have no change events  | `updates` or `refresh()` |

Read [live updates](references/live-updates.md) before writing an `updates` function for an adapter without change events.

### Override one flag locally

Use this for QA, previews and tests that need one value without touching the provider.

```ts
import { flags } from "src/flags";

const release = flags.flag("composer").override(true);

release();
```

- Until `release()` runs, the flag reads `true` with the resolution `override`. Releasing an override that a newer one replaced does nothing.
- The override passes through the schema: a rejected value throws `VALIDATION` and changes nothing.
- It lives only in this runtime, works before `start`, and is cleared by a context switch.
- Keep URL-driven overrides out of production builds or behind an allow list, because they bypass targeting.

### Handle failures without breaking the page

Use this once at the entry to report failed reads and rejected values.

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

- A failed read rejects the waiting promises, keeps every current value and moves the status to `error`. The next successful read makes it `ready` again.
- A provider value that fails its schema puts only that flag in the `error` resolution. Its `VALIDATION` error names the check and the path, and the flag keeps its fallback.
- Every error a read reports is a `PrismError` with a stable `code`.
- Read [errors and recovery](references/errors.md) before writing retry logic or mapping codes.

### Dispose when the owner goes away

Use this in tests, on hot module replacement and at the end of a server request.

```ts
import { flags } from "src/flags";

export const shutDown = async (closeClient: () => Promise<void>) => {
  await flags.dispose();
  await closeClient();
};
```

- Await `dispose()` before closing an SDK client the adapter uses. It ends after `timeout` at the latest when the provider never answers a context switch.
- Components and providers never dispose the runtime.
- After disposal, the commands reject with `DISPOSED`. That covers `start`, `context` and `refresh`.

## Common Mistakes

### CRITICAL: One runtime shared by server requests

Wrong:

```ts
import { flags } from "src/flags";
import type { AppContext } from "src/flags";

export const handleRequest = async (
  context: AppContext,
  render: () => string,
) => {
  await flags.start({ context });

  return render();
};
```

Correct:

```ts
import { Prism } from "@priemskiyyy/prism";
import { memory } from "@priemskiyyy/prism-memory";
import { definitions } from "src/flags";
import type { AppContext } from "src/flags";

const createFlags = () =>
  new Prism({
    flags: definitions,
    adapter: memory<AppContext>({ values: () => ({}) }),
  });

export const handleRequest = async (
  context: AppContext,
  render: (flags: ReturnType<typeof createFlags>) => string,
) => {
  const flags = createFlags();

  try {
    await flags.start({ context });

    return render(flags);
  } finally {
    await flags.dispose();
  }
};
```

A module-level runtime started per request lets one request's context switch reset the flags another request is rendering, and can render one user's flags for another. Create a runtime per request, await `start` and dispose in `finally`. Read [server rendering](references/server-rendering.md) before rendering on a server or hydrating. Source: docs/server-rendering.md.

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

Polling misses changes between ticks and runs forever. The subscription runs exactly once per change and stops with `stop()`; it does not replay, so apply the current value first. The same holds in components: render through the binding's hook or store instead of mirroring a flag into state, and subscribe to the handle or the status instead of acting on a hook value in an effect. Source: docs/runtime.md#handles.

### HIGH: Expecting `subscribe` to replay

Wrong:

```ts
import { flags } from "src/flags";

export const watchComposer = (apply: (enabled: boolean) => void) =>
  flags.flag("composer").subscribe(apply);
```

Correct:

```ts
import { flags } from "src/flags";

export const watchComposer = (apply: (enabled: boolean) => void) => {
  const composer = flags.flag("composer");

  apply(composer.get());

  return composer.subscribe(apply);
};
```

`handle.subscribe(fn)` does not call `fn` with the current value, so code that initializes only inside the listener stays empty until the first change. Read `get()`, then subscribe. Source: docs/runtime.md#handles.

### HIGH: Volatile fields in the context

Wrong:

```ts
import { flags } from "src/flags";

export const switchWorkspace = (userId: string, workspaceId: string) => {
  const context = { userId, workspaceId, requestedAt: Date.now() };

  return flags.context(context);
};
```

Correct:

```ts
import { flags } from "src/flags";

export const switchWorkspace = (userId: string, workspaceId: string) =>
  flags.context({ userId, workspaceId });

export const reloadFlags = () => flags.refresh();
```

Every field is part of equality, so each call becomes a context switch: flags reset to their fallbacks, overrides clear and a new read starts. Keep the context to stable targeting attributes, and call `refresh()` when only provider-side data changed. Source: docs/context.md.

### HIGH: Unhandled `start` and commands before `start`

Wrong:

```ts
import { flags } from "src/flags";
import type { AppContext } from "src/flags";

export const onSignIn = (context: AppContext) => {
  flags.context(context);
};
```

Correct:

```ts
import { flags } from "src/flags";
import type { AppContext } from "src/flags";

export const onSignIn = (context: AppContext) => {
  flags.start({ context }).catch(reportError);
};
```

`start`, `context` and `refresh` return promises that reject with the read's error. A fire-and-forget call therefore needs a `catch`. Called before the runtime starts, `context` and `refresh` reject with `NOT_STARTED`. Call `start` where the first context is known, and call it again rather than guarding: a later `start` behaves like `context`. Source: docs/runtime.md#lifecycle.

### HIGH: Creating the runtime inside a component

Wrong:

```tsx
import { Prism } from "@priemskiyyy/prism";
import { memory } from "@priemskiyyy/prism-memory";
import { PrismProvider } from "@priemskiyyy/prism-react";
import type { ReactNode } from "react";
import { definitions } from "src/flags";
import type { AppContext } from "src/flags";

type FlagsShellProps = { children: ReactNode };

export const FlagsShell = ({ children }: FlagsShellProps) => {
  const flags = new Prism({
    flags: definitions,
    adapter: memory<AppContext>({ values: () => ({}) }),
  });

  return <PrismProvider flags={flags}>{children}</PrismProvider>;
};
```

Correct:

```tsx
import { PrismProvider } from "@priemskiyyy/prism-react";
import type { ReactNode } from "react";
import { flags } from "src/flags";

type FlagsShellProps = { children: ReactNode };

export const FlagsShell = ({ children }: FlagsShellProps) => (
  <PrismProvider flags={flags}>{children}</PrismProvider>
);
```

A `new Prism(...)` in a component body creates a new, never-started runtime on every render and loses every subscription. Create it at module scope or in the entry file, and hand it to the binding's provider. Source: docs/runtime.md#where-to-create-it.

### MEDIUM: Refreshing on every SDK event by hand

The adapters marked "Yes" in the table under Refresh after an action already refresh on their SDK's change event. An extra listener that calls `refresh()` doubles reads at best. Use `updates` only for sources the adapter does not know about. Source: docs/updates.md.

### MEDIUM: Treating a failed read as fatal

The page keeps working on the current values. Report `status.error`, and retry with backoff if the provider goes quiet. Show the user something only when a blocked action depends on the flag. Source: docs/errors.md.

## Completion

- After `start` resolves, `flags.status.get().state` is `ready`. If it is `error`, read `flags.status.get().error.code` and look it up in [errors and recovery](references/errors.md).
- Each important flag's `details.get().resolution` is `resolved`. A `missing` resolution means the provider has no such key; compare `handle.providerKey` with the provider's flag name.
- Search for `.subscribe(` outside components: every call stores the returned function, and its owner calls it when it goes away. Add the missing unsubscribe where it does not.
- Switch the context in the running app: screens show fallbacks or skeletons for the new user, never the old user's values. If old values stay on screen, something mirrors a flag outside the runtime; read through the binding or a subscription instead.
- Search server code for `new Prism`: each request creates one and disposes it in `finally`. If a request uses the module-level runtime, apply the CRITICAL mistake's fix.

## References

- Read [errors and recovery](references/errors.md) before mapping `PrismError` codes, retrying failed reads or reporting per-flag errors.
- Read [server rendering](references/server-rendering.md) before rendering flags on a server, passing values to the client or hydrating without a flash.
- Read [live updates](references/live-updates.md) before writing an `updates` function, such as a server-sent events stream, a socket or a timer.
