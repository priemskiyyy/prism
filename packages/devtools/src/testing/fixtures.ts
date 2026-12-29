import { Prism, flag } from "@priemskiyyy/prism";
import { createMockAdapter } from "@priemskiyyy/prism/mock";
import { vi } from "vitest";
import { z } from "zod";

export const definitions = {
  enabled: flag(z.boolean(), { fallback: false }),
  limits: flag(z.object({ maxFiles: z.number().int().max(20) }), {
    fallback: { maxFiles: 1 },
  }),
};

export const createFlags = () =>
  new Prism({
    flags: definitions,
    adapter: createMockAdapter({
      evaluate: () => ({
        enabled: { value: true },
        limits: { value: { maxFiles: 5 } },
      }),
    }),
  });

const findDevtoolsHost = (container: ParentNode) => {
  for (const host of container.querySelectorAll("div")) {
    if (host.shadowRoot !== null) {
      return { host, shadow: host.shadowRoot };
    }
  }

  return undefined;
};

export const getDevtoolsHost = (container: ParentNode) => {
  const found = findDevtoolsHost(container);

  if (found === undefined) {
    throw new Error("Expected the devtools host and its shadow root.");
  }

  return found;
};

/** Lets the TanStack Devtools shell mount in jsdom, which cannot measure its panes. */
export const prepareShell = () => {
  // The shell keeps its styles in the element that a browser finds as `window._goober`. Without it, it adds a `<style>`
  // for each class, which jsdom parses and role queries look through. In a `<template>` they cost nothing.
  vi.stubGlobal("_goober", document.createElement("template"));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
};

export const waitForPluginPane = (pluginId: string) =>
  vi.waitFor(
    () => {
      const pane = document.querySelector(
        `[data-testid="plugin-pane-${pluginId}"]`,
      );

      const found = pane === null ? undefined : findDevtoolsHost(pane);

      if (pane === null || found === undefined) {
        throw new Error(
          `Timed out waiting for the ${pluginId} pane to render.`,
        );
      }

      return { pane, ...found };
    },
    { timeout: 10_000, interval: 10 },
  );
