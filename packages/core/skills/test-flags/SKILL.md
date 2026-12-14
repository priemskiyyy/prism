---
name: test-flags
description: "Use when testing code that reads Prism feature flags: component
  tests with the memory adapter or handle.override, loading and failure
  states with createMockAdapter from @priemskiyyy/prism/mock, controlled
  identifies and invalidations, and disposing runtimes between tests. Not for
  checking a live provider against the declarations (check-provider-flags)."
metadata:
  purpose: "Teach tests that drive flags through a real runtime with the memory adapter, overrides or the mock adapter, so schemas, registration and loading states stay covered, instead of mocking the hooks."
  type: core
  library: "@priemskiyyy/prism"
  library_version: "0.1.0"
sources:
  - src/mock.ts
  - priemskiyyy/prism:docs/testing.md
  - priemskiyyy/prism:docs/adapters/memory.md
  - priemskiyyy/prism:packages/adapters/memory/src/memory.ts
requires:
  - declare-flags
---

# Testing code that reads Prism flags

Read declare-flags first. Flags are data, so a test chooses values and runs the real runtime with them. Values still pass through the schemas, so a test with a value the provider could never send fails the way production would.

| Tool                | From                         | Use it for                                         |
| ------------------- | ---------------------------- | -------------------------------------------------- |
| `memory`            | `@priemskiyyy/prism-memory`  | Components that need specific values               |
| `handle.override`   | the core                     | One value for one test, no read needed             |
| `createMockAdapter` | `@priemskiyyy/prism/mock`    | When reads and identifies settle, and failing them |
| `testFlagAdapter`   | `@priemskiyyy/prism/testing` | An adapter you wrote (write-adapter)               |

## Setup

```tsx
import { Prism } from "@priemskiyyy/prism";
import type { JsonValue } from "@priemskiyyy/prism";
import { memory } from "@priemskiyyy/prism-memory";
import { PrismProvider, useFlag } from "@priemskiyyy/prism-react";
import { render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { definitions } from "src/flags";
import type { AppContext } from "src/flags";

const Composer = () =>
  useFlag("composer") ? <h1>New composer</h1> : <h1>Classic composer</h1>;

const runtimes = new Set<Prism<typeof definitions, AppContext>>();

const renderWithFlags = async (values: Record<string, JsonValue>) => {
  const flags = new Prism({
    flags: definitions,
    adapter: memory<AppContext>({ values: () => values }),
  });

  runtimes.add(flags);
  await flags.start({ context: { userId: "test", workspaceId: "test" } });
  render(
    <PrismProvider flags={flags}>
      <Composer />
    </PrismProvider>,
  );

  return flags;
};

afterEach(async () => {
  await Promise.all([...runtimes].map((flags) => flags.dispose()));
  runtimes.clear();
});

test("shows the new composer when the flag is on", async () => {
  await renderWithFlags({ "new-composer": true });

  expect(screen.getByRole("heading").textContent).toBe("New composer");
});
```

A runtime per test, started before render and disposed after, keeps tests independent. The memory adapter matches values by provider key: `composer` is declared with `key: "new-composer"`, so the test sets `"new-composer"`. Keys it leaves out keep their fallback with the resolution `missing`.

## Core Patterns

### Override one flag for one test

```tsx
import { PrismProvider, useFlag } from "@priemskiyyy/prism-react";
import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { flags } from "src/flags";

const Toolbar = () => (useFlag("composer") ? <div role="toolbar" /> : null);

test("the classic composer hides the toolbar", () => {
  const release = flags.flag("composer").override(false);

  try {
    render(
      <PrismProvider flags={flags}>
        <Toolbar />
      </PrismProvider>,
    );
    expect(screen.queryByRole("toolbar")).toBeNull();
  } finally {
    release();
  }
});
```

Overrides work before `start`, so a component test needs no read at all. They are validated by the schema (a rejected value throws `VALIDATION`), and they are keyed by declaration key. Always release them, or later tests inherit the value.

### Change values during a test

```ts
import { Prism } from "@priemskiyyy/prism";
import type { JsonValue } from "@priemskiyyy/prism";
import { memory } from "@priemskiyyy/prism-memory";
import { expect, test } from "vitest";
import { definitions } from "src/flags";
import type { AppContext } from "src/flags";

test("listeners hear a provider change", async () => {
  const values = new Map<string, JsonValue>([["new-composer", false]]);
  const flags = new Prism({
    flags: definitions,
    adapter: memory<AppContext>({ values: () => Object.fromEntries(values) }),
  });
  const seen: boolean[] = [];

  await flags.start({ context: { userId: "test", workspaceId: "test" } });
  flags.flag("composer").subscribe((enabled) => {
    seen.push(enabled);
  });

  values.set("new-composer", true);
  await flags.refresh();

  expect(seen).toEqual([true]);
  await flags.dispose();
});
```

