import type { Attributes, GrowthBook } from "@growthbook/growthbook";
import { createFlagAdapter, PrismError } from "@priemskiyyy/prism";
import type { Evaluation, FlagAdapter } from "@priemskiyyy/prism";
import { UNANSWERED_SOURCES } from "src/utils/constants/unansweredSources";
import { createRetryPause } from "src/utils/createRetryPause";

export type GrowthBookOptions<C> = {
  client: GrowthBook;
  attributes: (context: C) => Attributes;
};

/** What a remote evaluation is made for, and cached under. */
const getEvaluationKey = (client: GrowthBook, attributes: Attributes) =>
  JSON.stringify(
    (client.getCacheKeyAttributes() ?? Object.keys(attributes)).map((name) => {
      const value: unknown = attributes[name];

      return [name, value];
    }),
  );

export const growthbook = <C>({
  client,
  attributes,
}: GrowthBookOptions<C>): FlagAdapter<C> =>
  createFlagAdapter({
    name: "growthbook",
    open: () => {
      const pause = createRetryPause();
      let owner = getEvaluationKey(client, client.getAttributes());

      return {
        identify: async (context) => {
          const next = attributes(context);
          const key = getEvaluationKey(client, next);

          await pause.wait(key);

          const previous = client.getPayload();

          await client.setAttributes(next);

          // A remote evaluation that failed is not reported, and leaves what was evaluated for somebody else.
          if (
            client.isRemoteEval() &&
            key !== owner &&
            client.getPayload() === previous
          ) {
            pause.noticeFailure(key);

            throw new PrismError({
              code: "NETWORK",
              message:
                "GrowthBook could not evaluate the features for the context.",
            });
          }

          pause.clear();
          owner = key;
        },
        read: ({ flags }) => {
          const evaluations = new Map<string, Evaluation>();

          for (const { key } of flags) {
            const result = client.evalFeature(key);

            if (UNANSWERED_SOURCES.has(result.source)) {
              continue;
            }

            evaluations.set(key, {
              value: result.value,
              variant: result.experimentResult?.key,
            });
          }

          return Object.fromEntries(evaluations);
        },
        dispose: () => {},
      };
    },
  });
