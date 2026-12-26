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

// The type of the client does not ask for the method, and the released client has it.
const isClientOffline = (client: LaunchDarklyClient) => {
  const isOffline: unknown = Reflect.get(client, "isOffline");

  return (
    typeof isOffline === "function" &&
    Reflect.apply(isOffline, client, []) === true
  );
};

export const launchdarkly = <C>({
  client,
  context: toContext,
}: LaunchDarklyOptions<C>): FlagAdapter<C> =>
  createFlagAdapter({
    name: "launchdarkly-react-native",
    open: ({ invalidate }) => {
      const owners = createFlagOwners();
      const isOffline = () => isClientOffline(client);

      client.on("change", invalidate);

      return {
        identify: async (context) => {
          const next = toContext(context);
          const wasOffline = isOffline();
          let hasNewFlags = false;

          const noticeFlags = () => {
            hasNewFlags = true;
          };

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
            const isStranded = (wasOffline || isOffline()) && !hasNewFlags;

            // Offline, as in the background, an SDK without cached flags for a context completes with the ones it has.
            if (
              isStranded &&
              !owners.isCurrent(next) &&
              Object.keys(client.allFlags()).length > 0
            ) {
              throw new PrismError({
                code: "NETWORK",
                message:
                  "LaunchDarkly is offline and has no cached flags for the context.",
              });
            }

            owners.remember(next);

            return;
          }

          throw new PrismError({
            code: IDENTIFY_ERROR_CODES[result.status],
            message: `LaunchDarkly identify ended with status "${result.status}".`,
            cause: result.status === "error" ? result.error : undefined,
          });
        },
        read: ({ flags }) => {
          const snapshot = new Map(Object.entries(client.allFlags()));
          const evaluations = new Map<string, Evaluation>();

          for (const { key } of flags) {
            if (!snapshot.has(key)) {
              continue;
            }

            evaluations.set(key, { value: snapshot.get(key) });
          }

          return Object.fromEntries(evaluations);
        },
        dispose: () => {
          client.off("change", invalidate);
        },
      };
    },
  });
