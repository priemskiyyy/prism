import type { LDContext } from "@launchdarkly/react-native-client-sdk";

const getKey = (part: unknown): unknown =>
  typeof part === "object" && part !== null
    ? Reflect.get(part, "key")
    : undefined;

/** What the SDK caches flags under: the keys of a context, without its other attributes. */
const getCacheKey = (context: LDContext) => {
  if (!("kind" in context) || context.kind !== "multi") {
    const kind = "kind" in context ? context.kind : "user";

    return JSON.stringify([[kind, getKey(context)]]);
  }

  const kinds = Object.keys(context).filter((name) => name !== "kind");

  return JSON.stringify(
    [...kinds].sort().map((kind) => [kind, getKey(Reflect.get(context, kind))]),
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
