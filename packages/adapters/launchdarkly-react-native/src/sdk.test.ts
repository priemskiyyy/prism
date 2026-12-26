import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import type * as Sdk from "@launchdarkly/react-native-client-sdk";
import { Prism, flag } from "@priemskiyyy/prism";
import { launchdarkly } from "src/launchdarkly";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { z } from "zod";

// The released React Native SDK, loaded in Node. Only `react-native` itself is
// replaced, by a stub whose AppState the test drives. Metro resolves the
// extensionless imports of the SDK, so a resolve hook does it here.
const REACT_NATIVE_STUB = `data:text/javascript,${encodeURIComponent(`
  const listeners = new Set();
  export const AppState = {
    currentState: "active",
    addEventListener: (_event, listener) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
  };
  globalThis.setSdkAppState = (state) => {
    AppState.currentState = state;
    for (const listener of listeners) listener(state);
  };
  export const Platform = {
    OS: "ios", Version: "18", constants: {}, select: (options) => options.ios,
  };
  export const NativeModules = {};
`)}`;

registerHooks({
  resolve: (specifier, context, nextResolve) => {
    if (specifier === "react-native") {
      return { url: REACT_NATIVE_STUB, shortCircuit: true };
    }

    const isSdkFile = context.parentURL?.includes("react-native-client-sdk");

    if (!isSdkFile || !specifier.startsWith(".")) {
      return nextResolve(specifier, context);
    }

    for (const suffix of ["", ".js", "/index.js"]) {
      try {
        return nextResolve(`${specifier}${suffix}`, context);
      } catch {
        // The next suffix may exist.
      }
    }

    return nextResolve(specifier, context);
  },
  load: (url, context, nextLoad) => {
    if (!url.endsWith("/js-sha256/index.js")) {
      return nextLoad(url, context);
    }

    // A CommonJS file in an ES module package, which Metro accepts.
    const source = readFileSync(new URL(url), "utf8");

    return {
      format: "module",
      shortCircuit: true,
      source: `const module = { exports: {} }; const exports = module.exports; (function () { ${source}\n }).call(globalThis); export const sha256 = module.exports.sha256;`,
    };
  },
});

type Context = { account: string; plan?: string };

const noop = () => {};

let sdk: typeof Sdk;

beforeAll(async () => {
  sdk = await import("@launchdarkly/react-native-client-sdk");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const createClient = (storage = new Map<string, string>()) => {
  return new sdk.ReactNativeLDClient(
    "mobile-key",
    sdk.AutoEnvAttributes.Disabled,
    {
      initialConnectionMode: "polling",
      sendEvents: false,
      diagnosticOptOut: true,
      logger: { debug: noop, info: noop, warn: noop, error: noop },
      storage: {
        get: async (key) => storage.get(key) ?? null,
        set: async (key, value) => {
          storage.set(key, value);
        },
        clear: async (key) => {
          storage.delete(key);
        },
      },
    },
  );
};

const createFlags = (client: Sdk.ReactNativeLDClient, timeout = 1_000) =>
  new Prism({
    flags: { admin: flag(z.boolean(), { fallback: false }) },
    timeout,
    adapter: launchdarkly({
      client,
      context: ({ account, plan }: Context) => ({
        kind: "user",
        key: account,
        ...(plan === undefined ? {} : { plan }),
      }),
    }),
  });

const setAppState = (state: "active" | "inactive" | "background") =>
  Reflect.get(globalThis, "setSdkAppState")(state);

const readContext = (url: unknown): Record<string, unknown> => {
  const encoded = new URL(String(url)).pathname.split("/").at(-1) ?? "";

  return JSON.parse(Buffer.from(encoded, "base64").toString());
};

test("a context switched while the app is in the background never reads the previous user's flags", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: unknown) =>
      Response.json({
        admin: { value: readContext(url).key === "alice", version: 1 },
      }),
    ),
  );

  const client = createClient();
  const flags = createFlags(client);

  try {
    await flags.start({ context: { account: "alice" } });
    expect(flags.flag("admin").get()).toBe(true);

    // The SDK goes to its offline mode here: a Face ID sheet, a sign-in
    // browser or the notification center is enough on iOS.
    setAppState("inactive");
    await flags.context({ account: "bob" }).catch(() => {});

    expect(
      flags.flag("admin").get(),
      `Bob has nothing cached, so he keeps the fallback, but he reads Alice's admin flag with the status "${flags.status.get().state}"`,
    ).toBe(false);
  } finally {
    setAppState("active");
    await flags.dispose();
    await client.close();
  }
});

