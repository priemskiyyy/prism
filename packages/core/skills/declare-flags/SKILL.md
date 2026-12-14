---
name: declare-flags
description: "Use when declaring the feature flags an app reads with
  @priemskiyyy/prism: choosing a schema and a safe fallback, mapping a
  provider's flag name to the name code uses, keeping every flag in one
  definitions module, deriving flag types, or turning a provider value into
  a date or number. Not for reading flags in components (react-flags,
  vue-flags, solid-flags, svelte-flags) or starting and switching the
  runtime (prism-runtime)."
metadata:
  purpose: "Teach how to declare every flag an application reads as a schema plus a fallback, so value types, provider keys and invalid provider data are handled by Prism instead of by hand-written types and checks."
  type: core
  library: "@priemskiyyy/prism"
  library_version: "0.1.1"
sources:
  - src/flag.ts
  - priemskiyyy/prism:docs/flags.md
  - priemskiyyy/prism:docs/schemas.md
  - priemskiyyy/prism:docs/typescript.md
---

# Declaring Prism flags

A flag is a schema and a fallback. The schema is the only place a flag's type is written. Handles, hooks, overrides and fallbacks all infer their types from it. Provider values that fail it never reach a component.

## Rules

- Declare every flag with `flag(schema, { fallback })` in one `definitions` object checked with `satisfies` (Setup).
- Never annotate, cast or default a flag value; the schema already types it (Let the schema decide the type).
- Fall back to the value that is safe without targeting (Choose the fallback a user can safely see).
- Name the property for code and put the provider's flag name in `key` (Map provider names with `key`).
- Keep values JSON and convert richer types where they are read (Convert richer values where they are read).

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

