# @priemskiyyy/prism-check

Checks from a test that a feature flag provider serves what your code declares. It reports flags the provider does not have or archived, and values it can serve that the flag's own schema rejects: each of these serves the fallback in production without an error. It also reports flags the provider considers stale, so they can be removed from the code.

```ts
import { checkFlags, launchDarklyFlags } from "@priemskiyyy/prism-check";
import { expect, test } from "vitest";
import { definitions } from "src/flags/definitions";

test("LaunchDarkly serves every declared flag", async () => {
  const providerFlags = await launchDarklyFlags({
    apiKey: process.env.LAUNCHDARKLY_API_KEY ?? "",
    projectKey: "web",
  });

  expect(checkFlags(definitions, providerFlags)).toEqual([]);
});
```

`postHogFlags({ apiKey, projectId, resources })` does the same for PostHog with the `resources` you gave the adapter. `checkFlags` is pure, so you can also build the `ProviderFlag` list yourself for another provider. [Testing](https://github.com/priemskiyyy/prism/blob/main/docs/testing.md#checking-the-provider) has the details.
