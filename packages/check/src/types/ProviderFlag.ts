import type { JsonValue } from "@priemskiyyy/prism";
import type { ProviderFlagStatus } from "src/types/ProviderFlagStatus";

export type ProviderFlag = {
  key: string;
  status: ProviderFlagStatus;
  values: JsonValue[];
};
