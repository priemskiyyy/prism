type Page<T> = {
  items: T[];
  next: URL | undefined;
};

export const readAllPages = async <T>(
  url: URL,
  readPage: (url: URL) => Promise<Page<T>>,
): Promise<T[]> => {
  const { items, next } = await readPage(url);

  return next === undefined
    ? items
    : [...items, ...(await readAllPages(next, readPage))];
};
