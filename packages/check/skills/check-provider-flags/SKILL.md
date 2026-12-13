---
name: check-provider-flags
description: "Use when verifying in CI that a feature flag provider still
  matches the Prism declarations with @priemskiyyy/prism-check: checkFlags
  with launchDarklyFlags or postHogFlags, MISSING, ARCHIVED, STALE and
  INVALID_VALUE problems, sharing PostHog resources with the adapter, API
  key scopes, skipping without secrets, and checking a provider before
  switching to it."
metadata:
  purpose: "Teach how to catch drift between flag declarations and the provider (renamed, archived or stale flags and variations that fail a schema) in a CI test, before production silently serves fallbacks."
  type: core
  library: "@priemskiyyy/prism-check"
  library_version: "0.1.0"
sources:
  - src/index.ts
  - priemskiyyy/prism:docs/testing.md
requires:
  - "@priemskiyyy/prism#declare-flags"
---

# Checking the provider

Read declare-flags first. Drift between code and provider serves the fallback without failing anything: a flag renamed in one place reads `missing`, an archived flag stops being served, and a variation the schema rejects reports a per-flag `VALIDATION` error that only flag details and the devtools show. `@priemskiyyy/prism-check` lists the provider's flags through its REST API and compares them with the declarations, from an ordinary test.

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

`checkFlags(definitions, providerFlags)` returns one problem per finding, in declaration order, each with the declaration `key` and the `providerKey`:

| Code            | Meaning                                                                                                            |
| --------------- | ------------------------------------------------------------------------------------------------------------------ |
| `MISSING`       | The provider has no flag with this provider key, so the code always reads the fallback                             |
| `ARCHIVED`      | The provider archived the flag                                                                                     |
| `STALE`         | The provider considers the flag ready to remove: LaunchDarkly deprecated or `readyForCodeRemoval`, PostHog `STALE` |
| `INVALID_VALUE` | A value the provider can serve fails the flag's schema; the problem carries the `value` and the schema's `message` |

Asserting `toEqual([])` prints every problem with its keys and values when the test fails.

## Core Patterns

### PostHog: share the adapter's resources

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

Pass the `resources` object the adapter uses, so each flag is checked against what its selection produces: `true` and `false` for `enabled`, the variant keys for `variant`, the parsed payloads for `payload`.

### Check the next provider before switching

Before moving from one provider to another (migrate-to-prism), add the check for the new provider while the old one still serves production. A switch is safe when both checks pass.

### Errors

Listing rejects with a `PrismError`: `AUTHENTICATION` (wrong key), `FORBIDDEN` (missing scope), `INVALID_CONFIGURATION` (unknown project), `RATE_LIMITED`, `PROTOCOL` (unexpected response) or `NETWORK`. Let it fail the test; a check that cannot read the provider has not passed.

## Common Mistakes

### HIGH: Using the client-side key

The LaunchDarkly client-side ID and the PostHog project key (`phc_…`) cannot list flags. Use a LaunchDarkly API access token with read access to the project, and a PostHog personal API key (`phx_…`) with the `feature_flag:read` scope. Source: docs/testing.md#checking-the-provider.

### HIGH: Hand-written resources in the check

Copying the PostHog resources into the test lets the check pass while the adapter reads a different flag or selection. Export one `resources` object and import it in both. Source: docs/testing.md#checking-the-provider.

### HIGH: Mocking the provider API in this test

A stubbed `fetch` makes the check compare declarations with themselves. The check is only useful against the real project; unit tests of flag behavior belong to test-flags. Source: docs/testing.md.

### MEDIUM: Failing when the secret is absent

A required key breaks local runs and pull requests from forks. Skip with `test.skipIf(apiKey === undefined)` and make sure the CI job that matters has the secret. Source: docs/testing.md#checking-the-provider.

### MEDIUM: Filtering problems away

`checkFlags(...).filter((problem) => problem.code === "MISSING")` hides archived flags still read by code and variations the schema rejects. Fix the declaration or the provider; remove the code of a `STALE` flag. Source: src/checkFlags.ts.

### MEDIUM: EU or self-hosted instances

The defaults are LaunchDarkly's commercial API and PostHog US. Pass `baseUrl` (LaunchDarkly) or `host` (PostHog, for example `https://eu.posthog.com`), or every request fails with `AUTHENTICATION` or `INVALID_CONFIGURATION`. Source: docs/testing.md#checking-the-provider.

## Completion

- The check runs in CI with the secret present and passes; it skips locally without it.
- Renaming a flag key in a declaration makes the check fail with `MISSING` for that key.
- PostHog checks import the same `resources` as the adapter.
