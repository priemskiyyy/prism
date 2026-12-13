import type { ComputedRef } from "vue";
import { useObservableValue } from "src/composables/internal/useObservableValue";
import { usePrism } from "src/composables/usePrism";
import type { RegisteredValues } from "src/types/Register";

export const useFlags = (): ComputedRef<RegisteredValues> => {
  const prism = usePrism();

  return useObservableValue(() => prism.value.values);
};
