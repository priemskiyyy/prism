import type { FlagDefinitions } from "src/types/FlagDefinitions";
import type { InferFlag } from "src/types/InferFlag";

export type FlagValues<S extends FlagDefinitions> = {
  [K in keyof S as K extends string ? K : never]: InferFlag<S[K]>;
};
