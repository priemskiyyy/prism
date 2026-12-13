// @vitest-environment jsdom
import { StrictMode } from "react";
import { TanStackDevtools } from "@tanstack/react-devtools";
import type { TanStackDevtoolsReactPlugin } from "@tanstack/react-devtools";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PrismDevtoolsPanel, prismDevtoolsPlugin } from "src/react";
import {
  createFlags,
  definitions,
  getDevtoolsHost,
  waitForPluginPane,
} from "src/testing/fixtures";

vi.setConfig({ testTimeout: 30_000 });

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
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

test("the panel applies a theme change in place and unmounts with the component", async () => {
  const flags = createFlags();

  const view = render(
    <StrictMode>
      <PrismDevtoolsPanel
        flags={flags}
        definitions={definitions}
        theme="dark"
      />
    </StrictMode>,
  );

  const { host } = getDevtoolsHost(view.container);

  expect(
    [...view.container.querySelectorAll("div")].filter(
      (element) => element.shadowRoot !== null,
    ),
  ).toHaveLength(1);
  expect(host.dataset["theme"]).toBe("dark");
  view.rerender(
    <StrictMode>
      <PrismDevtoolsPanel
        flags={flags}
        definitions={definitions}
        theme="light"
      />
    </StrictMode>,
  );
  expect(getDevtoolsHost(view.container).host).toBe(host);
  expect(host.dataset["theme"]).toBe("light");
  view.unmount();
  expect(host.isConnected).toBe(false);
  await flags.dispose();
});

test("the plugin renders the panel in a TanStack Devtools pane", async () => {
  const flags = createFlags();

  const plugin: TanStackDevtoolsReactPlugin = prismDevtoolsPlugin({
    flags,
    definitions,
  });

  const view = render(
    <TanStackDevtools
      config={{ defaultOpen: true, theme: "dark" }}
      plugins={[{ ...plugin, defaultOpen: true }]}
    />,
  );

  const { host, shadow } = await waitForPluginPane("prism");

  expect(host.dataset["theme"]).toBe("dark");
  expect(shadow.querySelectorAll(".flag")).toHaveLength(2);
  await act(() => flags.start({ context: {} }));
  expect(shadow.querySelector(".flag .resolution")?.textContent).toBe(
    "resolved",
  );
  view.unmount();
  expect(host.isConnected).toBe(false);
  await flags.dispose();
});

test("a plugin created again on every render keeps its panel", async () => {
  const flags = createFlags();

  const Shell = ({ title }: { title: string }) => (
    <>
      <h1>{title}</h1>
      <TanStackDevtools
        config={{ defaultOpen: true }}
        plugins={[
          { ...prismDevtoolsPlugin({ flags, definitions }), defaultOpen: true },
        ]}
      />
    </>
  );

  const view = render(<Shell title="Inbox" />);
  const { host } = await waitForPluginPane("prism");

  view.rerender(<Shell title="Settings" />);
  await act(async () => {});

  expect(host.isConnected).toBe(true);
  expect((await waitForPluginPane("prism")).host).toBe(host);
  await flags.dispose();
});

test("a plugin for another runtime replaces the panel", async () => {
  const flags = createFlags();
  const nextFlags = createFlags();

  const Shell = ({ runtime }: { runtime: typeof flags }) => (
    <TanStackDevtools
      config={{ defaultOpen: true }}
      plugins={[
        {
          ...prismDevtoolsPlugin({ flags: runtime, definitions }),
          defaultOpen: true,
        },
      ]}
    />
  );

  const view = render(<Shell runtime={flags} />);
  const { host } = await waitForPluginPane("prism");

  view.rerender(<Shell runtime={nextFlags} />);

  await vi.waitFor(async () => {
    const { pane } = await waitForPluginPane("prism");

    const hosts = [...pane.querySelectorAll("div")].filter(
      (element) => element.shadowRoot !== null,
    );

    expect(host.isConnected).toBe(false);
    expect(hosts).toHaveLength(1);
  });
  await flags.dispose();
  await nextFlags.dispose();
});

test("closing the plugin's tab unmounts the panel and reopening it mounts it again", async () => {
  const flags = createFlags();

  render(
    <TanStackDevtools
      config={{ defaultOpen: true }}
      plugins={[
        { ...prismDevtoolsPlugin({ flags, definitions }), defaultOpen: true },
      ]}
    />,
  );

  const { host } = await waitForPluginPane("prism");
  const wrapper = host.parentElement;
  const close = document.querySelector('button[aria-label="Close Prism"]');

  if (!(close instanceof HTMLButtonElement)) {
    throw new Error("Expected the Prism tab's close button.");
  }

  await act(async () => close.click());
  expect(wrapper?.contains(host)).toBe(false);

  const reopen = [...document.querySelectorAll("button")].find(
    (button) => button.textContent === "Prism",
  );

  if (reopen === undefined) {
    throw new Error("Expected the button that reopens Prism.");
  }

  await act(async () => reopen.click());

  const reopened = await waitForPluginPane("prism");

  expect(reopened.host).not.toBe(host);
  expect(reopened.shadow.querySelectorAll(".flag")).toHaveLength(2);
  await flags.dispose();
});
