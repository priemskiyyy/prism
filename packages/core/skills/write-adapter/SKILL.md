---
name: write-adapter
description: "Use when connecting Prism to a feature flag provider that has
  no adapter, or reviewing an adapter: createFlagAdapter with open,
  identify, read and dispose, invalidate on provider changes, per-key
  evaluations and errors, PrismError codes, application-owned SDK clients,
  and the testFlagAdapter conformance suite from @priemskiyyy/prism/testing."
metadata:
  purpose: "Teach the adapter contract so a new provider integration reads raw values, reports changes through invalidate, leaves identity ordering, validation and fallbacks to the core, and passes the conformance suite."
  type: core
  library: "@priemskiyyy/prism"
  library_version: "0.1.0"
sources:
  - src/createFlagAdapter.ts
  - src/types/FlagAdapter.ts
  - src/testing.ts
  - priemskiyyy/prism:docs/writing-an-adapter.md
  - priemskiyyy/prism:packages/adapters/launchdarkly-web/src/launchdarkly.ts
requires:
  - declare-flags
---

# Writing a Prism adapter

Read declare-flags first. Check the existing adapters before writing one: your own API (`@priemskiyyy/prism-http`), memory, OpenFeature (server and web, which also covers Flagsmith, DevCycle, flagd, GO Feature Flag and any OFREP server), LaunchDarkly, GrowthBook, Unleash, Statsig, PostHog and ConfigCat already exist.

An adapter is a factory that returns a `FlagAdapter<C>`. It only translates: the core orders identifies, deduplicates reads, aborts stale ones, validates values against schemas and applies fallbacks.

## Setup

```ts
import { createFlagAdapter } from "@priemskiyyy/prism";
import type { FlagAdapter } from "@priemskiyyy/prism";

type AcmeUser = { id: string; plan: string };

type AcmeClient = {
  setUser: (user: AcmeUser) => Promise<void>;
  allValues: () => Record<string, unknown>;
  on: (event: "change", listener: () => void) => void;
  off: (event: "change", listener: () => void) => void;
};

export type AcmeOptions<C> = {
  client: AcmeClient;
  user: (context: C) => AcmeUser;
};

export const acme = <C>({ client, user }: AcmeOptions<C>): FlagAdapter<C> =>
  createFlagAdapter({
    name: "acme",
    open: ({ invalidate }) => {
      client.on("change", invalidate);

      return {
        identify: (context) => client.setUser(user(context)),
        read: ({ flags }) => {
          const values = new Map(Object.entries(client.allValues()));

          return Object.fromEntries(
            flags.flatMap(({ key }) =>
              values.has(key) ? [[key, { value: values.get(key) }]] : [],
            ),
          );
        },
        dispose: () => {
          client.off("change", invalidate);
        },
      };
    },
  });
```

`createFlagAdapter` makes disposal idempotent, rejects `identify` and `read` after it with `DISPOSED`, and silences `invalidate` once disposed. The context type `C` comes from the mapper the application passes (`user` here), which is what makes `flags.start({ context })` typed.

## Core Patterns

### Follow the session contract

| Member         | Called                                      | Does                                                                                     |
| -------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `open`         | once, when `start` runs                     | Attach provider listeners; return the session                                            |
| `identify`     | once per new context, before its first read | Switch the SDK to the context; settle when it serves values for it; throw when it cannot |
| `read`         | per read, with `{ context, flags, signal }` | Return the evaluations the provider has, keyed by provider key                           |
| `dispose`      | once                                        | Remove listeners; never close the client                                                 |
| `invalidate()` | by you, when the provider reports a change  | Asks the core for a read; you never push values                                          |

The core never overlaps `identify` calls, skips a context that was replaced while it waited, and waits for a pending identify before `read` and `dispose`. An SDK that takes the context on every evaluation (HTTP, OpenFeature server) returns immediately from `identify`, or waits for its readiness. `flags` is a list of `{ key, fallback }` with provider keys already applied.

### Report per-key failures without failing the read

```ts
import { PrismError, createFlagAdapter } from "@priemskiyyy/prism";
import type { Evaluation, FlagAdapter } from "@priemskiyyy/prism";

type Result = { value: unknown } | { failure: string } | undefined;

type RemoteClient = {
  evaluate: (
    keys: string[],
    userId: string,
    signal: AbortSignal,
  ) => Promise<Map<string, Result>>;
};

export const remote = <C extends { userId: string }>({
  client,
}: {
  client: RemoteClient;
}): FlagAdapter<C> =>
  createFlagAdapter({
    name: "remote",
    open: () => ({
      identify: () => {},
      read: async ({ context, flags, signal }) => {
        const results = await client
          .evaluate(
            flags.map(({ key }) => key),
            context.userId,
            signal,
          )
          .catch((cause: unknown) => {
            throw new PrismError({ code: "NETWORK", cause });
          });

        return Object.fromEntries(
          flags.flatMap(({ key }): [string, Evaluation][] => {
            const result = results.get(key);

            if (result === undefined) {
              return [];
            }

            if ("failure" in result) {
              const error = new PrismError({
                code: "EVALUATION_FAILED",
                message: result.failure,
              });

              return [[key, { error }]];
            }

            return [[key, { value: result.value }]];
          }),
        );
      },
      dispose: () => {},
    }),
  });
```

