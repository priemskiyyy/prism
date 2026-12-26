import type {
  LDContext,
  LDIdentifyOptions,
  LDIdentifyResult,
} from "@launchdarkly/react-native-client-sdk";
import { createFlagAdapter, PrismError } from "@priemskiyyy/prism";
import type { Evaluation, FlagAdapter } from "@priemskiyyy/prism";
import { IDENTIFY_ERROR_CODES } from "src/utils/constants/identifyErrorCodes";
import { IDENTIFY_OPTIONS } from "src/utils/constants/identifyOptions";
import { createFlagOwners } from "src/utils/createFlagOwners";
import { createRetryPause } from "src/utils/createRetryPause";
import { isClientOffline, onFlagsLoaded } from "src/utils/readClient";

export type LaunchDarklyClient = {
  allFlags(): Record<string, unknown>;
  identifyResult(
    context: LDContext,
    options?: LDIdentifyOptions,
  ): Promise<LDIdentifyResult>;
  on(event: "change", listener: () => void): void;
  off(event: "change", listener: () => void): void;
};

export type LaunchDarklyOptions<C> = {
  client: LaunchDarklyClient;
  context: (context: C) => LDContext;
};

export const launchdarkly = <C>({
  client,
  context: toContext,
}: LaunchDarklyOptions<C>): FlagAdapter<C> =>
  createFlagAdapter({
    name: "launchdarkly-react-native",
    open: ({ invalidate }) => {
      const owners = createFlagOwners();
      const pause = createRetryPause();
      let isStranded = false;

      // The flags of the new context can equal those of before, and then no change follows.
      const stopLoaded = onFlagsLoaded(client, () => {
        if (!isStranded) {
          return;
        }

        isStranded = false;
        pause.clear();
        invalidate();
      });

      client.on("change", invalidate);

      return {
        identify: async (context) => {
          const next = toContext(context);
          const key = JSON.stringify(next);

          // With a connection, a retry asks the network, and that takes a turn of its own.
          if (isClientOffline(client)) {
            await pause.wait(key);
          }

          const wasOffline = isClientOffline(client);
          let hasNewFlags = false;

          const noticeFlags = () => {
            hasNewFlags = true;
          };

          isStranded = false;
          client.on("change", noticeFlags);

          const result = await client
            .identifyResult(next, {
              ...IDENTIFY_OPTIONS,
              ...(owners.isOutdated(next)
                ? { waitForNetworkResults: true }
                : {}),
            })
            .finally(() => client.off("change", noticeFlags));

          if (result.status === "completed") {
            const flags = client.allFlags();
            const isOffline = wasOffline || isClientOffline(client);

            // Offline, as in the background, an SDK without cached flags for a context completes with the ones it has.
            if (
              isOffline &&
              !hasNewFlags &&
              !owners.isServed(next, flags) &&
              Object.keys(flags).length > 0
            ) {
              isStranded = true;
              pause.noticeFailure(key);

              throw new PrismError({
                code: "NETWORK",
                message:
                  "LaunchDarkly is offline and has no cached flags for the context.",
              });
            }

            pause.clear();
            owners.remember(next, flags);

            return;
          }

          throw new PrismError({
            code: IDENTIFY_ERROR_CODES[result.status],
            message: `LaunchDarkly identify ended with status "${result.status}".`,
            cause: result.status === "error" ? result.error : undefined,
          });
        },
        read: ({ flags }) => {
          const served = client.allFlags();
          const snapshot = new Map(Object.entries(served));
          const evaluations = new Map<string, Evaluation>();

          owners.update(served);

          for (const { key } of flags) {
            if (!snapshot.has(key)) {
              continue;
            }

            evaluations.set(key, { value: snapshot.get(key) });
          }

          return Object.fromEntries(evaluations);
        },
        dispose: () => {
          stopLoaded();
          client.off("change", invalidate);
        },
      };
    },
  });
