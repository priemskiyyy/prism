import type { FlagDefinitions } from "@priemskiyyy/prism";
import { PrismDevtoolsPanel } from "src/PrismDevtoolsPanel";
import type { DevtoolsTheme } from "src/types/DevtoolsTheme";
import type { PrismDevtoolsOptions } from "src/types/PrismDevtoolsOptions";

export const prismDevtoolsPlugin = <S extends FlagDefinitions, C>(
  options: PrismDevtoolsOptions<S, C>,
) => {
  const panel = new PrismDevtoolsPanel(options);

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
