import type { LaunchDarklyClient } from "src/launchdarkly";

/*
 * What the released client has and the type of the option does not ask for. A client without it counts
 * as one that is online.
 */

const call = (
  client: LaunchDarklyClient,
  method: string,
  given: unknown[],
): unknown => {
  const run: unknown = Reflect.get(client, method);

  return typeof run === "function"
    ? Reflect.apply(run, client, given)
    : undefined;
};

export const isClientOffline = (client: LaunchDarklyClient) =>
  call(client, "isOffline", []) === true;

/** Calls `listener` when a connection has loaded the flags of the context, also when none of them changed. */
export const onFlagsLoaded = (
  client: LaunchDarklyClient,
  listener: () => void,
) => {
  const hear = (status: unknown) => {
    if (
      typeof status === "object" &&
      status !== null &&
      "state" in status &&
      status.state === "VALID"
    ) {
      listener();
    }
  };

  call(client, "on", ["dataSourceStatus", hear]);

  return () => {
    call(client, "off", ["dataSourceStatus", hear]);
  };
};
