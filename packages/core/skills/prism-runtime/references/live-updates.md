# Live updates

Use `updates` when the adapter has no change events and the provider can announce changes some other way: server-sent events, a socket, a timer or the tab becoming visible again.

```ts
import { Prism } from "@priemskiyyy/prism";
import { memory } from "@priemskiyyy/prism-memory";
import { definitions } from "src/flags";
import type { AppContext } from "src/flags";

export const flags = new Prism({
  flags: definitions,
  adapter: memory<AppContext>({ values: () => ({}) }),
  updates: (context, refresh) => {
    const events = new EventSource(
      `/api/flags/stream?workspace=${context.workspaceId}`,
    );

    const onVisible = () => {
      if (document.visibilityState === "visible") {
        refresh();
      }
    };

    events.addEventListener("flags-changed", refresh);
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      events.close();
      document.removeEventListener("visibilitychange", onVisible);
    };
  },
});
```

- The runtime calls `updates` for each context once it is started. It calls the returned cleanup before the next context and on `dispose`, so a per-workspace channel follows context switches.
- `refresh` never throws.
- A timer is an `updates` function too.
- For a Simulcast realtime channel, use `simulcastUpdates` from `@priemskiyyy/prism-simulcast`.
