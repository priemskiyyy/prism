// @vitest-environment jsdom
import { createClient } from "@launchdarkly/js-client-sdk";
import { Prism, flag } from "@priemskiyyy/prism";
import { launchdarkly } from "src/launchdarkly";
import { afterEach, expect, test, vi } from "vitest";
import { z } from "zod";

type Context = { account: string };

afterEach(() => vi.unstubAllGlobals());

const noop = () => {};

const createFlagsClient = () =>
  createClient(
    `client-${crypto.randomUUID()}`,
    { kind: "user", key: "anonymous" },
    {
      streaming: false,
      fetchGoals: false,
      sendEvents: false,
      diagnosticOptOut: true,
      logger: { debug: noop, info: noop, warn: noop, error: noop },
    },
  );

const createFlags = (client: ReturnType<typeof createClient>) =>
  new Prism({
    flags: { enabled: flag(z.boolean(), { fallback: false }) },
    timeout: 100,
    adapter: launchdarkly({
      client,
      context: ({ account }: Context) => ({ kind: "user", key: account }),
    }),
  });

const wait = (milliseconds: number) =>
  new Promise<"waited">((resolve) => {
    setTimeout(() => resolve("waited"), milliseconds);
  });

test("an identify that lands after the read timed out is published", async () => {
  let delay = 0;

  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      await wait(delay);

      return Response.json({ enabled: { value: true, version: 1 } });
    }),
  );

  const client = createFlagsClient();
  const flags = createFlags(client);

  try {
    await client.start();
    delay = 200;
    await expect(
      flags.start({ context: { account: "alice" } }),
    ).rejects.toMatchObject({ code: "TIMEOUT" });
    await wait(400);
    expect(client.getContext()).toMatchObject({ key: "alice" });
    expect(client.allFlags()).toEqual({ enabled: true });

    expect(
      flags.flag("enabled").details.get(),
      `LaunchDarkly has Alice's flags, but they equal the anonymous ones, so it emits no change event and the runtime stays in "${flags.status.get().state}"`,
    ).toMatchObject({ value: true, resolution: "resolved" });
  } finally {
    await flags.dispose();
    await client.close();
  }
});