test("a new plan of the same user never reads the flags of the old plan as ready", async () => {
  let release = () => {};

  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: unknown) => {
      const isPro = readContext(url).plan === "pro";

      if (!isPro) {
        await gate;
      }

      return Response.json({ admin: { value: isPro, version: isPro ? 1 : 2 } });
    }),
  );

  const client = createClient();
  const flags = createFlags(client);

  try {
    await flags.start({ context: { account: "alice", plan: "pro" } });
    expect(flags.flag("admin").get()).toBe(true);

    const switching = flags.context({ account: "alice", plan: "free" });

    await Promise.race([
      switching,
      new Promise((resolve) => {
        setTimeout(resolve, 200);
      }),
    ]);

    expect(
      flags.flag("admin").details.get(),
      `LaunchDarkly has not answered for the free plan yet, but the flags of the pro plan are published with the status "${flags.status.get().state}"`,
    ).toEqual({ value: false, resolution: "pending" });
    release();
    await switching;
  } finally {
    release();
    await flags.dispose();
    await client.close();
  }
});

test("cached flags are served offline after a restart, and to whoever comes back", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: unknown) =>
      Response.json({
        admin: { value: readContext(url).key === "alice", version: 1 },
      }),
    ),
  );

  const storage = new Map<string, string>();
  const first = createClient(storage);
  const before = createFlags(first);

  await before.start({ context: { account: "bob" } });
  await before.context({ account: "alice" });
  await vi.waitFor(() => expect(storage.size).toBeGreaterThan(2));
  await before.dispose();
  await first.close();

  const client = createClient(storage);
  const flags = createFlags(client);

  try {
    await client.setConnectionMode("offline");
    await flags.start({ context: { account: "alice" } });
    expect(flags.flag("admin").get()).toBe(true);
    await flags.context({ account: "bob" });
    expect(flags.flag("admin").details.get()).toEqual({
      value: false,
      resolution: "resolved",
    });
    await flags.context({ account: "alice" });
    expect(flags.flag("admin").get()).toBe(true);
    await expect(flags.context({ account: "cleo" })).rejects.toMatchObject({
      code: "NETWORK",
    });
    await flags.context({ account: "alice" });
    expect(flags.flag("admin").get()).toBe(true);
    await client.setConnectionMode("polling");
    await flags.context({ account: "cleo" });
    expect(flags.flag("admin").details.get()).toEqual({
      value: false,
      resolution: "resolved",
    });
  } finally {
    await flags.dispose();
    await client.close();
  }
});

const respondWith = (isAdmin: (key: unknown) => boolean) =>
  vi.fn(async (url: unknown) =>
    Response.json({
      admin: { value: isAdmin(readContext(url).key), version: 1 },
    }),
  );

test("a switch in the background is read when the app is back, also when the flags are equal", async () => {
  const fetch = respondWith(() => true);

  vi.stubGlobal("fetch", fetch);

  const client = createClient();
  const flags = createFlags(client);
  const identify = vi.spyOn(client, "identifyResult");
  const off = vi.spyOn(client, "off");
  const on = vi.spyOn(client, "on");

  try {
    await flags.start({ context: { account: "anonymous" } });
    setAppState("inactive");
    await expect(flags.context({ account: "bob" })).rejects.toMatchObject({
      code: "NETWORK",
    });
    identify.mockClear();
    setAppState("active");
    await vi.waitFor(() =>
      expect(flags.flag("admin").details.get()).toEqual({
        value: true,
        resolution: "resolved",
      }),
    );
    expect(flags.status.get()).toEqual({ state: "ready", refreshing: false });
    expect(identify).toHaveBeenCalledTimes(1);
  } finally {
    await flags.dispose();
    await client.close();
  }

  // Whatever was attached is let go of.
  expect(off.mock.calls.length).toBe(on.mock.calls.length);
});

test("somebody whose flags equal those of before keeps them offline", async () => {
  vi.stubGlobal(
    "fetch",
    respondWith(() => true),
  );

  const client = createClient();
  const flags = createFlags(client);

  try {
    for (const account of ["alice", "bob", "alice"]) {
      await flags.start({ context: { account } });
    }

    await client.setConnectionMode("offline");
    await flags.context({ account: "bob" });
    expect(flags.flag("admin").details.get()).toEqual({
      value: true,
      resolution: "resolved",
    });
  } finally {
    await flags.dispose();
    await client.close();
  }
});

