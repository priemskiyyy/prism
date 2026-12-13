// @vitest-environment jsdom
import { TanStackDevtoolsCore } from "@tanstack/devtools";
import type { TanStackDevtoolsPlugin } from "@tanstack/devtools";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { prismDevtoolsPlugin } from "src/prismDevtoolsPlugin";
import {
  createFlags,
  definitions,
  waitForPluginPane,
} from "src/testing/fixtures";

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  window.localStorage.clear();
});

test("renders the inspector in a TanStack Devtools pane and unmounts it with the pane", async () => {
  const flags = createFlags();

  const plugin: TanStackDevtoolsPlugin = prismDevtoolsPlugin({
    flags,
    definitions,
  });

  const shell = new TanStackDevtoolsCore({
    config: { defaultOpen: true, theme: "dark" },
    plugins: [{ ...plugin, defaultOpen: true }],
  });

  shell.mount(document.body.appendChild(document.createElement("div")));

  const { pane, host, shadow } = await waitForPluginPane("prism");

  expect(host.dataset["theme"]).toBe("dark");
  expect(shadow.querySelectorAll(".flag")).toHaveLength(2);
  await flags.start({ context: {} });
  expect(shadow.querySelector(".flag .resolution")?.textContent).toBe(
    "resolved",
  );
  shell.unmount();
  expect(host.isConnected).toBe(false);
  expect(pane.contains(host)).toBe(false);
  await flags.dispose();
});
