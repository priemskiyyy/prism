---
name: vue-flags
description: "Use when reading Prism feature flags in Vue 3 with
  @priemskiyyy/prism-vue: PrismProvider, the Register augmentation, useFlag
  and useFlagDetails with keys, refs, getters or handles, useFlags,
  usePrismStatus, usePrism for context switches, computed selections and
  server rendering."
metadata:
  purpose: "Teach Vue components to read Prism flags through the composables, which return computed refs that subscribe for the component's lifetime, instead of copying handle values into refs or watchers."
  type: framework
  framework: vue
  library: "@priemskiyyy/prism-vue"
  library_version: "0.1.0"
sources:
  - src/index.ts
  - priemskiyyy/prism:docs/vue.md
requires:
  - "@priemskiyyy/prism#declare-flags"
  - "@priemskiyyy/prism#prism-runtime"
---

# Prism in Vue

Read declare-flags and prism-runtime first. The runtime is created, started and disposed outside components; the composables observe it. Requires Vue 3.5+. Every composable returns a `ComputedRef` and must be called during component setup.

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

declare module "@priemskiyyy/prism-vue" {
  interface Register {
    prism: typeof flags;
  }
}
```

```ts
// src/main.ts
import { createApp } from "vue";
import App from "src/App.vue";
import { flags } from "src/flags";

flags
  .start({ context: { userId: "user-1", workspaceId: "acme" } })
  .catch(reportError);

createApp(App).mount("#app");
```

```vue
<!-- src/App.vue -->
<script setup lang="ts">
import { PrismProvider } from "@priemskiyyy/prism-vue";
import { flags } from "src/flags";
</script>

<template>
  <PrismProvider :flags="flags">
    <RouterView />
  </PrismProvider>
</template>
```

`PrismProvider` only provides the runtime; it never starts or disposes it. The `Register` block types key-based composables; declaration merging needs `interface`.

| Composable       | Returns                                        |
| ---------------- | ---------------------------------------------- |
| `useFlag`        | `ComputedRef<T>`                               |
| `useFlags`       | `ComputedRef` of every flag by declaration key |
| `useFlagDetails` | `ComputedRef<FlagDetails<T>>`                  |
| `usePrismStatus` | `ComputedRef<PrismStatus>`                     |
| `usePrism`       | `ComputedRef<Prism>`                           |

## Core Patterns

### Read flags and derive with `computed`

```vue
<script setup lang="ts">
import { computed } from "vue";
import { useFlag, useFlagDetails } from "@priemskiyyy/prism-vue";

const composer = useFlag("composer");
const uploads = useFlag("uploads");
const maxFiles = computed(() => uploads.value.maxFiles);
const details = useFlagDetails("composer");
const resolution = computed(() => details.value.resolution);
</script>

<template>
  <p v-if="resolution === 'pending'">Loading…</p>
  <p v-else-if="composer">New composer, {{ maxFiles }} files</p>
  <p v-else>Classic composer</p>
</template>
```

Values keep their references while equal, so a `computed` over one field re-runs its dependents only when that field changes. Most flags need no loading state; check `resolution === "pending"` only where the fallback would flash.

### Keys from props stay reactive

```vue
<!-- src/FlagBadge.vue -->
<script setup lang="ts">
import { useFlagDetails } from "@priemskiyyy/prism-vue";
import type { RegisteredKey } from "@priemskiyyy/prism-vue";

type FlagBadgeProps = { flagKey: RegisteredKey };

const props = defineProps<FlagBadgeProps>();
const details = useFlagDetails(() => props.flagKey);
</script>

<template>
  <span>{{ props.flagKey }}: {{ details.resolution }}</span>
</template>
```

A key can be a literal, a ref or a getter. Passing `props.flagKey` directly would bind the key once; the getter follows the prop.

### Switch the context

```vue
<!-- src/WorkspaceSwitcher.vue -->
<script setup lang="ts">
import { usePrism } from "@priemskiyyy/prism-vue";

type Session = { userId: string; workspaceId: string };

type WorkspaceSwitcherProps = { session: Session };

const props = defineProps<WorkspaceSwitcherProps>();
const flags = usePrism();

const switchTo = (workspaceId: string) => {
  flags.value.context({ ...props.session, workspaceId }).catch(reportError);
};
</script>

<template>
  <button type="button" @click="switchTo('globex')">Globex</button>
</template>
```

Pass the whole context. Every flag resets to its fallback and reads again.

### Every flag at once

`useFlags()` returns a computed ref of every flag: `flags.value.composer` in script, `flags.composer` in the template. Unlike the React hook, it changes when any flag changes, so prefer `useFlag` in components that read one or two flags.

### Status and other runtimes

`usePrismStatus()` returns `{ state, refreshing, error? }`; `usePrismStatus(otherFlags)` reads a runtime you pass. Handles work without the provider: `useFlag(flags.flag("composer"))`, or `useFlag(() => props.handle)`.

## Common Mistakes

### HIGH: Copying a value into a ref

Wrong:

```ts
import { onUnmounted, ref } from "vue";
import { flags } from "src/flags";

const composer = ref(flags.flag("composer").get());
const stop = flags.flag("composer").subscribe((value) => {
  composer.value = value;
});

onUnmounted(stop);
```

Correct:

```ts
import { useFlag } from "@priemskiyyy/prism-vue";

const composer = useFlag("composer");
```

The composable subscribes on mount, unsubscribes on unmount and reads the snapshot without subscribing during server rendering. Source: docs/vue.md#behavior.

### HIGH: Calling composables outside setup

Composables use injection and lifecycle hooks, so calling `useFlag` in an event handler, a `watch` callback or a plain module fails or leaks. Call them at the top of `setup`; outside components, read handles (`flags.flag(key).get()`) at the moment of a decision. Source: docs/vue.md.

### HIGH: No `Register` augmentation

Without it, key-based composables accept any string and return `JsonValue`. Add the `declare module "@priemskiyyy/prism-vue"` block in a file the program includes. Source: docs/typescript.md.

### MEDIUM: Starting or disposing in a component

`onMounted(() => flags.start(...))` and `onUnmounted(() => flags.dispose())` tie the runtime to one component. Start in `main.ts`; dispose only when the application itself goes away. Source: docs/vue.md#setup.

### MEDIUM: Key-based reads without a provider

Outside `PrismProvider`, `useFlag("composer")` throws `PrismError` `INVALID_CONFIGURATION`. Wrap the tree, including in component tests, or pass a handle. Source: docs/vue.md.

## Completion

- `vue-tsc --noEmit` passes and `useFlag("…")` autocompletes declared keys.
- No component copies flag values into refs or starts or disposes the module runtime.
- A context switch shows fallbacks or skeletons for the new context, then the new values.