- An absent key means "no value": the flag keeps its fallback with the resolution `missing`.
- `{ error }` fails one flag (resolution `error`); the others still apply.
- A throw fails the whole read: values stay, the status moves to `error`.
- Pass `signal` to network calls; the core aborts it on a context switch or timeout and drops the response either way.

### Throw stable error codes

Throw `PrismError` with `NETWORK`, `AUTHENTICATION`, `FORBIDDEN`, `RATE_LIMITED`, `PROTOCOL`, `TIMEOUT`, `CONTEXT_CONFLICT`, `EVALUATION_FAILED`, `VALIDATION`, `INVALID_CONTEXT` or `INVALID_CONFIGURATION`. Anything else becomes `EVALUATION_FAILED` with the original as `cause`. Use `INVALID_CONFIGURATION` for a declared key the adapter cannot map (for example a missing `resources` entry), so a typo fails the first read instead of silently falling back.

### Run the conformance suite

```ts
import { testFlagAdapter } from "@priemskiyyy/prism/testing";
import { expect } from "vitest";
import { acme } from "src/acme";
import { createFakeAcmeClient } from "src/testing/createFakeAcmeClient";

testFlagAdapter({
  name: "acme",
  create: () => {
    const client = createFakeAcmeClient({
      a: { enabled: true },
      b: { enabled: false },
    });

    return {
      adapter: acme<{ userId: string }>({
        client,
        user: ({ userId }) => ({ id: userId, plan: "free" }),
      }),
      context: { userId: "a" },
      nextContext: { userId: "b" },
      flags: [{ key: "enabled", fallback: false }],
      verify: (evaluations, context) => {
        expect(evaluations).toEqual({
          enabled: { value: context.userId === "a" },
        });
      },
      cleanup: () => client.close(),
    };
  },
});
```

It identifies and reads both contexts, disposes once and checks that `identify` and `read` reject afterwards. Give it a fresh fixture per test. Test change events (`invalidate` leads to a new read) and identify failures beside it; `createMockAdapter` from `@priemskiyyy/prism/mock` is for testing code that consumes an adapter, not for testing yours.

## Common Mistakes

### HIGH: Owning the SDK client

Wrong: `open: () => { const client = createClient(key); await client.start(); ... dispose: () => client.close() }`. Take an application-owned `client` instead. The application configures streaming or polling, starts the client and closes it after awaiting `flags.dispose()`. An adapter that creates or closes clients breaks runtime swaps and tests, and closes a client other code still uses. Source: docs/writing-an-adapter.md#contract, docs/adapters.md.

### HIGH: Pushing values on change

Wrong: `client.on("change", () => applyValues(client.allValues()))`, or calling `read` yourself. Call `invalidate`; the core schedules one deduplicated read that respects identify ordering and stale-context checks. An invalidation that arrives while `identify` runs joins the read waiting for it. Source: docs/writing-an-adapter.md#contract.

### HIGH: Returning the fallback or validating in the adapter

Wrong: `values.has(key) ? values.get(key) : fallback`, or parsing values against your own expectations. A filled-in fallback reports the resolution `resolved` instead of `missing`, which hides keys missing from the provider. Return raw provider data and omit unknown keys; the core validates every value against its schema and applies the fallback. Source: docs/adapters.md#rules-every-adapter-follows.

### HIGH: Throwing for one key

A thrown error fails the whole read, so every flag keeps its old value and the status becomes `error`. Use `{ error }` for a per-key failure. Source: docs/writing-an-adapter.md#contract.

### MEDIUM: Recording exposures on read

A read evaluates every declared flag. Calling an SDK's tracking evaluation (`variation`, `getFeatureFlag`, `checkGate`) for each key counts users as exposed to flags they never saw. Use the SDK's non-tracking path, and say in the README what a read records. Source: docs/details.md#tracking-exposures.

### MEDIUM: Leaking listeners

Remove every listener `open` attached in `dispose`. `createFlagAdapter` silences a late `invalidate`, but the listener itself stays attached to the application's client. Source: src/createFlagAdapter.ts.

## Completion

- `testFlagAdapter` passes, plus tests for change events and identify failures.
- A key the provider does not know reads as `missing`, a per-key provider error as `error`, and a whole-read failure leaves the values unchanged with `status.state === "error"`.
- The adapter takes `client` as an option, never constructs or closes it, and its README states what a read records.
