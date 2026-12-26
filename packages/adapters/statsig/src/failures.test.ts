import { Prism, flag } from "@priemskiyyy/prism";
import { StatsigClient } from "@statsig/js-client";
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
      value: { max_files: 20 },
      rule_id: "rule",
      secondary_exposures: [],
    },
  },
  layer_configs: {},
});

// The released client with its own cache, over a fake network.
const createClient = async () => {
  const network = { online: true };

  const client = new StatsigClient(
    `client-${crypto.randomUUID()}`,
    { userID: "anonymous", custom: { workspace: "none" } },
    {
      loggingEnabled: "disabled",
      networkConfig: {
        networkOverrideFunc: async (_url, args) => {
          if (!network.online) {
            return new Response("", { status: 400 });
          }

          const { user } = JSON.parse(String(args?.body));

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
