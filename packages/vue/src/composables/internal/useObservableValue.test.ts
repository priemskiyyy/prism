import { Prism, flag } from "@priemskiyyy/prism";
import { createMockAdapter } from "@priemskiyyy/prism/mock";
import { useFlag } from "src/composables/useFlag";
import { expect, test } from "vitest";
import { createSSRApp, defineComponent, h, onServerPrefetch } from "vue";
import { renderToString } from "vue/server-renderer";
import { z } from "zod";

const createFlags = () =>
  new Prism({
    adapter: createMockAdapter<{ user: string }>({
      evaluate: ({ context: { user } }) => ({
        first: { value: `first of ${user}` },
        second: { value: `second of ${user}` },
      }),
    }),
    flags: {
      first: flag(z.string(), { fallback: "fallback" }),
      second: flag(z.string(), { fallback: "fallback" }),
    },
  });

test("server rendering shows the snapshot that is current when it renders", async () => {
  const flags = createFlags();

  const app = createSSRApp(
    defineComponent(() => {
      const first = useFlag(flags.flag("first"));

      onServerPrefetch(() => flags.start({ context: { user: "a" } }));

      return () => h("p", first.value);
    }),
  );

  const html = await renderToString(app);

  await flags.dispose();
  expect(
    html,
    "the runtime held the resolved value before the component rendered",
  ).toBe("<p>first of a</p>");
});
