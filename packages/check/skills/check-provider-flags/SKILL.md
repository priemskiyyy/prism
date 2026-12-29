---
name: check-provider-flags
description: "Use when verifying in CI that LaunchDarkly or PostHog still
  serves every flag declared with Prism, using @priemskiyyy/prism-check:
  catching renamed, archived or stale flags and values that fail a schema,
  sharing PostHog resources with the adapter, choosing API keys, skipping
  without secrets, and checking a provider before switching to it. Not for
  unit tests of flag behavior (test-flags)."
metadata:
  purpose: "Teach how to catch drift between flag declarations and the provider (renamed, archived or stale flags and variations that fail a schema) in a CI test, before production silently serves fallbacks."
  type: core
  library: "@priemskiyyy/prism-check"
  library_version: "0.1.1"
sources:
  - src/index.ts
  - priemskiyyy/prism:docs/testing.md
requires:
  - "@priemskiyyy/prism#declare-flags"
---

# Checking the provider

Read declare-flags first. Drift between code and provider serves the fallback without failing anything:

- A flag renamed in one place reads `missing`.
- An archived flag stops being served.
- A variation the schema rejects reports a per-flag `VALIDATION` error that only flag details and the devtools show.

`@priemskiyyy/prism-check` lists the provider's flags through its REST API and compares them with the declarations, from an ordinary test.

## Rules

- Assert `checkFlags(definitions, providerFlags)` equals `[]`, without filtering (Setup).
- Use a provider API key that can list flags, never the client-side key (Using the client-side key).
- Import the adapter's PostHog `resources` into the check (Check PostHog with the adapter's resources).
- Skip when the secret is absent, and run against the real project in CI (Setup).

## Setup

```sh
pnpm add -D @priemskiyyy/prism-check
```

```ts
// src/launchdarkly.check.test.ts
import { checkFlags, launchDarklyFlags } from "@priemskiyyy/prism-check";
import { expect, test } from "vitest";
import { definitions } from "src/flags";

const apiKey = process.env.LAUNCHDARKLY_API_KEY;

test.skipIf(apiKey === undefined)(
  "LaunchDarkly serves every declared flag",
  async () => {
    const providerFlags = await launchDarklyFlags({
      apiKey: apiKey ?? "",
      projectKey: "web",
    });

    expect(checkFlags(definitions, providerFlags)).toEqual([]);
  },
);
```

- `checkFlags(definitions, providerFlags)` returns one problem per finding, in declaration order.
- Each problem carries the declaration `key` and the `providerKey`.
- Asserting `toEqual([])` prints every problem with its keys and values when the test fails.
- Before moving from one provider to another (migrate-to-prism), add the check for the new provider while the old one still serves production. A switch is safe when both checks pass.

| Code            | Meaning                                                                                                            |
| --------------- | ------------------------------------------------------------------------------------------------------------------ |
| `MISSING`       | The provider has no flag with this provider key, so the code always reads the fallback                             |
| `ARCHIVED`      | The provider archived the flag                                                                                     |
| `STALE`         | The provider considers the flag ready to remove: LaunchDarkly deprecated or `readyForCodeRemoval`, PostHog `STALE` |
| `INVALID_VALUE` | A value the provider can serve fails the flag's schema; the problem carries the `value` and the schema's `message` |

Listing rejects with a `PrismError`. Let it fail the test: a check that cannot read the provider has not passed.

| Code                    | Cause                                                                                                          |
| ----------------------- | -------------------------------------------------------------------------------------------------------------- |
| `AUTHENTICATION`        | Wrong key                                                                                                      |
| `FORBIDDEN`             | Missing scope                                                                                                  |
| `INVALID_CONFIGURATION` | Unknown project                                                                                                |
| `RATE_LIMITED`          | Too many requests                                                                                              |
| `PROTOCOL`              | Unexpected response, such as a next page at another origin than `baseUrl` or `host`, where the key is not sent |
| `NETWORK`               | Provider not reachable                                                                                         |

## Core Patterns

### Check PostHog with the adapter's resources

Use this for PostHog, where resources decide which part of which PostHog flag each provider key reads.

```ts
// src/posthogResources.ts
export const resources = {
  "new-composer": { flag: "new-composer", select: "enabled" },
  layout: { flag: "inbox-layout", select: "variant" },
} as const;
```

