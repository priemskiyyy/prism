import type { FlagDefinitions } from "@priemskiyyy/prism";
import { getPluginPanel } from "src/internal/getPluginPanel";
import type { DevtoolsTheme } from "src/types/DevtoolsTheme";
import type { PrismDevtoolsOptions } from "src/types/PrismDevtoolsOptions";

export const prismDevtoolsPlugin = <S extends FlagDefinitions, C>(
  options: PrismDevtoolsOptions<S, C>,
) => {
  const panel = getPluginPanel(options);

  return {
    id: "prism",
    name: "Prism",
    render: (container: HTMLElement, { theme }: { theme: DevtoolsTheme }) => {
      panel.mount(container, { theme });
    },
    destroy: () => {
      panel.unmount();
    },
  };
};
