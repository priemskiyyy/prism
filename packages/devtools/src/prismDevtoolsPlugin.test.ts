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

vi.setConfig({ testTimeout: 30_000 });

const mountedShells: Array<() => void> = [];

const mountShell = (shell: TanStackDevtoolsCore) => {
  let mounted = true;

  const unmount = () => {
    if (!mounted) {
      return;
    }

    mounted = false;
    shell.unmount();
  };

  shell.mount(document.body.appendChild(document.createElement("div")));
  mountedShells.push(unmount);

  return unmount;
};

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
  mountedShells.splice(0).forEach((unmount) => {
    unmount();
  });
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

  const unmount = mountShell(shell);

  const { pane, host, shadow } = await waitForPluginPane("prism");

  expect(host.dataset["theme"]).toBe("dark");
  expect(shadow.querySelectorAll(".flag")).toHaveLength(2);
  await flags.start({ context: {} });
  expect(shadow.querySelector(".flag .resolution")?.textContent).toBe(
    "resolved",
  );
  unmount();
  expect(host.isConnected).toBe(false);
  expect(pane.contains(host)).toBe(false);
  await flags.dispose();
});

test("a plugin for another runtime replaces the inspector in the pane", async () => {
  const flags = createFlags();
  const nextFlags = createFlags();

  const shell = new TanStackDevtoolsCore({
    config: { defaultOpen: true },
    plugins: [
      { ...prismDevtoolsPlugin({ flags, definitions }), defaultOpen: true },
    ],
  });

  mountShell(shell);

  const { host } = await waitForPluginPane("prism");
  const next = prismDevtoolsPlugin({ flags: nextFlags, definitions });
  const render = vi.spyOn(next, "render");

  shell.setConfig({ plugins: [{ ...next, defaultOpen: true }] });
  await vi.waitFor(() => expect(render).toHaveBeenCalled());

  const { pane } = await waitForPluginPane("prism");

  const hosts = [...pane.querySelectorAll("div")].filter(
    (element) => element.shadowRoot !== null,
  );

  expect(hosts).toHaveLength(1);
  expect(hosts).not.toContain(host);
  expect(host.isConnected).toBe(false);

  await flags.dispose();
  await nextFlags.dispose();
});

test("a plugin created again for the same runtime keeps one inspector in the pane", async () => {
  const flags = createFlags();

  const shell = new TanStackDevtoolsCore({
    config: { defaultOpen: true },
    plugins: [
      { ...prismDevtoolsPlugin({ flags, definitions }), defaultOpen: true },
    ],
  });

  mountShell(shell);

  const { host } = await waitForPluginPane("prism");
  const next = prismDevtoolsPlugin({ flags, definitions });
  const render = vi.spyOn(next, "render");

  shell.setConfig({ plugins: [{ ...next, defaultOpen: true }] });
  await vi.waitFor(() => expect(render).toHaveBeenCalled());

  const { pane } = await waitForPluginPane("prism");

  expect(
    [...pane.querySelectorAll("div")].filter(
      (element) => element.shadowRoot !== null,
    ),
  ).toEqual([host]);

  await flags.dispose();
});
