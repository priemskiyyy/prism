import { OpenFeature } from "@openfeature/web-sdk";
import type { EvaluationContext, Provider } from "@openfeature/web-sdk";
import { Prism, flag } from "@priemskiyyy/prism";
import { openFeature } from "src/openFeature";
import { afterEach, expect, test } from "vitest";
import { z } from "zod";

type Context = { id: string };

afterEach(() => OpenFeature.clearProviders());

// What the remote web providers do: fetch every flag for one user when the
// context changes, and answer from that snapshot.
const createProvider = (latency: () => number = () => 0) => {
  let admin = false;

  const load = async ({ targetingKey }: EvaluationContext) => {
    await new Promise((resolve) => {
      setTimeout(resolve, latency());
    });
    admin = targetingKey === "alice";
  };

  const unsupported = () => {
    throw new Error("Only booleans are served.");
  };

  return {
    metadata: { name: "remote" },
    runsOn: "client",
    initialize: (context: EvaluationContext = {}) => load(context),
    onContextChange: (_previous: EvaluationContext, next: EvaluationContext) =>
      load(next),
    resolveBooleanEvaluation: () => ({
      value: admin,
      reason: "TARGETING_MATCH",
    }),
    resolveStringEvaluation: unsupported,
    resolveNumberEvaluation: unsupported,
    resolveObjectEvaluation: unsupported,
  } satisfies Provider;
};

const createFlags = (domain: string, timeout = 1_000) =>
  new Prism({
    flags: { admin: flag(z.boolean(), { fallback: false }) },
    timeout,
    adapter: openFeature({
      client: OpenFeature.getClient(domain),
      context: ({ id }: Context) => ({ targetingKey: id }),
    }),
  });

test("a context the provider reconciles after the read timed out is published", async () => {
  let latency = 0;

  await OpenFeature.setProviderAndWait(
    "slow",
    createProvider(() => latency),
  );

  const flags = createFlags("slow", 50);

  try {
    latency = 150;
    await expect(
      flags.start({ context: { id: "alice" } }),
    ).rejects.toMatchObject({ code: "TIMEOUT" });
    await new Promise((resolve) => {
      setTimeout(resolve, 300);
    });
    expect(OpenFeature.getClient("slow").getBooleanValue("admin", false)).toBe(
      true,
    );

    expect(
      flags.flag("admin").details.get(),
      `the provider has Alice's flags, but the adapter does not listen to PROVIDER_CONTEXT_CHANGED, so the runtime stays in "${flags.status.get().state}"`,
    ).toMatchObject({ value: true, resolution: "resolved" });
  } finally {
    await flags.dispose();
  }
});
