import type { RegisteredPrism } from "src/types/Register";
import type { ComputedRef, InjectionKey } from "vue";

export const PRISM_CONTEXT: InjectionKey<ComputedRef<RegisteredPrism>> =
  Symbol("prism");
