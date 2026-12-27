---
name: write-adapter
description: "Use when connecting Prism to a feature flag provider that has
  no adapter yet, or reviewing one, with @priemskiyyy/prism: wrapping the
  provider's SDK client, switching it to a new user, reading values and
  per-flag errors, reacting to provider changes, choosing error codes, and
  running the adapter conformance tests. Not for reading flags from your own
  API (http-adapter) or testing code that consumes flags (test-flags)."
metadata:
  purpose: "Teach the adapter contract so a new provider integration reads raw values, reports changes through invalidate, leaves identity ordering, validation and fallbacks to the core, and passes the conformance suite."
  type: core
  library: "@priemskiyyy/prism"
  library_version: "0.1.1"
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

Read declare-flags first. Check the existing adapters before writing one:

- your own API: `@priemskiyyy/prism-http`
- memory
- OpenFeature, server and web, which also covers Flagsmith, DevCycle, flagd, GO Feature Flag and any OFREP server
- LaunchDarkly, GrowthBook, Unleash, Statsig, PostHog and ConfigCat

An adapter is a factory that returns a `FlagAdapter<C>`. It only translates. The core orders identifies, deduplicates reads and aborts stale ones. It also validates values against schemas and applies fallbacks.

## Rules

- Build the adapter with `createFlagAdapter` and take an application-owned `client` as an option (Setup).
- Return raw provider values keyed by provider key, and leave unknown keys out (Setup).
- Call `invalidate` when the provider reports a change; never push values (Follow the session contract).
- Report one flag's failure as `{ error }`, and throw only when the whole read fails (Report per-key failures without failing the read).
- Pass `testFlagAdapter` before shipping (Run the conformance suite).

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

`createFlagAdapter` makes disposal idempotent. After disposal it rejects `identify` and `read` with `DISPOSED`. It also silences `invalidate`. The context type `C` comes from the mapper the application passes, `user` here, which is what makes `flags.start({ context })` typed.

## Core Patterns

### Follow the session contract

Use this table when writing or reviewing each member of the session `open` returns.

| Member         | Called                                      | Does                                                                                     |
| -------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `open`         | once, when `start` runs                     | Attach provider listeners; return the session                                            |
| `identify`     | once per new context, before its first read | Switch the SDK to the context; settle when it serves values for it; throw when it cannot |
| `read`         | per read, with `{ context, flags, signal }` | Return the evaluations the provider has, keyed by provider key                           |
| `dispose`      | once                                        | Remove listeners; never close the client                                                 |
| `invalidate()` | by you, when the provider reports a change  | Asks the core for a read; you never push values                                          |

- The core never overlaps `identify` calls, and skips a context that was replaced while it waited.
- The core waits for a pending identify before `read` and before `dispose`. With `dispose` it waits no longer than the read timeout.
- Read in the SDK's source what its switch does when it fails, is offline, times out or is overtaken by a poll. Many resolve anyway and go on serving the values of the user before, or ones they cached for the same id with other attributes. Look at the result, and throw `NETWORK` when the values are not for this context. Otherwise one user sees the flags of another with the status `ready`.
- An SDK that takes the context on every evaluation, such as HTTP or OpenFeature server, returns immediately from `identify` or waits for its readiness.
- `flags` is a list of `{ key, fallback }` with provider keys already applied.

### Report per-key failures without failing the read

Use this when the provider can fail one flag while answering the others.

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
- `{ error }` fails one flag with the resolution `error`; the others still apply.
- A throw fails the whole read: values stay, and the status moves to `error`.
- Pass `signal` to network calls. The core aborts it on a context switch or timeout, and drops the response either way.

### Throw stable error codes

Use this when a whole read, or an identify, fails: throw a `PrismError` with one of these codes.

