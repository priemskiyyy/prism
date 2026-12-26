import { Prism, flag } from "@priemskiyyy/prism";
import { StatsigClient } from "@statsig/js-client";
import type { FeatureGate } from "@statsig/js-client";
import { statsig } from "src/statsig";
import { expect, test, vi } from "vitest";
import { z } from "zod";

type Context = { id: string; workspace: string };
type User = { userID: string; custom: { workspace: string } };

const createResponse = ({ custom }: User) => ({
  has_updates: true,
  time: Date.now(),
  hash_used: "none",
  feature_gates: {
    admin: {
      name: "admin",
      value: custom.workspace === "acme",
      rule_id: "rule",
      secondary_exposures: [],
    },
  },
  dynamic_configs: {
    uploads: {
      name: "uploads",
      value: { max_files: 20, theme: null },
      rule_id: "rule",
      secondary_exposures: [],
    },
  },
  layer_configs: {},
});

// The released client with its own cache, over a fake network.
const createClient = async (
  key = `client-${crypto.randomUUID()}`,
  isOnline = true,
) => {
  const network = { online: isOnline };

  const client = new StatsigClient(
    key,
    { userID: "anonymous", custom: { workspace: "none" } },
    {
      loggingEnabled: "disabled",
      networkConfig: {
        networkOverrideFunc: async (_url, args) => {
          if (!network.online) {
            return new Response("", { status: 400 });
          }

          const { user } = JSON.parse(String(args.body));

          return Response.json(createResponse(user));
        },
      },
      disableStatsigEncoding: true,
      disableCompression: true,
    },
  );

  await client.initializeAsync();

  return { client, network };
};

const createFlags = (client: StatsigClient) =>
  new Prism({
    flags: { admin: flag(z.boolean(), { fallback: false }) },
    adapter: statsig({
      client,
      user: ({ id, workspace }: Context) => ({
        userID: id,
        custom: { workspace },
      }),
      resources: { admin: { type: "gate", name: "admin" } },
    }),
  });

test("a workspace switch whose fetch fails never reads the flags of the previous workspace", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});

  const { client, network } = await createClient();
  const flags = createFlags(client);

  try {
    await flags.start({ context: { id: "alice", workspace: "acme" } });
    expect(flags.flag("admin").get()).toBe(true);
    network.online = false;
    await flags.context({ id: "alice", workspace: "globex" }).catch(() => {});

    expect(
      flags.flag("admin").get(),
      `Statsig caches by user id only, so globex reads the admin gate of acme with the status "${flags.status.get().state}"`,
    ).toBe(false);
  } finally {
    await flags.dispose();
    await client.shutdown();
  }
});

test("a failed fetch for a new user fails the read, and the next read retries it", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});

  const { client, network } = await createClient();
  const flags = createFlags(client);

  try {
    network.online = false;

    const failure = await flags
      .start({ context: { id: "alice", workspace: "acme" } })
      .catch((error: unknown) => error);

    network.online = true;
    await flags.refresh();

    expect(
      flags.flag("admin").details.get(),
      `the network is back and refresh() resolved, but the failed update was taken for a success (start gave ${String(failure)}), so nothing ever asks Statsig again`,
    ).toEqual({ value: true, resolution: "resolved" });
  } finally {
    await flags.dispose();
    await client.shutdown();
  }
});

test("a parameter the object does not have is missing", async () => {
  const { client } = await createClient();

  const flags = new Prism({
    flags: { maxFiles: flag(z.number(), { fallback: 1 }) },
    adapter: statsig({
      client,
      user: ({ id }: { id: string }) => ({
        userID: id,
        custom: { workspace: "acme" },
      }),
      resources: {
        maxFiles: { type: "config", name: "uploads", parameter: "absent" },
      },
    }),
  });

  try {
    await flags.start({ context: { id: "alice" } });

    expect(
      flags.flag("maxFiles").details.get().resolution,
      "the client answers null, not undefined, for an absent parameter, and null then fails the schema of the flag",
    ).toBe("missing");
  } finally {
    await flags.dispose();
    await client.shutdown();
  }
});

test("a parameter that is null is an answer", async () => {
  const { client } = await createClient();

  const flags = new Prism({
    flags: { theme: flag(z.string().nullable(), { fallback: "light" }) },
    adapter: statsig({
      client,
      user: ({ id }: { id: string }) => ({
        userID: id,
        custom: { workspace: "acme" },
      }),
      resources: {
        theme: { type: "config", name: "uploads", parameter: "theme" },
      },
    }),
  });

  await flags.start({ context: { id: "alice" } });
  expect(flags.flag("theme").details.get()).toMatchObject({
    value: null,
    resolution: "resolved",
  });
  await flags.dispose();
  await client.shutdown();
});

