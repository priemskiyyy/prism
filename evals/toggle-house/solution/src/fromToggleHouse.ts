import type { ToggleHouse } from "src/toggleHouse";
import { createFlagAdapter, PrismError } from "@priemskiyyy/prism";
import type { FlagAdapter } from "@priemskiyyy/prism";

export type ToggleHouseAdapterOptions<C> = {
  client: ToggleHouse;
  user: (context: C) => string;
};

export const fromToggleHouse = <C>({
  client,
  user,
}: ToggleHouseAdapterOptions<C>): FlagAdapter<C> =>
  createFlagAdapter({
    name: "toggle-house",
    open: ({ invalidate }) => {
      client.onChange(invalidate);

      return {
        identify: async (context) => {
          const userId = user(context);

          await client.setUser(userId);

          // It only logs a failure, and keeps the toggles of the user before.
          if (client.loadedFor !== userId) {
            throw new PrismError({ code: "NETWORK" });
          }
        },
        read: ({ flags }) => {
          const toggles = new Map(Object.entries(client.getToggles()));

          return Object.fromEntries(
            flags.flatMap(({ key }) =>
              toggles.has(key) ? [[key, { value: toggles.get(key) }]] : [],
            ),
          );
        },
        dispose: () => client.offChange(invalidate),
      };
    },
  });