Pass `definitions` to `new Prism({ flags: definitions, adapter })`; see the prism-runtime skill. Any synchronous [Standard Schema](https://standardschema.dev) works:

- Zod 3.24+ and 4, including `zod/mini`
- Valibot 1+
- ArkType 2+
- Effect 3.13+, wrapped in `Schema.standardSchemaV1`

## Core Patterns

### Let the schema decide the type

Use this for every flag: the schema's output type is the value type everywhere the flag is read.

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

- Never annotate a flag's type, pass a generic to `flag`, or cast a value.
- TypeScript rejects a fallback or an override of the wrong type.
- TypeScript rejects an undeclared key.

### Choose the fallback a user can safely see

Choose the value that is safe without targeting: a rollout falls back to off, a limit to the most restrictive plan, and a kill switch to the state that keeps the product working.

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

- The fallback is served before the first read succeeds, and in server-rendered HTML whose runtime never read the provider.
- It is also served when the provider has no value, or when the provider's value fails the schema.
- A failed read later on keeps the current values. A value is never `undefined`.
- A nullable schema makes "no value" explicit.

### Map provider names with `key`

Use `key` when the provider's flag name differs from the name code reads.

```ts
import { flag } from "@priemskiyyy/prism";
import { z } from "zod";

export const billing = {
  contactLimit: flag(z.number().int(), { fallback: 500, key: "contact-limit" }),
};
```

- Code reads `contactLimit`; the adapter asks the provider for `contact-limit`.
- Handles expose both names, as `handle.key` and `handle.providerKey`.
- When a provider renames a flag, change only `key`.

### Group definitions by area

Use this when flags belong to different features but one runtime reads them all.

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

- `satisfies` checks the shape and keeps each flag's precise type.
- An annotation, `: FlagDefinitions`, would widen every value to `JsonValue`.
- Keys must stay unique across the merged object.
- The devtools and `checkFlags` take this same object.

### Derive types instead of writing them

Use `FlagKey` and `InferFlag` when code outside the bindings needs a flag's key or value type.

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

- In components, the bindings' registered types do the same: `RegisteredKey` and `RegisteredValue<K>`. See the framework skills.

### Convert richer values where they are read

Use this when the provider sends a date, a number as text, or anything else that is richer than JSON.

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

- Values are JSON: strings, finite numbers, booleans, `null`, arrays and plain objects.
- Declare what the provider sends, and convert at the read site.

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

```ts
import { flag } from "@priemskiyyy/prism";
import { z } from "zod";

export const limits = {
  maxFiles: flag(z.string().transform(Number), { fallback: 3 }),
};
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

The fallback goes through the schema like a provider value, so the schema's output must pass the schema again. The string `"20"` becomes the number `20`, which does not. `flag` then throws `INVALID_CONFIGURATION` when the module loads. Normalizations that keep the type, such as `trim`, `toLowerCase` and `default`, are fine. Source: docs/schemas.md#transforms-and-defaults.

### HIGH: Asynchronous or non-JSON schemas

Wrong:

<!-- snippet: check -->

```ts no-check expect-error=TS2345
import { flag } from "@priemskiyyy/prism";
import { z } from "zod";

export const launch = {
  launchAt: flag(z.date(), { fallback: new Date(0) }),
  plan: flag(
    z.string().refine(async (plan) => (await fetch(`/api/plans/${plan}`)).ok),
    { fallback: "free" },
  ),
};
```

Correct:

```ts
import { flag } from "@priemskiyyy/prism";
import { z } from "zod";

export const launch = {
  launchAt: flag(z.iso.datetime(), { fallback: "2026-01-01T00:00:00Z" }),
  plan: flag(z.enum(["free", "pro"]), { fallback: "free" }),
};
```

Flag values must be JSON, and schemas must validate synchronously. Keep the flag as JSON and derive the richer value in code.

- `flag` rejects a schema whose output is not JSON at compile time: dates, maps, sets, class instances and `undefined`.
- `NaN` and `Infinity` type-check as numbers but fail the runtime JSON check.
- An async refinement, or Yup (always async), throws `INVALID_CONFIGURATION` "Flag schemas must validate synchronously."

Source: docs/schemas.md#what-cannot-be-a-flag-schema.

### HIGH: Renaming the property to match the provider

Wrong:

```ts
import { flag } from "@priemskiyyy/prism";
import { z } from "zod";

export const definitions = {
  "new-composer": flag(z.boolean(), { fallback: false }),
};
```

Correct:

```ts
import { flag } from "@priemskiyyy/prism";
import { z } from "zod";

export const definitions = {
  composer: flag(z.boolean(), { fallback: false, key: "new-composer" }),
};
```

The Wrong version spreads the provider's spelling through code, read as `flags.flag("new-composer")` everywhere. The property name is the code's name; `key` is the provider's. Two flags that resolve to the same provider key, or an empty key, throw `INVALID_CONFIGURATION` when the runtime is constructed. Source: docs/flags.md#provider-keys.

### MEDIUM: A fallback that turns the feature on

`flag(z.boolean(), { fallback: true })` for an unfinished rollout shows the feature to every user while flags load, when the first read fails, and in server-rendered HTML rendered without flag values. Fall back to the state that is safe without targeting. Source: docs/flags.md#fallbacks.

### MEDIUM: Mutating a value

Values that pass the schema are copied and deeply frozen, and unchanged values keep their reference across reads. Copy before changing: `{ ...flags.flag("uploads").get(), maxFiles: 10 }`. Source: docs/flags.md#values-are-json.

## Completion

- Run `tsc --noEmit`, then hover a handle's `get()`: it shows the schema's output type. If it shows `JsonValue`, replace the `: FlagDefinitions` annotation with `satisfies FlagDefinitions`.
- Import the definitions module in a test: it throws nothing. If it throws `INVALID_CONFIGURATION`, a fallback fails its own schema; fix the fallback or the transform.
- Run `checkFlags` from `@priemskiyyy/prism-check` against LaunchDarkly or PostHog (see the check-provider-flags skill): it reports no problems. A `MISSING` problem means a declared provider key does not match the provider's flag name; correct the `key`.
