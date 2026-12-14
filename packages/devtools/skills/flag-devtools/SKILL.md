---
name: flag-devtools
description: "Use when adding a panel to inspect and override Prism feature
  flags during development with @priemskiyyy/prism-devtools: the floating
  inspector in React or any framework, a TanStack Devtools plugin, an
  inspector embedded in your own page, testing a variant locally, and
  keeping the panel out of production. Not for overrides in tests
  (test-flags) or overrides in code (prism-runtime)."
metadata:
  purpose: "Teach how to inspect and override Prism flags during development through the devtools panel or a TanStack Devtools plugin, instead of hand-written debug UIs, console overrides or editing provider flags."
  type: core
  library: "@priemskiyyy/prism-devtools"
  library_version: "0.1.0"
sources:
  - src/index.ts
  - src/react.tsx
  - priemskiyyy/prism:docs/devtools.md
requires:
  - "@priemskiyyy/prism#prism-runtime"
---

# Prism devtools

Read prism-runtime first. The panel shows each flag live:

- value, resolution and variant;
- provider key;
- error.

It overrides flags through the same schema check as `handle.override`, records a timeline and refreshes the runtime. It reads only the public runtime API and renders into a shadow root.

## Rules

- Render or mount the panel only behind a build-time development check (Setup).
- Pass the same `definitions` the runtime was created with (Setup).
- Use the TanStack plugin when the app has TanStack Devtools, and the floating panel otherwise (Add the panel to TanStack Devtools).
- Override flags in the panel to test a variant, never in the provider (Changing provider flags to test a variant locally).
- Unmount the panel before disposing or replacing the runtime (Mount the panel in any framework).

## Setup

```sh
pnpm add -D @priemskiyyy/prism-devtools
```

```tsx
/// <reference types="vite/client" />
import { PrismDevtools } from "@priemskiyyy/prism-devtools/react";
import { definitions, flags } from "src/flags";

export const Devtools = () =>
  import.meta.env.DEV ? (
    <PrismDevtools flags={flags} definitions={definitions} />
  ) : null;
```

- `definitions` is the object passed as `flags` to `new Prism`. The panel takes the schemas from it to validate overrides.
- The package has no side effects, so a bundler drops it from production builds when every use sits behind a build-time constant.
- In Vite that constant is `import.meta.env.DEV`, typed by the `vite/client` reference a Vite app already has. Elsewhere, use `process.env.NODE_ENV !== "production"`.

## Core Patterns

### Mount the panel in any framework

Use this in Vue, Solid, Svelte or plain pages: mount from the entry file.

```ts
import { PrismDevtools } from "@priemskiyyy/prism-devtools";
import { definitions, flags } from "src/flags";

const devtools = new PrismDevtools({ flags, definitions });

devtools.mount(document.body);

export const unmountDevtools = () => {
  devtools.unmount();
};
```

- `unmount()` removes the panel and releases every override it made.
- Call it before disposing or replacing the runtime.

### Add the panel to TanStack Devtools

Use this when the app already renders TanStack Devtools.

```tsx
import { TanStackDevtools } from "@tanstack/react-devtools";
import { prismDevtoolsPlugin } from "@priemskiyyy/prism-devtools/react";
import { definitions, flags } from "src/flags";

export const Devtools = () => (
  <TanStackDevtools
    plugins={[
      { ...prismDevtoolsPlugin({ flags, definitions }), defaultOpen: true },
    ]}
  />
);
```

- The plugin renders the inspector in a TanStack pane, and follows the shell's light or dark theme.
- Creating it inline is fine: a plugin created again for the same runtime reuses its panel, overrides and timeline.
- Without React, pass `prismDevtoolsPlugin` from the main entry to `new TanStackDevtoolsCore({ plugins: [...] })`.
- Closing the tab unmounts the inspector and releases its overrides.

### Embed the inspector in your own page

Use this for an internal flags page.

