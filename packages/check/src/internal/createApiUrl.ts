import { PrismError } from "@priemskiyyy/prism";

type ApiUrl = { provider: string; path: string; base: string };

export const createApiUrl = ({ provider, path, base }: ApiUrl) => {
  try {
    return new URL(path, base);
  } catch (cause) {
    throw new PrismError({
      code: "INVALID_CONFIGURATION",
      message: `${provider} needs an address with a scheme, such as https://example.com, and not "${base}".`,
      cause,
    });
  }
};
