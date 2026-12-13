import { PrismError } from "@priemskiyyy/prism";
import type { PrismErrorCode } from "@priemskiyyy/prism";
import { z } from "zod";

const RESPONSE_ERROR_CODES = new Map<number, PrismErrorCode>([
  [401, "AUTHENTICATION"],
  [403, "FORBIDDEN"],
  [404, "INVALID_CONFIGURATION"],
  [429, "RATE_LIMITED"],
]);

type JsonRequest<T> = {
  provider: string;
  url: URL;
  headers: Record<string, string>;
  schema: z.ZodType<T>;
};

export const fetchJson = async <T>({
  provider,
  url,
  headers,
  schema,
}: JsonRequest<T>) => {
  const response = await fetch(url, { headers }).catch((cause: unknown) => {
    throw new PrismError({
      code: "NETWORK",
      message: `${provider} could not be reached at ${url.origin}.`,
      cause,
    });
  });

  if (!response.ok) {
    throw new PrismError({
      code: RESPONSE_ERROR_CODES.get(response.status) ?? "NETWORK",
      message: `${provider} answered ${response.status} for ${url.pathname}.`,
    });
  }

  const result = schema.safeParse(await response.json().catch(() => undefined));

  if (!result.success) {
    throw new PrismError({
      code: "PROTOCOL",
      message: `${provider} sent an unexpected response for ${url.pathname}: ${z.prettifyError(result.error)}`,
      cause: result.error,
    });
  }

  return result.data;
};
