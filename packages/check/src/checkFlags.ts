import { PrismError } from "@priemskiyyy/prism";
import type {
  FlagDefinition,
  FlagDefinitions,
  JsonValue,
} from "@priemskiyyy/prism";
import type { FlagProblem } from "src/types/FlagProblem";
import type { ProviderFlag } from "src/types/ProviderFlag";

const getValidationMessage = (definition: FlagDefinition, value: JsonValue) => {
  try {
    definition.validate(value);

    return undefined;
  } catch (error) {
    if (error instanceof PrismError && error.code === "VALIDATION") {
      return error.message;
    }

    throw error;
  }
};

export const checkFlags = (
  definitions: FlagDefinitions,
  providerFlags: ProviderFlag[],
) => {
  const providerFlagsByKey = new Map(
    providerFlags.map((providerFlag) => [providerFlag.key, providerFlag]),
  );

  return Object.entries(definitions).flatMap(
    ([key, definition]): FlagProblem[] => {
      const providerKey = definition.key ?? key;
      const providerFlag = providerFlagsByKey.get(providerKey);

      if (providerFlag === undefined) {
        return [{ code: "MISSING", key, providerKey }];
      }

      const invalidValues = providerFlag.values.flatMap(
        (value): FlagProblem[] => {
          const message = getValidationMessage(definition, value);

          return message === undefined
            ? []
            : [{ code: "INVALID_VALUE", key, providerKey, value, message }];
        },
      );

      return providerFlag.status === "LIVE"
        ? invalidValues
        : [{ code: providerFlag.status, key, providerKey }, ...invalidValues];
    },
  );
};
