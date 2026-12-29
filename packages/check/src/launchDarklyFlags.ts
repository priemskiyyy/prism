import { createApiUrl } from "src/internal/createApiUrl";
import { fetchJson } from "src/internal/fetchJson";
import { readAllPages } from "src/internal/readAllPages";
import type { ProviderFlag } from "src/types/ProviderFlag";
import { z } from "zod";

export type LaunchDarklyFlagsOptions = {
  apiKey: string;
  projectKey: string;
  baseUrl?: string;
};

const DEFAULT_BASE_URL = "https://app.launchdarkly.com";

const API_VERSION = "20240415";

const pageSchema = z.object({
  items: z.array(
    z.object({
      key: z.string(),
      archived: z.boolean(),
      deprecated: z.boolean().optional(),
      variations: z.array(z.object({ value: z.json() })),
      stale: z
        .object({ readyForCodeRemoval: z.boolean().optional() })
        .optional(),
    }),
  ),
  _links: z.object({ next: z.object({ href: z.string() }).optional() }),
});

type LaunchDarklyFlag = z.infer<typeof pageSchema>["items"][number];

const getStatus = ({ archived, deprecated, stale }: LaunchDarklyFlag) => {
  if (archived) {
    return "ARCHIVED";
  }

  if (deprecated === true || stale?.readyForCodeRemoval === true) {
    return "STALE";
  }

  return "LIVE";
};

export const launchDarklyFlags = async ({
  apiKey,
  projectKey,
  baseUrl = DEFAULT_BASE_URL,
}: LaunchDarklyFlagsOptions): Promise<ProviderFlag[]> => {
  const headers = { Authorization: apiKey, "LD-API-Version": API_VERSION };

  const readPage = async (url: URL) => {
    const page = await fetchJson({
      provider: "LaunchDarkly",
      url,
      headers,
      schema: pageSchema,
    });

    return { items: page.items, next: page._links.next?.href };
  };

  const flagsUrl = (filters: Record<string, string>) => {
    const url = createApiUrl({
      provider: "LaunchDarkly",
      path: `/api/v2/flags/${encodeURIComponent(projectKey)}`,
      base: baseUrl,
    });

    url.searchParams.set("expand", "archiveChecks");

    for (const [name, value] of Object.entries(filters)) {
      url.searchParams.set(name, value);
    }

    return url;
  };

  const [current, archived] = await Promise.all([
    readAllPages({ provider: "LaunchDarkly", url: flagsUrl({}), readPage }),
    readAllPages({
      provider: "LaunchDarkly",
      url: flagsUrl({ filter: "state:archived" }),
      readPage,
    }),
  ]);

  return [...current, ...archived].map((flag) => ({
    key: flag.key,
    status: getStatus(flag),
    values: flag.variations.map(({ value }) => value),
  }));
};