```tsx
import { PrismDevtoolsPanel } from "@priemskiyyy/prism-devtools/react";
import { definitions, flags } from "src/flags";

export const FlagsPage = () => (
  <section style={{ height: 480 }}>
    <PrismDevtoolsPanel flags={flags} definitions={definitions} theme="dark" />
  </section>
);
```

- The panel fills its container, and has no launcher, docking or close button.
- Without `theme`, it follows the system preference.
- Outside React, call `new PrismDevtoolsPanel({ flags, definitions }).mount(element, { theme })`.

## Common Mistakes

### CRITICAL: Shipping the panel to customers

Wrong:

```tsx
import { PrismDevtools } from "@priemskiyyy/prism-devtools/react";
import { definitions, flags } from "src/flags";

export const Devtools = () => (
  <PrismDevtools flags={flags} definitions={definitions} />
);
```

Correct:

```tsx
/// <reference types="vite/client" />
import { PrismDevtools } from "@priemskiyyy/prism-devtools/react";
import { definitions, flags } from "src/flags";

export const Devtools = () =>
  import.meta.env.DEV ? (
    <PrismDevtools flags={flags} definitions={definitions} />
  ) : null;
```

An unconditional `<PrismDevtools />` lets anyone override flags in their browser, including flags that gate unfinished features. Render it behind `import.meta.env.DEV`, or your bundler's equivalent, or behind a staff-only check with a dynamic `import()`. Source: docs/devtools.md#in-production.

### HIGH: A hand-written flag debug UI

Wrong:

```tsx
import { flags } from "src/flags";

export const FlagSettings = () => (
  <button type="button" onClick={() => flags.flag("composer").override(true)}>
    Force the new composer
  </button>
);
```

Correct:

```tsx
/// <reference types="vite/client" />
import { PrismDevtools } from "@priemskiyyy/prism-devtools/react";
import { definitions, flags } from "src/flags";

export const Devtools = () =>
  import.meta.env.DEV ? (
    <PrismDevtools flags={flags} definitions={definitions} />
  ) : null;
```

Agents often build a settings page that calls `handle.override` per flag, or log values to the console. The panel already lists every flag with resolution and error, validates overrides against the schema, and releases them on unmount. Add the panel or the TanStack plugin instead. Source: docs/devtools.md#what-it-shows.

### HIGH: Changing provider flags to test a variant locally

Wrong:

```text
In the LaunchDarkly or PostHog dashboard, turn on "new-composer" to see the new composer.
```

Correct:

```text
In the Prism devtools panel, override "composer" to true, then press "release all".
```

Toggling a LaunchDarkly or PostHog flag to see a state changes it for every user in that environment. Override in the panel instead: the override stays in this page. It is released with "release all", by `unmount()` or by closing the TanStack tab. Hiding the floating panel keeps it. Source: docs/devtools.md#what-it-shows.

### MEDIUM: Two inspectors for one runtime

The floating `PrismDevtools` next to the TanStack plugin shows the same runtime twice with separate override lists. Use the plugin when the app has TanStack Devtools, the floating panel otherwise. Source: docs/devtools.md#tanstack-devtools.

### MEDIUM: Never unmounting outside React

With the class API, replacing the runtime (hot reload, a context-specific runtime) without `devtools.unmount()` leaves a panel bound to the old runtime and its overrides installed. Unmount before disposing, then mount a new panel for the new runtime. Source: docs/devtools.md#any-framework.

## Completion

- The panel opens in development, and lists every declared flag with `resolved` once the provider answers. A flag that stays `pending` or `missing` points at the runtime or the provider key, not at the panel.
- Search the built production assets for `prism-devtools`: there is no match. A match means a use sits outside the build-time check; move it behind one.
- Set an override in the panel: the page changes, and the change disappears after "release all" or `unmount()`. If it stays, the panel was mounted twice or never unmounted.
