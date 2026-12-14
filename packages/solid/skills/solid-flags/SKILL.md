---
name: solid-flags
description: "Use when reading feature flags in Solid components with
  @priemskiyyy/prism-solid: setting up the provider and typed flag keys,
  rendering a flag or a value derived from it, showing a loading state while
  flags load, taking a flag key from a prop, switching the user or workspace
  from a component, resetting local state per workspace, or showing a retry
  button. Not for creating or starting the runtime (prism-runtime) or
  testing components (test-flags)."
metadata:
  purpose: "Teach Solid components to read Prism flags through the primitives, which return accessors bound to the owner's lifetime, instead of copying handle values into signals."
  type: framework
  framework: solid
  library: "@priemskiyyy/prism-solid"
  library_version: "0.1.1"
sources:
  - src/index.ts
  - priemskiyyy/prism:docs/solid.md
requires:
  - "@priemskiyyy/prism#declare-flags"
  - "@priemskiyyy/prism#prism-runtime"
---

# Prism in Solid

Read declare-flags and prism-runtime first. The runtime is created, started and disposed outside components; the primitives observe it. Requires Solid 1.8+. Every primitive returns an `Accessor` and must run under a reactive owner, such as a component.

## Rules

- Start the runtime at the entry and wrap the app in `PrismProvider` (Setup).
- Call primitives in the component body, and call accessors where they render (Read flags and derive with `createMemo`).
- Pass a key that comes from a prop as an accessor, `() => props.flagKey`, and never destructure props (Keys from props stay reactive).
- Render three or more branches with `<Switch>` and `<Match>` (Read flags and derive with `createMemo`).
- React to a status or value change with `subscribe` at the entry, never with `createEffect` (Reacting to a value with an effect).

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
    uploads: flag(z.object({ maxFiles: z.number().int().min(1) }), {
      fallback: { maxFiles: 1 },
    }),
  },
  adapter: memory<AppContext>({ values: () => ({}) }),
});

declare module "@priemskiyyy/prism-solid" {
  interface Register {
    prism: typeof flags;
  }
}
```

```tsx
/** @jsxImportSource solid-js */
// src/index.tsx
import { PrismProvider } from "@priemskiyyy/prism-solid";
import { render } from "solid-js/web";
import { flags } from "src/flags";

flags
  .start({ context: { userId: "user-1", workspaceId: "acme" } })
  .catch(reportError);

const root = document.getElementById("root");

if (root !== null) {
  render(
    () => (
      <PrismProvider flags={flags}>
        <main />
      </PrismProvider>
    ),
    root,
  );
}
```

- `PrismProvider` only provides the runtime. It never starts or disposes it.
- The examples carry `/** @jsxImportSource solid-js */` so they type-check outside a Solid project. A Solid project sets `"jsxImportSource": "solid-js"` in its tsconfig and needs no pragma.
- The `Register` block types key-based primitives. Declaration merging needs `interface`.

| Primitive        | Returns                                     |
| ---------------- | ------------------------------------------- |
| `useFlag`        | `Accessor<T>`                               |
| `useFlags`       | `Accessor` of every flag by declaration key |
| `useFlagDetails` | `Accessor<FlagDetails<T>>`                  |
| `usePrismStatus` | `Accessor<PrismStatus>`                     |
| `usePrism`       | `Accessor<Prism>`                           |

## Core Patterns

### Read flags and derive with `createMemo`

Use this in any component that renders flags.

```tsx
/** @jsxImportSource solid-js */
import { Match, Switch, createMemo } from "solid-js";
import { useFlag, useFlagDetails } from "@priemskiyyy/prism-solid";