The memory adapter has no change events: change what `values` returns, then `await flags.refresh()`.

### Test loading and failure states with the mock adapter

```tsx
import { Prism, PrismError } from "@priemskiyyy/prism";
import { createMockAdapter } from "@priemskiyyy/prism/mock";
import {
  PrismProvider,
  useFlag,
  useFlagDetails,
} from "@priemskiyyy/prism-react";
import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { definitions } from "src/flags";
import type { AppContext } from "src/flags";

const Inbox = () => {
  const resolution = useFlagDetails("layout", (details) => details.resolution);
  const layout = useFlag("layout");

  if (resolution === "pending") {
    return <p role="status">Loading</p>;
  }

  return <h1>{layout} inbox</h1>;
};

test("shows a skeleton until the flags are known", async () => {
  const adapter = createMockAdapter<AppContext>({ manualReads: true });
  const flags = new Prism({ flags: definitions, adapter });
  const started = flags.start({
    context: { userId: "test", workspaceId: "test" },
  });

  render(
    <PrismProvider flags={flags}>
      <Inbox />
    </PrismProvider>,
  );
  expect(screen.getByRole("status").textContent).toBe("Loading");

  await vi.waitFor(() => expect(adapter.controller.reads).toHaveLength(1));
  adapter.controller.reads[0]?.resolve({ layout: { value: "split" } });
  await started;

  expect((await screen.findByRole("heading")).textContent).toBe("split inbox");
  await flags.dispose();
});

test("keeps the values when a read fails", async () => {
  const adapter = createMockAdapter<AppContext>({ manualReads: true });
  const flags = new Prism({ flags: definitions, adapter });
  const started = flags.start({
    context: { userId: "test", workspaceId: "test" },
  });

  await vi.waitFor(() => expect(adapter.controller.reads).toHaveLength(1));
  adapter.controller.reads[0]?.reject(new PrismError({ code: "NETWORK" }));

  await expect(started).rejects.toMatchObject({ code: "NETWORK" });
  expect(flags.status.get().state).toBe("error");
  expect(flags.flag("layout").get()).toBe("classic");
  await flags.dispose();
});
```

| Option             | Meaning                                                    |
| ------------------ | ---------------------------------------------------------- |
| `evaluate`         | `(request) => Evaluations`, what an automatic read returns |
| `manualReads`      | Keep reads open until you call `resolve` or `reject`       |
| `manualIdentifies` | Keep identifies open until you call `resolve` or `reject`  |
| `onDispose`        | Runs when the runtime releases the adapter                 |

`adapter.controller` records `reads` and `identifies` (each with its request or context, `settled`, `resolve` and `reject`), the `opens`, `disposals` and `observers` counts, and `invalidate()` to simulate a provider change event. Resolve reads with provider keys, as a real adapter returns them.

### Test code outside components with handles

Routers, API clients and analytics read handles directly and need no provider. Build the runtime with the memory adapter or override the handle, then call the code under test.

## Common Mistakes

### HIGH: Mocking the hooks

Wrong:

```ts no-check
vi.mock("@priemskiyyy/prism-react", () => ({ useFlag: () => true }));
```

The test passes while the schema, the `Register` augmentation, provider keys and loading states are untested, and every flag reads `true`. Run the real hooks against a runtime with the memory adapter or an override. Source: docs/testing.md.

### HIGH: Declaration keys where provider keys belong

The memory adapter's `values` and mock read evaluations are keyed by provider key. `memory({ values: () => ({ composer: true }) })` for a flag declared with `key: "new-composer"` leaves it on its fallback with the resolution `missing`. Overrides, hooks and handles use declaration keys. Source: packages/adapters/memory/src/memory.ts.

### HIGH: Leaking state between tests

A module-level runtime with an unreleased override, or a runtime started in one test and never disposed, makes tests depend on their order. Release overrides in `finally` or `afterEach`, create a runtime per test when the test reads, and `await flags.dispose()` afterwards. Source: docs/overrides.md#precedence-and-release.

### MEDIUM: Key-based hooks without a provider

`useFlag("composer")` outside `PrismProvider` throws `PrismError` `INVALID_CONFIGURATION`. Wrap the rendered tree, or read a handle (`useFlag(flags.flag("composer"))`). Source: docs/troubleshooting.md.

### MEDIUM: Asserting before the read lands

`start` resolves when the first read is applied. Await it before asserting resolved values, or use `findBy` queries and `vi.waitFor` around a manual read. Source: docs/runtime.md#lifecycle.

## Completion

- Tests use the real hooks and runtime; nothing mocks `@priemskiyyy/prism` or a binding.
- Each test disposes the runtimes it started and releases its overrides.
- Loading, `missing` and failed-read paths each have a test where they matter to the UI.
