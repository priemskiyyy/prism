import { flag } from "src/flag";
import { createDeferred } from "src/internal/createDeferred";
import { createMockAdapter } from "src/mock";
import { Prism } from "src/Prism";
import { PrismError } from "src/PrismError";
import {
  flushMicrotasks,
  identifyAt,
  LayoutSchema,
  readAt,
} from "src/testing/fixtures";
import type { StandardResult } from "src/types/StandardResult";
import type { StandardSchema } from "src/types/StandardSchema";
import { afterEach, describe, expect, expectTypeOf, test, vi } from "vitest";
import { z } from "zod";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const evaluations = (values: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, { value }]),
  );

describe("construction and handles", () => {
  test("construction and subscriptions are inert and handles are stable", async () => {
    const adapter = createMockAdapter();

    const flags = new Prism({
      adapter,
      flags: {
        enabled: flag(z.boolean(), { fallback: false, key: "remote-enabled" }),
      },
    });

    const handle = flags.flag("enabled");
    const listener = vi.fn();

    handle.subscribe(listener);
    expect(flags.flag("enabled")).toBe(handle);
    expect(handle.providerKey).toBe("remote-enabled");
    expect(handle.get()).toBe(false);
    expect(handle.details.get()).toEqual({
      value: false,
      resolution: "pending",
    });
    expect(flags.status.get()).toEqual({ state: "idle", refreshing: false });
    expect(adapter.controller.opens).toBe(0);
    expect(listener).not.toHaveBeenCalled();
    await flags.dispose();
  });

  test("rejects undeclared flags, duplicate provider keys and empty keys", () => {
    const flags = new Prism({
      adapter: createMockAdapter(),
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    // @ts-expect-error Only declared keys are accepted.
    expect(() => flags.flag("missing")).toThrow(PrismError);
    expect(
      () =>
        new Prism({
          adapter: createMockAdapter(),
          flags: {
            a: flag(z.boolean(), { fallback: false, key: "same" }),
            b: flag(z.boolean(), { fallback: true, key: "same" }),
          },
        }),
    ).toThrow("same");
    expect(
      () =>
        new Prism({
          adapter: createMockAdapter(),
          flags: { "": flag(z.boolean(), { fallback: false }) },
        }),
    ).toThrow(PrismError);

    for (const timeout of [0, Number.POSITIVE_INFINITY, 3_000_000_000]) {
      expect(
        () =>
          new Prism({
            adapter: createMockAdapter(),
            flags: {},
            timeout,
          }),
      ).toThrow(PrismError);
    }
  });

  test("a timeout below one millisecond is rejected", () => {
    expect(
      () =>
        new Prism({
          adapter: createMockAdapter(),
          flags: { enabled: flag(z.boolean(), { fallback: false }) },
          timeout: 0.5,
        }),
      "the message itself says between 1 and the maximum",
    ).toThrow(PrismError);
  });
});

describe("values", () => {
  test("holds every declared flag under its local key in one frozen snapshot", async () => {
    const flags = new Prism({
      adapter: createMockAdapter(),
      flags: {
        enabled: flag(z.boolean(), { fallback: false, key: "remote-enabled" }),
        limit: flag(z.number(), { fallback: 3 }),
      },
    });

    const snapshot = flags.values.get();

    expect(snapshot).toEqual({ enabled: false, limit: 3 });
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(flags.values.get()).toBe(snapshot);
    await flags.dispose();
  });

  test("notifies once per batch, after the whole batch is installed", async () => {
    const remote: Record<string, unknown> = {
      first: true,
      second: 2,
      settings: { colors: ["red"] },
    };

    const adapter = createMockAdapter({ evaluate: () => evaluations(remote) });

    const flags = new Prism({
      adapter,
      flags: {
        first: flag(z.boolean(), { fallback: false }),
        second: flag(z.number(), { fallback: 0 }),
        settings: flag(z.object({ colors: z.array(z.string()) }), {
          fallback: { colors: [] },
        }),
      },
    });

    const seen: unknown[] = [];

    flags.values.subscribe((values) => {
      seen.push([values, flags.status.get().state]);
    });
    await flags.start({ context: {} });
    expect(seen).toEqual([
      [{ first: true, second: 2, settings: { colors: ["red"] } }, "ready"],
    ]);

    const loaded = flags.values.get();

    await flags.refresh();
    expect(seen).toHaveLength(1);
    expect(flags.values.get()).toBe(loaded);
    remote.second = 5;
    await flags.refresh();

    const updated = flags.values.get();

    expect(seen).toHaveLength(2);
    expect(updated).not.toBe(loaded);
    expect(updated.second).toBe(5);
    expect(updated.settings).toBe(loaded.settings);
    await flags.dispose();
  });

  test("follows overrides, their release and context replacement", async () => {
    const adapter = createMockAdapter<{ user: string }>({
      evaluate: () => evaluations({ enabled: true }),
    });

    const flags = new Prism({
      adapter,
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    await flags.start({ context: { user: "a" } });

    const seen: boolean[] = [];

    flags.values.subscribe((values) => {
      seen.push(values.enabled);
    });

    const release = flags.flag("enabled").override(false);

    expect(flags.values.get()).toEqual({ enabled: false });
    release();
    expect(flags.values.get()).toEqual({ enabled: true });

    const replacement = flags.context({ user: "b" });

    expect(flags.values.get()).toEqual({ enabled: false });
    await replacement;
    expect(seen).toEqual([false, true, false, true]);
    await flags.dispose();
  });

  test("reads current values without subscribers and notifies a subscriber that joins later", async () => {
    const flags = new Prism({
      adapter: createMockAdapter({
        evaluate: () => evaluations({ enabled: true, limit: 2 }),
      }),
      flags: {
        enabled: flag(z.boolean(), { fallback: false }),
        limit: flag(z.number(), { fallback: 1 }),
      },
    });

    await flags.start({ context: {} });
    expect(flags.values.get()).toEqual({ enabled: true, limit: 2 });
    flags.flag("limit").override(3);
    expect(flags.values.get()).toEqual({ enabled: true, limit: 3 });

    const seen: unknown[] = [];

    flags.values.subscribe((values) => {
      seen.push(values);
    });
    flags.flag("enabled").override(false);
    expect(seen).toEqual([{ enabled: false, limit: 3 }]);
    await flags.dispose();
  });

  test("keeps the last snapshot after disposal and ignores new subscriptions", async () => {
    const flags = new Prism({
      adapter: createMockAdapter({
        evaluate: () => evaluations({ enabled: true }),
      }),
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    await flags.start({ context: {} });
    await flags.dispose();

    const listener = vi.fn();

    flags.values.subscribe(listener)();
    expect(flags.values.get()).toEqual({ enabled: true });
    expect(listener).not.toHaveBeenCalled();
  });

  test("types each value by its declaration", async () => {
    const flags = new Prism({
      adapter: createMockAdapter(),
      flags: {
        enabled: flag(z.boolean(), { fallback: false }),
        layout: flag(LayoutSchema, { fallback: "classic" }),
      },
    });

    const values = flags.values.get();

    expectTypeOf(values).toEqualTypeOf<{
      enabled: boolean;
      layout: "classic" | "compact";
    }>();
    // @ts-expect-error Only declared flags are present.
    expect(values.missing).toBeUndefined();
    await flags.dispose();
  });

  test("keeps a conditionally declared flag optional", async () => {
    const declare = (withUploads: boolean) =>
      new Prism({
        adapter: createMockAdapter(),
        flags: {
          enabled: flag(z.boolean(), { fallback: false }),
          ...(withUploads
            ? { uploads: flag(z.number(), { fallback: 1 }) }
            : {}),
        },
      });

    const flags = declare(false);
    const values = flags.values.get();

    expectTypeOf(values).toEqualTypeOf<{
      enabled: boolean;
      uploads?: number;
    }>();
    expect(values).toEqual({ enabled: false });
    await flags.dispose();
  });

  test("a values subscription made while a batch is announced does not replay it", async () => {
    const flags = new Prism({
      adapter: createMockAdapter({
        evaluate: () => ({ enabled: { value: true } }),
      }),
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    const heard = vi.fn();
    const seen: unknown[] = [];

    flags.flag("enabled").subscribe(() => {
      seen.push(flags.values.get());
      flags.values.subscribe(heard);
    });
    await flags.start({ context: {} });
    expect(seen).toEqual([{ enabled: true }]);
    expect(
      heard,
      "the snapshot was current when the listener subscribed",
    ).not.toHaveBeenCalled();
    await flags.dispose();
  });
});

describe("reads and publication", () => {
  test("reads on React Native, whose AbortSignal has no throwIfAborted or reason", async () => {
    class ReactNativeAbortSignal extends EventTarget {
      aborted = false;
    }

    class ReactNativeAbortController {
      signal = new ReactNativeAbortSignal();

      abort() {
        this.signal.aborted = true;
        this.signal.dispatchEvent(new Event("abort"));
      }
    }

    vi.stubGlobal("AbortController", ReactNativeAbortController);

    const flags = new Prism({
      adapter: createMockAdapter({
        evaluate: () => evaluations({ enabled: true }),
      }),
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    await flags.start({ context: {} });
    expect(flags.flag("enabled").get()).toBe(true);
    expect(flags.status.get()).toEqual({ state: "ready", refreshing: false });
    await flags.dispose();
  });

  test("start opens one session, reads provider keys and publishes values", async () => {
    const adapter = createMockAdapter({
      evaluate: () => evaluations({ "remote-enabled": true }),
    });

    const flags = new Prism({
      adapter,
      flags: {
        enabled: flag(z.boolean(), { fallback: false, key: "remote-enabled" }),
      },
    });

    const values: boolean[] = [];

    flags.flag("enabled").subscribe((value) => {
      values.push(value);
    });
    await flags.start({ context: { user: "a" } });
    expect(adapter.controller.opens).toBe(1);
    expect(readAt(adapter.controller, 0).request).toMatchObject({
      context: { user: "a" },
      flags: [{ key: "remote-enabled", fallback: false }],
    });
    expect(values).toEqual([true]);
    expect(flags.flag("enabled").details.get()).toEqual({
      value: true,
      resolution: "resolved",
    });
    expect(flags.status.get()).toEqual({ state: "ready", refreshing: false });
    await flags.dispose();
  });

  test("installs the whole batch before any listener runs", async () => {
    const adapter = createMockAdapter({
      evaluate: () => evaluations({ first: true, second: 2 }),
    });

    const flags = new Prism({
      adapter,
      flags: {
        first: flag(z.boolean(), { fallback: false }),
        second: flag(z.number(), { fallback: 0 }),
      },
    });

    const seen: unknown[] = [];

    flags.flag("first").subscribe(() => {
      seen.push([flags.flag("second").get(), flags.status.get().state]);
    });
    await flags.start({ context: {} });
    expect(seen).toEqual([[2, "ready"]]);
    await flags.dispose();
  });

  test("equal snapshots keep their reference and share unchanged nested branches", async () => {
    const values: Record<string, unknown> = {
      settings: { stable: { colors: ["red"] }, count: 1 },
    };

    const adapter = createMockAdapter({ evaluate: () => evaluations(values) });

    const flags = new Prism({
      adapter,
      flags: {
        settings: flag(
          z.object({
            stable: z.object({ colors: z.array(z.string()) }),
            count: z.number(),
          }),
          { fallback: { stable: { colors: [] }, count: 0 } },
        ),
      },
    });

    await flags.start({ context: {} });

    const first = flags.flag("settings").get();
    const listener = vi.fn();

    flags.flag("settings").subscribe(listener);
    await flags.refresh();
    expect(flags.flag("settings").get()).toBe(first);
    expect(listener).not.toHaveBeenCalled();
    values.settings = { stable: { colors: ["red"] }, count: 2 };
    await flags.refresh();

    const second = flags.flag("settings").get();

    expect(second).not.toBe(first);
    expect(second.stable).toBe(first.stable);
    expect(second.count).toBe(2);
    expect(Object.isFrozen(second)).toBe(true);
    await flags.dispose();
  });

  test("a throwing or rejecting listener does not starve other listeners", async () => {
    const reported: unknown[] = [];

    vi.spyOn(globalThis, "queueMicrotask").mockImplementation((callback) => {
      reported.push(callback);
    });

    const adapter = createMockAdapter({
      evaluate: () => evaluations({ enabled: true }),
    });

    const flags = new Prism({
      adapter,
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    flags.flag("enabled").subscribe(() => {
      throw new Error("sync");
    });
    flags.flag("enabled").subscribe(() => Promise.reject(new Error("async")));

    const later = vi.fn();

    flags.flag("enabled").subscribe(later);
    await flags.start({ context: {} });
    await Promise.resolve();
    expect(later).toHaveBeenCalledExactlyOnceWith(true);
    expect(reported).toHaveLength(2);
    await flags.dispose();
  });

  test("listeners may unsubscribe peers and subscribe newcomers during publication", async () => {
    const values: Record<string, unknown> = {};
    const adapter = createMockAdapter({ evaluate: () => evaluations(values) });

    const flags = new Prism({
      adapter,
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    const calls: string[] = [];

    let stopSecond = () => {};

    let added = false;

    flags.flag("enabled").subscribe(() => {
      calls.push("first");
      stopSecond();

      if (!added) {
        added = true;
        flags.flag("enabled").subscribe(() => {
          calls.push("new");
        });
      }
    });
    stopSecond = flags.flag("enabled").subscribe(() => {
      calls.push("removed");
    });
    values.enabled = true;
    await flags.start({ context: {} });
    expect(calls).toEqual(["first"]);
    values.enabled = false;
    await flags.refresh();
    expect(calls).toEqual(["first", "first", "new"]);
    await flags.dispose();
  });

  test("an unchanged provider value is not validated again and notifies nobody", async () => {
    const validate = vi.fn((value: unknown): StandardResult<boolean> =>
      typeof value === "boolean"
        ? { value }
        : { issues: [{ message: "Expected a boolean" }] },
    );

    const Enabled: StandardSchema<boolean> = {
      "~standard": { version: 1, vendor: "test", validate },
    };

    const adapter = createMockAdapter({
      evaluate: () => evaluations({ enabled: true }),
    });

    const flags = new Prism({
      adapter,
      flags: { enabled: flag(Enabled, { fallback: false }) },
    });

    await flags.start({ context: {} });

    const validations = validate.mock.calls.length;
    const details = flags.flag("enabled").details.get();
    const listener = vi.fn();

    flags.flag("enabled").details.subscribe(listener);
    await flags.refresh();
    await flags.refresh();
    expect(validate).toHaveBeenCalledTimes(validations);
    expect(flags.flag("enabled").details.get()).toBe(details);
    expect(listener).not.toHaveBeenCalled();
    await flags.dispose();
  });

  describe("a schema that asks for another read", () => {
    const createAsking = () => {
      const inside: { ask: () => void } = { ask: () => {} };

      const Name: StandardSchema<string> = {
        "~standard": {
          version: 1,
          vendor: "test",
          validate: (value) => {
            const { ask } = inside;

            inside.ask = () => {};

            ask();

            return typeof value === "string"
              ? { value }
              : { issues: [{ message: "Expected a string" }] };
          },
        },
      };

      const adapter = createMockAdapter<{ user: string }>({
        manualReads: true,
        evaluate: ({ context }) => evaluations({ name: context.user }),
      });

      const flags = new Prism({
        adapter,
        flags: { name: flag(Name, { fallback: "nobody" }) },
      });

      const answer = async () => {
        await flushMicrotasks();

        for (const read of adapter.controller.reads) {
          if (!read.settled) {
            read.resolve();
          }
        }

        await flushMicrotasks();
      };

      return { flags, inside, answer };
    };

    test("joins the read that waits already", async () => {
      const { flags, inside, answer } = createAsking();
      const ended: string[] = [];

      const starting = flags.start({ context: { user: "ada" } });

      await flushMicrotasks();

      const waiting = flags.refresh().then(() => ended.push("waiting"));

      inside.ask = () => {
        flags.refresh().then(
          () => ended.push("inside"),
          () => {},
        );
      };

      await answer();
      await starting;
      await answer();
      await waiting;
      expect(ended).toEqual(["waiting", "inside"]);
      await flags.dispose();
    });

    test("is heard once the whole answer is installed, so a listener that switches the context finds nothing of it afterwards", async () => {
      const { flags, inside, answer } = createAsking();
      const seen: string[] = [];

      const starting = flags.start({ context: { user: "ada" } });

      inside.ask = () => {
        flags.refresh().catch(() => {});
      };

      const stop = flags.status.subscribe(({ refreshing }) => {
        if (!refreshing) {
          return;
        }

        stop();
        flags.context({ user: "bob" }).catch(() => {});
        seen.push(flags.flag("name").get());
      });

      await flushMicrotasks();
      await answer();
      await starting;
      seen.push(flags.flag("name").get());
      await answer();
      seen.push(flags.flag("name").get());
      expect(seen).toEqual(["nobody", "nobody", "bob"]);
      await flags.dispose();
    });

    test("can make a listener switch the context during an override, which then is not for the new one", async () => {
      const { flags, inside, answer } = createAsking();
      const starting = flags.start({ context: { user: "ada" } });

      await answer();
      await starting;

      inside.ask = () => {
        flags.refresh().catch(() => {});
      };

      const stop = flags.status.subscribe(() => {
        stop();
        flags.context({ user: "bob" }).catch(() => {});
      });

      const release = flags.flag("name").override("forced");

      expect(flags.flag("name").get()).toBe("nobody");
      await answer();
      release();
      expect(flags.flag("name").get()).toBe("bob");
      await flags.dispose();
    });

    test("is not asked about an answer that nobody waits for", async () => {
      const { flags, inside, answer } = createAsking();
      const ask = vi.fn();

      flags.start({ context: { user: "ada" } }).catch(() => {});
      await flushMicrotasks();
      inside.ask = ask;
      await Promise.all([flags.dispose(), answer()]);
      expect(ask).not.toHaveBeenCalled();
    });

    test("and one that switches the context has nothing of the old one installed", async () => {
      const { flags, inside, answer } = createAsking();
      const starting = flags.start({ context: { user: "ada" } });
      const seen: string[] = [];

      flags.flag("name").subscribe((name) => {
        seen.push(name);
      });

      inside.ask = () => {
        flags.context({ user: "bob" }).catch(() => {});
      };

      await answer();
      await starting;
      expect(flags.status.get()).toEqual({
        state: "loading",
        refreshing: true,
      });
      await answer();
      expect(seen).toEqual(["bob"]);
      expect(flags.status.get()).toEqual({ state: "ready", refreshing: false });
      await flags.dispose();
    });
  });

  test("a provider value changed in place is read again", async () => {
    const settings = { count: 1 };

    const adapter = createMockAdapter({
      evaluate: () => ({ settings: { value: settings } }),
    });

    const flags = new Prism({
      adapter,
      flags: {
        settings: flag(z.object({ count: z.number() }), {
          fallback: { count: 0 },
        }),
      },
    });

    await flags.start({ context: {} });
    expect(flags.flag("settings").get()).toEqual({ count: 1 });
    settings.count = 2;
    await flags.refresh();
    expect(flags.flag("settings").get()).toEqual({ count: 2 });
    await flags.dispose();
  });

  test("the same value with another variant updates only the details", async () => {
    let variant = "control";

    const adapter = createMockAdapter({
      evaluate: () => ({ layout: { value: "split", variant } }),
    });

    const flags = new Prism({
      adapter,
      flags: { layout: flag(z.string(), { fallback: "classic" }) },
    });

    await flags.start({ context: {} });

    const value = vi.fn();
    const details = vi.fn();

    flags.flag("layout").subscribe(value);
    flags.flag("layout").details.subscribe(details);
    variant = "treatment";
    await flags.refresh();
    expect(flags.flag("layout").details.get().variant).toBe("treatment");
    expect(value).not.toHaveBeenCalled();
    expect(details).toHaveBeenCalledTimes(1);
    await flags.dispose();
  });

  test("an invalid value that keeps arriving keeps its error and notifies nobody", async () => {
    const adapter = createMockAdapter({
      evaluate: () => evaluations({ count: "many" }),
    });

    const flags = new Prism({
      adapter,
      flags: { count: flag(z.number(), { fallback: 1 }) },
    });

    await flags.start({ context: {} });

    const { error } = flags.flag("count").details.get();
    const listener = vi.fn();

    flags.flag("count").details.subscribe(listener);
    await flags.refresh();
    expect(error?.code).toBe("VALIDATION");
    expect(flags.flag("count").details.get().error).toBe(error);
    expect(listener).not.toHaveBeenCalled();
    await flags.dispose();
  });

  test("a new context reads an unchanged value again", async () => {
    const adapter = createMockAdapter({
      evaluate: () => evaluations({ enabled: true }),
    });

    const flags = new Prism({
      adapter,
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    await flags.start({ context: { userId: "a" } });

    const resolutions: string[] = [];

    flags.flag("enabled").details.subscribe(({ resolution }) => {
      resolutions.push(resolution);
    });
    await flags.context({ userId: "b" });
    expect(resolutions).toEqual(["pending", "resolved"]);
    expect(flags.flag("enabled").get()).toBe(true);
    await flags.dispose();
  });

  test("missing, erroring and invalid evaluations fall back individually", async () => {
    const adapter = createMockAdapter({
      evaluate: () => ({
        valid: { value: "ok", variant: "treatment" },
        invalid: { value: 42 },
        failed: { error: new Error("provider") },
      }),
    });

    const flags = new Prism({
      adapter,
      flags: {
        valid: flag(z.string(), { fallback: "fallback" }),
        invalid: flag(z.string(), { fallback: "fallback" }),
        failed: flag(z.string(), { fallback: "fallback" }),
        absent: flag(z.string(), { fallback: "fallback" }),
      },
    });

    await flags.start({ context: {} });
    expect(flags.flag("valid").details.get()).toEqual({
      value: "ok",
      resolution: "resolved",
      variant: "treatment",
    });
    expect(flags.flag("invalid").get()).toBe("fallback");
    expect(flags.flag("invalid").details.get().resolution).toBe("error");
    expect(flags.flag("invalid").details.get().error?.code).toBe("VALIDATION");
    expect(flags.flag("failed").details.get().error?.code).toBe(
      "EVALUATION_FAILED",
    );
    expect(flags.flag("absent").details.get().resolution).toBe("missing");
    expect(flags.status.get().state).toBe("ready");
    await flags.dispose();
  });

  test("a failed read keeps current values and reports the error on status", async () => {
    const adapter = createMockAdapter({
      evaluate: () => evaluations({ enabled: true }),
      manualReads: true,
    });

    const flags = new Prism({
      adapter,
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    const startup = flags.start({ context: {} });

    await flushMicrotasks();
    readAt(adapter.controller, 0).resolve();
    await startup;

    const refresh = flags.refresh();

    expect(flags.status.get()).toEqual({ state: "ready", refreshing: true });
    await flushMicrotasks();
    readAt(adapter.controller, 1).reject(new PrismError({ code: "NETWORK" }));
    await expect(refresh).rejects.toMatchObject({ code: "NETWORK" });
    expect(flags.flag("enabled").get()).toBe(true);
    expect(flags.status.get()).toMatchObject({
      state: "error",
      refreshing: false,
    });
    expect(flags.status.get().error?.code).toBe("NETWORK");
    await flags.dispose();
  });

  test("a read exceeding the timeout fails and its late result is ignored", async () => {
    vi.useFakeTimers();

    const adapter = createMockAdapter({ manualReads: true });

    const flags = new Prism({
      adapter,
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
      timeout: 50,
    });

    const startup = flags.start({ context: {} });

    await flushMicrotasks();
    vi.advanceTimersByTime(50);
    await expect(startup).rejects.toMatchObject({ code: "TIMEOUT" });
    expect(readAt(adapter.controller, 0).request.signal.aborted).toBe(true);
    readAt(adapter.controller, 0).resolve(evaluations({ enabled: true }));
    await flushMicrotasks();
    expect(flags.flag("enabled").get()).toBe(false);
    await flags.dispose();
  });

  test("a value with a toJSON key keeps its reference while it is equal", async () => {
    const flags = new Prism({
      adapter: createMockAdapter({
        evaluate: () => ({ config: { value: { toJSON: "x" } } }),
      }),
      flags: {
        config: flag(z.record(z.string(), z.string()), { fallback: {} }),
      },
    });

    await flags.start({ context: {} });

    const before = flags.flag("config").get();

    await flags.refresh();
    expect(flags.flag("config").get(), "the provider sent the same value").toBe(
      before,
    );
    await flags.dispose();
  });
});

describe("context and scheduling", () => {
  test("context replacement resets values synchronously and a stale read cannot commit", async () => {
    const adapter = createMockAdapter<{ user: string }>({ manualReads: true });

    const flags = new Prism({
      adapter,
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    const startup = flags.start({ context: { user: "a" } });

    await flushMicrotasks();
    readAt(adapter.controller, 0).resolve(evaluations({ enabled: true }));
    await startup;

    const replacement = flags.context({ user: "b" });

    expect(flags.flag("enabled").get()).toBe(false);
    expect(flags.flag("enabled").details.get().resolution).toBe("pending");
    expect(flags.status.get()).toEqual({ state: "loading", refreshing: true });

    const stale = flags.refresh();

    await flushMicrotasks();
    expect(adapter.controller.reads).toHaveLength(2);
    expect(readAt(adapter.controller, 1).request.context).toEqual({
      user: "b",
    });

    const third = flags.context({ user: "c" });

    expect(readAt(adapter.controller, 1).request.signal.aborted).toBe(true);
    await expect(stale).resolves.toBeUndefined();
    await expect(replacement).resolves.toBeUndefined();
    readAt(adapter.controller, 1).resolve(evaluations({ enabled: true }));
    await flushMicrotasks();
    expect(flags.flag("enabled").get()).toBe(false);
    readAt(adapter.controller, 2).resolve(evaluations({ enabled: true }));
    await third;
    expect(flags.flag("enabled").get()).toBe(true);
    expect(flags.status.get().state).toBe("ready");
    await flags.dispose();
  });

  test("an equal context joins pending work or resolves immediately when ready", async () => {
    const adapter = createMockAdapter<{ user: string }>({ manualReads: true });

    const flags = new Prism({
      adapter,
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    const first = flags.start({ context: { user: "a" } });
    const second = flags.start({ context: { user: "a" } });

    await flushMicrotasks();
    expect(adapter.controller.reads).toHaveLength(1);
    readAt(adapter.controller, 0).resolve();
    await Promise.all([first, second]);
    await flags.context({ user: "a" });
    expect(adapter.controller.reads).toHaveLength(1);
    await flags.dispose();
  });

  test("captures the context before asynchronous work and rejects non-object contexts", async () => {
    const adapter = createMockAdapter<{ user: string; tags?: string[] }>();

    const flags = new Prism({
      adapter,
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    const context = { user: "a", tags: ["x"] };
    const startup = flags.start({ context });

    context.tags.push("mutated");
    await startup;
    expect(readAt(adapter.controller, 0).request.context).toEqual({
      user: "a",
      tags: ["x"],
    });
    expect(Object.isFrozen(readAt(adapter.controller, 0).request.context)).toBe(
      true,
    );

    const untyped = new Prism({
      adapter: createMockAdapter<unknown>(),
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    await expect(untyped.start({ context: [] })).rejects.toMatchObject({
      code: "INVALID_CONTEXT",
    });
    await expect(
      untyped.start({ context: { bad: Number.NaN } }),
    ).rejects.toMatchObject({
      code: "VALIDATION",
    });
    await flags.dispose();
  });

  test("commands require a started runtime", async () => {
    const flags = new Prism({
      adapter: createMockAdapter(),
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    await expect(flags.refresh()).rejects.toMatchObject({
      code: "NOT_STARTED",
    });
    await expect(flags.context({})).rejects.toMatchObject({
      code: "NOT_STARTED",
    });
    await flags.dispose();
  });

  test("an invalidation after the adapter was called queues one trailing read that later waiters join", async () => {
    const adapter = createMockAdapter({ manualReads: true });

    const flags = new Prism({
      adapter,
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    const startup = flags.start({ context: {} });

    await flushMicrotasks();
    readAt(adapter.controller, 0).resolve();
    await startup;

    const first = flags.refresh();

    await flushMicrotasks();
    adapter.controller.invalidate();
    adapter.controller.invalidate();

    const second = flags.refresh();
    let secondSettled = false;

    second.then(() => {
      secondSettled = true;
    });
    expect(adapter.controller.reads).toHaveLength(2);
    readAt(adapter.controller, 1).resolve(evaluations({ enabled: true }));
    await first;
    await flushMicrotasks();
    expect(flags.flag("enabled").get()).toBe(true);
    expect(adapter.controller.reads).toHaveLength(3);
    expect(secondSettled).toBe(false);
    readAt(adapter.controller, 2).resolve(evaluations({ enabled: false }));
    await second;
    expect(flags.flag("enabled").get()).toBe(false);
    expect(adapter.controller.reads).toHaveLength(3);
    await flags.dispose();
  });

  test("updates subscribe per context and trigger reads until disposal", async () => {
    const adapter = createMockAdapter<{ org: string }>({
      evaluate: () => evaluations({ enabled: true }),
    });

    const subscriptions: {
      org: string;
      stopped: boolean;
      refresh: () => void;
    }[] = [];

    const flags = new Prism({
      adapter,
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
      updates: (context, refresh) => {
        const subscription = { org: context.org, stopped: false, refresh };

        subscriptions.push(subscription);

        return () => {
          subscription.stopped = true;
        };
      },
    });

    await flags.start({ context: { org: "a" } });
    expect(subscriptions.map((entry) => entry.org)).toEqual(["a"]);
    subscriptions[0]?.refresh();
    await flushMicrotasks();
    expect(adapter.controller.reads).toHaveLength(2);
    await flags.context({ org: "b" });
    expect(subscriptions[0]?.stopped).toBe(true);
    expect(subscriptions[1]?.org).toBe("b");
    await flags.dispose();
    expect(subscriptions[1]?.stopped).toBe(true);
    subscriptions[1]?.refresh();
    await flushMicrotasks();
    expect(adapter.controller.reads).toHaveLength(3);
  });

  test("everybody who asks during a read shares the next one, and each way out answers all of them", async () => {
    const adapter = createMockAdapter<{ user: string }>({ manualReads: true });

    const flags = new Prism({
      adapter,
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    const getOutcome = (call: Promise<void>) =>
      call.then(
        () => "done",
        (error: unknown) => (error instanceof PrismError ? error.code : error),
      );

    const startup = flags.start({ context: { user: "a" } });

    await flushMicrotasks();

    const shared = [flags.refresh(), flags.refresh()].map(getOutcome);

    readAt(adapter.controller, 0).resolve();
    await startup;
    await flushMicrotasks();
    expect(adapter.controller.reads).toHaveLength(2);

    const superseded = [flags.refresh(), flags.refresh()].map(getOutcome);
    const replacement = flags.context({ user: "b" });

    expect(await Promise.all([...shared, ...superseded])).toEqual([
      "done",
      "done",
      "done",
      "done",
    ]);
    await flushMicrotasks();

    const disposed = [flags.refresh(), flags.refresh()].map(getOutcome);

    replacement.catch(() => {});
    await flags.dispose();
    expect(await Promise.all(disposed)).toEqual(["DISPOSED", "DISPOSED"]);
    expect(adapter.controller.reads).toHaveLength(3);
  });

  test("an equal context after a failed read reads again", async () => {
    const adapter = createMockAdapter<{ user: string }>({ manualReads: true });

    const flags = new Prism({
      adapter,
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    const startup = flags.start({ context: { user: "a" } });

    await flushMicrotasks();
    readAt(adapter.controller, 0).reject(new PrismError({ code: "NETWORK" }));
    await expect(startup).rejects.toMatchObject({ code: "NETWORK" });

    const retry = flags.context({ user: "a" });

    await flushMicrotasks();
    readAt(adapter.controller, 1).resolve({ enabled: { value: true } });
    await retry;
    expect(flags.flag("enabled").get()).toBe(true);
    await flags.dispose();
  });
});

describe("overrides", () => {
  test("the newest override wins, release reveals the provider value and context change clears leases", async () => {
    const values: Record<string, unknown> = { enabled: true };

    const adapter = createMockAdapter<{ user: string }>({
      evaluate: () => evaluations(values),
    });

    const flags = new Prism({
      adapter,
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    await flags.start({ context: { user: "a" } });

    const releaseFirst = flags.flag("enabled").override(false);

    expect(flags.flag("enabled").details.get()).toEqual({
      value: false,
      resolution: "override",
    });

    const releaseSecond = flags.flag("enabled").override(true);

    releaseFirst();
    expect(flags.flag("enabled").details.get().resolution).toBe("override");
    values.enabled = false;
    await flags.refresh();
    expect(flags.flag("enabled").get()).toBe(true);
    releaseSecond();
    expect(flags.flag("enabled").get()).toBe(false);
    expect(flags.flag("enabled").details.get().resolution).toBe("resolved");

    const release = flags.flag("enabled").override(true);

    await flags.context({ user: "b" });
    expect(flags.flag("enabled").details.get().resolution).toBe("resolved");
    release();
    await flags.dispose();
  });

  test("an invalid override throws and leaves the flag untouched", async () => {
    const flags = new Prism({
      adapter: createMockAdapter({ evaluate: () => evaluations({ count: 2 }) }),
      flags: { count: flag(z.number(), { fallback: 1 }) },
    });

    await flags.start({ context: {} });
    expect(() => flags.flag("count").override(Number.NaN)).toThrow(PrismError);
    expect(flags.flag("count").get()).toBe(2);
    await flags.dispose();
  });
});

describe("disposal", () => {
  test("disposal is immediate, idempotent, rejects waiters and ignores late results", async () => {
    let released = false;

    const adapter = createMockAdapter({
      manualReads: true,
      onDispose: async () => {
        await Promise.resolve();
        released = true;
      },
    });

    const flags = new Prism({
      adapter,
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    const startup = flags.start({ context: {} });

    await flushMicrotasks();

    const listener = vi.fn();

    flags.flag("enabled").subscribe(listener);

    const disposal = flags.dispose();

    expect(flags.dispose()).toBe(disposal);
    expect(flags.status.get()).toEqual({
      state: "disposed",
      refreshing: false,
    });
    expect(released).toBe(false);
    await expect(startup).rejects.toMatchObject({ code: "DISPOSED" });
    readAt(adapter.controller, 0).resolve(evaluations({ enabled: true }));
    await disposal;
    expect(released).toBe(true);
    expect(adapter.controller.disposals).toBe(1);
    expect(adapter.controller.observers).toBe(0);
    expect(flags.flag("enabled").get()).toBe(false);
    expect(listener).not.toHaveBeenCalled();
    await expect(flags.refresh()).rejects.toMatchObject({ code: "DISPOSED" });
    expect(() => flags.flag("enabled").override(true)).toThrow(PrismError);
    expect(flags.flag("enabled").subscribe(listener)).toBeTypeOf("function");
  });

  test("disposing from inside a listener stops the remaining batch", async () => {
    const adapter = createMockAdapter({
      evaluate: () => evaluations({ first: true, second: true }),
    });

    const flags = new Prism({
      adapter,
      flags: {
        first: flag(z.boolean(), { fallback: false }),
        second: flag(z.boolean(), { fallback: false }),
      },
    });

    const second = vi.fn();

    flags.flag("first").subscribe(() => {
      flags.dispose();
    });
    flags.flag("second").subscribe(second);
    await expect(flags.start({ context: {} })).resolves.toBeUndefined();
    expect(second).not.toHaveBeenCalled();
    expect(flags.flag("second").get()).toBe(true);
  });

  test("an adapter that cannot open fails the start with its cause, and the next start opens it", async () => {
    const adapter = createMockAdapter();
    const cause = new Error("The SDK key is missing.");
    const refusal = new PrismError({ code: "INVALID_CONFIGURATION" });
    const failures: Error[] = [cause, refusal];

    const flags = new Prism({
      adapter: {
        name: "opening",
        open: (observer) => {
          const failure = failures.shift();

          if (failure !== undefined) {
            throw failure;
          }

          return adapter.open(observer);
        },
      },
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    await expect(flags.start({ context: {} })).rejects.toMatchObject({
      name: "PrismError",
      code: "EVALUATION_FAILED",
      cause,
    });
    await expect(flags.start({ context: {} })).rejects.toBe(refusal);
    expect(flags.status.get().state).toBe("idle");

    flags.start({ context: {} }).catch(() => {});
    expect(flags.status.get().state).toBe("loading");
    await flags.dispose();
    expect(adapter.controller.disposals).toBe(1);
  });

  test("a switch that never settles holds the disposal for one timeout, and not for ever", async () => {
    vi.useFakeTimers();

    const calls: string[] = [];
    const switching = createDeferred<void>();

    const flags = new Prism({
      adapter: {
        name: "hanging",
        open: () => ({
          identify: () => {
            calls.push("identify");

            return switching.promise;
          },
          read: () => {
            calls.push("read");

            return Promise.resolve({});
          },
          dispose: () => {
            calls.push("dispose");
          },
        }),
      },
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
      timeout: 1_000,
    });

    flags.start({ context: { user: "ada" } }).catch(() => {});
    await vi.advanceTimersByTimeAsync(400);
    // It waits for the one that hangs, and must not be made on a session that is gone.
    flags.context({ user: "anonymous" }).catch(() => {});

    const disposal = flags.dispose().then(() => calls.push("disposed"));

    await vi.advanceTimersByTimeAsync(999);
    expect(calls).toEqual(["identify"]);

    await vi.advanceTimersByTimeAsync(1);
    await disposal;
    expect(calls).toEqual(["identify", "dispose", "disposed"]);

    switching.resolve();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(calls).toEqual(["identify", "dispose", "disposed"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  test("a switch that waits when the runtime is disposed is still made, so a sign-out reaches the client", async () => {
    const calls: string[] = [];
    const first = createDeferred<void>();

    const flags = new Prism({
      adapter: {
        name: "shared",
        open: () => ({
          identify: ({ user }: { user: string }) => {
            calls.push(user);

            return user === "ada" ? first.promise : undefined;
          },
          read: () => Promise.resolve({}),
          dispose: () => {
            calls.push("dispose");
          },
        }),
      },
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    flags.start({ context: { user: "ada" } }).catch(() => {});
    await flushMicrotasks();
    flags.context({ user: "anonymous" }).catch(() => {});

    const disposal = flags.dispose();

    first.resolve();
    await disposal;

    expect(calls).toEqual(["ada", "anonymous", "dispose"]);
  });

  test("a runtime disposed while the adapter opens stays disposed and releases the session", async () => {
    const adapter = createMockAdapter();
    let disposal: Promise<void> | undefined;

    const flags = new Prism({
      adapter: {
        name: "opening",
        open: (observer) => {
          const session = adapter.open(observer);

          disposal = flags.dispose();

          return session;
        },
      },
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    const startup = flags.start({ context: {} }).then(
      () => "resolved",
      (error: unknown) => (error instanceof PrismError ? error.code : error),
    );

    const outcome = await startup;

    await disposal;

    const { disposals } = adapter.controller;

    await flags.dispose();
    expect(
      { outcome, disposals },
      "start on a disposed runtime rejects, and an opened session is released",
    ).toEqual({ outcome: "DISPOSED", disposals: 1 });
  });

  test("a start from inside of the adapter's open is the newer one, and opens one session that stays", async () => {
    const adapter = createMockAdapter<{ user: string }>();
    let isInside = false;
    let inner = Promise.resolve();

    const flags = new Prism({
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
      adapter: {
        name: "opening",
        open: (observer) => {
          if (!isInside) {
            isInside = true;
            inner = flags.start({ context: { user: "b" } });
          }

          return adapter.open(observer);
        },
      },
    });

    await flags.start({ context: { user: "a" } });
    await inner;
    expect(
      adapter.controller.identifies.map(({ context }) => context.user),
    ).toEqual(["b"]);
    expect(adapter.controller.opens - adapter.controller.disposals).toBe(1);
    await flags.dispose();
    expect(adapter.controller.disposals).toBe(adapter.controller.opens);
  });

  test("dispose called by an abort listener returns the same promise and disposes once", async () => {
    const dispose = vi.fn();
    let inner: Promise<void> | undefined;

    const flags = new Prism({
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
      adapter: {
        name: "aborting",
        open: () => ({
          identify: () => {},
          read: ({ signal }) => {
            signal.addEventListener("abort", () => {
              inner = flags.dispose();
            });

            return new Promise(() => {});
          },
          dispose,
        }),
      },
    });

    flags.start({ context: {} }).catch(() => {});
    await flushMicrotasks();

    const outer = flags.dispose();

    await outer;
    await inner;
    expect(
      dispose,
      "one runtime releases its session once",
    ).toHaveBeenCalledTimes(1);
    expect(inner).toBe(outer);
  });

  test("override throws DISPOSED in a listener that hears the disposal", async () => {
    const flags = new Prism({
      adapter: createMockAdapter(),
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    const outcomes: unknown[] = [];

    flags.status.subscribe(({ state }) => {
      if (state !== "disposed") {
        return;
      }

      try {
        flags.flag("enabled").override(true);
        outcomes.push("installed");
      } catch (error) {
        outcomes.push(error instanceof PrismError ? error.code : error);
      }
    });
    await flags.dispose();
    expect(outcomes, "the status already says disposed").toEqual(["DISPOSED"]);
  });

  test("releasing an override after dispose keeps the values snapshot", async () => {
    const flags = new Prism({
      adapter: createMockAdapter(),
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    const release = flags.flag("enabled").override(true);

    await flags.dispose();

    const before = flags.values.get();

    release();
    expect(flags.flag("enabled").get()).toBe(true);
    expect(
      flags.values.get(),
      "no value changed, so the reference must not",
    ).toBe(before);
  });
});

describe("adapter identity", () => {
  test("identifies each context once, before its first read", async () => {
    const adapter = createMockAdapter<{ user: string }>({
      manualIdentifies: true,
    });

    const flags = new Prism({
      adapter,
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    const startup = flags.start({ context: { user: "a" } });

    await flushMicrotasks();
    expect(identifyAt(adapter.controller, 0).context).toEqual({ user: "a" });
    expect(adapter.controller.reads).toHaveLength(0);
    identifyAt(adapter.controller, 0).resolve();
    await startup;
    await flags.refresh();
    expect(adapter.controller.identifies).toHaveLength(1);
    expect(adapter.controller.reads).toHaveLength(2);
    await flags.dispose();
  });

  test("a failed identify fails its read and the next read retries it", async () => {
    const adapter = createMockAdapter({ manualIdentifies: true });

    const flags = new Prism({
      adapter,
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    const startup = flags.start({ context: {} });

    await flushMicrotasks();
    identifyAt(adapter.controller, 0).reject(
      new PrismError({ code: "NETWORK" }),
    );
    await expect(startup).rejects.toMatchObject({ code: "NETWORK" });
    expect(adapter.controller.reads).toHaveLength(0);

    const retry = flags.refresh();

    await flushMicrotasks();
    expect(adapter.controller.identifies).toHaveLength(2);
    identifyAt(adapter.controller, 1).resolve();
    await retry;
    expect(flags.status.get().state).toBe("ready");
    await flags.dispose();
  });

  test("identify calls never overlap and a context replaced while queued is skipped", async () => {
    const adapter = createMockAdapter<{ user: string }>({
      manualIdentifies: true,
    });

    const flags = new Prism({
      adapter,
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    const first = flags.start({ context: { user: "a" } });

    await flushMicrotasks();

    const second = flags.context({ user: "b" });
    const third = flags.context({ user: "c" });

    await flushMicrotasks();
    expect(adapter.controller.identifies).toHaveLength(1);
    identifyAt(adapter.controller, 0).resolve();
    await flushMicrotasks();
    expect(adapter.controller.identifies.map((entry) => entry.context)).toEqual(
      [{ user: "a" }, { user: "c" }],
    );
    identifyAt(adapter.controller, 1).resolve();
    await Promise.all([first, second, third]);
    expect(
      adapter.controller.reads.map((read) => read.request.context),
    ).toEqual([{ user: "c" }]);
    await flags.dispose();
  });

  test("an invalidation that arrives before the adapter is called joins that read", async () => {
    const adapter = createMockAdapter({ manualIdentifies: true });

    const flags = new Prism({
      adapter,
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    const startup = flags.start({ context: {} });

    await flushMicrotasks();
    adapter.controller.invalidate();
    adapter.controller.invalidate();
    identifyAt(adapter.controller, 0).resolve();
    await startup;
    await flushMicrotasks();
    expect(adapter.controller.reads).toHaveLength(1);
    await flags.dispose();
  });

  test("disposal waits for a pending identify before disposing the session", async () => {
    const adapter = createMockAdapter({ manualIdentifies: true });

    const flags = new Prism({
      adapter,
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    const startup = flags.start({ context: {} });

    await flushMicrotasks();

    const disposal = flags.dispose();

    await expect(startup).rejects.toMatchObject({ code: "DISPOSED" });
    await flushMicrotasks();
    expect(adapter.controller.disposals).toBe(0);
    identifyAt(adapter.controller, 0).resolve();
    await disposal;
    expect(adapter.controller.disposals).toBe(1);
    expect(adapter.controller.reads).toHaveLength(0);
  });

  test("an identify that lands after its read timed out is read at once", async () => {
    vi.useFakeTimers();

    const adapter = createMockAdapter<{ user: string }>({
      evaluate: ({ context }) => evaluations({ enabled: context.user === "a" }),
      manualIdentifies: true,
    });

    const flags = new Prism({
      adapter,
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
      timeout: 100,
    });

    const startup = flags.start({ context: { user: "a" } });
    const failure = expect(startup).rejects.toMatchObject({ code: "TIMEOUT" });

    await vi.advanceTimersByTimeAsync(100);
    await failure;
    expect(flags.status.get().state).toBe("error");
    identifyAt(adapter.controller, 0).resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(flags.flag("enabled").get()).toBe(true);
    expect(flags.status.get()).toEqual({ state: "ready", refreshing: false });
    expect(adapter.controller.identifies).toHaveLength(1);
    expect(adapter.controller.reads).toHaveLength(1);
    await flags.dispose();
  });
});

describe("misbehaving external code", () => {
  const captureReportedErrors = () => {
    const reported: unknown[] = [];

    vi.spyOn(globalThis, "queueMicrotask").mockImplementation((callback) => {
      reported.push(callback);
    });

    return reported;
  };

  test("a throwing updates subscription is reported and the context change still completes", async () => {
    const reported = captureReportedErrors();

    const adapter = createMockAdapter<{ user: string }>({
      evaluate: ({ context }) => evaluations({ enabled: context.user === "b" }),
      manualReads: true,
    });

    const flags = new Prism({
      adapter,
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
      updates: (context) => {
        if (context.user === "b") {
          throw new Error("subscribe failed");
        }

        return () => {};
      },
    });

    const startup = flags.start({ context: { user: "a" } });

    await flushMicrotasks();
    readAt(adapter.controller, 0).resolve();
    await startup;

    const superseded = flags.refresh();
    const replacement = flags.context({ user: "b" });

    expect(flags.flag("enabled").details.get().resolution).toBe("pending");
    await expect(superseded).resolves.toBeUndefined();
    await flushMicrotasks();
    readAt(adapter.controller, 1).resolve();
    await replacement;
    expect(flags.flag("enabled").get()).toBe(true);
    expect(adapter.controller.reads[1]?.request.context).toEqual({ user: "b" });
    expect(reported).toHaveLength(1);
    await flags.dispose();
  });

  test("a throwing updates subscription during start still lets dispose release the session", async () => {
    captureReportedErrors();

    const adapter = createMockAdapter();

    const flags = new Prism({
      adapter,
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
      updates: () => {
        throw new Error("subscribe failed");
      },
    });

    await flags.start({ context: {} });
    await flags.dispose();
    expect(adapter.controller.disposals).toBe(1);
    expect(adapter.controller.observers).toBe(0);
  });

  test("a throwing updates unsubscribe is reported and disposal still completes", async () => {
    const reported = captureReportedErrors();
    const adapter = createMockAdapter();

    const flags = new Prism({
      adapter,
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
      updates: () => () => {
        throw new Error("unsubscribe failed");
      },
    });

    await flags.start({ context: {} });
    await expect(flags.dispose()).resolves.toBeUndefined();
    expect(adapter.controller.disposals).toBe(1);
    expect(reported).toHaveLength(1);
  });

  test("disposing from inside the updates callback still stops the subscription it returns", async () => {
    const stop = vi.fn();

    const flags = new Prism({
      adapter: createMockAdapter(),
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
      updates: () => {
        flags.dispose().catch(() => {});

        return stop;
      },
    });

    await expect(flags.start({ context: {} })).rejects.toMatchObject({
      code: "DISPOSED",
    });
    await flushMicrotasks();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  test("switching the context from inside the updates callback leaves only the subscription of the new context", async () => {
    const live = new Set<string>();

    const flags = new Prism({
      adapter: createMockAdapter<{ user: string }>(),
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
      updates: ({ user }) => {
        live.add(user);

        // A session channel that tells at once that somebody else has signed in.
        if (user === "a") {
          flags.context({ user: "b" }).catch(() => {});
        }

        return () => {
          live.delete(user);
        };
      },
    });

    await flags.start({ context: { user: "a" } });
    expect([...live]).toEqual(["b"]);
    await flags.context({ user: "c" });
    expect([...live]).toEqual(["c"]);
    await flags.dispose();
    expect([...live]).toEqual([]);
  });

  test("a read result that is not an object fails the read instead of hanging", async () => {
    const flags = new Prism({
      adapter: createMockAdapter({ evaluate: () => JSON.parse("null") }),
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    await expect(flags.start({ context: {} })).rejects.toMatchObject({
      code: "EVALUATION_FAILED",
    });
    expect(flags.status.get()).toMatchObject({
      state: "error",
      refreshing: false,
    });
    await flags.dispose();
  });

  test("a malformed entry fails only its own flag", async () => {
    const flags = new Prism({
      adapter: createMockAdapter({
        evaluate: () =>
          JSON.parse('{ "broken": null, "count": { "value": 2 } }'),
      }),
      flags: {
        broken: flag(z.boolean(), { fallback: false }),
        count: flag(z.number(), { fallback: 0 }),
      },
    });

    await flags.start({ context: {} });
    expect(flags.flag("broken").details.get()).toMatchObject({
      resolution: "error",
      error: { code: "VALIDATION", key: "broken" },
    });
    expect(flags.flag("count").get()).toBe(2);
    await flags.dispose();
  });

  test("a malformed entry after a resolved value fails only its own flag", async () => {
    let entries = '{ "broken": { "value": true }, "count": { "value": 1 } }';

    const flags = new Prism({
      adapter: createMockAdapter({ evaluate: () => JSON.parse(entries) }),
      flags: {
        broken: flag(z.boolean(), { fallback: false }),
        count: flag(z.number(), { fallback: 0 }),
      },
    });

    await flags.start({ context: {} });
    entries = '{ "broken": null, "count": { "value": 2 } }';
    await flags.refresh();
    expect(flags.flag("broken").details.get()).toMatchObject({
      resolution: "error",
      error: { code: "VALIDATION", key: "broken" },
    });
    expect(flags.flag("count").get()).toBe(2);
    await flags.dispose();
  });

  test("flags named after object built-ins stay missing when the provider omits them", async () => {
    const flags = new Prism({
      adapter: createMockAdapter(),
      flags: {
        constructor: flag(z.boolean(), { fallback: false }),
        toString: flag(z.string(), { fallback: "fallback" }),
      },
    });

    await flags.start({ context: {} });
    expect(flags.flag("constructor").details.get().resolution).toBe("missing");
    expect(flags.flag("toString").details.get().resolution).toBe("missing");
    await flags.dispose();
  });

  test("a raw provider error on one flag carries that flag's key", async () => {
    const flags = new Prism({
      adapter: createMockAdapter({
        evaluate: () => ({ enabled: { error: new Error("provider") } }),
      }),
      flags: { enabled: flag(z.boolean(), { fallback: false }) },
    });

    await flags.start({ context: {} });
    expect(flags.flag("enabled").details.get().error).toMatchObject({
      code: "EVALUATION_FAILED",
      key: "enabled",
    });
    await flags.dispose();
  });
});
