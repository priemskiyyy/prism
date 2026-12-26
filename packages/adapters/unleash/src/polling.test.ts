import { Prism, flag } from "@priemskiyyy/prism";
import { unleash } from "src/unleash";
import { InMemoryStorageProvider, UnleashClient } from "unleash-proxy-client";
import { expect, test } from "vitest";
import { z } from "zod";

type Context = { id: string };

const respond = (url: unknown) =>
  Response.json({
    toggles: [
      {
        name: "admin",
        enabled: new URL(String(url)).searchParams.get("userId") === "alice",
        impressionData: false,
        variant: { name: "disabled", enabled: false },
      },
    ],
  });

const createFlags = (client: UnleashClient, timeout = 1_000) =>
  new Prism({
    flags: { admin: flag(z.boolean(), { fallback: false }) },
    timeout,
    adapter: unleash({
      client,
      context: ({ id }: Context) => ({ userId: id }),
      resources: { admin: { toggle: "admin", select: "enabled" } },
    }),
  });

test("a poll that replaces the fetch for a new context never publishes the previous user's toggles", async () => {
  // Like the global fetch: it takes its time and honors the abort signal.
  let latency = 0;

  const client = new UnleashClient({
    url: "https://unleash.test/api/frontend",
    clientKey: "client-key",
    appName: "prism-test",
    refreshInterval: 0.2,
    disableMetrics: true,
    storageProvider: new InMemoryStorageProvider(),
    fetch: (url: unknown, { signal }: RequestInit) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => resolve(respond(url)), latency);

        signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(new DOMException("Aborted", "AbortError"));
        });
      }),
  });

  await client.start();

  const flags = createFlags(client);
  const seen: unknown[] = [];

  try {
    await flags.start({ context: { id: "alice" } });
    expect(flags.flag("admin").get()).toBe(true);
    latency = 150;

    const stop = flags.status.subscribe(({ state }) => {
      seen.push([state, flags.flag("admin").get()]);
    });

    // The poll is due while the fetch for Bob is still running.
    await new Promise((resolve) => {
      setTimeout(resolve, 100);
    });
    await flags.context({ id: "bob" });
    stop();

    expect(
      seen,
      "the poll aborts Bob's fetch, updateContext resolves without an error, and Alice's toggles are read for Bob",
    ).not.toContainEqual(["ready", true]);
  } finally {
    await flags.dispose();
    client.stop();
  }
});

test("a switch that brings new toggles costs one request", async () => {
  const requests: string[] = [];

  const client = new UnleashClient({
    url: "https://unleash.test/api/frontend",
    clientKey: "client-key",
    appName: "prism-test",
    disableRefresh: true,
    disableMetrics: true,
    storageProvider: new InMemoryStorageProvider(),
    fetch: async (url: unknown) => {
      requests.push(String(url));

      return respond(url);
    },
  });

  await client.start();
  requests.length = 0;

  const flags = createFlags(client);

  await flags.start({ context: { id: "alice" } });
  await flags.context({ id: "bob" });
  expect(requests).toHaveLength(2);
  await flags.dispose();
  client.stop();
});
