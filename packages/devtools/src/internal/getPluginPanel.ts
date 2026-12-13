import type { FlagDefinitions } from "@priemskiyyy/prism";
import { PrismDevtoolsPanel } from "src/PrismDevtoolsPanel";
import type { PrismDevtoolsOptions } from "src/types/PrismDevtoolsOptions";

type PluginPanel = Pick<
  PrismDevtoolsPanel<FlagDefinitions, unknown>,
  "mount" | "unmount"
>;

// TanStack Devtools hosts create an inline plugin again on every render or
// configuration change, so each runtime keeps one panel with its overrides
// and timeline.
const panels = new WeakMap<object, PluginPanel>();

export const getPluginPanel = <S extends FlagDefinitions, C>(
  options: PrismDevtoolsOptions<S, C>,
) => {
  const existing = panels.get(options.flags);

  if (existing !== undefined) {
    return existing;
  }

  const panel = new PrismDevtoolsPanel(options);

  panels.set(options.flags, panel);

  return panel;
};
