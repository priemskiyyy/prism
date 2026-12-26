import { clearCache, GrowthBook, setPolyfills } from "@growthbook/growthbook";
import { Prism, flag } from "@priemskiyyy/prism";
import { growthbook } from "src/growthbook";
import { afterEach, expect, test, vi } from "vitest";
import { z } from "zod";

type Context = { id: string };

afterEach(async () => {
  vi.useRealTimers();
  setPolyfills({ fetch: globalThis.fetch });
  await clearCache();
});

const createFlags = (client: GrowthBook, updates?: boolean) =>
  new Prism({
    flags: { admin: flag(z.boolean(), { fallback: false }) },
    adapter: growthbook({
      client,
      attributes: ({ id }: Context) => ({ id }),
    }),
    ...(updates === true
      ? {
          updates: (_context: Context, refresh: () => void) => {
            client.setRenderer(refresh);

            return () => client.setRenderer(null);
          },
        }
      : {}),
  });

const createClient = () =>
  new GrowthBook({
    apiHost: "https://growthbook.test",
    clientKey: `sdk-${crypto.randomUUID()}`,
    remoteEval: true,
    attributes: { id: "anonymous" },
  });

const evaluate = (init: RequestInit | undefined) => {
  const { attributes } = JSON.parse(String(init?.body));

  return Response.json({
    features: { admin: { defaultValue: attributes.id === "alice" } },
  });
};

test("a remote evaluation that fails for a new user never reads the previous user's features", async () => {
  let online = true;

  setPolyfills({
    fetch: async (_url: unknown, init?: RequestInit) => {
      if (!online) {
        throw new TypeError("Failed to fetch");
      }

      return evaluate(init);
    },
  });

  const client = createClient();

  await client.init();

  const flags = createFlags(client);

  try {
    await flags.start({ context: { id: "alice" } });
    expect(flags.flag("admin").get()).toBe(true);
    online = false;
    await flags.context({ id: "bob" }).catch(() => {});

    expect(
      flags.flag("admin").get(),
      `setAttributes resolves although the evaluation for Bob failed, and the payload evaluated for Alice is still installed, with the status "${flags.status.get().state}"`,
    ).toBe(false);
  } finally {
    await flags.dispose();
    client.destroy();
  }
});

test("the user of before is served from the cache after a switch that failed", async () => {
  let online = true;

  setPolyfills({
    fetch: async (_url: unknown, init?: RequestInit) => {
      if (!online) {
        throw new TypeError("Failed to fetch");
      }

      return evaluate(init);
    },
  });

  const client = createClient();

  await client.init();

  const flags = createFlags(client);

  await flags.start({ context: { id: "alice" } });
  online = false;
  await expect(flags.context({ id: "bob" })).rejects.toMatchObject({
    code: "NETWORK",
  });
  await flags.context({ id: "alice" });
  expect(flags.flag("admin").get()).toBe(true);
  online = true;
  await flags.context({ id: "bob" });
  expect(flags.flag("admin").details.get()).toEqual({
    value: false,
    resolution: "resolved",
  });
  await flags.dispose();
  client.destroy();
});

test("a feature blocked by a prerequisite is missing, not a validation error", async () => {
  const client = new GrowthBook({
    features: {
      parent: { defaultValue: false },
      admin: {
        defaultValue: true,
        rules: [
          {
            parentConditions: [
              { id: "parent", condition: { value: true }, gate: true },
            ],
          },
        ],
      },
    },
  });

  const flags = createFlags(client);

  try {
    await flags.start({ context: { id: "alice" } });
    expect(client.getFeatureValue("admin", "the default")).toBe("the default");

    expect(
      flags.flag("admin").details.get(),
      "GrowthBook answers null for a blocked feature, which means `use your default`, and the adapter passes the null on as a value",
    ).toEqual({ value: false, resolution: "missing" });
  } finally {
    await flags.dispose();
    client.destroy();
  }
});

test("a listener that refreshes at every error does not stop the application", async () => {
  let isOnline = true;
  let requests = 0;

  setPolyfills({
    fetch: async (_url: unknown, init?: RequestInit) => {
      requests += 1;

      if (!isOnline) {
        throw new TypeError("Failed to fetch");
      }

      return evaluate(init);
    },
  });

  const client = createClient();

  await client.init();

  const flags = createFlags(client);

  await flags.start({ context: { id: "alice" } });
  isOnline = false;
  requests = 0;

  // A common mistake, and no reason to stop the whole application.
  flags.status.subscribe(({ state, refreshing }) => {
    if (state === "error" && !refreshing) {
      flags.refresh().catch(() => {});
    }
  });

  await expect(flags.context({ id: "bob" })).rejects.toMatchObject({
    code: "NETWORK",
  });
  await new Promise((resolve) => {
    setTimeout(resolve, 1_500);
  });
  expect(requests).toBeGreaterThan(1);
  expect(requests).toBeLessThan(9);
  isOnline = true;
  await vi.waitFor(() => expect(flags.status.get().state).toBe("ready"), {
    timeout: 3_000,
  });
  await flags.dispose();
  client.destroy();
});

test("a retry right after a failure is answered before a short timeout", async () => {
  let isOnline = true;

  setPolyfills({
    fetch: async (_url: unknown, init?: RequestInit) => {
      if (!isOnline) {
        throw new TypeError("Failed to fetch");
      }

      return evaluate(init);
    },
  });

  const client = createClient();

  await client.init();

  const flags = new Prism({
    flags: { admin: flag(z.boolean(), { fallback: false }) },
    timeout: 700,
    adapter: growthbook({
      client,
      attributes: ({ id }: Context) => ({ id }),
    }),
  });

  await flags.start({ context: { id: "bob" } });
  isOnline = false;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    await expect(flags.context({ id: "alice" })).rejects.toMatchObject({
      code: "NETWORK",
    });
  }

  isOnline = true;
  await flags.context({ id: "alice" });
  expect(flags.flag("admin").get()).toBe(true);
  await flags.dispose();
  client.destroy();
});

// The clock stands still, so that a switch that waits for a while never ends.
test("neither a first retry nor whoever comes after it waits", async () => {
  let isOnline = true;

  setPolyfills({
    fetch: async (_url: unknown, init?: RequestInit) => {
      if (!isOnline) {
        throw new TypeError("Failed to fetch");
      }

      return evaluate(init);
    },
  });

  const client = createClient();

  await client.init();

  const flags = createFlags(client);

  await flags.start({ context: { id: "alice" } });
  vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
  isOnline = false;
  await expect(flags.context({ id: "bob" })).rejects.toMatchObject({
    code: "NETWORK",
  });
  flags.refresh().catch(() => {});
  await flags.context({ id: "alice" });
  expect(flags.flag("admin").get()).toBe(true);
  await expect(flags.context({ id: "bob" })).rejects.toMatchObject({
    code: "NETWORK",
  });
  isOnline = true;
  await flags.context({ id: "bob" });
  expect(flags.flag("admin").details.get()).toMatchObject({
    value: false,
    resolution: "resolved",
  });
  vi.useRealTimers();
  await flags.dispose();
  client.destroy();
});
