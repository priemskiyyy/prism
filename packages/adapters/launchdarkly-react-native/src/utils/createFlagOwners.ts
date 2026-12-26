import type { LDContext } from "@launchdarkly/react-native-client-sdk";

/** What the SDK caches flags under: the keys of a context, without its other attributes. */
const getCacheKey = (context: LDContext) => {
  if (!("kind" in context) || context.kind !== "multi") {
    const kind = "kind" in context ? context.kind : "user";

    return JSON.stringify([[kind, context.key]]);
  }

  return JSON.stringify(
    Object.entries(context)
      .filter(([kind]) => kind !== "kind")
      .map(([kind, part]) => [
        kind,
        typeof part === "object" && "key" in part ? part.key : part,
      ])
      .sort(([one], [two]) => String(one).localeCompare(String(two))),
  );
};

/** Remembers which attributes the flags of the SDK were served for. */
export const createFlagOwners = () => {
  const attributes = new Map<string, string>();
  let current: string | undefined;

  return {
    isCurrent: (context: LDContext) => current === JSON.stringify(context),
    /** Whether cached flags of this context would be for other attributes, such as an older plan. */
    isOutdated: (context: LDContext) => {
      const known = attributes.get(getCacheKey(context));

      return known !== undefined && known !== JSON.stringify(context);
    },
    remember: (context: LDContext) => {
      current = JSON.stringify(context);
      attributes.set(getCacheKey(context), current);
    },
  };
};
