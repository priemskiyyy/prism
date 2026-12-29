import type { JsonValue } from "@priemskiyyy/prism";
import { createApiUrl } from "src/internal/createApiUrl";
import { fetchJson } from "src/internal/fetchJson";
import { readAllPages } from "src/internal/readAllPages";
import type { ProviderFlag } from "src/types/ProviderFlag";
import { z } from "zod";

export type PostHogResource = {
  flag: string;
  select: "enabled" | "variant" | "payload";
};

export type PostHogFlagsOptions = {
  apiKey: string;
  projectId: string;
  resources: Record<string, PostHogResource>;
  host?: string;
};

const DEFAULT_HOST = "https://us.posthog.com";

const flagSchema = z.object({
  key: z.string(),
  archived: z.boolean().optional(),
  status: z.string().optional(),
  filters: z
    .object({
      multivariate: z
        .object({ variants: z.array(z.object({ key: z.string() })) })
        .nullish(),
      payloads: z.record(z.string(), z.json()).nullish(),
    })
    .optional(),
});

const pageSchema = z.object({
  results: z.array(flagSchema),
  next: z.string().nullable(),
});

type PostHogFlag = z.infer<typeof flagSchema>;

const jsonSchema = z.json();

const parsePayload = (payload: JsonValue) => {
  if (typeof payload !== "string") {
    return payload;
  }

  try {
    return jsonSchema.parse(JSON.parse(payload));
  } catch {
    return payload;
  }
};

const getStatus = ({ archived, status }: PostHogFlag) => {
  if (archived === true) {
    return "ARCHIVED";
  }

  if (status === "STALE") {
    return "STALE";
  }

  return "LIVE";
};

const getValues = (flag: PostHogFlag, select: PostHogResource["select"]) => {
  const values = {
    enabled: () => [true, false],
    variant: () =>
      flag.filters?.multivariate?.variants.map(({ key }) => key) ?? [],
    payload: () =>
      Object.values(flag.filters?.payloads ?? {}).map(parsePayload),
  } satisfies Record<PostHogResource["select"], () => JsonValue[]>;

  return values[select]();
};

export const postHogFlags = async ({
  apiKey,
  projectId,
  resources,
  host = DEFAULT_HOST,
}: PostHogFlagsOptions): Promise<ProviderFlag[]> => {
  const headers = { Authorization: `Bearer ${apiKey}` };

  const readPage = async (url: URL) => {
    const { results, next } = await fetchJson({
      provider: "PostHog",
      url,
      headers,
      schema: pageSchema,
    });

    return { items: results, next: next ?? undefined };
  };

  const flagsUrl = (filters: Record<string, string>) => {
    const url = createApiUrl({
      provider: "PostHog",
      path: `/api/projects/${encodeURIComponent(projectId)}/feature_flags/`,
      base: host,
    });

    for (const [name, value] of Object.entries(filters)) {
      url.searchParams.set(name, value);
    }

    return url;
  };

  const [current, archived] = await Promise.all([
    readAllPages({ provider: "PostHog", url: flagsUrl({}), readPage }),
    readAllPages({
      provider: "PostHog",
      url: flagsUrl({ archived: "true" }),
      readPage,
    }),
  ]);

  const flagsByKey = new Map(
    [...current, ...archived].map((flag) => [flag.key, flag]),
  );

  return Object.entries(resources).flatMap(
    ([providerKey, resource]): ProviderFlag[] => {
      const flag = flagsByKey.get(resource.flag);

      return flag === undefined
        ? []
        : [
            {
              key: providerKey,
              status: getStatus(flag),
              values: getValues(flag, resource.select),
            },
          ];
    },
  );
};
