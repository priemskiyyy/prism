---
name: react-flags
description: "Use when reading Prism feature flags in React or React Native
  with @priemskiyyy/prism-react: PrismProvider, the Register augmentation,
  useFlag with keys, handles and selectors, useFlags, useFlagDetails for
  loading states and variants, usePrismStatus, usePrism for context switches,
  swapping runtimes, Strict Mode and server rendering."
metadata:
  purpose: "Teach React and React Native components to read Prism flags through the hooks, which subscribe tear-free and re-render only for what a component reads, instead of mirroring flags into state or reading handles during render."
  type: framework
  framework: react
  library: "@priemskiyyy/prism-react"
  library_version: "0.1.0"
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

The `Register` block makes key-based hooks autocomplete declared keys and return each flag's schema type; write it once, in a file the TypeScript program includes. Declaration merging needs `interface`, so a lint rule that bans interfaces needs an exception on that line. `PrismProvider` only puts the runtime in context: it never starts, stops or disposes it. Requires React 18.2+ (React 19 included); React Native and Expo use the same package.

| Hook             | Returns                                   | Needs the provider    |
| ---------------- | ----------------------------------------- | --------------------- |
| `useFlag`        | a flag's value, or a selection of it      | for keys, not handles |
| `useFlags`       | every flag by declaration key             | yes                   |
| `useFlagDetails` | `{ value, resolution, variant?, error? }` | for keys, not handles |
| `usePrismStatus` | `{ state, refreshing, error? }`           | without an argument   |
| `usePrism`       | the runtime                               | yes                   |

## Core Patterns

### Read one flag, or the part of it you render

```tsx
import { useFlag } from "@priemskiyyy/prism-react";

export const Composer = () => {
  const modern = useFlag("composer");
  const maxFiles = useFlag("uploads", (uploads) => uploads.maxFiles);

  return modern ? <p>New composer, {maxFiles} files</p> : <p>Classic</p>;
};
```

`useFlag` re-renders when the value changes. With a selector it re-renders only when the selection changes, compared with `Object.is`; values keep their references while equal, so selecting a field or an object branch is cheap.

### Read several flags with `useFlags`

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

The component re-renders only when a flag it read changes: reading `composer` subscribes it to `composer`, and a change to `layout` does not render it. A flag read once stays subscribed while mounted, so conditional reads are safe. The object can be passed to children; their reads subscribe the component that called `useFlags`, and every read returns the current value. Keys are declaration keys, never provider keys.

### Show a skeleton only where the fallback would flash

```tsx
import { useFlag, useFlagDetails } from "@priemskiyyy/prism-react";

export const Inbox = () => {
  const resolution = useFlagDetails("layout", (details) => details.resolution);
  const layout = useFlag("layout");

  if (resolution === "pending") {
    return <p>Loading…</p>;
  }

  return layout === "split" ? <p>Split inbox</p> : <p>Classic inbox</p>;
};
```

Most flags need no loading state, because the fallback is a valid value. `pending` lasts until the first read for the current context, including after a context switch. Resolutions: `pending`, `resolved`, `missing` (provider has no such key), `error` (provider error or schema rejection, value is the fallback), `override`.

### Switch the context from a component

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

Pass the whole context. Every flag resets to its fallback and reads again, and the hooks render the reset and the new values as two batches, never one render per flag. Local state that belongs to the old workspace still needs a `key` on its subtree.

### React to the runtime's status

```tsx
import { usePrism, usePrismStatus } from "@priemskiyyy/prism-react";

export const FlagsRetry = () => {
  const flags = usePrism();
  const state = usePrismStatus((status) => status.state);

  if (state !== "error") {
    return null;
  }

  return (
    <button type="button" onClick={() => flags.refresh().catch(reportError)}>
      Retry
    </button>
  );
};
```

`usePrismStatus(otherFlags)` reads a runtime you pass instead of the provided one.

### Take a flag key as a prop

```tsx
import { useFlagDetails } from "@priemskiyyy/prism-react";
import type { RegisteredKey } from "@priemskiyyy/prism-react";

type FlagBadgeProps = { flagKey: RegisteredKey };

export const FlagBadge = ({ flagKey }: FlagBadgeProps) => {
  const resolution = useFlagDetails(flagKey, (details) => details.resolution);

  return <span title={resolution}>{flagKey}</span>;
};
```

`RegisteredKey`, `RegisteredValue<K>`, `RegisteredValues`, `RegisteredFlags`, `RegisteredContext` and `RegisteredPrism` derive from the registration.

### Read a runtime that is not the provided one

```tsx
import { useFlag } from "@priemskiyyy/prism-react";
import { flags } from "src/flags";

export const Banner = () => {
  const composer = useFlag(flags.flag("composer"));

  return composer ? <p>Try the new composer</p> : null;
};
```

Handles carry their own types and need no provider, which suits a second runtime or a widget rendered outside the tree.

### Record an exposure where the user sees the variation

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

