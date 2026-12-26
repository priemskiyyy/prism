import { Prism, flag } from "@priemskiyyy/prism";
import { createMockAdapter } from "@priemskiyyy/prism/mock";
import { createEffect, createMemo, createRoot, createSignal } from "solid-js";
import { useFlag } from "src/primitives/useFlag";
import { expect, test } from "vitest";
import { z } from "zod";

const createFlags = () =>
  new Prism({
    adapter: createMockAdapter<{ user: string }>({
      evaluate: ({ context: { user } }) => ({
        first: { value: `first of ${user}` },
        second: { value: `second of ${user}` },
      }),
    }),
    flags: {
      first: flag(z.string(), { fallback: "fallback" }),
      second: flag(z.string(), { fallback: "fallback" }),
    },
  });

test("a memo over two flags never mixes two contexts", async () => {
  const flags = createFlags();

  await flags.start({ context: { user: "a" } });

  const seen: string[] = [];

  const dispose = createRoot((disposeRoot) => {
    const first = useFlag(flags.flag("first"));
    const second = useFlag(flags.flag("second"));
    const both = createMemo(() => `${first()} + ${second()}`);

    createEffect(() => seen.push(both()));

    return disposeRoot;
  });

  await flags.context({ user: "b" });
  dispose();
  await flags.dispose();
  expect(
    seen,
    "a read is installed whole, so no computation sees half of a batch",
  ).toEqual([
    "first of a + second of a",
    "fallback + fallback",
    "first of b + second of b",
  ]);
});

test("a changed key is never paired with the previous key's value", async () => {
  const flags = createFlags();

  await flags.start({ context: { user: "a" } });

  const seen: string[] = [];
  const [key, setKey] = createSignal<"first" | "second">("first");

  const dispose = createRoot((disposeRoot) => {
    const value = useFlag(() => flags.flag(key()));

    const label = createMemo(() => `${key()}: ${value()}`);

    createEffect(() => seen.push(label()));

    return disposeRoot;
  });

  setKey("second");
  dispose();
  await flags.dispose();
  expect(seen, "an accessor key stays reactive").toEqual([
    "first: first of a",
    "second: second of a",
  ]);
});

test("a change between the first read and the mount reaches whoever has read", async () => {
  const flags = createFlags();
  const seen: string[] = [];

  const dispose = createRoot((disposeRoot) => {
    const first = useFlag(flags.flag("first"));

    // A memo runs at once, and an effect only after the whole root is set up.
    createMemo(() => seen.push(first()));
    flags.flag("first").override("changed");

    return disposeRoot;
  });

  expect(seen).toEqual(["fallback", "changed"]);
  dispose();
  await flags.dispose();
});
