import type {
  FlagDetails,
  ObservableValue,
  PrismStatus,
  Unsubscribe,
} from "@priemskiyyy/prism";
import { createButton } from "src/internal/createButton";
import { createElement } from "src/internal/createElement";
import { createFlagList } from "src/internal/createFlagList";
import { createTimeline } from "src/internal/createTimeline";
import { formatStatus } from "src/internal/formatStatus";
import { getStatusState } from "src/internal/getStatusState";
import { readPreference, writePreference } from "src/internal/storage";
import type { DevtoolsFlag } from "src/types/DevtoolsFlag";
import type { DevtoolsTab } from "src/types/DevtoolsTab";
import type { InspectorSummary } from "src/types/InspectorSummary";
import { TAB_PREFERENCE_KEY } from "src/utils/constants/preferences";

type InspectorOptions = {
  status: ObservableValue<PrismStatus>;
  refresh: () => Promise<void>;
  flags: DevtoolsFlag[];
  headerControls: HTMLElement[];
  actionControls: HTMLElement[];
  isOpen: () => boolean;
  onSummaryChange: (summary: InspectorSummary) => void;
};

const noop = () => {};

export const createInspector = ({
  status: runtimeStatus,
  refresh: refreshRuntime,
  flags,
  headerControls,
  actionControls,
  isOpen,
  onSummaryChange,
}: InspectorOptions) => {
  const releases = new Map<string, Unsubscribe>();
  const subscriptions: Unsubscribe[] = [];
  const overridden = new Set<string>();
  const statusText = createElement("span", "", []);

  const status = createElement("span", "status", [
    createElement("span", "dot", []),
    statusText,
  ]);

  const refresh = createButton("", "Refresh");
  const releaseAll = createButton("", "Release overrides");
  const statusError = createElement("p", "error status-error", []);
  const flagsTab = createButton("", "Flags");
  const timelineTab = createButton("", "Timeline");

  const release = (flag: DevtoolsFlag) => {
    releases.get(flag.key)?.();
    releases.delete(flag.key);
  };

  const override = (flag: DevtoolsFlag, value: unknown) => {
    const validated = flag.definition.validate(value);

    release(flag);
    releases.set(flag.key, flag.handle.override(validated));
  };

  const flagList = createFlagList({
    flags,
    override: (flag, value) => {
      override(flag, value);
      render();
    },
    release: (flag) => {
      release(flag);
      render();
    },
  });

  const timeline = createTimeline();

  const elements = [
    createElement("header", "header", [
      createElement("h2", "", ["Prism"]),
      status,
      ...headerControls,
    ]),
    statusError,
    createElement("div", "tabs", [
      flagsTab,
      timelineTab,
      createElement("div", "actions", [refresh, releaseAll, ...actionControls]),
    ]),
    flagList.element,
    timeline.element,
  ];

  let renderScheduled = false;

  const isShowing = (view: HTMLElement) => isOpen() && !view.hidden;

  const summarize = () => {
    onSummaryChange({
      state: getStatusState(runtimeStatus.get()),
      overrides: overridden.size,
    });
  };

  const render = () => {
    renderScheduled = false;
    releaseAll.disabled = releases.size === 0;
    summarize();

    if (isShowing(flagList.element)) {
      flagList.render();
    }

    if (isShowing(timeline.element)) {
      timeline.render();
    }
  };

  const scheduleRender = () => {
    if (renderScheduled) {
      return;
    }

    renderScheduled = true;
    queueMicrotask(render);
  };

  const trackOverride = (key: string, details: FlagDetails<unknown>) => {
    if (details.resolution === "override") {
      overridden.add(key);

      return;
    }

    overridden.delete(key);
    releases.delete(key);
  };

  const setTab = (tab: DevtoolsTab) => {
    flagList.element.hidden = tab !== "FLAGS";
    timeline.element.hidden = tab !== "TIMELINE";
    flagsTab.setAttribute("aria-pressed", tab === "FLAGS" ? "true" : "false");
    timelineTab.setAttribute(
      "aria-pressed",
      tab === "TIMELINE" ? "true" : "false",
    );
    writePreference(TAB_PREFERENCE_KEY, tab);
  };

  const renderStatus = (next: PrismStatus) => {
    status.dataset["state"] = getStatusState(next);
    statusText.textContent = formatStatus(next);
    statusError.hidden = next.error === undefined;
    statusError.textContent =
      next.error === undefined
        ? ""
        : `${next.error.code} · ${next.error.message}`;
    refresh.disabled = next.state === "idle" || next.state === "disposed";
    summarize();
  };

  flagsTab.addEventListener("click", () => {
    setTab("FLAGS");
    render();
  });
  timelineTab.addEventListener("click", () => {
    setTab("TIMELINE");
    render();
  });
  refresh.addEventListener("click", () => {
    Promise.resolve().then(refreshRuntime).catch(noop);
  });
  releaseAll.addEventListener("click", () => {
    for (const flag of flags) {
      release(flag);
    }

    render();
  });

  renderStatus(runtimeStatus.get());
  subscriptions.push(
    runtimeStatus.subscribe((next) => {
      renderStatus(next);
      timeline.record({ kind: "STATUS", status: next });
      scheduleRender();
    }),
  );

  for (const flag of flags) {
    const { key, handle } = flag;

    trackOverride(key, handle.details.get());
    subscriptions.push(
      handle.details.subscribe((details) => {
        trackOverride(key, details);
        flagList.markStale(flag);
        timeline.record({ kind: "FLAG", key, details });
        scheduleRender();
      }),
    );
  }

  setTab(
    readPreference(TAB_PREFERENCE_KEY) === "TIMELINE" ? "TIMELINE" : "FLAGS",
  );

  return {
    elements,
    render,
    dispose: () => {
      for (const unsubscribe of subscriptions) {
        unsubscribe();
      }

      for (const releaseOverride of releases.values()) {
        releaseOverride();
      }

      subscriptions.length = 0;
      releases.clear();
    },
  };
};
