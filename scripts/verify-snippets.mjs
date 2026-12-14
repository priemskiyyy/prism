import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Compiles every `ts` and `tsx` fence in the skills and the documentation
// against the built packages, in strict mode. `intent maintainer validate`
// types the library's own exports as `any`, so only this check catches an
// example that misuses the API. It honours Intent's fence properties:
// `no-check` skips a fence, and `expect-error` or `expect-error=TS2345`
// requires it to fail with exactly those codes. A documentation fragment is
// marked `<!-- snippet: fragment -->` on the line before it and is skipped.
// Intent rejects some correct examples only because the library is `any` to
// it; those carry `no-check` for Intent and `<!-- snippet: check -->` on the
// line before, which keeps them checked here.

const workspace = fileURLToPath(new URL("..", import.meta.url));
const output = path.join(workspace, ".artifacts", "snippets");
const FRAGMENT = "<!-- snippet: fragment -->";
const CHECK = "<!-- snippet: check -->";

const packageDirectories = [
  "packages",
  "packages/adapters",
  "packages/integrations",
].flatMap((group) =>
  readdirSync(path.join(workspace, group))
    .map((directory) => path.join(workspace, group, directory))
    .filter((directory) => existsSync(path.join(directory, "package.json"))),
);

const readManifest = (directory) =>
  JSON.parse(readFileSync(path.join(directory, "package.json"), "utf8"));

const entryName = (packageName, subpath) => {
  if (subpath === ".") {
    return packageName;
  }

  return `${packageName}/${subpath.slice("./".length)}`;
};

// Every published entry, read from each package's own `exports`, so a new
// package is checked without being listed here.
const entries = Object.fromEntries(
  packageDirectories.flatMap((directory) => {
    const manifest = readManifest(directory);

    return Object.entries(manifest.exports ?? {}).flatMap(
      ([subpath, target]) => {
        if (typeof target?.types !== "string") {
          return [];
        }

        return [
          [
            entryName(manifest.name, subpath),
            [path.join(directory, target.types)],
          ],
        ];
      },
    );
  }),
);

// Provider SDKs are dev dependencies of their adapters, not of the workspace,
// so an example resolves them where the adapter's own tests do.
for (const directory of packageDirectories) {
  const manifest = readManifest(directory);

  const names = Object.keys({
    ...manifest.dependencies,
    ...manifest.peerDependencies,
    ...manifest.devDependencies,
  });

  for (const name of names) {
    const installed = path.join(directory, "node_modules", name);

    if (
      name in entries ||
      existsSync(path.join(workspace, "node_modules", name)) ||
      !existsSync(installed)
    ) {
      continue;
    }

    entries[name] = [realpathSync(installed)];
    entries[`${name}/*`] = [`${realpathSync(installed)}/*`];
  }
}

const listMarkdown = (directory) =>
  readdirSync(path.join(workspace, directory), { withFileTypes: true }).flatMap(
    (entry) => {
      const relative = path.join(directory, entry.name);

      if (entry.isDirectory()) {
        const skipped = ["node_modules", "dist", ".vitepress", ".artifacts"];

        return skipped.includes(entry.name) ? [] : listMarkdown(relative);
      }

      return entry.name.endsWith(".md") ? [relative] : [];
    },
  );

const markdown = listMarkdown("packages");

const files = [
  ...markdown.filter((file) => file.includes("/skills/")),
  "README.md",
  ...listMarkdown("docs"),
  ...markdown.filter((file) => file.endsWith("README.md")),
];

const snippets = [];
let skipped = 0;

