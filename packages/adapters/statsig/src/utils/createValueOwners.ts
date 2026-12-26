import type { StatsigClient, StatsigUser } from "@statsig/js-client";

type Attributes = Record<string, unknown>;

const isAttributes = (value: unknown): value is Attributes =>
  typeof value === "object" && value !== null;

const sortKeys = (_key: string, value: unknown): unknown =>
  isAttributes(value) && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value).sort(([one], [two]) => one.localeCompare(two)),
      )
    : value;

/** The user as text, without what a server or the client adds to it or leaves out. */
const describeUser = (user: object) =>
  JSON.stringify(
    { ...user, statsigEnvironment: undefined, privateAttributes: undefined },
    sortKeys,
  );

const hasId = ({ userID, customIDs = {} }: StatsigUser) =>
  [userID, ...Object.values(customIDs)].some(
    (id) => id !== undefined && id !== "",
  );

/** Values that a server has evaluated for the page say for whom. */
const readDeliveredUser = (data: string) => {
  try {
    const values: unknown = JSON.parse(data);

    return isAttributes(values) && isAttributes(values.user)
      ? values.user
      : undefined;
  } catch {
    // The client could not read them either.
    return undefined;
  }
};

const merge = (one: unknown, two: unknown) => ({
  ...(isAttributes(one) ? one : {}),
  ...(isAttributes(two) ? two : {}),
});

/** A server knows more about a user than the page does, such as a country, and may not contradict it. */
const isSamePerson = (delivered: Attributes, user: StatsigUser) => {
  if (!hasId(user)) {
    return describeUser(delivered) === describeUser(user);
  }

  const both = {
    ...delivered,
    ...user,
    custom: merge(delivered.custom, user.custom),
    customIDs: merge(delivered.customIDs, user.customIDs),
  };

  return (
    describeUser(both) ===
    describeUser({
      ...delivered,
      custom: merge(delivered.custom, {}),
      customIDs: merge(delivered.customIDs, {}),
    })
  );
};

/**
 * Statsig keeps the last values under the ids of a user, without the other attributes, and falls back to
 * them when a fetch fails. This remembers which attributes they were fetched for.
 */
export const createValueOwners = (client: StatsigClient) => {
  const owners = new Map<string, string>();

  return {
    remember: (user: StatsigUser) => {
      const hash = client.dataAdapter.getDataSync(user)?.fullUserHash;

      if (typeof hash === "string") {
        owners.set(hash, describeUser(user));
      }
    },
    /** Whether the client may go on with what it has for this user, after nothing could be fetched. */
    canServe: (user: StatsigUser) => {
      const cached = client.dataAdapter.getDataSync(user);

      // Without a cache nothing of anybody is left. That is fine when nothing should be fetched, as in a test with overrides.
      if (cached === null) {
        const { networkConfig } = client.getContext().options;

        return networkConfig?.preventAllNetworkTraffic === true;
      }

      const owner = owners.get(cached.fullUserHash ?? "");

      if (owner !== undefined) {
        return owner === describeUser(user);
      }

      const delivered = readDeliveredUser(cached.data);

      if (delivered !== undefined) {
        return isSamePerson(delivered, user);
      }

      // From before a restart. Without an id they can be anybody's.
      return hasId(user);
    },
  };
};