| Code                    | Throw it when                                               |
| ----------------------- | ----------------------------------------------------------- |
| `NETWORK`               | The provider cannot be reached                              |
| `AUTHENTICATION`        | Credentials are missing or rejected                         |
| `FORBIDDEN`             | The credentials may not read these flags                    |
| `RATE_LIMITED`          | The provider asked to slow down                             |
| `PROTOCOL`              | The response is not in the expected shape                   |
| `TIMEOUT`               | The SDK gave up waiting                                     |
| `CONTEXT_CONFLICT`      | The SDK identifies a different user than the context        |
| `EVALUATION_FAILED`     | The provider failed to evaluate                             |
| `VALIDATION`            | A payload could not be parsed                               |
| `INVALID_CONTEXT`       | The provider rejected the context                           |
| `INVALID_CONFIGURATION` | A declared key cannot be mapped, such as a missing resource |

```ts
import { PrismError } from "@priemskiyyy/prism";

export const unmappedKey = (key: string) =>
  new PrismError({
    code: "INVALID_CONFIGURATION",
    message: `Declare a resource for the flag "${key}".`,
  });
```

- Anything else you throw becomes `EVALUATION_FAILED`, with the original as `cause`.
- Use `INVALID_CONFIGURATION` for a declared key the adapter cannot map, for example a missing `resources` entry, so a typo fails the first read instead of silently falling back.

### Run the conformance suite

Use this for every adapter, before tests of its own behavior.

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

- The suite identifies and reads both contexts, disposes once, and checks that `identify` and `read` reject afterwards.
- Give it a fresh fixture per test.
- Test change events (`invalidate` leads to a new read) and identify failures beside it. Use the real SDK over a fake network: switch users while it is offline, and expect the read to fail.
- `createMockAdapter` from `@priemskiyyy/prism/mock` is for testing code that consumes an adapter, not for testing yours.

## Common Mistakes

### HIGH: Owning the SDK client

Wrong:

```ts
import { createFlagAdapter } from "@priemskiyyy/prism";
import type { FlagAdapter } from "@priemskiyyy/prism";
import { createClient } from "@acme/sdk";
import type { AcmeUser } from "@acme/sdk";
import { readValues } from "src/readValues";

type AcmeOptions<C> = { clientKey: string; user: (context: C) => AcmeUser };

export const acme = <C>({ clientKey, user }: AcmeOptions<C>): FlagAdapter<C> =>
  createFlagAdapter({
    name: "acme",
    open: () => {
      const client = createClient(clientKey);

      return {
        identify: (context) => client.setUser(user(context)),
        read: ({ flags }) => readValues(client, flags),
        dispose: () => client.close(),
      };
    },
  });
```

Correct:

```ts
import { createFlagAdapter } from "@priemskiyyy/prism";
import type { FlagAdapter } from "@priemskiyyy/prism";
import type { AcmeClient, AcmeUser } from "@acme/sdk";
import { readValues } from "src/readValues";

type AcmeOptions<C> = { client: AcmeClient; user: (context: C) => AcmeUser };

export const acme = <C>({ client, user }: AcmeOptions<C>): FlagAdapter<C> =>
  createFlagAdapter({
    name: "acme",
    open: ({ invalidate }) => {
      client.on("change", invalidate);

      return {
        identify: (context) => client.setUser(user(context)),
        read: ({ flags }) => readValues(client, flags),
        dispose: () => {
          client.off("change", invalidate);
        },
      };
    },
  });
```

`@acme/sdk` stands for the provider's SDK, and `readValues` is the read from Setup, shown in Returning the fallback. Take an application-owned `client` instead. The application configures streaming or polling, starts the client, and closes it after awaiting `flags.dispose()`. An adapter that creates or closes clients breaks runtime swaps and tests, and closes a client other code still uses. Source: docs/writing-an-adapter.md#contract, docs/adapters.md.

### HIGH: Pushing values on change

Wrong:

```ts no-check
open: () => {
  client.on("change", () => applyValues(client.allValues()));
```

Correct:

```ts
import { createFlagAdapter } from "@priemskiyyy/prism";
import type { FlagAdapter } from "@priemskiyyy/prism";
import type { AcmeClient, AcmeUser } from "@acme/sdk";
import { readValues } from "src/readValues";

type AcmeOptions<C> = { client: AcmeClient; user: (context: C) => AcmeUser };

export const acme = <C>({ client, user }: AcmeOptions<C>): FlagAdapter<C> =>
  createFlagAdapter({
    name: "acme",
    open: ({ invalidate }) => {
      client.on("change", invalidate);

      return {
        identify: (context) => client.setUser(user(context)),
        read: ({ flags }) => readValues(client, flags),
        dispose: () => {
          client.off("change", invalidate);
        },
      };
    },
  });
```

