---
name: declare-flags
description: "Use when declaring feature flags with Prism (@priemskiyyy/prism):
  flag(schema, { fallback, key }), choosing safe fallbacks, mapping provider
  keys, Zod, Valibot, ArkType or Effect schemas, JSON-only values,
  transforms, a shared definitions module, or deriving flag types with
  FlagKey and InferFlag. Not for reading flags in components (the framework
  skills) or the runtime lifecycle (prism-runtime)."
metadata:
  purpose: "Teach how to declare every flag an application reads as a schema plus a fallback, so value types, provider keys and invalid provider data are handled by Prism instead of by hand-written types and checks."
  type: core
  library: "@priemskiyyy/prism"
  library_version: "0.1.0"
sources:
  - src/flag.ts
  - priemskiyyy/prism:docs/flags.md
  - priemskiyyy/prism:docs/schemas.md
  - priemskiyyy/prism:docs/typescript.md
---

# Declaring Prism flags

A flag is a schema and a fallback. The schema is the only place a flag's type is written: handles, hooks, overrides and fallbacks all infer from it, and provider values that fail it never reach a component.

## Setup

```ts
// src/flags/definitions.ts
import { flag } from "@priemskiyyy/prism";
import type { FlagDefinitions } from "@priemskiyyy/prism";
import { z } from "zod";

export const definitions = {
  composer: flag(z.boolean(), { fallback: false, key: "new-composer" }),
  layout: flag(z.enum(["classic", "split"]), { fallback: "classic" }),
  uploads: flag(
    z.object({
      maxFiles: z.number().int().min(1).max(20),
      maxMegabytes: z.number().positive(),
    }),
    { fallback: { maxFiles: 1, maxMegabytes: 5 } },
  ),
} satisfies FlagDefinitions;
```