test("a listener that refreshes at every error does not stop the application", async () => {
  vi.stubGlobal(
    "fetch",
    respondWith((key) => key === "alice"),
  );

  const client = createClient();
  const flags = createFlags(client);

  try {
    await flags.start({ context: { account: "alice" } });
    setAppState("background");

    const identify = vi.spyOn(client, "identifyResult");

    // A common mistake, and no reason to stop the whole application.
    flags.status.subscribe(({ state, refreshing }) => {
      if (state === "error" && !refreshing) {
        flags.refresh().catch(() => {});
      }
    });

    await expect(flags.context({ account: "bob" })).rejects.toMatchObject({
      code: "NETWORK",
    });
    await new Promise((resolve) => {
      setTimeout(resolve, 1_500);
    });

    const { length: switches } = identify.mock.calls;

    expect(switches).toBeGreaterThan(1);
    expect(switches).toBeLessThan(9);
    setAppState("active");
    await vi.waitFor(() => expect(flags.status.get().state).toBe("ready"), {
      timeout: 3_000,
    });
    expect(flags.flag("admin").get()).toBe(false);
  } finally {
    setAppState("active");
    await flags.dispose();
    await client.close();
  }
});

// The clock stands still in these two, so that a switch that waits for a while never ends.
test("somebody who could not be switched to is switched to at once when the connection is back", async () => {
  vi.stubGlobal(
    "fetch",
    respondWith((key) => key === "alice"),
  );

  const client = createClient();
  const flags = createFlags(client);

  try {
    await flags.start({ context: { account: "alice" } });
    await client.setConnectionMode("offline");
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });

    for (let attempt = 0; attempt < 2; attempt += 1) {
      await expect(flags.context({ account: "bob" })).rejects.toMatchObject({
        code: "NETWORK",
      });
    }

    await client.setConnectionMode("polling");
    await flags.context({ account: "bob" });
    expect(flags.flag("admin").details.get()).toEqual({
      value: false,
      resolution: "resolved",
    });
  } finally {
    vi.useRealTimers();
    await flags.dispose();
    await client.close();
  }
});

test("somebody with cached flags does not wait behind one retry of a switch that failed", async () => {
  vi.stubGlobal(
    "fetch",
    respondWith((key) => key === "alice"),
  );

  const client = createClient();
  const flags = createFlags(client);

  try {
    await flags.start({ context: { account: "alice" } });
    await client.setConnectionMode("offline");
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
    await expect(flags.context({ account: "bob" })).rejects.toMatchObject({
      code: "NETWORK",
    });
    flags.refresh().catch(() => {});
    await flags.context({ account: "alice" });
    expect(flags.flag("admin").get()).toBe(true);
    // Somebody else was served in between, so this is a first retry again.
    await expect(flags.context({ account: "bob" })).rejects.toMatchObject({
      code: "NETWORK",
    });
    await expect(flags.context({ account: "bob" })).rejects.toMatchObject({
      code: "NETWORK",
    });
  } finally {
    vi.useRealTimers();
    await flags.dispose();
    await client.close();
  }
});

test("a retry right after a failure is answered before a short timeout", async () => {
  vi.stubGlobal(
    "fetch",
    respondWith((key) => key === "alice"),
  );

  const client = createClient();
  const flags = createFlags(client, 700);

  try {
    await flags.start({ context: { account: "alice" } });
    await client.setConnectionMode("offline");

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await expect(flags.context({ account: "bob" })).rejects.toMatchObject({
        code: "NETWORK",
      });
    }

    await client.setConnectionMode("polling");
    await flags.context({ account: "bob" });
    expect(flags.flag("admin").details.get()).toEqual({
      value: false,
      resolution: "resolved",
    });
  } finally {
    await flags.dispose();
    await client.close();
  }
});

test("somebody whose cache is gone does not get the flags of before offline", async () => {
  vi.stubGlobal(
    "fetch",
    respondWith((key) => key === "alice"),
  );

  const storage = new Map<string, string>();
  const client = createClient(storage);
  const flags = createFlags(client);

  try {
    for (const account of ["bob", "alice"]) {
      await flags.start({ context: { account } });
    }

    await client.setConnectionMode("offline");
    storage.clear();
    await expect(flags.context({ account: "bob" })).rejects.toMatchObject({
      code: "NETWORK",
    });
    expect(flags.flag("admin").get()).toBe(false);
  } finally {
    await flags.dispose();
    await client.close();
  }
});
