---
name: svelte-flags
description: "Use when reading feature flags in Svelte 5 components with
  @priemskiyyy/prism-svelte: setting the runtime for a component tree,
  typing flag keys, rendering a flag or one field of it with $store syntax,
  showing a loading state while flags load, taking a flag key from a prop,
  switching the user or workspace, or showing a retry button. Not for
  creating or starting the runtime (prism-runtime) or testing components
  (test-flags)."
metadata:
  purpose: "Teach Svelte components to read Prism flags through the binding's lazy readable stores and $store syntax, instead of copying handle values into state or subscribing by hand."
  type: framework
  framework: svelte
  library: "@priemskiyyy/prism-svelte"
  library_version: "0.1.1"
sources:
  - src/index.ts
  - priemskiyyy/prism:docs/svelte.md
requires:
  - "@priemskiyyy/prism#declare-flags"
  - "@priemskiyyy/prism#prism-runtime"
---

# Prism in Svelte

Read declare-flags and prism-runtime first. The runtime is created, started and disposed outside components; the stores observe it. Requires Svelte 5. The stores work in runes mode and in legacy components.

## Rules

- Call `setPrism(() => flags)` in the owning component, and start the runtime outside components (Setup).
- Create stores at the top of the script and read them with `$store` (Read flags with `$store` syntax).
- Derive a store from a handle with `$derived` when the key comes from a prop (Follow a key that comes from a prop).
- Keep key-based stores out of modules and event handlers; use handles there (Key-based stores in modules or handlers).
- React to a status or value change with `subscribe` at the entry, never with `$effect` (Reacting to a value with `$effect`).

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

flags
  .start({ context: { userId: "user-1", workspaceId: "acme" } })
  .catch(reportError);

declare module "@priemskiyyy/prism-svelte" {
  interface Register {
    prism: typeof flags;
  }
}
```

```svelte
<!-- src/App.svelte -->
<script lang="ts">
  import { setPrism } from "@priemskiyyy/prism-svelte";
  import Inbox from "src/Inbox.svelte";
  import { flags } from "src/flags";

  setPrism(() => flags);
</script>

<Inbox />
```

- `setPrism` uses Svelte's context, so call it while the owning component initializes.
- It takes a getter. When the runtime comes from a prop, `setPrism(() => runtime)` follows the prop.
- It never starts or disposes the runtime.

| Export             | Returns                                 |
| ------------------ | --------------------------------------- |
| `setPrism`         | Sets the runtime for child components   |
| `getPrism`         | The runtime set above                   |
| `flagStore`        | `Readable<T>`, or `Readable<Selection>` |
| `flagsStore`       | Every flag's value, or a selection      |
| `flagDetailsStore` | `Readable<FlagDetails<T>>`              |
| `prismStatusStore` | `Readable<PrismStatus>`                 |

## Core Patterns

### Read flags with `$store` syntax

Use this in any component that renders flags.

```svelte
<script lang="ts">
  import { flagDetailsStore, flagStore } from "@priemskiyyy/prism-svelte";

  const modern = flagStore("composer");
  const maxFiles = flagStore("uploads", (uploads) => uploads.maxFiles);
  const isPending = flagDetailsStore(
    "composer",
    (details) => details.resolution === "pending",
  );
</script>

