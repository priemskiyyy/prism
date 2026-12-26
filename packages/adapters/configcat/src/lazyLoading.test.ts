import {
  FetchResponse,
  getClient,
  PollingMode,
  SettingType,
} from "@configcat/sdk";
import { Prism, flag } from "@priemskiyyy/prism";
import { configcat } from "src/configcat";
import { expect, test } from "vitest";
import { z } from "zod";

test("a client in lazy loading mode serves its settings", async () => {
  let requests = 0;

  const client = getClient(
    `${"k".repeat(22)}/${"s".repeat(22)}`,
    PollingMode.LazyLoad,
    {
      configFetcher: {
        fetchAsync: async () => {
          requests += 1;

          return new FetchResponse(
            200,
            "OK",
            [["ETag", "1"]],
            JSON.stringify({
              f: { composer: { t: SettingType.Boolean, v: { b: true } } },
            }),
          );
        },
      },
    },
  );

  const flags = new Prism({
    flags: { composer: flag(z.boolean(), { fallback: false }) },
    adapter: configcat({
      client,
      user: ({ id }: { id: string }) => ({ identifier: id }),
    }),
  });

  try {
    await flags.start({ context: { id: "alice" } });
    await flags.refresh();

    const details = flags.flag("composer").details.get();
    const made = requests;

    // The client itself works: its own getter downloads the config.
    expect(await client.getValueAsync("composer", false)).toBe(true);

    expect(
      details,
      `a lazy client downloads its config when a setting is asked for, but the adapter only takes snapshot(), which never does: ${made} requests were made for two reads`,
    ).toMatchObject({ value: true, resolution: "resolved" });
  } finally {
    await flags.dispose();
    client.dispose();
  }
});