`applyValues` stands for any way of handing values to the runtime yourself; the contract has none. Calling `read` yourself is the same mistake. Call `invalidate`: the core schedules one deduplicated read that respects identify ordering and stale-context checks. An invalidation that arrives while `identify` runs joins the read waiting for it. Source: docs/writing-an-adapter.md#contract.

### HIGH: Returning the fallback or validating in the adapter

Wrong:

```ts
import type { DeclaredFlag, Evaluation } from "@priemskiyyy/prism";
import type { AcmeClient } from "@acme/sdk";

export const readValues = (client: AcmeClient, flags: DeclaredFlag[]) => {
  const values = new Map(Object.entries(client.allValues()));

  return Object.fromEntries(
    flags.map(({ key, fallback }): [string, Evaluation] => [
      key,
      { value: values.has(key) ? values.get(key) : fallback },
    ]),
  );
};
```

Correct:

```ts
// src/readValues.ts
import type { DeclaredFlag, Evaluation } from "@priemskiyyy/prism";
import type { AcmeClient } from "@acme/sdk";

export const readValues = (client: AcmeClient, flags: DeclaredFlag[]) => {
  const values = new Map(Object.entries(client.allValues()));

  return Object.fromEntries(
    flags.flatMap(({ key }): [string, Evaluation][] =>
      values.has(key) ? [[key, { value: values.get(key) }]] : [],
    ),
  );
};
```

A filled-in fallback reports the resolution `resolved` instead of `missing`, which hides keys missing from the provider. Parsing values against your own expectations is the same mistake. Return raw provider data and omit unknown keys; the core validates every value against its schema and applies the fallback. Source: docs/adapters.md#rules-every-adapter-follows.

### HIGH: Throwing for one key

Wrong:

```ts
import { PrismError } from "@priemskiyyy/prism";
import type { Evaluation } from "@priemskiyyy/prism";

type Result = { value: unknown } | { failure: string };

export const evaluation = (
  key: string,
  result: Result,
): [string, Evaluation][] => {
  if ("failure" in result) {
    throw new PrismError({
      code: "EVALUATION_FAILED",
      message: result.failure,
    });
  }

  return [[key, { value: result.value }]];
};
```

Correct:

```ts
import { PrismError } from "@priemskiyyy/prism";
import type { Evaluation } from "@priemskiyyy/prism";

type Result = { value: unknown } | { failure: string };

export const evaluation = (
  key: string,
  result: Result,
): [string, Evaluation][] => {
  if ("failure" in result) {
    const error = new PrismError({
      code: "EVALUATION_FAILED",
      message: result.failure,
    });

    return [[key, { error }]];
  }

  return [[key, { value: result.value }]];
};
```

A thrown error fails the whole read, so every flag keeps its old value and the status becomes `error`. Use `{ error }` for a per-key failure. Source: docs/writing-an-adapter.md#contract.

### MEDIUM: Recording exposures on read

A read evaluates every declared flag. Calling an SDK's tracking evaluation for each key, such as `variation`, `getFeatureFlag` or `checkGate`, counts users as exposed to flags they never saw. Use the SDK's non-tracking path, and say in the README what a read records. Source: docs/details.md#tracking-exposures.

### MEDIUM: Leaking listeners

Remove every listener `open` attached in `dispose`. `createFlagAdapter` silences a late `invalidate`, but the listener itself stays attached to the application's client. Source: src/createFlagAdapter.ts.

## Completion

- `testFlagAdapter` passes. If it fails after disposal, check that `dispose` removes listeners and that nothing closes the client.
- A test of change events shows that a provider change leads to a new read, and a test of identify failures shows the read failing. Add either test if it is missing.
- A key the provider does not know reads as `missing`, a per-key provider error as `error`, and a whole-read failure leaves the values unchanged with `status.state === "error"`. A `resolved` unknown key means the adapter fills in fallbacks; remove that.
- Search the adapter for client construction and `close(`: there is none. The adapter takes `client` as an option, and its README states what a read records.