{#if $isPending}
  <p>Loading…</p>
{:else if $modern}
  <p>New composer, {$maxFiles} files</p>
{:else}
  <p>Classic composer</p>
{/if}
```

- Create stores at the top of the script, while the component initializes.
- Stores are lazy: nothing subscribes until `$store` reads them, and the subscription ends when the component is destroyed.
- A selector makes the store notify only when the selection changes.

### Follow a key that comes from a prop

Use this for generic components, such as a badge that shows any flag.

```svelte
<!-- src/FlagBadge.svelte -->
<script lang="ts">
  import { flagDetailsStore, getPrism } from "@priemskiyyy/prism-svelte";
  import type { RegisteredKey } from "@priemskiyyy/prism-svelte";

  type FlagBadgeProps = { flagKey: RegisteredKey };

  let { flagKey }: FlagBadgeProps = $props();

  const flags = getPrism();
  const details = $derived(flagDetailsStore(flags.flag(flagKey)));
</script>

<span>{flagKey}: {$details.resolution}</span>
```

- A store is bound to its key when created.
- Read the runtime once with `getPrism()`, and derive the store from a handle so it follows the prop.

### Read every flag at once

Use `flagsStore` when a component needs most of the flags, or a value computed from several.

```svelte
<script lang="ts">
  import { flagsStore } from "@priemskiyyy/prism-svelte";

  const flags = flagsStore();
  const isMultiUpload = flagsStore(
    ({ composer, uploads }) => composer && uploads.maxFiles > 1,
  );
</script>

{#if $isMultiUpload}
  <p>Attach up to {$flags.uploads.maxFiles} files</p>
{/if}
```

- `flagsStore()` holds every flag by declaration key, read as `$flags.composer`.
- Combine flags with a selector, and not with `derived([first, second], ...)`: that runs once for each store, so for a moment it pairs one flag of the new context with one of the old.
- It notifies when any flag changes. Pass a selector to notify only when the selection does.

### Show a retry button when flags fail to load

Use the status store to render from the runtime's status.

```svelte
<script lang="ts">
  import { getPrism, prismStatusStore } from "@priemskiyyy/prism-svelte";

  const isFailed = prismStatusStore((status) => status.state === "error");
  const flags = getPrism();
</script>

{#if $isFailed}
  <button onclick={() => flags.refresh().catch(reportError)}>Retry</button>
{/if}
```

- `prismStatusStore(otherFlags)` reads another runtime.
- Handles work without context: `flagStore(flags.flag("composer"))`.

### Switch the context

Use this in the handler of a workspace or account switcher.

```svelte
<!-- src/WorkspaceSwitcher.svelte -->
<script lang="ts">
  import { getPrism } from "@priemskiyyy/prism-svelte";

  type Session = { userId: string; workspaceId: string };

  type WorkspaceSwitcherProps = { session: Session };

  let { session }: WorkspaceSwitcherProps = $props();

  const flags = getPrism();

  const switchTo = (workspaceId: string) => {
    flags.context({ ...session, workspaceId }).catch(reportError);
  };
</script>

<button type="button" onclick={() => switchTo("globex")}>Globex</button>
```

- `flags.context({ ...session, workspaceId })` switches the whole context. Every flag resets to its fallback and reads again.
- A switch resets flags, not component state. Wrap a subtree in `{#key workspaceId}` when its state belongs to one workspace.

## Common Mistakes

### HIGH: Copying a value into state

Wrong:

```svelte
<script lang="ts">
  import { flags } from "src/flags";

  let modern = $state(flags.flag("composer").get());

  $effect(() =>
    flags.flag("composer").subscribe((value) => {
      modern = value;
    }),
  );
</script>

<p>{modern ? "New" : "Classic"}</p>
```

Correct:

```svelte
<script lang="ts">
  import { flagStore } from "@priemskiyyy/prism-svelte";

  const modern = flagStore("composer");
</script>

<p>{$modern ? "New" : "Classic"}</p>
```

The store subscribes lazily and unsubscribes with the component. During server rendering, the subscription lasts for the render and the renderer releases it. Source: docs/svelte.md#reading-flags.

### HIGH: Reacting to a value with `$effect`

Wrong:

```svelte
<script lang="ts">
  import { prismStatusStore } from "@priemskiyyy/prism-svelte";

  const status = prismStatusStore();

  $effect(() => {
    if ($status.error !== undefined) {
      reportError($status.error);
    }
  });
</script>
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

The effect runs once per mounted component and stops when that component is destroyed. App-wide reactions, such as retries, logging and analytics, subscribe once at the entry with `flags.status.subscribe` or a handle's `subscribe`. Stores are for rendering. Source: docs/runtime.md#handles.

### HIGH: Key-based stores in modules or handlers

Wrong:

```ts
// src/stores.ts
import { flagStore } from "@priemskiyyy/prism-svelte";

export const composer = flagStore("composer");
```

Correct:

```ts
// src/stores.ts
import { flagStore } from "@priemskiyyy/prism-svelte";
import { flags } from "src/flags";

export const composer = flagStore(flags.flag("composer"));
```

A key-based store reads the runtime from the context `setPrism` set. That context exists only while a component initializes, so the first module throws on import. A store made from a handle needs no context and can live in a module of a client-only app. In event handlers, read `flags.flag(key).get()` on a runtime captured with `getPrism()` during initialization. Source: docs/svelte.md#reading-flags.

### HIGH: No `Register` augmentation

Wrong:

```svelte
<script lang="ts">
  import type { Readable } from "svelte/store";
  import { flagStore } from "@priemskiyyy/prism-svelte";

  const modern = flagStore("composer") as Readable<boolean>;
</script>

<p>{$modern ? "New" : "Classic"}</p>
```

Correct:

```ts
import type { flags } from "src/flags";

declare module "@priemskiyyy/prism-svelte" {
  interface Register {
    prism: typeof flags;
  }
}
```

Without it, key-based stores accept any string and hold `JsonValue`. Add the block in a file the program includes. Source: docs/typescript.md.

### MEDIUM: A store bound to a stale prop key

`const details = flagDetailsStore(flagKey)` with `flagKey` from `$props()` keeps reading the first key. Derive it from a handle with `$derived`, as in Follow a key that comes from a prop. Source: docs/svelte.md#keys-from-props.

### MEDIUM: Key-based reads without `setPrism` above

They throw `PrismError` `INVALID_CONFIGURATION`. Call `setPrism` in the owning component, including in component tests, or pass a handle. Source: docs/svelte.md#status-and-the-instance.

## Completion

- `svelte-check` passes, and `flagStore("…")` autocompletes declared keys. If it accepts any string, add the `Register` block or include its file in the program.
- Search components for `$state(flags.flag(`, handle `.subscribe(` calls and `$effect` blocks that read a Prism store: there are none. Replace each with a store read, or with a subscription at the entry.
- Switch the context in the running app: it shows fallbacks or skeletons for the new context, then the new values. If old values stay on screen, a component copied a value into `$state`.
