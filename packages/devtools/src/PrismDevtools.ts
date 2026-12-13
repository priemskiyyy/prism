import type { FlagDefinitions } from "@priemskiyyy/prism";
import { createButton } from "src/internal/createButton";
import { createElement } from "src/internal/createElement";
import { createInspector } from "src/internal/createInspector";
import { createPanel } from "src/internal/createPanel";
import { getDevtoolsFlags } from "src/internal/getDevtoolsFlags";
import { readPreference, writePreference } from "src/internal/storage";
import type { PrismDevtoolsOptions } from "src/types/PrismDevtoolsOptions";
import { OPEN_PREFERENCE_KEY } from "src/utils/constants/preferences";
import { DEVTOOLS_STYLES } from "src/utils/constants/styles";

export class PrismDevtools<S extends FlagDefinitions, C> {
  #options: PrismDevtoolsOptions<S, C>;
  #host: HTMLElement | undefined;
  #dispose: (() => void) | undefined;

  constructor(options: PrismDevtoolsOptions<S, C>) {
    this.#options = options;
  }

  mount(container: HTMLElement) {
    if (this.#host !== undefined) {
      return;
    }

    const host = createElement("div", "", []);
    const shadow = host.attachShadow({ mode: "open" });

    shadow.append(
      createElement("style", "", [DEVTOOLS_STYLES]),
      ...this.#createView(),
    );
    container.append(host);
    this.#host = host;
  }

  unmount() {
    this.#dispose?.();
    this.#dispose = undefined;
    this.#host?.remove();
    this.#host = undefined;
  }

  #createView() {
    const flags = getDevtoolsFlags(this.#options);

    const overrideCount = createElement("span", "pill", []);

    const launcher = createElement("button", "launcher", [
      createElement("span", "dot", []),
      createElement("span", "", ["Prism"]),
      createElement("span", "pill", [`${flags.length} flags`]),
      overrideCount,
    ]);

    const dock = createButton("dock", "");
    const close = createButton("close", "×");

    const inspector = createInspector({
      status: this.#options.flags.status,
      refresh: () => this.#options.flags.refresh(),
      flags,
      headerControls: [close],
      actionControls: [dock],
      isOpen: () => !panel.hidden,
      onSummaryChange: ({ state, overrides }) => {
        launcher.dataset["state"] = state;
        overrideCount.textContent = `${overrides} overridden`;
        overrideCount.hidden = overrides === 0;
      },
    });

    const panel = createPanel({ dock, children: inspector.elements });

    const setOpen = (open: boolean) => {
      panel.hidden = !open;
      launcher.hidden = open;
      writePreference(OPEN_PREFERENCE_KEY, open ? "true" : "false");
      inspector.render();
    };

    launcher.type = "button";
    launcher.setAttribute("aria-label", "Open Prism devtools");
    overrideCount.dataset["tone"] = "accent";
    close.setAttribute("aria-label", "Close devtools");

    launcher.addEventListener("click", () => {
      setOpen(true);
      close.focus();
    });
    close.addEventListener("click", () => {
      setOpen(false);
      launcher.focus();
    });
    panel.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") {
        return;
      }

      setOpen(false);
      launcher.focus();
    });

    setOpen(readPreference(OPEN_PREFERENCE_KEY) === "true");
    this.#dispose = inspector.dispose;

    return [launcher, panel];
  }
}
