import type { JsonValue } from "@priemskiyyy/prism";

type ProblemTarget = {
  key: string;
  providerKey: string;
};

export type FlagProblem =
  | (ProblemTarget & { code: "MISSING" })
  | (ProblemTarget & { code: "ARCHIVED" })
  | (ProblemTarget & { code: "STALE" })
  | (ProblemTarget & {
      code: "INVALID_VALUE";
      value: JsonValue;
      message: string;
    });
