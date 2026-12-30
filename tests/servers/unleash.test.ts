import { randomUUID } from "node:crypto";
import { InMemoryStorageProvider, UnleashClient } from "unleash-proxy-client";
import { beforeAll, expect, onTestFinished, test, vi } from "vitest";
import { z } from "zod";
import { Prism, flag } from "@priemskiyyy/prism";
import { testFlagAdapter } from "@priemskiyyy/prism/testing";
import { unleash } from "@priemskiyyy/prism-unleash";

const SERVER = "http://127.0.0.1:4242";

const FEATURES = `${SERVER}/api/admin/projects/default/features`;

const TOGGLE = `composer-${randomUUID()}`;

const FRONTEND_TOKEN = "default:development.prism-frontend";

type Context = { id: string };

const askAdmin = async (path: string, body: object = {}) => {
  const response = await fetch(`${FEATURES}${path}`, {
    method: "POST",
    headers: {
      authorization: "*:*.prism-admin",
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });

  expect(response.ok).toBe(true);
};

const switchToggle = (to: "on" | "off") =>
  askAdmin(`/${TOGGLE}/environments/development/${to}`);

const createClient = (request: typeof fetch = fetch) =>
  new UnleashClient({
    url: `${SERVER}/api/frontend`,
    clientKey: FRONTEND_TOKEN,
    appName: "prism",
    refreshInterval: 1,
    disableMetrics: true,
    storageProvider: new InMemoryStorageProvider(),
    fetch: request,
  });

const createAdapter = (client: UnleashClient) =>
  unleash({
    client,
    context: ({ id }: Context) => ({ userId: id }),
    resources: {
      composer: { toggle: TOGGLE, select: "enabled" },
      limits: { toggle: TOGGLE, select: "payload" },
    },
  });

const readServed = async () => {
  const response = await fetch(`${SERVER}/api/frontend?userId=ada`, {
    headers: { authorization: FRONTEND_TOKEN },
  });

  return response.text();
};

beforeAll(async () => {
  await askAdmin("", { name: TOGGLE, type: "release" });
  await askAdmin(`/${TOGGLE}/environments/development/strategies`, {
    name: "flexibleRollout",
    parameters: { rollout: "100", stickiness: "default", groupId: TOGGLE },
    constraints: [
      { contextName: "userId", operator: "IN", values: ["ada", "grace"] },
    ],
    variants: [
      {
        name: "green",
        weight: 1000,
        weightType: "variable",
        stickiness: "default",
        payload: { type: "json", value: '{"maxFiles":8}' },
      },
    ],
  });
  await switchToggle("on");
  // The server reads its own toggles again every second.
  await vi.waitFor(async () => expect(await readServed()).toContain(TOGGLE), {
    timeout: 10_000,
  });
});

testFlagAdapter<Context>({
  name: "unleash server",
  create: async () => {
    const client = createClient();

    await client.start();

    return {
      adapter: createAdapter(client),
      context: { id: "ada" },
      nextContext: { id: "eve" },
      flags: [
        { key: "composer", fallback: false },
        { key: "limits", fallback: {} },
      ],
      verify: (evaluations, { id }) => {
        const served = {
          composer: { value: true },
          limits: { value: { maxFiles: 8 }, variant: "green" },
        };

        expect(evaluations).toEqual(id === "ada" ? served : {});
      },
      cleanup: () => client.stop(),
    };
  },
});

test("a toggle that is switched reaches the flags, and an outage is an error until the next context", async () => {
  const request = vi.fn<typeof fetch>((...args) => fetch(...args));
  const client = createClient(request);

  const flags = new Prism({
    flags: {
      composer: flag(z.boolean(), { fallback: false }),
      limits: flag(z.object({ maxFiles: z.number() }), {
        fallback: { maxFiles: 1 },
      }),
    },
    adapter: createAdapter(client),
  });

  onTestFinished(async () => {
    await flags.dispose();
    client.stop();
  });

  await client.start();
  await flags.start({ context: { id: "ada" } });
  expect(flags.values.get()).toEqual({
    composer: true,
    limits: { maxFiles: 8 },
  });

  await switchToggle("off");
  await vi.waitFor(() => expect(flags.flag("composer").get()).toBe(false), {
    timeout: 10_000,
  });
  await switchToggle("on");
  await vi.waitFor(() => expect(flags.flag("composer").get()).toBe(true), {
    timeout: 10_000,
  });

  vi.spyOn(console, "error").mockReturnValue(undefined);
  request.mockRejectedValue(new TypeError("offline"));
  await expect(flags.context({ id: "grace" })).rejects.toMatchObject({
    code: "NETWORK",
  });
  expect(flags.flag("composer").get()).toBe(false);

  request.mockImplementation((...args) => fetch(...args));
  await flags.context({ id: "ada" });
  expect(flags.flag("composer").get()).toBe(true);
});
