---
name: solid-flags
description: "Use when reading Prism feature flags in Solid with
  @priemskiyyy/prism-solid: PrismProvider, the Register augmentation,
  useFlag and useFlagDetails with keys, accessors or handles, useFlags,
  usePrismStatus, usePrism for context switches, createMemo selections and
  keyed resets per context."
metadata:
  purpose: "Teach Solid components to read Prism flags through the primitives, which return accessors bound to the owner's lifetime, instead of copying handle values into signals."
  type: framework
  framework: solid
  library: "@priemskiyyy/prism-solid"
  library_version: "0.1.0"
sources:
  - src/index.ts
  - priemskiyyy/prism:docs/solid.md
requires:
  - "@priemskiyyy/prism#declare-flags"
  - "@priemskiyyy/prism#prism-runtime"
---

# Prism in Solid

Read declare-flags and prism-runtime first. The runtime is created, started and disposed outside components; the primitives observe it. Requires Solid 1.8+. Every primitive returns an `Accessor` and must run under a reactive owner, such as a component.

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

`PrismProvider` only provides the runtime; it never starts or disposes it. The examples carry `/** @jsxImportSource solid-js */` so they type-check outside a Solid project; a Solid project sets `"jsxImportSource": "solid-js"` in its tsconfig and needs no pragma. The `Register` block types key-based primitives; declaration merging needs `interface`.

| Primitive        | Returns                                     |
| ---------------- | ------------------------------------------- |
| `useFlag`        | `Accessor<T>`                               |
| `useFlags`       | `Accessor` of every flag by declaration key |
| `useFlagDetails` | `Accessor<FlagDetails<T>>`                  |
| `usePrismStatus` | `Accessor<PrismStatus>`                     |
| `usePrism`       | `Accessor<Prism>`                           |

## Core Patterns

### Read flags and derive with `createMemo`

```tsx
/** @jsxImportSource solid-js */
import { Match, Switch, createMemo } from "solid-js";
import { useFlag, useFlagDetails } from "@priemskiyyy/prism-solid";

export const Composer = () => {
  const modern = useFlag("composer");
  const uploads = useFlag("uploads");
  const maxFiles = createMemo(() => uploads().maxFiles);
  const details = useFlagDetails("composer");

  return (
    <Switch fallback={<p>Classic composer</p>}>
      <Match when={details().resolution === "pending"}>
        <p>Loading…</p>
      </Match>
      <Match when={modern()}>
        <p>New composer, {maxFiles()} files</p>
      </Match>
    </Switch>
  );
};
```

Call accessors inside JSX or memos so Solid tracks them. Values keep their references while equal, so a memo over one field notifies only when that field changes.

### Keys from props stay reactive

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

A key can be a literal or an accessor. Passing `props.flagKey` directly reads the prop once; the accessor follows it.

### Switch the context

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

Pass the whole context. Every flag resets to its fallback and reads again. A context switch resets flags, not component state: key a subtree on the workspace when its local state belongs to one workspace, with `<Show when={workspaceId()} keyed>{(id) => <WorkspaceView workspaceId={id} />}</Show>`.

### Every flag at once

`useFlags()` returns an accessor of every flag: `flags().composer`. It notifies when any flag changes; wrap a read in `createMemo` to notify only when that flag does, or use `useFlag`.

### Status and other runtimes

`usePrismStatus()` returns `{ state, refreshing, error? }`; `usePrismStatus(() => otherFlags)` reads another runtime. Handles work without the provider: `useFlag(flags.flag("composer"))`.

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

The primitive subscribes under the owner, cleans up with it and reads the snapshot without subscribing during server rendering. Source: docs/solid.md.

### HIGH: Destructuring props or reading accessors once

`const { flagKey } = props` or `const value = useFlag("composer")()` at the top of a component reads once and never updates. Keep accessors as functions and call them where they render. Source: docs/solid.md#reading-flags.

### HIGH: No `Register` augmentation

Without it, key-based primitives accept any string and return `JsonValue`. Add the `declare module "@priemskiyyy/prism-solid"` block. Source: docs/typescript.md.

### MEDIUM: Primitives outside an owner

Calling `useFlag` in an event handler or a `setTimeout` has no reactive owner, and the primitive throws "Prism primitives must run within a reactive owner." Call primitives in the component body; read handles at the moment of a decision elsewhere. Source: docs/solid.md.

### MEDIUM: Key-based reads without a provider

Outside `PrismProvider`, `useFlag("composer")` throws `PrismError` `INVALID_CONFIGURATION`. Wrap the tree, including in tests, or pass a handle. Source: docs/solid.md#status-and-the-instance.

## Completion

- `tsc --noEmit` passes and `useFlag("…")` autocompletes declared keys.
- No component copies flag values into signals or starts or disposes the module runtime.
- A context switch shows fallbacks or skeletons for the new context, then the new values.
