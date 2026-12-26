import type { StatsigClient, StatsigUser } from "@statsig/js-client";

const hasId = ({ userID, customIDs = {} }: StatsigUser) =>
  [userID, ...Object.values(customIDs)].some(
    (id) => id !== undefined && id !== "",
  );

/**
 * Statsig keeps the last values under the ids of a user, without the other attributes, and falls back to
 * them when a fetch fails. This remembers which attributes they were fetched for.
 */
export const createValueOwners = (client: StatsigClient) => {
  const owners = new Map<string, string>();

  const getHash = (user: StatsigUser) =>
    client.dataAdapter.getDataSync(user)?.fullUserHash ?? undefined;

  return {
    remember: (user: StatsigUser) => {
      const hash = getHash(user);

      if (hash !== undefined) {
        owners.set(hash, JSON.stringify(user));
      }
    },
    hasCached: (user: StatsigUser) => {
      const hash = getHash(user);

      if (hash === undefined) {
        return false;
      }

      const owner = owners.get(hash);

      // From before a restart. Without an id they can be anybody's.
      return owner === undefined ? hasId(user) : owner === JSON.stringify(user);
    },
  };
};
