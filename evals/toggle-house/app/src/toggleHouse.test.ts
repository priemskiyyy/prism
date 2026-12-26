import { ToggleHouse } from "src/toggleHouse";
import { expect, test } from "vitest";

test("loads the toggles of a user", async () => {
  const client = new ToggleHouse({
    fetchToggles: async (userId) => ({ name: userId }),
  });

  await client.setUser("ada");
  expect(client.getToggles()).toEqual({ name: "ada" });
});
