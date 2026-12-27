# Errors and recovery

Every error from a read, an identify, a command or a schema is a `PrismError`. It carries a stable `code`, an optional flag `key` and the original failure as `cause`. An adapter whose `open` throws fails `start` with `EVALUATION_FAILED`, unless it threw a `PrismError`, and the next `start` tries again. An error of an adapter's `dispose` propagates as thrown.

## Where errors appear

| Where                                        | What                                                                |
| -------------------------------------------- | ------------------------------------------------------------------- |
| The promise of `start`, `context`, `refresh` | The error of the read it waited for                                 |
| `flags.status.get().error`                   | The last failed read's error, while `state` is `error`              |
| `handle.details.get().error`                 | Why one flag holds its fallback, while its resolution is `error`    |
| Thrown synchronously                         | Configuration mistakes: bad definitions, `override` after `dispose` |

- A read that fails as a whole changes no flag and puts the runtime in `error`.
- A read that succeeds with one bad value leaves the runtime `ready` and puts only that flag in the `error` resolution.

## Codes

| Code                    | Raised by                                     | Means                                                                                             |
| ----------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `INVALID_CONFIGURATION` | `flag`, `new Prism`, adapters                 | Fallback fails its schema, async schema, colliding keys, timeout out of range, missing resource   |
| `INVALID_CONTEXT`       | `start`, `context`, OpenFeature               | The context is JSON but not a plain object (an array or a primitive), or the provider rejected it |
| `NOT_STARTED`           | `context`, `refresh`                          | Called before `start`                                                                             |
| `DISPOSED`              | Every command after `dispose`                 | The runtime was disposed                                                                          |
| `TIMEOUT`               | The runtime, LaunchDarkly                     | A read exceeded `timeout`, or identify timed out                                                  |
| `NETWORK`               | Your API, Unleash                             | The provider could not be reached                                                                 |
| `AUTHENTICATION`        | Your API                                      | Credentials missing or rejected                                                                   |
| `FORBIDDEN`             | Your API                                      | The credentials may not read these flags                                                          |
| `RATE_LIMITED`          | Your API                                      | The provider asked to slow down                                                                   |
| `PROTOCOL`              | Your API                                      | The response was not in the expected shape                                                        |
| `CONTEXT_CONFLICT`      | PostHog                                       | The SDK identifies a different user than the context                                              |
| `EVALUATION_FAILED`     | Adapters, the runtime                         | The provider failed to evaluate; also what any unknown thrown value becomes                       |
| `VALIDATION`            | The runtime, `override`, OpenFeature, Unleash | A value failed its schema, a payload could not be parsed, or a context is not JSON (`NaN`)        |

Narrow with `error instanceof PrismError`, then branch on `error.code` for the codes you handle, and report or rethrow the rest. Never branch on the message.

## Retrying with backoff

Provider change events and `updates` already trigger the next read. For a provider that goes quiet, retry from the status, once, at the entry:

```ts
import type { PrismStatus } from "@priemskiyyy/prism";
import { flags } from "src/flags";

export const retryWithBackoff = () => {
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const reactions = {
    idle: () => {},
    loading: () => {},
    ready: () => {
      attempt = 0;
    },
    error: ({ refreshing }: PrismStatus) => {
      if (refreshing) {
        return;
      }

      const delay = Math.min(1_000 * 2 ** attempt, 60_000);

      attempt += 1;
      timer = setTimeout(() => {
        flags.refresh().catch(() => {});
      }, delay);
    },
    disposed: () => {
      clearTimeout(timer);
    },
  } satisfies Record<PrismStatus["state"], (status: PrismStatus) => void>;

  const retry = (status: PrismStatus) => {
    reactions[status.state](status);
  };

  retry(flags.status.get());

  const unsubscribe = flags.status.subscribe(retry);

  return () => {
    clearTimeout(timer);
    unsubscribe();
  };
};
```

- Every state has a reaction. `idle` and `loading` wait for the read in progress, an `error` schedules the next attempt unless a read is running, and `disposed` cancels a scheduled one.
- The `catch` is empty on purpose. A failed attempt publishes its error as a new status, which schedules the next attempt with twice the delay.
- A successful read resets the counter.
- `subscribe` does not replay, so the current status is checked first, in case a read already failed.
- The returned function cancels a scheduled retry and stops listening.

## Timeouts

A read longer than `timeout`, 10 000 ms by default, fails with `TIMEOUT`, and its signal is aborted. The runtime stops waiting even when an adapter ignores the signal, so a hung request cannot keep the status in `loading`. An identify that lands after that is followed by a read, without a retry of yours.
