import { flag } from "@priemskiyyy/prism";
import type { StandardSchema } from "@priemskiyyy/prism";
import { checkFlags } from "src/checkFlags";
import { describe, expect, test } from "vitest";
import { z } from "zod";

const UrlSchema: StandardSchema<string> = {
  "~standard": {
    version: 1,
    vendor: "app",
    validate: (value) =>
      new URL(String(value)).protocol === "https:"
        ? { value: String(value) }
        : { issues: [{ message: "Expected an https URL." }] },
  },
};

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

  test("a provider value that makes the schema throw is an INVALID_VALUE", () => {
    const definitions = {
      endpoint: flag(UrlSchema, { fallback: "https://example.com" }),
    };

    let outcome: unknown;

    try {
      outcome = checkFlags(definitions, [
        { key: "endpoint", status: "LIVE", values: ["not a url"] },
      ]).map(({ code }) => code);
    } catch (error) {
      outcome = error;
    }

    expect(
      outcome,
      "the runtime serves the fallback for this value, so the check has to report it",
    ).toEqual(["INVALID_VALUE"]);
  });
});
