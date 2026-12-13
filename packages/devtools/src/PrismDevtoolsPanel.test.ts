// @vitest-environment jsdom
import { afterEach, expect, test } from "vitest";
import { PrismDevtoolsPanel } from "src/PrismDevtoolsPanel";
import {
  createFlags,
  definitions,
  getDevtoolsHost,
} from "src/testing/fixtures";

const createContainer = () =>
  document.body.appendChild(document.createElement("div"));

afterEach(() => {
  document.body.replaceChildren();
  window.localStorage.clear();
});

test("fills its container with the inspector and none of the overlay controls", async () => {
  const flags = createFlags();
  const container = createContainer();
  const panel = new PrismDevtoolsPanel({ flags, definitions });

  panel.mount(container);

  const { shadow } = getDevtoolsHost(container);

  expect(shadow.querySelector(".inspector")).not.toBeNull();
  expect(shadow.querySelector(".launcher, .close, .dock, .resize")).toBeNull();
  expect(shadow.querySelectorAll(".flag")).toHaveLength(2);
  await flags.start({ context: {} });
  expect(shadow.querySelector(".flag .resolution")?.textContent).toBe(
    "resolved",
  );
  panel.unmount();
  expect(container.childElementCount).toBe(0);
  await flags.dispose();
});

test("applies a new theme in place and follows the system without one", async () => {
  const flags = createFlags();
  const container = createContainer();
  const panel = new PrismDevtoolsPanel({ flags, definitions });

  panel.mount(container, { theme: "dark" });

  const { host } = getDevtoolsHost(container);

  expect(host.dataset["theme"]).toBe("dark");
  panel.mount(container, { theme: "light" });
  expect(container.childElementCount).toBe(1);
  expect(getDevtoolsHost(container).host).toBe(host);
  expect(host.dataset["theme"]).toBe("light");
  panel.mount(container);
  expect(host.hasAttribute("data-theme")).toBe(false);
  panel.unmount();
  await flags.dispose();
});

test("moves to a new container and stops rendering into the old one", async () => {
  const flags = createFlags();
  const first = createContainer();
  const second = createContainer();
  const panel = new PrismDevtoolsPanel({ flags, definitions });

  panel.mount(first);

  const { shadow: stale } = getDevtoolsHost(first);

  panel.mount(second);
  expect(first.childElementCount).toBe(0);
  await flags.start({ context: {} });
  expect(stale.querySelector(".flag .resolution")?.textContent).toBe("pending");
  expect(
    getDevtoolsHost(second).shadow.querySelector(".flag .resolution")
      ?.textContent,
  ).toBe("resolved");
  panel.unmount();
  expect(second.childElementCount).toBe(0);
  await flags.dispose();
});
