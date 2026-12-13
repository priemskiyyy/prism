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
