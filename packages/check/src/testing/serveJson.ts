import { vi } from "vitest";

export const serveJson = (routes: Record<string, unknown>) => {
  const requests: Request[] = [];

  vi.stubGlobal("fetch", async (input: URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const route = `${url.pathname}${url.search}`;

    requests.push(request);

    if (requests.length > 10) {
      throw new Error("Asked for more pages than there are.");
    }

    if (!Object.hasOwn(routes, route)) {
      return new Response("Not found", { status: 404 });
    }

    const body = routes[route];

    return body instanceof Response ? body : Response.json(body);
  });

  return requests;
};