export const Composer = () => {
  const modern = useFlag("composer");
  const uploads = useFlag("uploads");
  const maxFiles = createMemo(() => uploads().maxFiles);
  const details = useFlagDetails("composer");
  const isPending = createMemo(() => details().resolution === "pending");

  return (
    <Switch fallback={<p>Classic composer</p>}>
      <Match when={isPending()}>
        <p>Loading…</p>
      </Match>
      <Match when={modern()}>
        <p>New composer, {maxFiles()} files</p>
      </Match>
    </Switch>
  );
};
```

- Call accessors inside JSX or memos so Solid tracks them.
- Values keep their references while equal, so a memo over one field notifies only when that field changes.

### Keys from props stay reactive

Use an accessor when the flag key comes from a prop.

```tsx
/** @jsxImportSource solid-js */
import { useFlagDetails } from "@priemskiyyy/prism-solid";
import type { RegisteredKey } from "@priemskiyyy/prism-solid";

type FlagBadgeProps = { flagKey: RegisteredKey };

export const FlagBadge = (props: FlagBadgeProps) => {
  const details = useFlagDetails(() => props.flagKey);

  return <span>{details().resolution}</span>;
};
```

- A key can be a literal or an accessor.
- Passing `props.flagKey` directly reads the prop once; the accessor follows it.

### Switch the context

Use this in the handler of a workspace or account switcher.

```tsx
/** @jsxImportSource solid-js */
import { usePrism } from "@priemskiyyy/prism-solid";

type WorkspaceButtonProps = { userId: string; workspaceId: string };

export const WorkspaceButton = (props: WorkspaceButtonProps) => {
  const flags = usePrism();

  const switchWorkspace = () => {
    flags()
      .context({ userId: props.userId, workspaceId: props.workspaceId })
      .catch(reportError);
  };

  return (
    <button type="button" onClick={switchWorkspace}>
      {props.workspaceId}
    </button>
  );
};
```

- Pass the whole context. Every flag resets to its fallback and reads again.
- A context switch resets flags, not component state. When a subtree's local state belongs to one workspace, key it on the workspace: `<Show when={workspaceId()} keyed>{(id) => <WorkspaceView workspaceId={id} />}</Show>`.

### Read every flag at once

Use `useFlags` only when a component needs most of the flags.

```tsx
/** @jsxImportSource solid-js */
import { Show, createMemo } from "solid-js";
import { useFlags } from "@priemskiyyy/prism-solid";

export const Toolbar = () => {
  const flags = useFlags();
  const composer = createMemo(() => flags().composer);

  return (
    <Show when={composer()}>
      <p>Attach up to {flags().uploads.maxFiles} files</p>
    </Show>
  );
};
```

- `useFlags()` returns an accessor of every flag, read as `flags().composer`.
- It notifies when any flag changes. Wrap a read in `createMemo` to notify only when that flag does, or use `useFlag`.

### Show a retry button when flags fail to load

Use the status primitive to render from the runtime's status.

```tsx
/** @jsxImportSource solid-js */
import { Show, createMemo } from "solid-js";
import { usePrism, usePrismStatus } from "@priemskiyyy/prism-solid";

export const FlagsRetry = () => {
  const status = usePrismStatus();
  const isFailed = createMemo(() => status().state === "error");
  const flags = usePrism();

  const retry = () => {
    flags().refresh().catch(reportError);
  };

  return (
    <Show when={isFailed()}>
      <button type="button" onClick={retry}>
        Retry
      </button>
    </Show>
  );
};
```

- `usePrismStatus()` returns `{ state, refreshing, error? }`. `usePrismStatus(() => otherFlags)` reads another runtime.
- Handles work without the provider: `useFlag(flags.flag("composer"))`.

## Common Mistakes

### HIGH: Copying a value into a signal

Wrong:

```tsx
/** @jsxImportSource solid-js */
import { createSignal, onCleanup } from "solid-js";
import { flags } from "src/flags";

export const Composer = () => {
  const [modern, setModern] = createSignal(flags.flag("composer").get());

  onCleanup(flags.flag("composer").subscribe(setModern));

  return <p>{modern() ? "New" : "Classic"}</p>;
};
```

Correct:

```tsx
/** @jsxImportSource solid-js */
import { useFlag } from "@priemskiyyy/prism-solid";

