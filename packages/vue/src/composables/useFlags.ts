import { useObservableValue } from "src/composables/internal/useObservableValue";
import { usePrism } from "src/composables/usePrism";
import type { RegisteredValues } from "src/types/Register";
import type { ComputedRef } from "vue";

export const useFlags = (): ComputedRef<RegisteredValues> => {
  const prism = usePrism();

  return useObservableValue(() => prism.value.values);
};
