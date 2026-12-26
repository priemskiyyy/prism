import type { RegisteredPrism } from "src/types/Register";
import { PRISM_CONTEXT } from "src/utils/constants/prismContext";
import { setContext } from "svelte";

export const setPrism = (flags: () => RegisteredPrism) => {
  setContext(PRISM_CONTEXT, flags);
};
