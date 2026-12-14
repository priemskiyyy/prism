---
name: http-adapter
description: "Use when reading Prism feature flags from your own API with
  @priemskiyyy/prism-http: the request function with the context, provider
  keys and an AbortSignal, the evaluations response, per-flag errors,
  mapping HTTP failures to PrismError codes, and refreshing through updates
  or refresh()."
metadata:
  purpose: "Teach how to connect Prism to an application's own flag endpoint through one request function that forwards the abort signal, validates the response envelope and maps failures to PrismError codes."
  type: core
  library: "@priemskiyyy/prism-http"
  library_version: "0.1.0"
sources:
  - src/http.ts
  - priemskiyyy/prism:docs/adapters/http.md
requires:
  - "@priemskiyyy/prism#prism-runtime"
---

# Flags from your own API

Read prism-runtime first. `http` has one option, `request`, a function rather than a URL, so authentication, base URLs, retries and tracing stay in your API client.

## Setup

```ts
import { Prism, PrismError } from "@priemskiyyy/prism";
import { http } from "@priemskiyyy/prism-http";
import { z } from "zod";
import { definitions } from "src/flags";
import type { AppContext } from "src/flags";

const EvaluationsResponse = z.record(
  z.string(),
  z.union([
    z.object({ value: z.json(), variant: z.string().optional() }),
    z.object({ error: z.string() }),
  ]),
);

const STATUS_CODES = {
  401: "AUTHENTICATION",
  403: "FORBIDDEN",
  429: "RATE_LIMITED",
} as const;

const statusCode = (status: number) => {
  if (status === 401 || status === 403 || status === 429) {
    return STATUS_CODES[status];
  }

  if (status >= 500) {
    return "NETWORK";
  }

  return "PROTOCOL";
};

export const flags = new Prism({
  flags: definitions,
  adapter: http<AppContext>({
    request: async ({ context, keys, signal }) => {
      const response = await fetch("/api/flags", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ context, keys }),
        signal,
      });

      if (!response.ok) {
        throw new PrismError({
          code: statusCode(response.status),
          message: `The flag API answered ${response.status}.`,
        });
      }

      const evaluations = EvaluationsResponse.safeParse(await response.json());

      if (!evaluations.success) {
        throw new PrismError({
          code: "PROTOCOL",
          message: "The flag API answered with an unexpected shape.",
          cause: evaluations.error,
        });
      }

      return evaluations.data;
    },
  }),
});
```

`request` receives the frozen `context`, `keys` (the provider keys of every declared flag) and a `signal` that aborts when the context changes, the read times out or the runtime is disposed. The generic fixes the context type for `start` and `context`.

## Core Patterns

### Return evaluations keyed by provider key

```json
{
  "new-composer": { "value": true, "variant": "on" },
  "uploads": { "value": { "maxFiles": 10 } },
  "layout": { "error": "Rule evaluation failed" }
}
```

| Entry                 | Result                                                    |
| --------------------- | --------------------------------------------------------- |
| `{ value, variant? }` | The value, validated by the flag's schema                 |
| `{ error }`           | The flag keeps its fallback with the `error` resolution   |
| Key left out          | The flag keeps its fallback with the `missing` resolution |

Return raw values: the runtime validates each one against its flag's schema, so one wrong value breaks only its own flag. Validate the envelope, as in Setup, so a broken response fails the whole read with a clear error instead.

### Choose error codes

Throw a `PrismError` to pick the code: `NETWORK`, `AUTHENTICATION`, `FORBIDDEN`, `RATE_LIMITED`, `PROTOCOL` or `TIMEOUT`. Anything else becomes `EVALUATION_FAILED` with your error as `cause`. Either way the read fails, values stay and the status moves to `error`.

### Serve the endpoint

The endpoint parses `{ context, keys }`, authorizes from the session (never from the context), evaluates and returns only the requested keys it has values for. Cap `keys` (for example `.max(1000)`) when parsing the request.

### Keep values current

The API has no change events. Pair the adapter with the runtime's `updates` option (server-sent events, a Simulcast channel via `@priemskiyyy/prism-simulcast`, a timer, or a refresh when the tab becomes visible), or `await flags.refresh()` after an action that changes flags.

## Common Mistakes

### HIGH: Dropping the signal

`fetch("/api/flags", { method: "POST", body })` without `signal` keeps abandoned requests running after a context switch or timeout. The runtime drops their responses anyway, but the requests still cost bandwidth and server time. Pass `signal` to `fetch` or your client. Source: docs/adapters/http.md#the-request.

### HIGH: Filling in fallbacks on the server

Returning `{ value: false }` for a flag the server does not know reports `resolved` instead of `missing`, which hides misconfigured keys. Leave unknown keys out. Source: docs/adapters/http.md#the-response.

### HIGH: Authorizing from the context

The context says what the client is looking at, and the client controls it. Derive the user and their permissions from the authenticated session on the server. Source: docs/adapters/http.md#a-server-endpoint.

### MEDIUM: Returning the response unvalidated

`return response.json()` passes any shape on; a body like `{ "flags": {...} }` makes every flag `missing` with no read error. Parse the envelope and throw `PROTOCOL` when it does not match. Source: docs/adapters/http.md#validating-the-response.

### MEDIUM: Declaration keys in the response

The server must answer with provider keys (`new-composer`), the ones in `keys`, not the property names code uses (`composer`). Source: docs/adapters/http.md#the-response.

## Completion

- After `start`, every flag the endpoint knows reads `resolved`; unknown keys read `missing`.
- A 401, 403, 429 or 5xx response fails the read with the matching code and leaves the values unchanged.
- Switching the context aborts the in-flight request (visible as a cancelled request in the network panel).
