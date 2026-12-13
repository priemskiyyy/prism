import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { trackFlagReads } from "src/hooks/internal/trackFlagReads";
import { usePrism } from "src/hooks/usePrism";
import type { RegisteredValues } from "src/types/Register";

const hasReadFlagChanged = (
  previous: Record<string, unknown>,
  next: Record<string, unknown>,
  readKeys: Set<string>,
) => {
  for (const key of readKeys) {
    if (!Object.is(previous[key], next[key])) {
      return true;
    }
  }

  return false;
};

export const useFlags = (): RegisteredValues => {
  const { values } = usePrism();
  const [readKeys] = useState(() => new Set<string>());

  const subscribe = useCallback(
    (onReadFlagChange: () => void) => {
      let rendered = values.get();

      return values.subscribe((next) => {
        const previous = rendered;

        rendered = next;

        if (hasReadFlagChanged(previous, next, readKeys)) {
          onReadFlagChange();
        }
      });
    },
    [values, readKeys],
  );

  const snapshot = useSyncExternalStore(subscribe, values.get, values.get);

  return useMemo(
    () => trackFlagReads(snapshot, readKeys, values.get),
    [snapshot, readKeys, values],
  );
};
