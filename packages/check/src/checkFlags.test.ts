import { flag } from "@priemskiyyy/prism";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import { checkFlags } from "src/checkFlags";

const definitions = {
  composer: flag(z.boolean(), { fallback: false, key: "new-composer" }),
  uploads: flag(z.object({ maxFiles: z.number().int().max(20) }), {
    fallback: { maxFiles: 1 },
  }),
};

describe("checkFlags", () => {
  test("finds nothing when the provider serves every declared flag with values its schema accepts", () => {
    expect(
      checkFlags(definitions, [
        { key: "new-composer", status: "LIVE", values: [true, false] },
        { key: "uploads", status: "LIVE", values: [{ maxFiles: 5 }] },
      ]),
    ).toEqual([]);
  });

  test("reports a declared flag the provider does not have by its provider key", () => {
    expect(
      checkFlags(definitions, [
        { key: "composer", status: "LIVE", values: [true] },
        { key: "uploads", status: "LIVE", values: [{ maxFiles: 5 }] },
      ]),
    ).toEqual([
      { code: "MISSING", key: "composer", providerKey: "new-composer" },
    ]);
  });

  test("reports flags the provider archived or considers stale", () => {
    expect(
      checkFlags(definitions, [
        { key: "new-composer", status: "STALE", values: [true] },
        { key: "uploads", status: "ARCHIVED", values: [{ maxFiles: 5 }] },
      ]),
    ).toEqual([
      { code: "STALE", key: "composer", providerKey: "new-composer" },
      { code: "ARCHIVED", key: "uploads", providerKey: "uploads" },
    ]);
  });

  test("reports every provider value the flag's schema rejects with the schema's message", () => {
    const problems = checkFlags(definitions, [
      { key: "new-composer", status: "LIVE", values: [true, "yes"] },
      {
        key: "uploads",
        status: "STALE",
        values: [{ maxFiles: 5 }, { maxFiles: 50 }],
      },
    ]);

    expect(problems).toMatchObject([
      {
        code: "INVALID_VALUE",
        key: "composer",
        providerKey: "new-composer",
        value: "yes",
      },
      { code: "STALE", key: "uploads", providerKey: "uploads" },
      { code: "INVALID_VALUE", key: "uploads", value: { maxFiles: 50 } },
    ]);
    expect(problems.at(-1)).toHaveProperty(
      "message",
      expect.stringContaining("maxFiles"),
    );
  });

  test("rethrows a failure that is not a validation error", () => {
    const failure = new Error("schema crashed");

    expect(() =>
      checkFlags(
        {
          broken: {
            fallback: false,
            validate: () => {
              throw failure;
            },
          },
        },
        [{ key: "broken", status: "LIVE", values: [true] }],
      ),
    ).toThrow(failure);
  });
});
