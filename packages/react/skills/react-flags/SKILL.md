---
name: react-flags
description: "Use when reading feature flags in React or React Native
  components with @priemskiyyy/prism-react: setting up the provider and
  typed flag keys, rendering a flag or one field of it, showing a skeleton
  while flags load, switching the user or workspace from a component,
  showing a retry button, recording an experiment exposure, or swapping the
  runtime without remounting. Not for creating or starting the runtime
  (prism-runtime) or testing components (test-flags)."
metadata:
  purpose: "Teach React and React Native components to read Prism flags through the hooks, which subscribe tear-free and re-render only for what a component reads, instead of mirroring flags into state or reading handles during render."
  type: framework
  framework: react
  library: "@priemskiyyy/prism-react"
  library_version: "0.1.1"
sources:
  - src/index.ts
  - src/hooks/useFlag.ts
  - src/hooks/useFlags.ts
  - priemskiyyy/prism:docs/react.md
  - priemskiyyy/prism:docs/react-native.md
requires:
  - "@priemskiyyy/prism#declare-flags"
  - "@priemskiyyy/prism#prism-runtime"
---

# Prism in React and React Native

Read declare-flags and prism-runtime first: this skill only covers the component side. The runtime is created, started and disposed outside React; the hooks observe it.

## Rules

- Start the runtime at the entry and wrap the tree in `PrismProvider`; the provider never starts or disposes it (Setup).
- Render a flag with `useFlag(key)`, or with `useFlag(key, selector)` for the part you render (Read one flag, or the part of it you render).
- Show a skeleton only where the flag's resolution is `pending` (Show a skeleton only where the fallback would flash).
- Act on a flag change by subscribing to the handle in one effect, never with an effect that watches a hook value (Record an exposure where the user sees the variation).
- Switch the context and swap runtimes in event handlers, never in effects (Switch the context from a component, and [swapping runtimes](references/swapping-runtimes.md)).

## Setup

```ts
// src/flags.ts
import { Prism, flag } from "@priemskiyyy/prism";
import { memory } from "@priemskiyyy/prism-memory";
import { z } from "zod";

export type AppContext = { userId: string; workspaceId: string };

export const flags = new Prism({
  flags: {
    composer: flag(z.boolean(), { fallback: false, key: "new-composer" }),
    layout: flag(z.enum(["classic", "split"]), { fallback: "classic" }),
    uploads: flag(z.object({ maxFiles: z.number().int().min(1) }), {
      fallback: { maxFiles: 1 },
    }),
  },
  adapter: memory<AppContext>({ values: () => ({}) }),
});

declare module "@priemskiyyy/prism-react" {
  interface Register {
    prism: typeof flags;
  }
}
```

```tsx
// src/main.tsx
import { PrismProvider } from "@priemskiyyy/prism-react";
import { createRoot } from "react-dom/client";
import { flags } from "src/flags";

flags
  .start({ context: { userId: "user-1", workspaceId: "acme" } })
  .catch(reportError);

const root = document.getElementById("root");

if (root !== null) {
  createRoot(root).render(
    <PrismProvider flags={flags}>
      <main />
    </PrismProvider>,
  );
}
```

- The `Register` block makes key-based hooks autocomplete declared keys and return each flag's schema type. Write it once, in a file the TypeScript program includes.
- Declaration merging needs `interface`, so a lint rule that bans interfaces needs an exception on that line.
- `PrismProvider` only puts the runtime in context. It never starts, stops or disposes it.
- Requires React 18.2+, React 19 included. React Native and Expo use the same package.
- A handle, as in `useFlag(flags.flag("composer"))`, carries its own types and needs no provider. Use one for a second runtime, or for a widget rendered outside the provider's tree.

| Hook             | Returns                                   | Needs the provider             |
| ---------------- | ----------------------------------------- | ------------------------------ |
| `useFlag`        | a flag's value, or a selection of it      | Yes for a key, no for a handle |
| `useFlags`       | every flag by declaration key             | Yes                            |
| `useFlagDetails` | `{ value, resolution, variant?, error? }` | Yes for a key, no for a handle |
| `usePrismStatus` | `{ state, refreshing, error? }`           | Yes, unless you pass a runtime |
| `usePrism`       | the runtime                               | Yes                            |