export const Composer = () => {
  const modern = useFlag("composer");

  return <p>{modern() ? "New" : "Classic"}</p>;
};
```

The primitive subscribes under the owner and cleans up with it. During server rendering it reads the snapshot without subscribing. Source: docs/solid.md.

### HIGH: Reacting to a value with an effect

Wrong:

```tsx
/** @jsxImportSource solid-js */
import { createEffect } from "solid-js";
import { usePrismStatus } from "@priemskiyyy/prism-solid";

export const FlagsErrorReporter = () => {
  const status = usePrismStatus();

  createEffect(() => {
    const { error } = status();

    if (error !== undefined) {
      reportError(error);
    }
  });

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

The effect runs once per mounted component and stops when that component unmounts. App-wide reactions, such as retries, logging and analytics, subscribe once at the entry with `flags.status.subscribe` or a handle's `subscribe`. Primitives are for rendering. Source: docs/runtime.md#handles.

### HIGH: Destructuring props or reading accessors once

Wrong:

```tsx
/** @jsxImportSource solid-js */
import { useFlag, useFlagDetails } from "@priemskiyyy/prism-solid";
import type { RegisteredKey } from "@priemskiyyy/prism-solid";

type ComposerBadgeProps = { flagKey: RegisteredKey };

export const ComposerBadge = (props: ComposerBadgeProps) => {
  const { flagKey } = props;
  const modern = useFlag("composer")();
  const details = useFlagDetails(flagKey);

  return <span>{modern ? details().resolution : "Classic"}</span>;
};
```

Correct:

```tsx
/** @jsxImportSource solid-js */
import { useFlag, useFlagDetails } from "@priemskiyyy/prism-solid";
import type { RegisteredKey } from "@priemskiyyy/prism-solid";

type ComposerBadgeProps = { flagKey: RegisteredKey };

export const ComposerBadge = (props: ComposerBadgeProps) => {
  const modern = useFlag("composer");
  const details = useFlagDetails(() => props.flagKey);

  return <span>{modern() ? details().resolution : "Classic"}</span>;
};
```

Destructuring props, or calling an accessor at the top of a component, reads once and never updates. Keep accessors as functions and call them where they render. Source: docs/solid.md#reading-flags.

### HIGH: No `Register` augmentation

Wrong:

```tsx
/** @jsxImportSource solid-js */
import type { Accessor } from "solid-js";
import { useFlag } from "@priemskiyyy/prism-solid";

export const Composer = () => {
  const modern = useFlag("composer") as Accessor<boolean>;

  return <p>{modern() ? "New" : "Classic"}</p>;
};
```

Correct:

```ts
import type { flags } from "src/flags";

declare module "@priemskiyyy/prism-solid" {
  interface Register {
    prism: typeof flags;
  }
}
```

Without it, key-based primitives accept any string and return `JsonValue`. Add the block in a file the program includes. Source: docs/typescript.md.

### MEDIUM: Primitives outside an owner

Calling `useFlag` in an event handler or a `setTimeout` has no reactive owner, and the primitive throws "Prism primitives must run within a reactive owner." Call primitives in the component body; elsewhere, read handles at the moment of a decision. Source: docs/solid.md.

### MEDIUM: Key-based reads without a provider

Outside `PrismProvider`, `useFlag("composer")` throws. The error is a `PrismError` with the code `INVALID_CONFIGURATION`. Wrap the tree, including in tests, or pass a handle. Source: docs/solid.md#status-and-the-instance.

## Completion

- `tsc --noEmit` passes, and `useFlag("…")` autocompletes declared keys. If it accepts any string, add the `Register` block or include its file in the program.
- Search components for `createSignal(flags.flag(`, destructured `props`, and accessors called on the line that creates them: there are none. Replace each with a primitive read where it renders.
- Search for `flags.start` and `flags.dispose`: they appear only at the entry. Move any call made from a component there.
- Switch the context in the running app: it shows fallbacks or skeletons for the new context, then the new values. If old values stay on screen, a component copied a value into a signal.
