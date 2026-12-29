import { PrismError } from "@priemskiyyy/prism";

type Page<T> = {
  items: T[];
  next: string | undefined;
};

type NextPage = { provider: string; url: URL; next: string };

type AllPages<T> = {
  provider: string;
  url: URL;
  readPage: (url: URL) => Promise<Page<T>>;
};

// The API key goes along to every page, so an answer must not choose who gets it.
const getNextUrl = ({ provider, url, next }: NextPage) => {
  if (!URL.canParse(next, url)) {
    throw new PrismError({
      code: "PROTOCOL",
      message: `${provider} names a next page that is not an address.`,
    });
  }

  const nextUrl = new URL(next, url);

  if (nextUrl.origin !== url.origin) {
    throw new PrismError({
      code: "PROTOCOL",
      message: `${provider} names a next page at ${nextUrl.origin}, and the API key is only for ${url.origin}.`,
    });
  }

  return nextUrl;
};

export const readAllPages = async <T>({
  provider,
  url,
  readPage,
}: AllPages<T>) => {
  const items: T[] = [];
  const addresses = new Set<string>();
  let current: URL | undefined = url;

  while (current !== undefined) {
    if (addresses.has(current.href)) {
      throw new PrismError({
        code: "PROTOCOL",
        message: `${provider} names a next page that was read before.`,
      });
    }

    addresses.add(current.href);

    const page: Page<T> = await readPage(current);

    items.push(...page.items);
    current =
      page.next === undefined
        ? undefined
        : getNextUrl({ provider, url: current, next: page.next });
  }

  return items;
};
