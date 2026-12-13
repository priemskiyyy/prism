import type { Accessor } from "solid-js";
import { useObservableValue } from "src/primitives/internal/useObservableValue";
import { usePrism } from "src/primitives/usePrism";
import type { RegisteredValues } from "src/types/Register";

export const useFlags = (): Accessor<RegisteredValues> => {
  const prism = usePrism();

  return useObservableValue(() => prism().values);
};
