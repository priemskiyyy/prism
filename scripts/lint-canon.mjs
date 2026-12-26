import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ESLint } from "eslint";
import { workspace } from "./packages.mjs";

// Canon is a private package, so its rules come from a checkout of the owner: ASSAY_CANON=~/canon pnpm lint:canon

const checkout = process.env.ASSAY_CANON;

if (checkout === undefined) {
  console.error(
    "Set ASSAY_CANON to a built checkout of priemskiyyy/canon, for example ASSAY_CANON=~/canon pnpm lint:canon",
  );
  process.exit(1);
}

const entry = path.join(checkout, "packages/eslint-config/dist/configs.js");

if (!existsSync(entry)) {
  console.error(`${entry} does not exist. Build Canon first: pnpm build`);
  process.exit(1);
}

const { base, formatting, library, node, typeChecked, typescript } =
  await import(pathToFileURL(entry).href);

const sources = ["packages/**/src/**/*.{ts,tsx}"];

const eslint = new ESLint({
  cwd: workspace,
  fix: process.argv.includes("--fix"),
  overrideConfigFile: true,
  overrideConfig: [
    {
      ignores: [
        "**/dist/**",
        "**/node_modules/**",
        ".artifacts/**",
        "docs/.vitepress/{cache,dist}/**",
        "scripts/snippets.*.d.ts",
        // Wrong on purpose.
        "**/*.contracts.{ts,tsx}",
      ],
    },
    ...base,
    ...typescript(),
    ...typeChecked({ tsconfigRootDir: workspace, files: sources }),
    ...library({
      files: sources,
      entryPoints: [
        "packages/*/src/index.ts",
        "packages/adapters/*/src/index.ts",
        "packages/integrations/*/src/index.ts",
        "packages/core/src/{mock,testing}.ts",
      ],
    }),
    ...node({ files: ["{scripts,evals}/**/*.mjs", "*.config.js"] }),
    formatting,
    {
      // They print what they found.
      files: [
        "{scripts,evals}/**/*.mjs",
        "examples/server/src/main.ts",
        "examples/shared/courier/utils/reportError.ts",
      ],
      rules: { "no-console": "off" },
    },
    {
      // The ESLint of the repository owns these comments: each `Register` is an interface, and Canon has another rule for that.
      linterOptions: { reportUnusedDisableDirectives: "off" },
    },
    {
      rules: {
        // The names were there before Canon, and `settled` or `paused` read well without a prefix.
        "@typescript-eslint/naming-convention": "off",
        // What is public says what it returns, or the packed types follow the code. The parts inside do the same.
        "canon/no-unnecessary-type-annotations": "off",
        // A method signature is how a parameter stays bivariant, and a handle of one flag stands in for a handle of any.
        "@typescript-eslint/method-signature-style": "off",
        // It wants the name of the owner written as `priemski` and three times `y`.
        "regexp/prefer-quantifier": "off",
      },
    },
    {
      // Each sorts an array that it has just made. Hermes has no toSorted in every version.
      files: ["packages/adapters/*/src/utils/create{Flag,Value}Owners.ts"],
      rules: { "canon/no-array-mutation": "off" },
    },
    {
      // A listener changes it while the switch is awaited.
      files: [
        "packages/adapters/launchdarkly-react-native/src/launchdarkly.ts",
      ],
      rules: { "@typescript-eslint/no-unnecessary-condition": "off" },
    },
    {
      // Declaration merging needs an interface.
      files: ["packages/*/src/types/Register.ts"],
      rules: { "canon/no-interfaces": "off" },
    },
    {
      // It contains itself, and a Record cannot.
      files: ["packages/core/src/types/JsonObject.ts"],
      rules: { "@typescript-eslint/consistent-indexed-object-style": "off" },
    },
    {
      // Each overload is a sentence of the documentation, and the packed types show both.
      files: [
        "packages/react/src/hooks/usePrismStatus.ts",
        "packages/svelte/src/stores/prismStatusStore.ts",
      ],
      rules: { "@typescript-eslint/unified-signatures": "off" },
    },
    {
      // `JSON.stringify` answers undefined for a function or a symbol, which its type does not say, and `JSON.parse` of its text is JSON.
      files: ["packages/core/src/internal/json.ts"],
      rules: {
        "@typescript-eslint/no-unnecessary-condition": "off",
        "@typescript-eslint/no-unsafe-argument": "off",
      },
    },
    {
      // A callback changes what is checked after it.
      files: ["packages/*/src/**/internal/useObservableValue.ts"],
      rules: { "@typescript-eslint/no-unnecessary-condition": "off" },
    },
    {
      // Statsig answers null for no group, and `?? undefined` reads as if it did nothing.
      files: ["packages/adapters/statsig/src/statsig.ts"],
      rules: { "@typescript-eslint/prefer-nullish-coalescing": "off" },
    },
    {
      // The first is refused already, and its promise may not end as an unhandled one. The second becomes a PROTOCOL error one line later. The third prints it.
      files: [
        "packages/core/src/flag.ts",
        "packages/check/src/internal/fetchJson.ts",
        "examples/server/src/main.ts",
      ],
      rules: { "canon/no-swallowed-errors": "off" },
    },
    {
      // A private list, and a private helper with one caller.
      files: ["packages/devtools/src/**/*.ts"],
      rules: {
        "canon/no-array-mutation": "off",
        "canon/no-boolean-parameters": "off",
      },
    },
    {
      // The constructor has to refuse the wrong options, and nothing else is asked of it.
      files: ["tests/types/**/*.ts"],
      rules: { "no-new": "off" },
    },
    {
      // A model keeps lists and changes them. What it checks is changed by callbacks, which the rules do not see.
      files: ["packages/core/src/laws/**/*.ts"],
      rules: {
        "canon/no-array-mutation": "off",
        "canon/no-partial-union-checks": "off",
        "canon/no-swallowed-errors": "off",
        "@typescript-eslint/no-unnecessary-condition": "off",
        "no-unmodified-loop-condition": "off",
      },
    },
    {
      files: [
        "**/*.test.{ts,tsx}",
        "**/fixture.ts",
        "packages/*/src/testing/**/*.ts",
      ],
      rules: {
        // What answers later is played by what answers at once.
        "@typescript-eslint/require-await": "off",
        "@typescript-eslint/no-misused-promises": "off",
        "@typescript-eslint/no-floating-promises": "off",
        // An untyped value comes from JSON.parse or a framework, because casts are not allowed.
        "@typescript-eslint/no-unsafe-return": "off",
        "@typescript-eslint/no-unsafe-argument": "off",
        "@typescript-eslint/no-base-to-string": "off",
        "@typescript-eslint/restrict-template-expressions": "off",
        // They keep lists of their own, take plain values, and swallow what is not under test.
        "canon/no-array-mutation": "off",
        "canon/no-boolean-parameters": "off",
        "canon/no-swallowed-errors": "off",
      },
    },
    {
      // Tests read what a server was sent, which is any until it is looked at. The shipped sources and the conformance suite keep these rules.
      files: ["**/*.test.{ts,tsx}"],
      rules: {
        "@typescript-eslint/no-unsafe-assignment": "off",
        "@typescript-eslint/no-unsafe-member-access": "off",
        "@typescript-eslint/no-unsafe-call": "off",
      },
    },
  ],
});

const results = await eslint.lintFiles(["."]);

await ESLint.outputFixes(results);

const { format } = await eslint.loadFormatter("stylish");
const output = await format(results);

if (output !== "") {
  console.log(output);
}

if (
  results.some(
    ({ errorCount, warningCount }) => errorCount > 0 || warningCount > 0,
  )
) {
  process.exit(1);
}

console.log(`${results.length} files follow Canon.`);
