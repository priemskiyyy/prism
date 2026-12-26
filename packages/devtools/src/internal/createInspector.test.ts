// @vitest-environment jsdom
import { Prism, flag } from "@priemskiyyy/prism";
import type { FlagDefinitions, JsonObject } from "@priemskiyyy/prism";
import { createMockAdapter } from "@priemskiyyy/prism/mock";
import { PrismDevtools } from "src/PrismDevtools";
import { afterEach, expect, test } from "vitest";
import { z } from "zod";

afterEach(() => {
  document.body.replaceChildren();
  window.localStorage.clear();
});

const mount = <S extends FlagDefinitions>(
  flags: Prism<S, JsonObject>,
  declared: S,
) => {
  const container = document.body.appendChild(document.createElement("div"));
  const devtools = new PrismDevtools({ flags, definitions: declared });

  devtools.mount(container);

  const row = container.firstElementChild?.shadowRoot?.querySelector(".flag");
  const input = row?.querySelector("textarea");
  const apply = row?.querySelector(".primary");

  if (
    !(input instanceof HTMLTextAreaElement) ||
    !(apply instanceof HTMLButtonElement)
  ) {
    throw new Error("Expected the first flag's override form.");
  }

  return {
    devtools,
    override: (value: unknown) => {
      input.value = JSON.stringify(value);
      apply.click();
    },
  };
};

test("replacing an override goes straight to the new value", async () => {
  const declared = { mode: flag(z.string(), { fallback: "fallback" }) };

  const flags = new Prism({
    flags: declared,
    adapter: createMockAdapter({
      evaluate: () => ({ mode: { value: "provider" } }),
    }),
  });

  const { devtools, override } = mount(flags, declared);
  const heard: string[] = [];

  await flags.start({ context: {} });
  flags.flag("mode").subscribe((value) => {
    heard.push(value);
  });
  override("one");
  override("two");
  expect(
    heard,
    "overriding a flag that already has an override replaces it",
  ).toEqual(["one", "two"]);
  devtools.unmount();
  await flags.dispose();
});

test("an override holds the same value handle.override would install", async () => {
  const declared = {
    path: flag(
      z.string().transform((value) => `/${value}`),
      { fallback: "home" },
    ),
  };

  const flags = new Prism({ flags: declared, adapter: createMockAdapter() });
  const release = flags.flag("path").override("inbox");
  const expected = flags.flag("path").get();

  release();

  const { devtools, override } = mount(flags, declared);

  override("inbox");
  expect(
    flags.flag("path").get(),
    "the panel overrides exactly like handle.override",
  ).toBe(expected);
  devtools.unmount();
  await flags.dispose();
});
