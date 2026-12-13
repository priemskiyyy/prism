import type { FlagDefinitions } from "@priemskiyyy/prism";
import type { PrismDevtoolsPanel } from "src/PrismDevtoolsPanel";
import type { DevtoolsTheme } from "src/types/DevtoolsTheme";

type PluginPanel = Pick<
  PrismDevtoolsPanel<FlagDefinitions, unknown>,
  "mount" | "unmount"
>;

// TanStack Devtools renders a plugin for another runtime into the same pane
// without destroying the previous plugin.
const mountedPanels = new WeakMap<HTMLElement, PluginPanel>();

export const mountPluginPanel = (
  container: HTMLElement,
  panel: PluginPanel,
  theme: DevtoolsTheme,
) => {
  const mounted = mountedPanels.get(container);

  if (mounted !== undefined && mounted !== panel) {
    mounted.unmount();
  }

  mountedPanels.set(container, panel);
  panel.mount(container, { theme });
};
