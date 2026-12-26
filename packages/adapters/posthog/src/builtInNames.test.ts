// @vitest-environment jsdom
import { Prism, flag } from "@priemskiyyy/prism";
import { PostHog } from "posthog-js";
import { posthog } from "src/posthog";
import { expect, test, vi } from "vitest";
import { z } from "zod";

type Context = { id: string };

const createClient = () => {
  const client = new PostHog();

  client.init(`phc_local_${crypto.randomUUID()}`, {
    api_host: "https://example.invalid",
    advanced_disable_feature_flags_on_first_load: true,
    disable_external_dependency_loading: true,
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    disable_session_recording: true,
    persistence: "memory",
    request_batching: false,
    bootstrap: { distinctID: "alice", isIdentifiedID: true },
  });
  vi.spyOn(client, "_send_request").mockImplementation(() => {});
  client.featureFlags.receivedFeatureFlags({
    featureFlags: { composer: true },
    featureFlagPayloads: {},
  });

  return client;
};

test("a flag named like an object built-in is missing when PostHog does not return it", async () => {
  const client = createClient();

  const flags = new Prism({
    flags: {
      composer: flag(z.boolean(), { fallback: false }),
      builtin: flag(z.boolean(), { fallback: false }),
    },
    adapter: posthog({
      client,
      userId: ({ id }: Context) => id,
      resources: {
        composer: { flag: "composer", select: "enabled" },
        builtin: { flag: "constructor", select: "enabled" },
      },
    }),
  });

  try {
    await flags.start({ context: { id: "alice" } });
    expect(flags.flag("composer").get()).toBe(true);

    expect(
      flags.flag("builtin").details.get(),
      "the client looks the flag up with `key in flags`, finds Object.prototype.constructor and calls it enabled",
    ).toEqual({ value: false, resolution: "missing" });
  } finally {
    await flags.dispose();
  }
});