for (const file of files) {
  const lines = readFileSync(path.join(workspace, file), "utf8").split("\n");
  let open = null;

  for (const [index, line] of lines.entries()) {
    if (open === null) {
      const fence = line.match(/^```(tsx?)\b(.*)$/);

      if (fence === null) {
        continue;
      }

      const before = lines
        .slice(0, index)
        .findLast((text) => text.trim() !== "")
        ?.trim();

      const info = fence[2].trim();
      const expected = info.match(/(?:^|\s)expect-error(?:=(\S+))?/);

      open = {
        file,
        line: index + 1,
        extension: fence[1],
        title: info.match(/\[(.+)\]/)?.[1],
        skipped:
          before === FRAGMENT ||
          (/(?:^|\s)no-check\b/.test(info) && before !== CHECK),
        expected:
          expected === null ? undefined : (expected[1]?.split(",") ?? []),
        body: [],
      };
      continue;
    }

    if (line.startsWith("```")) {
      if (open.skipped) {
        skipped += 1;
      } else {
        snippets.push(open);
      }

      open = null;
      continue;
    }

    open.body.push(line);
  }
}

// A fence that opens with `// src/flags.ts`, or is titled `[flags.ts]`, is that
// file of the page's application, and the page's other fences import it. The
// rest are written to `src`, where application code lives.
const modulePathOf = (snippet) => {
  const named =
    snippet.body[0]?.match(/^\/\/ ([\w./-]+\.tsx?)$/)?.[1] ?? snippet.title;

  if (named === undefined || !/^[\w./-]+\.tsx?$/.test(named)) {
    return undefined;
  }

  return named;
};

const hasRegister = (snippet) =>
  snippet.body.some((line) => line.includes("interface Register"));

// Stand-ins for the reader's own modules and for SDKs this workspace does not
// install. A page that writes one of those modules itself drops its stand-in,
// because an ambient module declaration wins over a file.
const standIns = ts.createSourceFile(
  "snippets.modules.d.ts",
  readFileSync(path.join(workspace, "scripts/snippets.modules.d.ts"), "utf8"),
  ts.ScriptTarget.ES2022,
);

const standInsWithout = (provided) =>
  standIns.statements
    .filter(
      (statement) =>
        !ts.isModuleDeclaration(statement) ||
        !provided.has(statement.name.text),
    )
    .map((statement) => statement.getFullText(standIns))
    .join("");

// Documentation examples use the application's objects without importing
// them. Skill examples are copied into applications whole, so they import
// everything they use from `src/flags` and are checked without these globals.
const ambient = readFileSync(
  path.join(workspace, "scripts/snippets.ambient.d.ts"),
  "utf8",
);

const bindings = [
  "@priemskiyyy/prism-react",
  "@priemskiyyy/prism-solid",
  "@priemskiyyy/prism-svelte",
  "@priemskiyyy/prism-vue",
];

// A binding's own Register.ts is the only place ESLint allows the interface
// declaration merging needs, so the generated file carries the registration.
const registerFrom = (application) =>
  [
    `import type { flags } from "${application}";\n`,
    ...bindings.map(
      (binding) =>
        `declare module "${binding}" {\n  interface Register {\n    prism: typeof flags;\n  }\n}\n`,
    ),
  ].join("\n");

const options = {
  target: ts.ScriptTarget.ES2022,
  lib: ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: ts.JsxEmit.ReactJSX,
  strict: true,
  noUncheckedIndexedAccess: true,
  exactOptionalPropertyTypes: true,
  verbatimModuleSyntax: true,
  skipLibCheck: true,
  noEmit: true,
  types: ["node"],
  typeRoots: [path.join(workspace, "node_modules/@types")],
};

// Programs share parsed files, so each page costs only its own check.
const host = ts.createCompilerHost(options);
const parsed = new Map();
const parse = host.getSourceFile.bind(host);

host.getSourceFile = (fileName, ...rest) => {
  if (!parsed.has(fileName)) {
    parsed.set(fileName, parse(fileName, ...rest));
  }

  return parsed.get(fileName);
};

const write = (file, text) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
};

rmSync(output, { recursive: true, force: true });

const written = new Map();

