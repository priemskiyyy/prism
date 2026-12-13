import type { getStatusState } from "src/internal/getStatusState";

export type InspectorSummary = {
  state: ReturnType<typeof getStatusState>;
  overrides: number;
};