Pass `definitions` to `new Prism({ flags: definitions, adapter })`; see the prism-runtime skill. Any synchronous [Standard Schema](https://standardschema.dev) works: Zod 3.24+ and 4 (including `zod/mini`), Valibot 1+, ArkType 2+, and Effect 3.13+ wrapped in `Schema.standardSchemaV1`.

## Core Patterns

### Let the schema decide the type

```ts
import { Prism, flag } from "@priemskiyyy/prism";
import { memory } from "@priemskiyyy/prism-memory";
import { z } from "zod";

const flags = new Prism({
  flags: {
    layout: flag(z.enum(["classic", "split"]), { fallback: "classic" }),
  },
  adapter: memory<{ userId: string }>({ values: () => ({}) }),
});

const layout = flags.flag("layout").get();
//    ^? "classic" | "split"
```

Never annotate a flag's type, pass a generic to `flag`, or cast a value. TypeScript rejects a fallback or an override of the wrong type, and an undeclared key.

### Choose the fallback a user can safely see

The fallback is served before the first read succeeds, when the provider has no value, when the provider's value fails the schema, and in server-rendered HTML whose runtime never read the provider. A failed read later on keeps the current values. A value is never `undefined`.

```ts
import { flag } from "@priemskiyyy/prism";
import { z } from "zod";

export const rollouts = {
  newCheckout: flag(z.boolean(), { fallback: false }),
  maxSeats: flag(z.number().int().min(1), { fallback: 1 }),
  paymentsKillSwitch: flag(z.boolean(), { fallback: false }),
  maintenance: flag(z.object({ message: z.string() }).nullable(), {
    fallback: null,
  }),
};
```

A rollout falls back to off, a limit to the most restrictive plan, a kill switch to the state that keeps the product working. A nullable schema makes "no value" explicit.

### Map provider names with `key`

```ts
import { flag } from "@priemskiyyy/prism";
import { z } from "zod";

export const billing = {
  contactLimit: flag(z.number().int(), { fallback: 500, key: "contact-limit" }),
};
```

Code reads `contactLimit`; the adapter asks the provider for `contact-limit`. Handles expose both as `handle.key` and `handle.providerKey`. When a provider renames a flag, change only `key`.

### Group definitions by area

```ts
import { flag } from "@priemskiyyy/prism";
import type { FlagDefinitions } from "@priemskiyyy/prism";
import { z } from "zod";

const inboxFlags = {
  layout: flag(z.enum(["classic", "split"]), { fallback: "classic" }),
};

const billingFlags = {
  seats: flag(z.number().int().min(1), { fallback: 1 }),
};

export const definitions = {
  ...inboxFlags,
  ...billingFlags,
} satisfies FlagDefinitions;
```

`satisfies` checks the shape and keeps each flag's precise type; `: FlagDefinitions` would widen every value to `JsonValue`. Keys must stay unique across the merged object. The same object is what the devtools and `checkFlags` take.

### Derive types instead of writing them

```ts
import { flag } from "@priemskiyyy/prism";
import type { FlagKey, InferFlag } from "@priemskiyyy/prism";
import { z } from "zod";

const definitions = {
  theme: flag(z.enum(["light", "dark"]), { fallback: "light" }),
};

type Key = FlagKey<typeof definitions>;
type Theme = InferFlag<(typeof definitions)["theme"]>;

const themeKey = "theme" satisfies Key;
const darkTheme = "dark" satisfies Theme;
```

In components, the bindings' registered types (`RegisteredKey`, `RegisteredValue<K>`) do the same; see the framework skills.

### Convert richer values where they are read

Values are JSON: strings, finite numbers, booleans, `null`, arrays and plain objects. Declare what the provider sends and convert at the read site:

```ts
import { flag } from "@priemskiyyy/prism";
import type { InferFlag } from "@priemskiyyy/prism";
import { z } from "zod";

export const sale = {
  saleEndsAt: flag(z.iso.datetime().nullable(), { fallback: null }),
};

export const saleEnd = (value: InferFlag<typeof sale.saleEndsAt>) =>
  value === null ? undefined : new Date(value);
```

## Common Mistakes

### HIGH: Casting or annotating flag values

Wrong:

```ts
import { Prism, flag } from "@priemskiyyy/prism";
import { memory } from "@priemskiyyy/prism-memory";
import { z } from "zod";

const flags = new Prism({
  flags: { composer: flag(z.boolean(), { fallback: false }) },
  adapter: memory({ values: () => ({}) }),
});

const enabled = flags.flag("composer").get() as boolean;
const limit = (flags.flag("composer").get() ?? false) === true;
```

Correct:

```ts
import { Prism, flag } from "@priemskiyyy/prism";
import { memory } from "@priemskiyyy/prism-memory";
import { z } from "zod";

const flags = new Prism({
  flags: { composer: flag(z.boolean(), { fallback: false }) },
  adapter: memory({ values: () => ({}) }),
});

const enabled = flags.flag("composer").get();
```

The value is already typed from the schema and never `undefined`. A cast hides a mismatch the next time the schema changes, and a `??` default duplicates the fallback with a value that can drift from it. Source: docs/flags.md, docs/typescript.md.

### HIGH: A transform that changes the type

Wrong:

```ts no-check
flag(z.string().transform(Number), { fallback: 3 });
```

Correct:

```ts
import { flag } from "@priemskiyyy/prism";
import type { InferFlag } from "@priemskiyyy/prism";
import { z } from "zod";

export const limits = {
  maxFiles: flag(z.string().regex(/^\d+$/), { fallback: "3" }),
};

export const maxFiles = (value: InferFlag<typeof limits.maxFiles>) =>
  Number.parseInt(value, 10);
```

The fallback goes through the schema like a provider value, so the schema's output must pass the schema again. `"20" → 20` does not, and `flag` throws `INVALID_CONFIGURATION` when the module loads. Normalizations that keep the type (`trim`, `toLowerCase`, `default`) are fine. Source: docs/schemas.md#transforms-and-defaults.

### HIGH: Asynchronous or non-JSON schemas

`z.date()`, `Map`, `Set`, class instances and `undefined` cannot be flag values; `flag` rejects a schema whose output is not JSON at compile time. `NaN` and `Infinity` type-check as numbers and fail the runtime JSON check. An async refinement, or Yup (always async), throws `INVALID_CONFIGURATION` "Flag schemas must validate synchronously." Keep the flag as JSON and derive the richer value in code. Source: docs/schemas.md#what-cannot-be-a-flag-schema.

### HIGH: Renaming the property to match the provider

Wrong: `"new-composer": flag(z.boolean(), { fallback: false })`, read as `flags.flag("new-composer")` everywhere. Correct: `composer: flag(z.boolean(), { fallback: false, key: "new-composer" })`. The property name is the code's name; `key` is the provider's. Two flags that resolve to the same provider key, or an empty key, throw `INVALID_CONFIGURATION` when the runtime is constructed. Source: docs/flags.md#provider-keys.

### MEDIUM: A fallback that turns the feature on

`flag(z.boolean(), { fallback: true })` for an unfinished rollout shows the feature to every user while flags load, when the first read fails and in server-rendered HTML rendered without flag values. Fall back to the state that is safe without targeting. Source: docs/flags.md#fallbacks.

### MEDIUM: Mutating a value

Values that pass the schema are copied and deeply frozen, and unchanged values keep their reference across reads. Copy before changing: `{ ...flags.flag("uploads").get(), maxFiles: 10 }`. Source: docs/flags.md#values-are-json.

## Completion

- `tsc --noEmit` passes, and hovering a handle's `get()` shows the schema's output type, not `JsonValue`.
- Importing the definitions module throws nothing; a fallback that breaks its schema throws `INVALID_CONFIGURATION` at import.
- Each declared provider key matches the provider's flag name. `checkFlags` from `@priemskiyyy/prism-check` verifies this against LaunchDarkly or PostHog; see the check-provider-flags skill.
