import type { FlagDefinitions } from "@priemskiyyy/prism";
import { useEffect, useMemo, useRef } from "react";
import { PrismDevtools as DevtoolsOverlay } from "src/PrismDevtools";
import { PrismDevtoolsPanel as DevtoolsPanel } from "src/PrismDevtoolsPanel";
import { getPluginPanel } from "src/internal/getPluginPanel";
import type { DevtoolsTheme } from "src/types/DevtoolsTheme";
import type { PrismDevtoolsOptions } from "src/types/PrismDevtoolsOptions";

type PrismDevtoolsPanelProps<
  S extends FlagDefinitions,
  C,
> = PrismDevtoolsOptions<S, C> & {
  theme?: DevtoolsTheme;
};

export const PrismDevtools = <S extends FlagDefinitions, C>({
  flags,
  definitions,
}: PrismDevtoolsOptions<S, C>) => {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = container.current;

    if (element === null) {
      return;
    }

    const devtools = new DevtoolsOverlay({ flags, definitions });

    devtools.mount(element);

    return () => {
      devtools.unmount();
    };
  }, [flags, definitions]);

  return <div ref={container} />;
};

type MountablePanel = {
  mount: (
    container: HTMLElement,
    options: { theme?: DevtoolsTheme | undefined },
  ) => void;
  unmount: () => void;
};

const PanelHost = ({
  panel,
  theme,
}: {
  panel: MountablePanel;
  theme: DevtoolsTheme | undefined;
}) => {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = container.current;

    if (element === null) {
      return;
    }

    panel.mount(element, { theme });
  }, [panel, theme]);

  useEffect(
    () => () => {
      panel.unmount();
    },
    [panel],
  );

  return <div ref={container} style={{ height: "100%" }} />;
};

export const PrismDevtoolsPanel = <S extends FlagDefinitions, C>({
  flags,
  definitions,
  theme,
}: PrismDevtoolsPanelProps<S, C>) => {
  const panel = useMemo(
    () => new DevtoolsPanel({ flags, definitions }),
    [flags, definitions],
  );

  return <PanelHost panel={panel} theme={theme} />;
};

export const prismDevtoolsPlugin = <S extends FlagDefinitions, C>(
  options: PrismDevtoolsOptions<S, C>,
) => {
  const panel = getPluginPanel(options);

  return {
    id: "prism",
    name: "Prism",
    render: (_container: HTMLElement, { theme }: { theme: DevtoolsTheme }) => (
      <PanelHost panel={panel} theme={theme} />
    ),
    destroy: () => {
      panel.unmount();
    },
  };
};
