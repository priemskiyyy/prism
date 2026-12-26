import { PrismError } from "src/PrismError";
import { expect, test, vi } from "vitest";

test("the conformance suite fails an adapter that still reads after dispose", async () => {
  const cases: [string, () => Promise<void>][] = [];

  vi.resetModules();
  vi.doMock("vitest", () => ({
    describe: (_name: string, register: () => void) => register(),
    test: (name: string, run: () => Promise<void>) => cases.push([name, run]),
    expect,
    onTestFinished: () => {},
  }));

  const { testFlagAdapter } = await import("src/testing/testFlagAdapter");

  // The next file may share this worker.
  vi.doUnmock("vitest");
  vi.resetModules();
  testFlagAdapter({
    name: "leaky",
    create: () => {
      let disposal: Promise<void> | undefined;

      return {
        adapter: {
          name: "leaky",
          open: () => ({
            identify: () => {
              if (disposal !== undefined) {
                throw new PrismError({ code: "DISPOSED" });
              }
            },
            read: () => ({ enabled: { value: true } }),
            dispose: () => {
              disposal = disposal ?? Promise.resolve();

              return disposal;
            },
          }),
        },
        context: {},
        nextContext: { user: "b" },
        flags: [{ key: "enabled", fallback: false }],
        verify: () => {},
      };
    },
  });

  const disposes = cases.find(([name]) => name.startsWith("disposes once"));

  expect(disposes).toBeDefined();
  await expect(
    disposes?.[1](),
    "the case is named 'rejects identify and read afterwards', and read still answers",
  ).rejects.toThrow();
});
