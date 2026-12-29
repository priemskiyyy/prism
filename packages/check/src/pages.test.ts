import { launchDarklyFlags } from "src/launchDarklyFlags";
import { postHogFlags } from "src/postHogFlags";
import { serveJson } from "src/testing/serveJson";
import { afterEach, describe, expect, test, vi } from "vitest";

const providers = [
  {
    name: "launchDarklyFlags",
    path: "/api/v2/flags/web",
    query: "?expand=archiveChecks",
    archivedQuery: "?expand=archiveChecks&filter=state%3Aarchived",
    createPage: (next?: string) => ({
      items: [],
      _links: next === undefined ? {} : { next: { href: next } },
    }),
    read: () =>
      launchDarklyFlags({
        apiKey: "secret",
        projectKey: "web",
        baseUrl: "https://flags.example",
      }),
  },
  {
    name: "postHogFlags",
    path: "/api/projects/42/feature_flags/",
    query: "",
    archivedQuery: "?archived=true",
    createPage: (next?: string) => ({ results: [], next: next ?? null }),
    read: () =>
      postHogFlags({
        apiKey: "secret",
        projectId: "42",
        resources: {},
        host: "https://flags.example",
      }),
  },
];

afterEach(() => {
  vi.unstubAllGlobals();
});

describe.each(providers)(
  "the pages of $name",
  ({ path, query, archivedQuery, createPage, read }) => {
    const servePages = (pages: Record<string, unknown>) =>
      serveJson({ [`${path}${archivedQuery}`]: createPage(), ...pages });

    test.each([
      ["another host", "https://attacker.example"],
      ["a host after a user name", "https://flags.example@attacker.example"],
      ["a host without a scheme", "//attacker.example"],
      ["a host after backslashes", "\\\\attacker.example"],
      ["another port", "https://flags.example:8443"],
      ["http instead of https", "http://flags.example"],
    ])("do not take the key to %s", async (_name, origin) => {
      const requests = servePages({
        [`${path}${query}`]: createPage(`${origin}${path}?page=2`),
        [`${path}?page=2`]: createPage(),
      });

      await expect(read()).rejects.toMatchObject({
        code: "PROTOCOL",
        message: expect.stringContaining("https://flags.example"),
      });

      expect(requests.map(({ url }) => new URL(url).origin)).toEqual([
        "https://flags.example",
        "https://flags.example",
      ]);
    });

    test("end with an error when a page names one that was read before", async () => {
      const requests = servePages({
        [`${path}${query}`]: createPage(`${path}?page=2`),
        [`${path}?page=2`]: createPage(`${path}${query}`),
      });

      await expect(read()).rejects.toMatchObject({
        code: "PROTOCOL",
        message: expect.stringContaining("read before"),
      });
      expect(requests).toHaveLength(3);
    });

    test("end with an error when the next one is not an address", async () => {
      servePages({ [`${path}${query}`]: createPage("https://") });

      await expect(read()).rejects.toMatchObject({ code: "PROTOCOL" });
    });

    test.each([
      ["a path", `${path}?page=2`],
      ["a query", "?page=2"],
      ["a whole address", `https://flags.example${path}?page=2`],
      ["the default port", `https://flags.example:443${path}?page=2`],
    ])("go on at %s", async (_name, next) => {
      const requests = servePages({
        [`${path}${query}`]: createPage(next),
        [`${path}?page=2`]: createPage(),
      });

      await expect(read()).resolves.toEqual([]);
      expect(requests.map(({ url }) => url)).toContain(
        `https://flags.example${path}?page=2`,
      );
    });
  },
);
