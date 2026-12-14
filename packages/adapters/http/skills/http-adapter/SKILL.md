---
name: http-adapter
description: "Use when reading feature flags from your own API with
  @priemskiyyy/prism-http: writing the request function, shaping the
  endpoint's response, reporting a failed flag, turning HTTP failures into
  error codes, serving the endpoint, or keeping values current without
  change events. Not for wrapping a provider SDK (write-adapter) or for
  LaunchDarkly (launchdarkly-adapter) and PostHog (posthog-adapter)."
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

Read prism-runtime first. `http` has one option, `request`. It is a function rather than a URL, so authentication, base URLs, retries and tracing stay in your API client.

## Rules

- Pass `signal` to `fetch` or your API client (Setup).
- Validate the response envelope and throw `PROTOCOL` when it does not match (Setup).
- Answer with provider keys, raw values, and no entry for unknown keys (Return evaluations keyed by provider key).
- Throw a `PrismError` to choose the error code (Throw a PrismError with the right code).
- Authorize from the session on the server, never from the context (Serve the endpoint).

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

`request` receives three things:

- `context`, frozen.
- `keys`, the provider keys of every declared flag.
- `signal`, which aborts when the context changes, the read times out or the runtime is disposed.

The generic fixes the context type for `start` and `context`.

## Core Patterns

### Return evaluations keyed by provider key

Use this shape for the endpoint's response.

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

- Return raw values. The runtime validates each one against its flag's schema, so one wrong value breaks only its own flag.
- Validate the envelope, as in Setup, so a broken response fails the whole read with a clear error instead.

### Throw a PrismError with the right code

Use this when the request fails before any evaluations arrive.

```ts
import { PrismError } from "@priemskiyyy/prism";

export const requestFlags = (body: string, signal: AbortSignal) =>
  fetch("/api/flags", { method: "POST", body, signal }).catch(
    (cause: unknown) => {
      throw new PrismError({ code: "NETWORK", cause });
    },
  );
```

- Throw a `PrismError` to pick the code. The codes that fit an HTTP API are:
  - `NETWORK`
  - `AUTHENTICATION`
  - `FORBIDDEN`
  - `RATE_LIMITED`
  - `PROTOCOL`
  - `TIMEOUT`
- Anything else becomes `EVALUATION_FAILED`, with your error as `cause`.
- Either way the read fails, values stay, and the status moves to `error`.

### Serve the endpoint

Use this when writing the server side of the API. The handler takes a Fetch API `Request` and returns a `Response`; adapt those two lines to your framework.

```ts
import { z } from "zod";
import { authorize, evaluateFlags } from "src/server";

const EvaluationRequest = z.object({
  context: z.object({ userId: z.string(), workspaceId: z.string() }),
  keys: z.array(z.string()).max(1000),
});

export const handleFlagRequest = async (request: Request) => {
  const { context, keys } = EvaluationRequest.parse(await request.json());
  const user = await authorize(request, context);
  const evaluated = await evaluateFlags(user, context.workspaceId);

  return Response.json(
    Object.fromEntries(
      keys
        .filter((key) => Object.hasOwn(evaluated, key))
        .map((key) => [key, { value: evaluated[key] }]),
    ),
  );
};
```

- The endpoint parses `{ context, keys }`, and caps `keys`, for example with `.max(1000)`.
- It authorizes from the session, never from the context.
- It returns only the requested keys it has values for.

### Keep values current

Use this because the API has no change events: refresh after an action that changes flags.

```ts
import { flags } from "src/flags";

export const upgradePlan = async () => {
  await fetch("/api/plan", { method: "POST" });
  await flags.refresh();
};
```

- For changes made elsewhere, pair the adapter with the runtime's `updates` option. The live updates reference of prism-runtime shows one.
- `updates` can use server-sent events, a timer, or a refresh when the tab becomes visible.
- For a Simulcast channel, use `@priemskiyyy/prism-simulcast`.

## Common Mistakes

### HIGH: Dropping the signal

Wrong:

```ts
import type { HttpRequest } from "@priemskiyyy/prism-http";
import type { AppContext } from "src/flags";

export const postFlags = ({ context, keys }: HttpRequest<AppContext>) =>
  fetch("/api/flags", {
    method: "POST",
    body: JSON.stringify({ context, keys }),
  });
```

Correct:

```ts
import type { HttpRequest } from "@priemskiyyy/prism-http";
import type { AppContext } from "src/flags";

export const postFlags = ({ context, keys, signal }: HttpRequest<AppContext>) =>
  fetch("/api/flags", {
    method: "POST",
    body: JSON.stringify({ context, keys }),
    signal,
  });
```

`request` calls `postFlags` with what it receives, then validates the response as in Setup. Without `signal`, abandoned requests keep running after a context switch or timeout. The runtime drops their responses anyway, but the requests still cost bandwidth and server time. Pass `signal` to `fetch` or your client. Source: docs/adapters/http.md#the-request.

### HIGH: Filling in fallbacks on the server

Wrong:

```ts
import type { JsonValue } from "@priemskiyyy/prism";

export const evaluationsFor = (
  keys: string[],
  evaluated: Record<string, JsonValue>,
) =>
  Object.fromEntries(
    keys.map((key) => [key, { value: evaluated[key] ?? false }]),
  );
```

Correct:

```ts
import type { JsonValue } from "@priemskiyyy/prism";

export const evaluationsFor = (
  keys: string[],
  evaluated: Record<string, JsonValue>,
) =>
  Object.fromEntries(
    keys
      .filter((key) => Object.hasOwn(evaluated, key))
      .map((key) => [key, { value: evaluated[key] }]),
  );
```

Returning `{ value: false }` for a flag the server does not know reports `resolved` instead of `missing`, which hides misconfigured keys. Leave unknown keys out. Source: docs/adapters/http.md#the-response.

### HIGH: Authorizing from the context

Wrong:

```ts
import { users } from "src/server";
import type { AppContext } from "src/flags";

export const flagUser = (context: AppContext) => users.find(context.userId);
```

Correct:

```ts
import { authorize } from "src/server";
import type { AppContext } from "src/flags";

export const flagUser = (request: Request, context: AppContext) =>
  authorize(request, context);
```

The context says what the client is looking at, and the client controls it. Derive the user and their permissions from the authenticated session on the server. Source: docs/adapters/http.md#a-server-endpoint.

### MEDIUM: Returning the response unvalidated

`return response.json()` passes any shape on. A body like `{ "flags": {} }` makes every flag `missing` with no read error. Parse the envelope and throw `PROTOCOL` when it does not match. Source: docs/adapters/http.md#validating-the-response.

### MEDIUM: Declaration keys in the response

The server must answer with provider keys, the ones in `keys`, such as `new-composer`. Never answer with the property names code uses, such as `composer`. Source: docs/adapters/http.md#the-response.

## Completion

- After `start`, every flag the endpoint knows reads `resolved`, and unknown keys read `missing`. A `resolved` unknown key means the server fills in fallbacks; leave those keys out.
- A 401, 403, 429 or 5xx response fails the read with the matching code and leaves the values unchanged. A failure reported as `EVALUATION_FAILED` means the request threw something other than a `PrismError`.
- Switching the context aborts the in-flight request, visible as a cancelled request in the network panel. If it keeps running, pass `signal` to the client.
