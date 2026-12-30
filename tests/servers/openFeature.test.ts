import { readFile, writeFile } from "node:fs/promises";
import { FlagdProvider } from "@openfeature/flagd-provider";
import { FlagdWebProvider } from "@openfeature/flagd-web-provider";
import { OFREPWebProvider } from "@openfeature/ofrep-web-provider";
import { OpenFeature as ServerOpenFeature } from "@openfeature/server-sdk";
import { OpenFeature as WebOpenFeature } from "@openfeature/web-sdk";
import type { Provider } from "@openfeature/web-sdk";
import {
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  onTestFinished,
  test,
  vi,
} from "vitest";
import { z } from "zod";
import { Prism, flag } from "@priemskiyyy/prism";
import type { FlagAdapter } from "@priemskiyyy/prism";
import { testFlagAdapter } from "@priemskiyyy/prism/testing";
import { openFeature as serverOpenFeature } from "@priemskiyyy/prism-openfeature";
import { openFeature as webOpenFeature } from "@priemskiyyy/prism-openfeature-web";

const FLAGD = { host: "127.0.0.1", port: 8013, tls: false };

const OFREP = "http://127.0.0.1:8016";

/** What flagd serves: `pnpm test:servers` copies `flagd/flags.json` there. */
const FLAGS = new URL("../../.artifacts/flagd/flags.json", import.meta.url);

type Context = { id: string };

const toEvaluationContext = ({ id }: Context) => ({ targetingKey: id });

let original = "";

beforeAll(async () => {
  original = await readFile(FLAGS, "utf8");
});

const readUploads = async () => {
  const response = await fetch(`${OFREP}/ofrep/v1/evaluate/flags/uploads`, {
    method: "POST",
    body: JSON.stringify({ context: { targetingKey: "ada" } }),
  });

  return response.json();
};

const serveUploads = async (variant: "few" | "many", value: number) => {
  await writeFile(
    FLAGS,
    original.replace(
      '"defaultVariant": "few"',
      `"defaultVariant": "${variant}"`,
    ),
  );
  await vi.waitFor(
    async () => expect(await readUploads()).toMatchObject({ value }),
    { timeout: 10_000 },
  );
};

beforeEach(() => serveUploads("few", 2));

afterEach(async () => {
  await WebOpenFeature.clearProviders();
  await WebOpenFeature.clearContexts();
  await ServerOpenFeature.clearProviders();
});

const openWeb = async (provider: Provider, domain?: string) => {
  if (domain === undefined) {
    await WebOpenFeature.setProviderAndWait(provider);
  } else {
    await WebOpenFeature.setProviderAndWait(domain, provider);
  }

  return webOpenFeature({
    client:
      domain === undefined
        ? WebOpenFeature.getClient()
        : WebOpenFeature.getClient(domain),
    context: toEvaluationContext,
  });
};

const openServer = async () => {
  await ServerOpenFeature.setProviderAndWait(new FlagdProvider(FLAGD));

  return serverOpenFeature({
    client: ServerOpenFeature.getClient(),
    context: toEvaluationContext,
  });
};

/** Its type lets `hooks` be undefined, which the SDK's own type does not. */
const createOfrepProvider = () =>
  Object.assign(new OFREPWebProvider({ baseUrl: OFREP, pollInterval: 500 }), {
    hooks: [],
  });

const startFlags = async (adapter: FlagAdapter<Context>) => {
  const flags = new Prism({
    flags: {
      composer: flag(z.boolean(), { fallback: false }),
      uploads: flag(z.number(), { fallback: 1 }),
      missing: flag(z.boolean(), { fallback: true }),
    },
    adapter,
  });

  onTestFinished(() => flags.dispose());
  await flags.start({ context: { id: "ada" } });
  expect(flags.values.get()).toEqual({
    composer: true,
    uploads: 2,
    missing: true,
  });

  return flags;
};

const ADAPTERS = {
  "flagd in the browser": () => openWeb(new FlagdWebProvider(FLAGD)),
  "flagd over OFREP": () => openWeb(createOfrepProvider(), "flags"),
  "flagd on a server": openServer,
};

for (const [name, open] of Object.entries(ADAPTERS)) {
  testFlagAdapter<Context>({
    name,
    create: async () => ({
      adapter: await open(),
      context: { id: "ada" },
      nextContext: { id: "eve" },
      flags: [
        { key: "composer", fallback: false },
        { key: "uploads", fallback: 1 },
      ],
      verify: (evaluations, { id }) => {
        expect(evaluations).toMatchObject({
          composer: { value: id === "ada" },
          uploads: { value: 2, variant: "few" },
        });
      },
    }),
  });

  test(`${name}: a change reaches the flags of the same person`, async () => {
    const flags = await startFlags(await open());

    await serveUploads("many", 8);
    await vi.waitFor(() => expect(flags.flag("uploads").get()).toBe(8), {
      timeout: 10_000,
    });
    expect(flags.flag("composer").get()).toBe(true);
  });
}

// Not what anybody wants: docs/adapters/openfeature.md warns of it. When this fails, flagd's provider is repaired and the warning can go.
test("flagd's own browser provider forgets who a named client is for", async () => {
  const flags = await startFlags(
    await openWeb(new FlagdWebProvider(FLAGD), "flags"),
  );

  await serveUploads("many", 8);
  await vi.waitFor(() => expect(flags.flag("uploads").get()).toBe(8), {
    timeout: 10_000,
  });
  expect(flags.flag("composer").get()).toBe(false);
});
