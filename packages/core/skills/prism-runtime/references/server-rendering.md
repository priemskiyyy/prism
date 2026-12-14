# Server rendering

On a server many users share one process. Create a runtime per request, start it with that request's context, render, and dispose it:

```tsx
import { Prism } from "@priemskiyyy/prism";
import { memory } from "@priemskiyyy/prism-memory";
import { PrismProvider } from "@priemskiyyy/prism-react";
import { renderToString } from "react-dom/server";
import { definitions } from "src/flags";
import type { AppContext } from "src/flags";

const createFlags = () =>
  new Prism({
    flags: definitions,
    adapter: memory<AppContext>({ values: () => ({}) }),
  });

export const renderPage = async (context: AppContext) => {
  const flags = createFlags();

  try {
    await flags.start({ context });

    return renderToString(
      <PrismProvider flags={flags}>
        <main />
      </PrismProvider>,
    );
  } finally {
    await flags.dispose();
  }
};
```

- Use a server adapter in `createFlags`: OpenFeature with an in-process provider, or your own API called from the server.
- Awaiting `start` renders resolved values instead of fallbacks.
- During server rendering, the React, Vue and Solid bindings read the current snapshot without subscribing. A Svelte `$store` subscribes for the render and is released by the renderer, so nothing else needs cleaning up.
- When the runtime is created per request but key-based hooks need the `Register` augmentation, register the type instead of an instance: `prism: Prism<typeof definitions, AppContext>`.

## Hydration without a flash

The client renders again with its own runtime, which starts on fallbacks. Send the server's values with the page, and install them as overrides until the live read lands. Overrides made before `start` survive the first read:

```ts
import type { FlagKey, FlagValues, Prism } from "@priemskiyyy/prism";
import { definitions, flags } from "src/flags";
import type { AppContext } from "src/flags";

type Definitions = typeof definitions;

const HYDRATED_KEYS = ["composer", "uploads"] satisfies FlagKey<Definitions>[];

export const snapshot = (server: Prism<Definitions, AppContext>) =>
  server.values.get();

export const hydrate = (
  initial: FlagValues<Definitions>,
  context: AppContext,
) => {
  const releases = HYDRATED_KEYS.map((key) =>
    flags.flag(key).override(initial[key]),
  );

  flags
    .start({ context })
    .catch(reportError)
    .finally(() => {
      for (const release of releases) {
        release();
      }
    });
};
```

- `server.values.get()` is the server's frozen snapshot of every flag, ready to serialize into the page.
- Overrides are validated by the schema, so a tampered snapshot throws `VALIDATION` instead of installing an invalid value. Parse the snapshot before calling `hydrate` if the page can be cached or edited.
- When exact hydration does not matter, render a skeleton while `resolution` is `pending` instead.

## Static pages

A page built ahead of time has no request context. Render it with the fallbacks and let the client read after hydration.
