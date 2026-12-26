---
name: vue-flags
description: "Use when reading feature flags in Vue 3 components with
  @priemskiyyy/prism-vue: setting up the provider and typed flag keys,
  rendering a flag or a value computed from it, showing a loading state
  while flags load, taking a flag key from a prop, switching the user or
  workspace from a component, or showing a retry button. Not for creating
  or starting the runtime (prism-runtime) or testing components
  (test-flags)."
metadata:
  purpose: "Teach Vue components to read Prism flags through the composables, which return computed refs that subscribe for the component's lifetime, instead of copying handle values into refs or watchers."
  type: framework
  framework: vue
  library: "@priemskiyyy/prism-vue"
  library_version: "0.1.1"
sources:
  - src/index.ts
  - priemskiyyy/prism:docs/vue.md
requires:
  - "@priemskiyyy/prism#declare-flags"
  - "@priemskiyyy/prism#prism-runtime"
---

# Prism in Vue

Read declare-flags and prism-runtime first. The runtime is created, started and disposed outside components; the composables observe it. Requires Vue 3.5+. Every composable returns a `ComputedRef` and must be called during component setup.

## Rules

- Start the runtime in `main.ts` and wrap the app in `PrismProvider` (Setup).
- Call composables at the top of `<script setup>`, and derive with `computed` (Read flags and derive with `computed`).
- Pass a key that comes from a prop as a getter, `() => props.flagKey` (Keys from props stay reactive).
- Prefer `useFlag` over `useFlags` when a component reads one or two flags (Read every flag at once).
- React to a status or value change with `subscribe` at the entry, never with a watcher (Reacting to a value with a watcher).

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

- `PrismProvider` only provides the runtime. It never starts or disposes it.
- The `Register` block types key-based composables. Declaration merging needs `interface`.

| Composable       | Returns                                        |
| ---------------- | ---------------------------------------------- |
| `useFlag`        | `ComputedRef<T>`                               |
| `useFlags`       | `ComputedRef` of every flag by declaration key |
| `useFlagDetails` | `ComputedRef<FlagDetails<T>>`                  |
| `usePrismStatus` | `ComputedRef<PrismStatus>`                     |
| `usePrism`       | `ComputedRef<Prism>`                           |

## Core Patterns

### Read flags and derive with `computed`

Use this in any component that renders flags.

```vue
<script setup lang="ts">
import { computed } from "vue";
import { useFlag, useFlagDetails } from "@priemskiyyy/prism-vue";

const composer = useFlag("composer");
const uploads = useFlag("uploads");
const maxFiles = computed(() => uploads.value.maxFiles);
const details = useFlagDetails("composer");
const isPending = computed(() => details.value.resolution === "pending");
</script>

<template>
  <p v-if="isPending">Loading…</p>
  <p v-else-if="composer">New composer, {{ maxFiles }} files</p>
  <p v-else>Classic composer</p>
</template>
```

- Values keep their references while equal, so a `computed` over one field re-runs its dependents only when that field changes.
- Most flags need no loading state. Check `resolution === "pending"` only where the fallback would flash.

### Keys from props stay reactive

Use a getter when the flag key comes from a prop.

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

- A key can be a literal, a ref or a getter.
- Passing `props.flagKey` directly would bind the key once; the getter follows the prop.

### Switch the context

Use this in the handler of a workspace or account switcher.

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

- Pass the whole context. Every flag resets to its fallback and reads again.

### Read every flag at once

Use `useFlags` only when a component needs most of the flags, or when a watcher with `flush: "sync"` compares several.

```vue
<script setup lang="ts">
import { useFlags } from "@priemskiyyy/prism-vue";

const flags = useFlags();
</script>

<template>
  <p v-if="flags.composer">Attach up to {{ flags.uploads.maxFiles }} files</p>
</template>
```

- Read `flags.value.composer` in script and `flags.composer` in the template.
- Unlike the React hook, it changes when any flag changes, so prefer `useFlag` in components that read one or two flags.

### Show a retry button when flags fail to load

Use the status composable to render from the runtime's status.

```vue
<script setup lang="ts">
import { computed } from "vue";
import { usePrism, usePrismStatus } from "@priemskiyyy/prism-vue";

const status = usePrismStatus();
const isFailed = computed(() => status.value.state === "error");
const flags = usePrism();

const retry = () => {
  flags.value.refresh().catch(reportError);
};
</script>

<template>
  <button v-if="isFailed" type="button" @click="retry">Retry</button>
</template>
```

- `usePrismStatus()` returns `{ state, refreshing, error? }`. `usePrismStatus(otherFlags)` reads a runtime you pass.
- Handles work without the provider: `useFlag(flags.flag("composer"))`, or `useFlag(() => props.handle)`.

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

The composable subscribes on mount and unsubscribes on unmount. During server rendering it reads the snapshot without subscribing. Source: docs/vue.md#behavior.

### HIGH: Reacting to a value with a watcher

Wrong:

```vue
<script setup lang="ts">
import { watch } from "vue";
import { usePrismStatus } from "@priemskiyyy/prism-vue";

const status = usePrismStatus();

watch(status, (next) => {
  if (next.error !== undefined) {
    reportError(next.error);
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

The watcher runs once per mounted component and stops when that component unmounts. App-wide reactions, such as retries, logging and analytics, subscribe once at the entry with `flags.status.subscribe` or a handle's `subscribe`. Composables are for rendering. Source: docs/runtime.md#handles.

### HIGH: Calling composables outside setup

Wrong:

```ts
import { useFlag } from "@priemskiyyy/prism-vue";

export const uploadLimit = () => useFlag("uploads").value.maxFiles;
```

Correct:

```ts
import { flags } from "src/flags";

export const uploadLimit = () => flags.flag("uploads").get().maxFiles;
```

Composables use injection and lifecycle hooks. Calling `useFlag` in an event handler, a `watch` callback or a plain module fails or leaks. Call them at the top of `setup`; outside components, read handles at the moment of a decision. Source: docs/vue.md.

### HIGH: No `Register` augmentation

Wrong:

```ts
import type { ComputedRef } from "vue";
import { useFlag } from "@priemskiyyy/prism-vue";

const composer = useFlag("composer") as ComputedRef<boolean>;
```

Correct:

```ts
import type { flags } from "src/flags";

declare module "@priemskiyyy/prism-vue" {
  interface Register {
    prism: typeof flags;
  }
}
```

Without it, key-based composables accept any string and return `JsonValue`. Add the block in a file the program includes. Source: docs/typescript.md.

### MEDIUM: Starting or disposing in a component

`onMounted(() => flags.start(...))` and `onUnmounted(() => flags.dispose())` tie the runtime to one component. Start in `main.ts`, and dispose only when the application itself goes away. Source: docs/vue.md#setup.

### MEDIUM: Key-based reads without a provider

Outside `PrismProvider`, `useFlag("composer")` throws. The error is a `PrismError` with the code `INVALID_CONFIGURATION`. Wrap the tree, including in component tests, or pass a handle. Source: docs/vue.md.

## Completion

- `vue-tsc --noEmit` passes, and `useFlag("…")` autocompletes declared keys. If it accepts any string, add the `Register` block or include its file in the program.
- Search components for `ref(flags.flag(`, handle `.subscribe(` calls and `watch(` on a composable result: there are none. Replace each with a composable, or with a subscription at the entry.
- Switch the context in the running app: it shows fallbacks or skeletons for the new context, then the new values. If old values stay on screen, a component copied a value into a ref.
