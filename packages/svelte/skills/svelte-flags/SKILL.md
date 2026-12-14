---
name: svelte-flags
description: "Use when reading Prism feature flags in Svelte 5 with
  @priemskiyyy/prism-svelte: setPrism and getPrism, the Register
  augmentation, flagStore, flagsStore and flagDetailsStore with keys,
  handles and selectors, prismStatusStore, keys from props and keyed blocks
  per context."
metadata:
  purpose: "Teach Svelte components to read Prism flags through the binding's lazy readable stores and $store syntax, instead of copying handle values into state or subscribing by hand."
  type: framework
  framework: svelte
  library: "@priemskiyyy/prism-svelte"
  library_version: "0.1.0"
sources:
  - src/index.ts
  - priemskiyyy/prism:docs/svelte.md
requires:
  - "@priemskiyyy/prism#declare-flags"
  - "@priemskiyyy/prism#prism-runtime"
---

# Prism in Svelte

Read declare-flags and prism-runtime first. The runtime is created, started and disposed outside components; the stores observe it. Requires Svelte 5; the stores work in runes mode and in legacy components.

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

`setPrism` uses Svelte's context, so call it while the owning component initializes. It takes a getter: when the runtime comes from a prop, `setPrism(() => runtime)` follows the prop. It never starts or disposes the runtime.

| Export             | Returns                                 |
| ------------------ | --------------------------------------- |
| `setPrism`         | sets the runtime for child components   |
| `getPrism`         | the runtime set above                   |
| `flagStore`        | `Readable<T>`, or `Readable<Selection>` |
| `flagsStore`       | every flag's value, or a selection      |
| `flagDetailsStore` | `Readable<FlagDetails<T>>`              |
| `prismStatusStore` | `Readable<PrismStatus>`                 |

## Core Patterns

### Read flags with `$store` syntax

```svelte
<script lang="ts">
  import { flagDetailsStore, flagStore } from "@priemskiyyy/prism-svelte";

  const modern = flagStore("composer");
  const maxFiles = flagStore("uploads", (uploads) => uploads.maxFiles);
  const composer = flagDetailsStore("composer");
</script>

{#if $composer.resolution === "pending"}
  <p>Loading…</p>
{:else if $modern}
  <p>New composer, {$maxFiles} files</p>
{:else}
  <p>Classic composer</p>
{/if}
```

Create stores at the top of the script, while the component initializes. Stores are lazy: nothing subscribes until `$store` reads them, and the subscription ends when the component is destroyed. A selector makes the store notify only when the selection changes.

### Keys from props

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

A store is bound to its key when created. Read the runtime once with `getPrism()` and derive the store from a handle, so it follows the prop.

### Every flag at once

`flagsStore()` holds every flag by declaration key: `$flags.composer`. It notifies when any flag changes; pass a selector, such as `flagsStore(({ composer, uploads }) => composer && uploads.maxFiles > 1)`, to notify only when the selection does.

### Status, retry and context switches

```svelte
<script lang="ts">
  import { getPrism, prismStatusStore } from "@priemskiyyy/prism-svelte";

  const status = prismStatusStore();
  const flags = getPrism();
</script>

{#if $status.state === "error"}
  <button onclick={() => flags.refresh().catch(reportError)}>Retry</button>
{/if}
```

`flags.context({ ...session, workspaceId })` switches the whole context; every flag resets to its fallback and reads again. A switch resets flags, not component state: wrap a subtree in `{#key workspaceId}` when its state belongs to one workspace. `prismStatusStore(otherFlags)` reads another runtime, and handles work without context: `flagStore(flags.flag("composer"))`.

## Common Mistakes

### HIGH: Copying a value into state

Wrong:

```svelte no-check
<script lang="ts">
  import { flags } from "src/flags";

  let modern = $state(flags.flag("composer").get());

  $effect(() => flags.flag("composer").subscribe((value) => (modern = value)));
</script>
```

Correct:

```svelte no-check
<script lang="ts">
  import { flagStore } from "@priemskiyyy/prism-svelte";

  const modern = flagStore("composer");
</script>

<p>{$modern ? "New" : "Classic"}</p>
```

The store subscribes lazily and unsubscribes with the component; during server rendering the subscription lasts for the render and the renderer releases it. Source: docs/svelte.md#reading-flags.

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

A key-based store reads the runtime from the context `setPrism` set, which exists only while a component initializes, so the first module throws on import. A store made from a handle needs no context and can live in a module of a client-only app. In event handlers, read `flags.flag(key).get()` on a runtime captured with `getPrism()` during initialization. Source: docs/svelte.md#reading-flags.

### HIGH: No `Register` augmentation

Without it, key-based stores accept any string and hold `JsonValue`. Add the `declare module "@priemskiyyy/prism-svelte"` block. Source: docs/typescript.md.

### MEDIUM: A store bound to a stale prop key

`const details = flagDetailsStore(flagKey)` with `flagKey` from `$props()` keeps reading the first key. Derive it from a handle with `$derived`, as in Keys from props. Source: docs/svelte.md#keys-from-props.

### MEDIUM: Key-based reads without `setPrism` above

They throw `PrismError` `INVALID_CONFIGURATION`. Call `setPrism` in the owning component, including in component tests, or pass a handle. Source: docs/svelte.md#status-and-the-instance.

## Completion

- `svelte-check` passes and `flagStore("…")` autocompletes declared keys.
- Components read flags through stores and `$store`, never by copying handle values into `$state`.
- A context switch shows fallbacks or skeletons for the new context, then the new values.
