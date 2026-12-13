import type { FlagDefinitions } from "@priemskiyyy/prism";
import { createElement } from "src/internal/createElement";
import { createInspector } from "src/internal/createInspector";
import { getDevtoolsFlags } from "src/internal/getDevtoolsFlags";
import type { DevtoolsTheme } from "src/types/DevtoolsTheme";
import type { PrismDevtoolsOptions } from "src/types/PrismDevtoolsOptions";
import { DEVTOOLS_STYLES, PANEL_STYLES } from "src/utils/constants/styles";

type PanelMountOptions = {
  theme?: DevtoolsTheme | undefined;
};

type MountedPanel = {
  container: HTMLElement;
  host: HTMLElement;
  dispose: () => void;
};

const noop = () => {};

export class PrismDevtoolsPanel<S extends FlagDefinitions, C> {
  #options: PrismDevtoolsOptions<S, C>;
  #mounted: MountedPanel | undefined;

  constructor(options: PrismDevtoolsOptions<S, C>) {
    this.#options = options;
  }

  mount(container: HTMLElement, { theme }: PanelMountOptions = {}) {
    const { host } =
      this.#mounted?.container === container
        ? this.#mounted
        : this.#mountIn(container);

    if (theme === undefined) {
      host.removeAttribute("data-theme");

      return;
    }

    host.dataset["theme"] = theme;
  }

  unmount() {
    this.#mounted?.dispose();
    this.#mounted?.host.remove();
    this.#mounted = undefined;
  }

  #mountIn(container: HTMLElement) {
    this.unmount();

    const host = createElement("div", "", []);
    const shadow = host.attachShadow({ mode: "open" });

    const inspector = createInspector({
      status: this.#options.flags.status,
      refresh: () => this.#options.flags.refresh(),
      flags: getDevtoolsFlags(this.#options),
      headerControls: [],
      actionControls: [],
      isOpen: () => true,
      onSummaryChange: noop,
    });

    const inspectorElement = createElement(
      "section",
      "inspector",
      inspector.elements,
    );

    inspectorElement.setAttribute("aria-label", "Prism devtools");
    shadow.append(
      createElement("style", "", [DEVTOOLS_STYLES, PANEL_STYLES]),
      inspectorElement,
    );
    inspector.render();
    container.append(host);
    this.#mounted = { container, host, dispose: inspector.dispose };

    return this.#mounted;
  }
}
