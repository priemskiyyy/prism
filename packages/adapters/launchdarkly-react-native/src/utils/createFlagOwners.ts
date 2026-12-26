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

type Flags = Record<string, unknown>;

const describeFlags = (flags: Flags) =>
  JSON.stringify(
    Object.entries(flags).sort(([one], [two]) => one.localeCompare(two)),
  );

/** Remembers which attributes the flags of the SDK were served for, and which flags those were. */
export const createFlagOwners = () => {
  const owners = new Map<string, { attributes: string; flags: string }>();
  let current: string | undefined;

  const getOwner = (context: LDContext) => owners.get(getCacheKey(context));

  return {
    /** Whether these flags are what this very context had last. */
    isServed: (context: LDContext, flags: Flags) => {
      const owner = getOwner(context);

      return (
        owner?.attributes === JSON.stringify(context) &&
        owner.flags === describeFlags(flags)
      );
    },
    /** Whether cached flags of this context would be for other attributes, such as an older plan. */
    isOutdated: (context: LDContext) => {
      const owner = getOwner(context);

      return (
        owner !== undefined && owner.attributes !== JSON.stringify(context)
      );
    },
    remember: (context: LDContext, flags: Flags) => {
      current = getCacheKey(context);
      owners.set(current, {
        attributes: JSON.stringify(context),
        flags: describeFlags(flags),
      });
    },
    /** The flags of the current context as they are now. */
    update: (flags: Flags) => {
      const owner = current === undefined ? undefined : owners.get(current);

      if (owner !== undefined) {
        owner.flags = describeFlags(flags);
      }
    },
  };
};