## Core Patterns

### Read one flag, or the part of it you render

Use this in any component that renders a flag.

```tsx
import { useFlag } from "@priemskiyyy/prism-react";

export const Composer = () => {
  const modern = useFlag("composer");
  const maxFiles = useFlag("uploads", (uploads) => uploads.maxFiles);

  return modern ? <p>New composer, {maxFiles} files</p> : <p>Classic</p>;
};
```

- `useFlag` re-renders when the value changes.
- With a selector it re-renders only when the selection changes, compared with `Object.is`.
- Values keep their references while equal, so selecting a field or an object branch is cheap.

### Read several flags with `useFlags`

Use this when one component reads several flags.

```tsx
import { useFlags } from "@priemskiyyy/prism-react";

export const Toolbar = () => {
  const { composer, uploads } = useFlags();

  if (!composer) {
    return null;
  }

  return <p>Attach up to {uploads.maxFiles} files</p>;
};
```

- The component re-renders only when a flag it read changes. Reading `composer` subscribes it to `composer`, and a change to `layout` does not render it.
- A flag read once stays subscribed while mounted, so conditional reads are safe.
- The object can be passed to children. Their reads subscribe the component that called `useFlags`, and every read returns the current value.
- Keys are declaration keys, never provider keys.

### Show a skeleton only where the fallback would flash

Use this only where showing the fallback first and the real value a moment later would look broken.

```tsx
import { useFlag, useFlagDetails } from "@priemskiyyy/prism-react";

export const Inbox = () => {
  const isPending = useFlagDetails(
    "layout",
    (details) => details.resolution === "pending",
  );
  const layout = useFlag("layout");

  if (isPending) {
    return <p>Loading…</p>;
  }

  return layout === "split" ? <p>Split inbox</p> : <p>Classic inbox</p>;
};
```

- Most flags need no loading state, because the fallback is a valid value.
- `pending` lasts until the first read for the current context, including after a context switch.

| Resolution | Means                                                             |
| ---------- | ----------------------------------------------------------------- |
| `pending`  | No read has landed for the current context yet                    |
| `resolved` | The provider's value passed the schema                            |
| `missing`  | The provider has no such key                                      |
| `error`    | A provider error or a schema rejection; the value is the fallback |
| `override` | A local override is installed                                     |

### Switch the context from a component

Use this in the handler of a workspace or account switcher.

```tsx
import { usePrism } from "@priemskiyyy/prism-react";

type Session = { userId: string; workspaceId: string };

type WorkspaceSwitcherProps = { session: Session };

export const WorkspaceSwitcher = ({ session }: WorkspaceSwitcherProps) => {
  const flags = usePrism();

  const switchTo = (workspaceId: string) => {
    flags.context({ ...session, workspaceId }).catch(reportError);
  };

  return (
    <button type="button" onClick={() => switchTo("globex")}>
      Globex
    </button>
  );
};
```

- Pass the whole context. Every flag resets to its fallback and reads again.
- The hooks render the reset and the new values as two batches, never one render per flag.
- Local state that belongs to the old workspace still needs a `key` on its subtree.

### Show a retry button when flags fail to load

Use this to let the user retry; rendering from the status is a hook's job.

```tsx
import { usePrism, usePrismStatus } from "@priemskiyyy/prism-react";

export const FlagsRetry = () => {
  const flags = usePrism();
  const isFailed = usePrismStatus((status) => status.state === "error");

  if (!isFailed) {
    return null;
  }

  return (
    <button type="button" onClick={() => flags.refresh().catch(reportError)}>
      Retry
    </button>
  );
};
```

- `usePrismStatus(otherFlags)` reads a runtime you pass instead of the provided one.
- Retrying automatically is not a component's job: subscribe at the entry instead (Reacting to a value with an effect).

### Take a flag key as a prop

