/** GrowthBook has no value of its own then, and its getters answer the default of the caller. */
export const UNANSWERED_SOURCES = new Set<string>([
  "unknownFeature",
  "prerequisite",
  "cyclicPrerequisite",
]);
