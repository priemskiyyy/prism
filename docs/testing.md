---
description: "Testing with Prism: memory adapters and overrides for component tests, createMockAdapter for controlled reads and identifies, testing loading and error states, the adapter conformance suite, and checking LaunchDarkly or PostHog against your declarations."
---

# Testing

Flags are data, so most tests only need to choose the values. These tools cover everything from component tests to adapter authoring and the provider itself.

| Tool                | From                         | Use it for                                                     |
| ------------------- | ---------------------------- | -------------------------------------------------------------- |
| `memory`            | `@priemskiyyy/prism-memory`  | Components that need specific values                           |
| `handle.override`   | the core                     | One value for one test                                         |
| `createMockAdapter` | `@priemskiyyy/prism/mock`    | Controlling when reads and identifies settle, and failing them |
| `testFlagAdapter`   | `@priemskiyyy/prism/testing` | Checking that your own adapter follows the contract            |
| `checkFlags`        | `@priemskiyyy/prism-check`   | Checking that the provider serves what the code declares       |

## Components with fixed values

Create a runtime per test with the memory adapter and render under the provider:

```tsx
import { Prism } from "@priemskiyyy/prism";
import type { JsonValue } from "@priemskiyyy/prism";
import { memory } from "@priemskiyyy/prism-memory";
import { PrismProvider } from "@priemskiyyy/prism-react";
import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { definitions } from "src/flags/definitions";

const renderWithFlags = async (values: Record<string, JsonValue>) => {
  const flags = new Prism({
    flags: definitions,
    adapter: memory({ values: () => values }),
  });

  await flags.start({ context: { userId: "test" } });
  render(
    <PrismProvider flags={flags}>
      <Composer />
    </PrismProvider>,
  );

  return flags;
};

test("shows the new composer when the flag is on", async () => {
  const flags = await renderWithFlags({ composer: true });

  expect(screen.getByRole("heading").textContent).toBe("New composer");
  await flags.dispose();
});
```

Values still go through the schemas, so a test with a value the provider could never send fails the way production would.

## One value for one test

```tsx
import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";

test("the classic composer hides the toolbar", async () => {
  const release = flags.flag("composer").override(false);

  render(<Composer />);
  expect(screen.queryByRole("toolbar")).toBeNull();
  release();
});
```

Overrides work before `start`, so a component test does not even need a read.

## Loading and failure

`createMockAdapter` hands you every read and identify to settle when you choose:

```tsx
import { Prism } from "@priemskiyyy/prism";
import { createMockAdapter } from "@priemskiyyy/prism/mock";
import { PrismProvider } from "@priemskiyyy/prism-react";
import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";

test("shows a skeleton until the flags are known", async () => {
  const adapter = createMockAdapter({ manualReads: true });
  const flags = new Prism({ flags: definitions, adapter });
  const started = flags.start({ context: { userId: "test" } });

  render(
    <PrismProvider flags={flags}>
      <Inbox />
    </PrismProvider>,
  );
  expect(screen.getByRole("status").textContent).toBe("Loading");

  await vi.waitFor(() => expect(adapter.controller.reads).toHaveLength(1));
  adapter.controller.reads[0]?.resolve({ "inbox-layout": { value: "split" } });
  await started;

  expect((await screen.findByRole("heading")).textContent).toBe("Split inbox");
});
```

| Option             | Meaning                                                    |
| ------------------ | ---------------------------------------------------------- |
| `evaluate`         | `(request) => Evaluations`, what an automatic read returns |
| `manualReads`      | Keep reads open until you call `resolve` or `reject`       |
| `manualIdentifies` | Keep identifies open until you call `resolve` or `reject`  |
| `onDispose`        | Runs when the runtime releases the adapter                 |

`adapter.controller` records what happened: `reads` and `identifies` with their requests and `resolve`/`reject` functions, the `opens`, `disposals` and `observers` counts, and `invalidate()` to simulate a provider change event. Reject a read with a `PrismError` to test error states:

<!-- snippet: fragment -->

```ts
adapter.controller.reads[0]?.reject(new PrismError({ code: "NETWORK" }));
```

## Testing an adapter

`testFlagAdapter` runs the conformance suite in Vitest. Give it a fresh fixture per test:

```ts
import { testFlagAdapter } from "@priemskiyyy/prism/testing";
import { expect } from "vitest";

testFlagAdapter({
  name: "my-provider",
  create: () => {
    const client = createFakeClient();

    return {
      adapter: myProvider({ client, context: (context) => context }),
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

It checks that the adapter identifies and reads both contexts, disposes once, and rejects `identify` and `read` afterwards. Test your provider's change events and identify failures beside it. [Writing an adapter](writing-an-adapter.md) describes the contract.

## Checking the provider

Code and provider drift apart: a flag is renamed in one place, archived while code still reads it, or given a variation the schema rejects. Each of these silently serves the fallback in production. `@priemskiyyy/prism-check` compares the two from a test:

```sh
pnpm add -D @priemskiyyy/prism-check
```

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

For PostHog, pass the same `resources` you gave the adapter, so each flag is checked against the values its selection produces: `true` and `false` for `enabled`, the variant keys for `variant`, and the parsed payloads for `payload`:

```ts
import { checkFlags, postHogFlags } from "@priemskiyyy/prism-check";
import { expect, test } from "vitest";
import { definitions } from "src/flags/definitions";
import { resources } from "src/flags/posthog";

test("PostHog serves every declared flag", async () => {
  const providerFlags = await postHogFlags({
    apiKey: process.env.POSTHOG_PERSONAL_API_KEY ?? "",
    projectId: "12345",
    resources,
  });

  expect(checkFlags(definitions, providerFlags)).toEqual([]);
});
```

`checkFlags` returns one problem per finding, in declaration order:

| Code            | Meaning                                                                                                                                  |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `MISSING`       | The provider has no flag with this provider key, so the code always reads the fallback                                                   |
| `ARCHIVED`      | The provider archived the flag                                                                                                           |
| `STALE`         | The provider considers the flag ready to remove: LaunchDarkly's deprecated flags and `readyForCodeRemoval`, and PostHog's `STALE` status |
| `INVALID_VALUE` | A value the provider can serve fails the flag's schema. The problem carries the `value` and the schema's `message`                       |

The LaunchDarkly key needs read access to the project, and the PostHog personal API key the `feature_flag:read` scope. Keep both in CI secrets and skip the test when they are absent. `baseUrl` and `host` point at the EU or federal instances. Failures reject with a `PrismError`: `AUTHENTICATION`, `FORBIDDEN`, `RATE_LIMITED`, `INVALID_CONFIGURATION` for an unknown project, `PROTOCOL` for an unexpected response and `NETWORK` otherwise. The key only goes to the origin of `baseUrl` or `host`: a list whose next page is somewhere else, or was read before, rejects with `PROTOCOL`.