Use this for generic components, such as a badge that shows any flag.

```tsx
import { useFlagDetails } from "@priemskiyyy/prism-react";
import type { RegisteredKey } from "@priemskiyyy/prism-react";

type FlagBadgeProps = { flagKey: RegisteredKey };

export const FlagBadge = ({ flagKey }: FlagBadgeProps) => {
  const resolution = useFlagDetails(flagKey, (details) => details.resolution);

  return <span title={resolution}>{flagKey}</span>;
};
```

- These types all derive from the registration: `RegisteredKey`, `RegisteredValue<K>` and `RegisteredValues`.
- So do `RegisteredFlags`, `RegisteredContext` and `RegisteredPrism`.

### Record an exposure where the user sees the variation

Use this for an experiment that needs an exposure event when the variation is on screen.

```tsx
import { useEffect } from "react";
import { usePrism } from "@priemskiyyy/prism-react";
import { track } from "src/analytics";

export const LayoutExposure = () => {
  const details = usePrism().flag("layout").details;

  useEffect(() => {
    const recordExposure = () => {
      const { value, resolution, variant } = details.get();

      if (resolution !== "resolved") {
        return;
      }

      track("Layout Exposed", { layout: value, variant });
    };

    recordExposure();

    return details.subscribe(recordExposure);
  }, [details]);

  return null;
};
```

- Reads through LaunchDarkly, PostHog, Statsig and Unleash record no exposure, so a flag declared but never rendered stays out of experiment results.
- Subscribe to the handle's `details` instead of watching hook values in an effect: the listener runs once per change, without waiting for a render. `subscribe` does not replay, so record the current details first.
- Track the value as well as `variant`. LaunchDarkly reports no variant, and a value that changes while resolved is a new exposure. Branch rendering on the typed value, not on `variant`.
- Import the tracker rather than taking it as a prop, so the effect runs again only when the runtime changes. With a tracker from props or context, React 19.2 projects wrap `recordExposure` in `useEffectEvent`.

## Common Mistakes

### HIGH: Mirroring a flag into state

Wrong:

```tsx
import { useEffect, useState } from "react";
import { flags } from "src/flags";

export const Composer = () => {
  const [modern, setModern] = useState(flags.flag("composer").get());

  useEffect(() => flags.flag("composer").subscribe(setModern), []);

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

The state copy misses a change between render and effect, and tears under concurrent rendering. It duplicates what the hook already does with `useSyncExternalStore`. Source: docs/react.md#rendering-behavior.

### HIGH: Reacting to a value with an effect

Wrong:

```tsx
import { useEffect } from "react";
import { usePrismStatus } from "@priemskiyyy/prism-react";

export const FlagsErrorReporter = () => {
  const error = usePrismStatus((status) => status.error);

  useEffect(() => {
    if (error !== undefined) {
      reportError(error);
    }
  }, [error]);

  return null;
};
```

Correct:

```ts
import { flags } from "src/flags";

flags.status.subscribe((status) => {
  if (status.error !== undefined) {
    reportError(status.error);
  }
});
```

The effect acts a render late, fires on mount, runs once per mounted copy and stops when the component unmounts. App-wide reactions, such as retries, logging and analytics, call `flags.status.subscribe` or `handle.subscribe` once at the entry. A component reaction subscribes to the handle in one effect, as in Record an exposure where the user sees the variation. Hooks are for rendering. Source: docs/runtime.md#handles.

### HIGH: Reading a handle during render

Wrong:

```tsx
import { flags } from "src/flags";

export const Composer = () => {
  const modern = flags.flag("composer").get();

  return modern ? <p>New</p> : <p>Classic</p>;
};
```

Correct:

```tsx
import { useFlag } from "@priemskiyyy/prism-react";
import { flags } from "src/flags";

export const Composer = () => {
  const modern = useFlag(flags.flag("composer"));

  return modern ? <p>New</p> : <p>Classic</p>;
};
```

`get()` in a component body renders the current value once and never updates. Use `useFlag("composer")`, or `useFlag(handle)` for a handle. `get()` belongs in event handlers, routers and API clients. Source: docs/runtime.md#reading-outside-components.

### HIGH: No `Register` augmentation

Wrong:

```tsx
import { useFlag } from "@priemskiyyy/prism-react";

