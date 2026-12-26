import type { PostHogResource as AdapterResource } from "@priemskiyyy/prism-posthog";
import { postHogFlags } from "src/postHogFlags";
import type { PostHogResource } from "src/postHogFlags";
import { serveJson } from "src/testing/serveJson";
import { afterEach, describe, expect, expectTypeOf, test, vi } from "vitest";

const flagsPath = "/api/projects/42/feature_flags/";

const options = {
  apiKey: "phx_key",
  projectId: "42",
  resources: {
    composer: { flag: "new-composer", select: "enabled" },
    theme: { flag: "theme-test", select: "variant" },
    limits: { flag: "limits", select: "payload" },
    banner: { flag: "banner", select: "payload" },
    retired: { flag: "old-flow", select: "enabled" },
    missing: { flag: "not-created", select: "enabled" },
  },
} satisfies Parameters<typeof postHogFlags>[0];

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("postHogFlags", () => {
  test("accepts the resources declared for the PostHog adapter", () => {
    expectTypeOf<AdapterResource>().toEqualTypeOf<PostHogResource>();
  });

  test("reads every page and maps each resource to the values its selection can produce", async () => {
    const requests = serveJson({
      [flagsPath]: {
        results: [
          { key: "new-composer", status: "STALE", filters: {} },
          {
            key: "theme-test",
            filters: {
              multivariate: {
                variants: [{ key: "control" }, { key: "dark" }],
              },
            },
          },
        ],
        next: `https://us.posthog.com${flagsPath}?offset=2`,
      },
      [`${flagsPath}?offset=2`]: {
        results: [
          {
            key: "limits",
            filters: { payloads: { true: '{"maxFiles":5}' } },
          },
          {
            key: "banner",
            filters: { payloads: { control: "Hello", dark: { tone: "dark" } } },
          },
        ],
        next: null,
      },
      [`${flagsPath}?archived=true`]: {
        results: [{ key: "old-flow", archived: true, filters: {} }],
        next: null,
      },
    });

    await expect(postHogFlags(options)).resolves.toEqual([
      { key: "composer", status: "STALE", values: [true, false] },
      { key: "theme", status: "LIVE", values: ["control", "dark"] },
      { key: "limits", status: "LIVE", values: [{ maxFiles: 5 }] },
      { key: "banner", status: "LIVE", values: ["Hello", { tone: "dark" }] },
      { key: "retired", status: "ARCHIVED", values: [true, false] },
    ]);
    expect(requests).toHaveLength(3);

    for (const request of requests) {
      expect(new URL(request.url).origin).toBe("https://us.posthog.com");
      expect(request.headers.get("Authorization")).toBe("Bearer phx_key");
    }
  });

  test("reads from the EU cloud and reports a missing scope as forbidden", async () => {
    const requests = serveJson({
      [flagsPath]: new Response("", { status: 403 }),
      [`${flagsPath}?archived=true`]: { results: [], next: null },
    });

    await expect(
      postHogFlags({ ...options, host: "https://eu.posthog.com" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(new URL(requests[0]?.url ?? "").origin).toBe(
      "https://eu.posthog.com",
    );
  });
});

test("a host without a scheme rejects with a PrismError", async () => {
  await expect(
    postHogFlags({
      apiKey: "phx_key",
      projectId: "42",
      resources: {},
      host: "eu.posthog.com",
    }),
    "failures reject with a PrismError",
  ).rejects.toMatchObject({ code: "INVALID_CONFIGURATION" });
});