Reads through LaunchDarkly, PostHog, Statsig and Unleash record no exposure, so a flag declared but never rendered stays out of experiment results. Subscribe to the handle's `details` instead of watching hook values in an effect: the listener runs once per change, without waiting for a render. `subscribe` does not replay, so record the current details first. Track the value as well as `variant`: LaunchDarkly reports no variant, and a value that changes while resolved is a new exposure. Import the tracker rather than taking it as a prop, so the effect runs again only when the runtime changes; with a tracker from props or context, React 19.2 projects wrap `recordExposure` in `useEffectEvent`. Branch rendering on the typed value, not on `variant`.

### Swap the runtime without remounting

```tsx
import { useState } from "react";
import type { ReactNode } from "react";
import { PrismProvider } from "@priemskiyyy/prism-react";
import type { RegisteredPrism } from "@priemskiyyy/prism-react";

type Environment = "production" | "staging";

type FlagsRootProps = {
  initialRuntime: RegisteredPrism;
  createRuntime: (environment: Environment) => RegisteredPrism;
  children: ReactNode;
};

export const FlagsRoot = ({
  initialRuntime,
  createRuntime,
  children,
}: FlagsRootProps) => {
  const [runtime, setRuntime] = useState(initialRuntime);

  const switchToStaging = () => {
    const staging = createRuntime("staging");

    staging
      .start({ context: { userId: "user-1", workspaceId: "acme" } })
      .catch(reportError);
    runtime.dispose().catch(reportError);
    setRuntime(staging);
  };

  return (
    <PrismProvider flags={runtime}>
      <button type="button" onClick={switchToStaging}>
        Staging flags
      </button>
      {children}
    </PrismProvider>
  );
};
```

Giving the provider another runtime moves every hook to it. Start the new runtime and dispose the old one in the handler that replaces it, not in an effect: Strict Mode runs effects and their cleanups twice, and `start` on a disposed runtime rejects with `DISPOSED`. The first runtime starts at the entry, as in Setup, and comes in as `initialRuntime`. Give both runtimes the same definitions so the registered types stay true.

### React Native

Use the same hooks. Refresh when the app returns to the foreground, either in the runtime's `updates` option or at the entry:

```ts
import { AppState } from "react-native";
import { flags } from "src/flags";

AppState.addEventListener("change", (state) => {
  if (state === "active") {
    flags.refresh().catch(reportError);
  }
});
```

For pull to refresh, `await flags.refresh()` from `usePrism()`; it resolves when values that started after the pull are on screen.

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

The state copy misses a change between render and effect, tears under concurrent rendering and duplicates what the hook already does with `useSyncExternalStore`. Source: docs/react.md#rendering-behavior.

### HIGH: Reading a handle during render

`const modern = flags.flag("composer").get()` in a component body renders the current value once and never updates. Use `useFlag("composer")`, or `useFlag(flags.flag("composer"))` for a handle. `get()` belongs in event handlers, routers and API clients. Source: docs/runtime.md#reading-outside-components.

### HIGH: No `Register` augmentation

Without it `useFlag` accepts any string and returns `JsonValue`, which tempts casts like `useFlag("composer") as boolean`. Add the `declare module "@priemskiyyy/prism-react"` block (for a per-request runtime, register `Prism<typeof definitions, AppContext>`) and make sure the file is part of the program. Source: docs/typescript.md#registering-your-prism.

### HIGH: Starting or disposing in a shared component

`useEffect(() => { flags.start(...); return () => flags.dispose(); }, [])` in `App` disposes the module runtime when `App` unmounts, and Strict Mode's effect replay then calls `start` on the disposed runtime, which rejects with `DISPOSED`. Start a module-level runtime at the entry, where the first context is known; a component that swaps runtimes starts the new one and disposes the old one in the handler that replaces it (Swap the runtime). Source: docs/react.md.

### HIGH: Spreading the `useFlags` object

`{...useFlags()}`, `Object.values(useFlags())` or `JSON.stringify(useFlags())` read every flag, so the component re-renders on any change. Destructure the flags you use. Source: docs/react.md#useflags.

### HIGH: Reacting to a value with an effect

`const state = usePrismStatus((status) => status.state)` followed by `useEffect(() => { if (state === "error") retry(); }, [state])` acts a render late, fires on mount, runs once per mounted copy and stops when the component unmounts. Subscribe instead: app-wide reactions (retries, logging, analytics) call `flags.status.subscribe` or `handle.subscribe` once at the entry; a component reaction subscribes to the handle in one effect, as in Record an exposure. Hooks are for rendering. Source: docs/runtime.md#handles.

### MEDIUM: Selectors that build a new object

`useFlag("uploads", (uploads) => ({ max: uploads.maxFiles }))` returns a new object for every snapshot, so the component re-renders on every change of the flag. Select a primitive or an existing branch: `(uploads) => uploads.maxFiles`. Source: docs/react.md#useflag.

### MEDIUM: Key-based hooks without a provider in tests

They throw `PrismError` `INVALID_CONFIGURATION` "Reading flags by key needs a PrismProvider above". Render under `PrismProvider` with a test runtime, or read handles; see test-flags. Source: docs/troubleshooting.md.

## Completion

- Hovering `useFlag("…")` shows the declared keys and the schema type; an undeclared key is a compile error.
- No component calls `flags.flag(...).get()` during render, mirrors a flag into `useState`, reacts to a hook value in an effect, or starts or disposes the module runtime.
- Switching the context in the running app re-renders each flag-reading component at most twice (reset, then values).
