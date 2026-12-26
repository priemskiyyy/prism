export const trackFlagReads = <T extends object>(
  snapshot: T,
  readKeys: Set<string>,
  readCurrent: () => T,
): T =>
  new Proxy(
    { ...snapshot },
    {
      get: (target, key, receiver: unknown) => {
        if (typeof key !== "string" || !Object.hasOwn(target, key)) {
          return Reflect.get(target, key, receiver);
        }

        readKeys.add(key);

        return Reflect.get(readCurrent(), key);
      },
    },
  );
