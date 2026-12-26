import { PrismError } from "@priemskiyyy/prism";
import { launchDarklyFlags } from "src/launchDarklyFlags";
import { serveJson } from "src/testing/serveJson";
import { afterEach, describe, expect, test, vi } from "vitest";

const options = { apiKey: "api-key", projectKey: "web" };

const flag = (key: string, overrides: Record<string, unknown> = {}) => ({
  key,
  archived: false,
  variations: [{ value: true }, { value: false }],
  ...overrides,
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("launchDarklyFlags", () => {
  test("reads every page of current and archived flags with their variations and status", async () => {
    const requests = serveJson({
      "/api/v2/flags/web?expand=archiveChecks": {
        items: [
          flag("live"),
          flag("deprecated", { deprecated: true }),
          flag("removable", { stale: { readyForCodeRemoval: true } }),
        ],
        _links: {
          next: { href: "/api/v2/flags/web?expand=archiveChecks&offset=3" },
        },
      },
      "/api/v2/flags/web?expand=archiveChecks&offset=3": {
        items: [
          flag("limits", {
            variations: [{ value: { maxFiles: 5 } }, { value: null }],
          }),
        ],
        _links: {},
      },
      "/api/v2/flags/web?expand=archiveChecks&filter=state%3Aarchived": {
        items: [flag("retired", { archived: true })],
        _links: {},
      },
    });

    await expect(launchDarklyFlags(options)).resolves.toEqual([
      { key: "live", status: "LIVE", values: [true, false] },
      { key: "deprecated", status: "STALE", values: [true, false] },
      { key: "removable", status: "STALE", values: [true, false] },
      { key: "limits", status: "LIVE", values: [{ maxFiles: 5 }, null] },
      { key: "retired", status: "ARCHIVED", values: [true, false] },
    ]);
    expect(requests).toHaveLength(3);

    for (const request of requests) {
      expect(new URL(request.url).origin).toBe("https://app.launchdarkly.com");
      expect(request.headers.get("Authorization")).toBe("api-key");
      expect(request.headers.get("LD-API-Version")).toBe("20240415");
    }
  });

  test("reads from another LaunchDarkly instance", async () => {
    const requests = serveJson({
      "/api/v2/flags/web?expand=archiveChecks": { items: [], _links: {} },
      "/api/v2/flags/web?expand=archiveChecks&filter=state%3Aarchived": {
        items: [],
        _links: {},
      },
    });

    await expect(
      launchDarklyFlags({
        ...options,
        baseUrl: "https://app.eu.launchdarkly.com",
      }),
    ).resolves.toEqual([]);
    expect(new URL(requests[0]?.url ?? "").origin).toBe(
      "https://app.eu.launchdarkly.com",
    );
  });

  test("turns a rejected key, a rate limit and an unexpected body into Prism errors", async () => {
    serveJson({
      "/api/v2/flags/web?expand=archiveChecks": new Response("", {
        status: 401,
      }),
    });
    await expect(launchDarklyFlags(options)).rejects.toMatchObject({
      code: "AUTHENTICATION",
    });

    serveJson({
      "/api/v2/flags/web?expand=archiveChecks": new Response("", {
        status: 429,
      }),
    });
    await expect(launchDarklyFlags(options)).rejects.toMatchObject({
      code: "RATE_LIMITED",
    });

    serveJson({
      "/api/v2/flags/web?expand=archiveChecks": { items: [{ key: 1 }] },
      "/api/v2/flags/web?expand=archiveChecks&filter=state%3Aarchived": {
        items: [],
        _links: {},
      },
    });
    await expect(launchDarklyFlags(options)).rejects.toMatchObject({
      code: "PROTOCOL",
    });
  });

  test("turns an unreachable host into a network error", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("offline")));

    const failure = launchDarklyFlags(options);

    await expect(failure).rejects.toBeInstanceOf(PrismError);
    await expect(failure).rejects.toMatchObject({ code: "NETWORK" });
  });
});

test("a base URL without a scheme rejects with a PrismError", async () => {
  await expect(
    launchDarklyFlags({
      apiKey: "api-key",
      projectKey: "web",
      baseUrl: "app.eu.launchdarkly.com",
    }),
    "failures reject with a PrismError",
  ).rejects.toMatchObject({ code: "INVALID_CONFIGURATION" });
});