export const Composer = () => {
  const modern = useFlag("composer") as boolean;

  return modern ? <p>New</p> : <p>Classic</p>;
};
```

Correct:

```ts
import type { flags } from "src/flags";

declare module "@priemskiyyy/prism-react" {
  interface Register {
    prism: typeof flags;
  }
}
```

Without the augmentation, `useFlag` accepts any string and returns `JsonValue`, which tempts casts. Add the block in a file that is part of the program. For a per-request runtime, register the type `Prism<typeof definitions, AppContext>` instead of an instance. Source: docs/typescript.md#registering-your-prism.

### HIGH: Starting or disposing in a shared component

Wrong:

```tsx
import { useEffect } from "react";
import { flags } from "src/flags";

export const App = () => {
  useEffect(() => {
    flags
      .start({ context: { userId: "user-1", workspaceId: "acme" } })
      .catch(reportError);

    return () => {
      flags.dispose().catch(reportError);
    };
  }, []);

  return <main />;
};
```

Correct:

```ts
import { flags } from "src/flags";

flags
  .start({ context: { userId: "user-1", workspaceId: "acme" } })
  .catch(reportError);
```

The cleanup disposes the module runtime when `App` unmounts. Strict Mode's effect replay then calls `start` on the disposed runtime, which rejects with `DISPOSED`. Start a module-level runtime at the entry, where the first context is known. A component that swaps runtimes starts the new one and disposes the old one in the handler that replaces it ([swapping runtimes](references/swapping-runtimes.md)). Source: docs/react.md.

### HIGH: Spreading the `useFlags` object

Wrong:

```tsx
import { useFlags } from "@priemskiyyy/prism-react";

export const Toolbar = () => {
  const flags = { ...useFlags() };

  return flags.composer ? <p>Up to {flags.uploads.maxFiles} files</p> : null;
};
```

Correct:

```tsx
import { useFlags } from "@priemskiyyy/prism-react";

export const Toolbar = () => {
  const { composer, uploads } = useFlags();

  return composer ? <p>Up to {uploads.maxFiles} files</p> : null;
};
```

Spreading the object reads every flag, so the component re-renders on any change. `Object.values(useFlags())` and `JSON.stringify(useFlags())` do the same. Destructure the flags you use. Source: docs/react.md#useflags.

### MEDIUM: Selectors that build a new object

`useFlag("uploads", (uploads) => ({ max: uploads.maxFiles }))` returns a new object for every snapshot, so the component re-renders on every change of the flag. Select a primitive or an existing branch: `(uploads) => uploads.maxFiles`. Source: docs/react.md#useflag.

### MEDIUM: Key-based hooks without a provider in tests

They throw `PrismError` `INVALID_CONFIGURATION` "Reading flags by key needs a PrismProvider above". Render under `PrismProvider` with a test runtime, or read handles; see test-flags. Source: docs/troubleshooting.md.

## Completion

- Hover `useFlag("…")`: it shows the declared keys and the schema type, and an undeclared key is a compile error. If it accepts any string, add the `Register` block or include its file in the program.
- Search components for handle `.get()` calls, `useState` seeded from a flag, and `useEffect` blocks that depend on a Prism hook value: there are none. Replace each with a hook, or with a details subscription for a reaction.
- Search for `flags.start` and `flags.dispose`: they appear only at the entry and in runtime swap handlers. Move any other call there.
- Switch the context in the running app with the React DevTools profiler open: each flag-reading component re-renders at most twice, once for the reset and once for the values. More renders point at a selector that builds a new object or a spread `useFlags` object.

## References

- Read [swapping runtimes](references/swapping-runtimes.md) before giving the provider another runtime, such as when moving a running app to another provider or environment.
- Read [React Native](references/react-native.md) when the app runs on React Native or Expo, to refresh on foreground and pull to refresh.