test("after a restart without a network, a user keeps what Statsig cached, and nobody without an id does", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});

  const key = `client-${crypto.randomUUID()}`;

  const createAnonymousFlags = (client: StatsigClient) =>
    new Prism({
      flags: { admin: flag(z.boolean(), { fallback: false }) },
      adapter: statsig({
        client,
        user: ({ workspace }: { workspace: string }) => ({
          custom: { workspace },
        }),
        resources: { admin: { type: "gate", name: "admin" } },
      }),
    });

  const before = await createClient(key);
  const flagsBefore = createFlags(before.client);

  await flagsBefore.start({ context: { id: "alice", workspace: "acme" } });
  await flagsBefore.dispose();

  const anonymousBefore = createAnonymousFlags(before.client);

  await anonymousBefore.start({ context: { workspace: "acme" } });
  await anonymousBefore.dispose();
  await before.client.shutdown();

  const { client } = await createClient(key, false);
  const flags = createFlags(client);

  await flags.start({ context: { id: "alice", workspace: "acme" } });
  expect(flags.flag("admin").details.get()).toEqual({
    value: true,
    resolution: "resolved",
  });
  await flags.dispose();

  const anonymous = createAnonymousFlags(client);

  await expect(
    anonymous.start({ context: { workspace: "globex" } }),
  ).rejects.toMatchObject({ code: "NETWORK" });
  await anonymous.dispose();
  await client.shutdown();
});

test("a client that may not use the network serves its overrides", async () => {
  const overrides = {
    getGateOverride: (gate: FeatureGate): FeatureGate => ({
      ...gate,
      value: true,
      details: { reason: "LocalOverride" },
    }),
  };

  const client = new StatsigClient(
    `client-${crypto.randomUUID()}`,
    { userID: "anonymous" },
    {
      loggingEnabled: "disabled",
      networkConfig: { preventAllNetworkTraffic: true },
      overrideAdapter: overrides,
    },
  );

  await client.initializeAsync();

  const flags = createFlags(client);

  await flags.start({ context: { id: "alice", workspace: "acme" } });
  expect(flags.flag("admin").details.get()).toEqual({
    value: true,
    resolution: "resolved",
  });
  await flags.dispose();
  await client.shutdown();
});

const createDeliveredClient = (user: Record<string, unknown>) => {
  const client = new StatsigClient(
    `client-${crypto.randomUUID()}`,
    {},
    {
      loggingEnabled: "disabled",
      networkConfig: {
        networkOverrideFunc: async () => new Response("", { status: 400 }),
      },
    },
  );

  client.dataAdapter.setData(
    JSON.stringify({
      ...createResponse({ userID: "", custom: { workspace: "acme" } }),
      user,
    }),
  );
  client.initializeSync();

  return client;
};

test("values that came with the page are served to the visitor they are for, when the network is blocked", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});

  const createVisitorFlags = (client: StatsigClient) =>
    new Prism({
      flags: { admin: flag(z.boolean(), { fallback: false }) },
      adapter: statsig({
        client,
        user: ({ workspace }: { workspace?: string }) =>
          workspace === undefined ? {} : { custom: { workspace } },
        resources: { admin: { type: "gate", name: "admin" } },
      }),
    });

  const client = createDeliveredClient({});
  const flags = createVisitorFlags(client);

  await flags.start({ context: {} });
  expect(flags.flag("admin").details.get()).toEqual({
    value: true,
    resolution: "resolved",
  });
  await expect(flags.context({ workspace: "globex" })).rejects.toMatchObject({
    code: "NETWORK",
  });
  await flags.dispose();
  await client.shutdown();

  // A server can add to the user, such as the environment, and that makes nobody else of them.
  const enriched = createDeliveredClient({
    statsigEnvironment: { tier: "production" },
  });

  const enrichedFlags = createVisitorFlags(enriched);

  await enrichedFlags.start({ context: {} });
  expect(enrichedFlags.flag("admin").get()).toBe(true);
  await enrichedFlags.dispose();
  await enriched.shutdown();
});

test("values that came with the page are served to a user with an id, and not for another workspace", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});

  const client = createDeliveredClient({
    userID: "alice",
    country: "DE",
    custom: { workspace: "acme", plan: "pro" },
    statsigEnvironment: { tier: "production" },
  });

  const flags = createFlags(client);

  await flags.start({ context: { id: "alice", workspace: "acme" } });
  expect(flags.flag("admin").get()).toBe(true);
  await expect(
    flags.context({ id: "alice", workspace: "globex" }),
  ).rejects.toMatchObject({ code: "NETWORK" });
  expect(flags.flag("admin").get()).toBe(false);
  await flags.dispose();
  await client.shutdown();
});
