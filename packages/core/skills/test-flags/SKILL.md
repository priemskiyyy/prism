---
name: test-flags
description: "Use when writing tests for code that reads Prism feature flags
  with @priemskiyyy/prism: rendering a component with chosen flag values,
  forcing one flag for one test, testing the loading skeleton and a failed
  read, changing values in the middle of a test, or testing routers and API
  clients that read flags. Not for checking a live provider against the
  declarations (check-provider-flags) or testing an adapter you wrote
  (write-adapter)."
metadata:
  purpose: "Teach tests that drive flags through a real runtime with the memory adapter, overrides or the mock adapter, so schemas, registration and loading states stay covered, instead of mocking the hooks."
  type: core
  library: "@priemskiyyy/prism"
  library_version: "0.1.1"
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

## Rules

- Run the real runtime and the real hooks; never mock `@priemskiyyy/prism` or a binding (Setup).
- Choose values with the memory adapter, keyed by provider key (Setup).
- Force one value for one test with an override, and release it in `finally` (Override one flag for one test).
- Settle reads by hand with `createMockAdapter` to test loading and failure states (Test loading and failure states with the mock adapter).
- Dispose every runtime a test starts (Setup).

| Tool                | Import from                  | Use it for                                         |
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

A runtime per test, started before render and disposed after, keeps tests independent. The memory adapter matches values by provider key. `composer` is declared with `key: "new-composer"`, so the test sets `"new-composer"`. Keys the test leaves out keep their fallback with the resolution `missing`.

## Core Patterns

### Override one flag for one test

Use this when a component test needs one value and no read at all.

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

- Overrides work before `start`, so the runtime never reads.
- They are validated by the schema: a rejected value throws `VALIDATION`.
- They are keyed by declaration key.
- Always release them, or later tests inherit the value.

### Change values during a test

Use this to test code that must follow a provider change.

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

- The memory adapter has no change events. Change what `values` returns, then `await flags.refresh()`.

### Test loading and failure states with the mock adapter

Use `createMockAdapter` when the test decides when a read lands, or makes it fail.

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
  const isPending = useFlagDetails(
    "layout",
    (details) => details.resolution === "pending",
  );
  const layout = useFlag("layout");

  if (isPending) {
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

- `adapter.controller.reads` and `adapter.controller.identifies` record each call. Each entry has its request or context, `settled`, `resolve` and `reject`.
- The controller also counts `opens`, `disposals` and `observers`.
- `adapter.controller.invalidate()` simulates a provider change event.
- Resolve reads with provider keys, as a real adapter returns them.

### Test code outside components with handles

Use this for routers, API clients and analytics, which read handles directly and need no provider.

```ts
import { expect, test } from "vitest";
import { flags } from "src/flags";

const uploadLimit = () => flags.flag("uploads").get().maxFiles;

test("the upload limit follows the flag", () => {
  const release = flags.flag("uploads").override({ maxFiles: 10 });

  try {
    expect(uploadLimit()).toBe(10);
  } finally {
    release();
  }
});
```

- Build the runtime with the memory adapter, or override the handle, then call the code under test.

## Common Mistakes

### HIGH: Mocking the hooks

Wrong:

```ts
import { vi } from "vitest";

vi.mock("@priemskiyyy/prism-react", () => ({ useFlag: () => true }));
```

Correct:

```tsx
import { PrismProvider, useFlag } from "@priemskiyyy/prism-react";
import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { flags } from "src/flags";

const Toolbar = () => (useFlag("composer") ? <div role="toolbar" /> : null);

test("the new composer shows the toolbar", () => {
  const release = flags.flag("composer").override(true);

  try {
    render(
      <PrismProvider flags={flags}>
        <Toolbar />
      </PrismProvider>,
    );
    expect(screen.getAllByRole("toolbar")).toHaveLength(1);
  } finally {
    release();
  }
});
```

The mocked test passes while the schema, the `Register` augmentation, provider keys and loading states go untested, and every flag reads `true`. Run the real hooks against a runtime with the memory adapter or an override. Source: docs/testing.md.

### HIGH: Declaration keys where provider keys belong

Wrong:

```ts
import { Prism } from "@priemskiyyy/prism";
import { memory } from "@priemskiyyy/prism-memory";
import { definitions } from "src/flags";
import type { AppContext } from "src/flags";

export const flags = new Prism({
  flags: definitions,
  adapter: memory<AppContext>({ values: () => ({ composer: true }) }),
});
```

Correct:

```ts
import { Prism } from "@priemskiyyy/prism";
import { memory } from "@priemskiyyy/prism-memory";
import { definitions } from "src/flags";
import type { AppContext } from "src/flags";

export const flags = new Prism({
  flags: definitions,
  adapter: memory<AppContext>({ values: () => ({ "new-composer": true }) }),
});
```

The memory adapter's `values` and mock read evaluations are keyed by provider key. For a flag declared with `key: "new-composer"`, the Wrong version leaves it on its fallback with the resolution `missing`. Overrides, hooks and handles use declaration keys. Source: packages/adapters/memory/src/memory.ts.

### HIGH: Leaking state between tests

Wrong:

```ts
import { expect, test } from "vitest";
import { flags } from "src/flags";

test("the composer is on", () => {
  flags.flag("composer").override(true);

  expect(flags.flag("composer").get()).toBe(true);
});
```

Correct:

```ts
import { expect, test } from "vitest";
import { flags } from "src/flags";

test("the composer is on", () => {
  const release = flags.flag("composer").override(true);

  try {
    expect(flags.flag("composer").get()).toBe(true);
  } finally {
    release();
  }
});
```

A module-level runtime with an unreleased override, or a runtime started in one test and never disposed, makes tests depend on their order. Release overrides in `finally` or `afterEach`. Create a runtime per test when the test reads, and `await flags.dispose()` afterwards. Source: docs/overrides.md#precedence-and-release.

### MEDIUM: Key-based hooks without a provider

`useFlag("composer")` outside `PrismProvider` throws. The error is a `PrismError` with the code `INVALID_CONFIGURATION`. Wrap the rendered tree, or read a handle with `useFlag(flags.flag("composer"))`. Source: docs/troubleshooting.md.

### MEDIUM: Asserting before the read lands

`start` resolves when the first read is applied. Await it before asserting resolved values, or use `findBy` queries and `vi.waitFor` around a manual read. Source: docs/runtime.md#lifecycle.

## Completion

- Search the tests for `vi.mock("@priemskiyyy/`: there are no results. Replace any hit with the memory adapter or an override.
- Run the suite with `vitest run --sequence.shuffle`: it passes in every order. A test that fails only in some orders leaks an override or a runtime; release or dispose it.
- Each loading, `missing` and failed-read path the UI handles has a test. Add a missing one with `createMockAdapter`.