// Each page is one application: its fences are the files a reader writes.
const checkPage = (file, page) => {
  const directory = path.join(output, file.replace(/[^a-zA-Z0-9]+/g, "_"));
  const modules = new Map();

  for (const snippet of page) {
    const modulePath = modulePathOf(snippet);

    if (modulePath !== undefined) {
      modules.set(modulePath, snippet);
    }
  }

  const owners = new Map([...modules].map(([name, owner]) => [owner, name]));

  for (const snippet of page) {
    // A Solid application sets `jsxImportSource` once, in its tsconfig.
    const isSolid =
      snippet.body.some((line) =>
        /from "(solid-js|@priemskiyyy\/prism-solid)"/.test(line),
      ) && !snippet.body.some((line) => line.includes("@jsxImportSource"));

    const fileName = path.join(
      directory,
      owners.get(snippet) ?? `src/L${snippet.line}.${snippet.extension}`,
    );

    written.set(snippet, fileName);
    write(
      fileName,
      `${isSolid ? "/** @jsxImportSource solid-js */ " : ""}// ${snippet.file}:${snippet.line}\n${snippet.body.join("\n")}\nexport {};\n`,
    );
  }

  const provided = new Set(
    [...modules.keys()].map((name) => name.replace(/\.tsx?$/, "")),
  );

  // An augmentation does not add its module to a program, so the bindings
  // the registration augments are roots.
  const support = [
    ...bindings.map((binding) => entries[binding][0]),
    path.join(directory, "support/modules.ts"),
  ];

  write(support.at(-1), standInsWithout(provided));

  const isSkill = file.includes("/skills/");

  if (!isSkill) {
    support.push(path.join(directory, "support/ambient.ts"));
    write(support.at(-1), ambient);
  }

  const shared = [...support];

  if (![...modules.values()].some(hasRegister)) {
    shared.push(path.join(directory, "support/register.ts"));
    write(
      shared.at(-1),
      registerFrom(isSkill ? "src/flags" : "src/flags/flags"),
    );
  }

  const pageOptions = {
    ...options,
    paths: { ...entries, "src/*": [path.join(directory, "src/*")] },
  };

  const check = (rootNames) =>
    ts.getPreEmitDiagnostics(
      ts.createProgram({ rootNames, options: pageOptions, host }),
    );

  // Each registration merges into every program it is part of, so a snippet
  // that registers flags of its own is checked on its own.
  const isIsolated = (snippet) => hasRegister(snippet) && !owners.has(snippet);

  return [
    ...check([
      ...shared,
      ...page
        .filter((snippet) => !isIsolated(snippet))
        .map((snippet) => written.get(snippet)),
    ]),
    ...page
      .filter(isIsolated)
      .flatMap((snippet) =>
        check([...support, written.get(snippet)]).filter(
          (diagnostic) => diagnostic.file?.fileName === written.get(snippet),
        ),
      ),
  ];
};

const diagnostics = [...Map.groupBy(snippets, ({ file }) => file)].flatMap(
  ([file, page]) => checkPage(file, page),
);

// A diagnostic on line 3 of the file written for `docs/routing.md:12` is on
// `docs/routing.md:14`.
const located = diagnostics.map((diagnostic) => {
  const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n");
  const code = `TS${diagnostic.code}`;

  if (diagnostic.file === undefined) {
    return { code, text: `error ${code}: ${message}` };
  }

  const { line } = diagnostic.file.getLineAndCharacterOfPosition(
    diagnostic.start ?? 0,
  );

  const snippet = snippets.find(
    (candidate) => written.get(candidate) === diagnostic.file.fileName,
  );

  const where =
    snippet === undefined
      ? `${path.relative(workspace, diagnostic.file.fileName)}:${line + 1}`
      : `${snippet.file}:${snippet.line + line}`;

  return { snippet, code, text: `${where}: error ${code}: ${message}` };
});

const unexpected = located.filter(
  ({ snippet }) => snippet?.expected === undefined,
);

const unmet = snippets
  .filter((snippet) => snippet.expected !== undefined)
  .flatMap((snippet) => {
    const reported = new Set(
      located
        .filter((diagnostic) => diagnostic.snippet === snippet)
        .map(({ code }) => code),
    );

    const wanted = new Set(snippet.expected);

    const isMet =
      reported.size > 0 &&
      (wanted.size === 0 ||
        (reported.size === wanted.size &&
          [...wanted].every((code) => reported.has(code))));

    if (isMet) {
      return [];
    }

    const expectation = wanted.size === 0 ? "an error" : [...wanted].join(", ");

    const outcome = reported.size === 0 ? "none" : [...reported].join(", ");

    return [
      {
        text: `${snippet.file}:${snippet.line + 1}: expected ${expectation}, got ${outcome}`,
      },
    ];
  });

const failures = [
  ...new Set([...unexpected, ...unmet].map(({ text }) => text)),
];

if (failures.length > 0) {
  process.stderr.write(`${failures.join("\n")}\n`);
  process.stderr.write(
    `\nSome of the ${snippets.length} snippets do not compile.\n`,
  );
  process.exit(1);
}

process.stdout.write(
  `${snippets.length} snippets compile across ${files.length} files. ${skipped} skipped.\n`,
);