```ts
// src/posthog.check.test.ts
import { checkFlags, postHogFlags } from "@priemskiyyy/prism-check";
import { expect, test } from "vitest";
import { definitions } from "src/flags";
import { resources } from "src/posthogResources";

const apiKey = process.env.POSTHOG_PERSONAL_API_KEY;

test.skipIf(apiKey === undefined)(
  "PostHog serves every declared flag",
  async () => {
    const providerFlags = await postHogFlags({
      apiKey: apiKey ?? "",
      projectId: "12345",
      resources,
      host: "https://eu.posthog.com",
    });

    expect(checkFlags(definitions, providerFlags)).toEqual([]);
  },
);
```

- Pass the `resources` object the adapter uses, so each flag is checked against what its selection produces.
- Each selection produces its own values:
  - `enabled`: `true` and `false`.
  - `variant`: the variant keys.
  - `payload`: the parsed payloads.

## Common Mistakes

### HIGH: Using the client-side key

Wrong:

```ts
const apiKey = process.env.VITE_LAUNCHDARKLY_CLIENT_SIDE_ID;
```

Correct:

```ts
const apiKey = process.env.LAUNCHDARKLY_API_KEY;
```

The LaunchDarkly client-side ID and the PostHog project key (`phc_…`) cannot list flags. Use a LaunchDarkly API access token with read access to the project, and a PostHog personal API key (`phx_…`) with the `feature_flag:read` scope. Source: docs/testing.md#checking-the-provider.

### HIGH: Hand-written resources in the check

Wrong:

```ts
import { postHogFlags } from "@priemskiyyy/prism-check";

const providerFlags = await postHogFlags({
  apiKey: process.env.POSTHOG_PERSONAL_API_KEY ?? "",
  projectId: "12345",
  resources: { "new-composer": { flag: "new-composer", select: "enabled" } },
});
```

Correct:

```ts
import { postHogFlags } from "@priemskiyyy/prism-check";
import { resources } from "src/posthogResources";

const providerFlags = await postHogFlags({
  apiKey: process.env.POSTHOG_PERSONAL_API_KEY ?? "",
  projectId: "12345",
  resources,
});
```

Copying the PostHog resources into the test lets the check pass while the adapter reads a different flag or selection. Export one `resources` object and import it in both. Source: docs/testing.md#checking-the-provider.

### HIGH: Mocking the provider API in this test

Wrong:

```ts
import { vi } from "vitest";

vi.stubGlobal("fetch", async () => Response.json({ items: [] }));
```

Correct:

```ts
import { checkFlags, launchDarklyFlags } from "@priemskiyyy/prism-check";
import { expect, test } from "vitest";
import { definitions } from "src/flags";

const apiKey = process.env.LAUNCHDARKLY_API_KEY;

test.skipIf(apiKey === undefined)(
  "LaunchDarkly serves every declared flag",
  async () => {
    const providerFlags = await launchDarklyFlags({
      apiKey: apiKey ?? "",
      projectKey: "web",
    });

    expect(checkFlags(definitions, providerFlags)).toEqual([]);
  },
);
```

A stubbed `fetch` makes the check compare declarations with themselves. The check is only useful against the real project; unit tests of flag behavior belong to test-flags. Source: docs/testing.md.

### MEDIUM: Failing when the secret is absent

A required key breaks local runs and pull requests from forks. Skip with `test.skipIf(apiKey === undefined)` and make sure the CI job that matters has the secret. Source: docs/testing.md#checking-the-provider.

### MEDIUM: Filtering problems away

`checkFlags(...).filter((problem) => problem.code === "MISSING")` hides archived flags still read by code and variations the schema rejects. Fix the declaration or the provider; remove the code of a `STALE` flag. Source: src/checkFlags.ts.

### MEDIUM: EU or self-hosted instances

The defaults are LaunchDarkly's commercial API and PostHog US. For LaunchDarkly, pass `baseUrl`. For PostHog, pass `host`, for example `https://eu.posthog.com`. Otherwise every request fails with `AUTHENTICATION` or `INVALID_CONFIGURATION`. Source: docs/testing.md#checking-the-provider.

## Completion

- The check runs in CI with the secret present and passes, and it skips locally without the secret. If CI skips it, add the secret to the CI job.
- Rename a flag key in a declaration on a branch: the check fails with `MISSING` for that key. If it still passes, the test is filtering problems or not reaching the provider.
- Search the PostHog check for a `resources` literal: there is none, and it imports the adapter's `resources`. Move a literal into the shared module.
