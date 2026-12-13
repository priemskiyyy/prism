import { StrictMode, useState } from "react";
import type { PropsWithChildren } from "react";
import { Prism, PrismError, flag } from "@priemskiyyy/prism";
import { createMockAdapter } from "@priemskiyyy/prism/mock";
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, test } from "vitest";
import { z } from "zod";
import { PrismProvider } from "src/context/PrismProvider";
import { useFlags } from "src/hooks/useFlags";
import type { RegisteredValues } from "src/types/Register";

afterEach(cleanup);

const createFlags = () =>
  new Prism({
    adapter: createMockAdapter({
      evaluate: () => ({
        "new-composer": { value: true },
        limit: { value: 5 },
      }),
    }),
    flags: {
      composer: flag(z.boolean(), { fallback: false, key: "new-composer" }),
      limit: flag(z.number(), { fallback: 1 }),
    },
  });

type Flags = ReturnType<typeof createFlags>;

const renderFlags = <T, Props>(
  flags: Flags,
  read: (values: RegisteredValues, props: Props) => T,
  initialProps: Props,
) => {
  let renders = 0;

  const view = renderHook(
    (props: Props) => {
      renders += 1;

      return read(useFlags(), props);
    },
    {
      initialProps,
      wrapper: ({ children }: PropsWithChildren) => (
        <PrismProvider flags={flags}>{children}</PrismProvider>
      ),
    },
  );

  return { ...view, renders: () => renders };
};

describe("useFlags", () => {
  test("reads every declared flag by its local key", async () => {
    const flags = createFlags();

    const view = renderFlags(
      flags,
      (values) => [values.composer, values.limit],
      {},
    );

    expect(view.result.current).toEqual([false, 1]);
    await act(async () => {
      await flags.start({ context: {} });
    });
    expect(view.result.current).toEqual([true, 5]);
    await flags.dispose();
  });

  test("re-renders only when a flag the component read changes", async () => {
    const flags = createFlags();
    const view = renderFlags(flags, (values) => values.composer, {});
    const before = view.renders();

    act(() => {
      flags.flag("limit").override(9);
    });
    expect(view.renders()).toBe(before);
    act(() => {
      flags.flag("composer").override(true);
    });
    expect(view.result.current).toBe(true);
    expect(view.renders()).toBe(before + 1);
    await flags.dispose();
  });

  test("subscribes to a flag from the first render that reads it", async () => {
    const flags = createFlags();

    const view = renderFlags(
      flags,
      (values, { field }: { field: "composer" | "limit" }) => values[field],
      { field: "composer" },
    );

    view.rerender({ field: "limit" });

    const before = view.renders();

    act(() => {
      flags.flag("limit").override(9);
    });
    expect(view.result.current).toBe(9);
    expect(view.renders()).toBe(before + 1);
    await flags.dispose();
  });

  test("a render caused elsewhere reads the latest value of a flag it never read", async () => {
    const flags = createFlags();

    const view = renderFlags(
      flags,
      (values, { field }: { field: "composer" | "limit" }) => values[field],
      { field: "composer" },
    );

    act(() => {
      flags.flag("limit").override(9);
    });
    view.rerender({ field: "limit" });
    expect(view.result.current).toBe(9);
    await flags.dispose();
  });

  test("a child that reads a flag changed after its parent rendered commits the current value", async () => {
    const flags = createFlags();
    let changeLimitDuringRender = false;

    const Limit = ({ values }: { values: RegisteredValues }) => {
      if (changeLimitDuringRender) {
        changeLimitDuringRender = false;
        flags.flag("limit").override(9);
      }

      return <output>{JSON.stringify(values.limit)}</output>;
    };

    const Parent = ({ showLimit }: { showLimit: boolean }) => {
      const values = useFlags();

      return showLimit ? <Limit values={values} /> : null;
    };

    const tree = (showLimit: boolean) => (
      <PrismProvider flags={flags}>
        <Parent showLimit={showLimit} />
      </PrismProvider>
    );

    const view = render(tree(false));

    changeLimitDuringRender = true;
    view.rerender(tree(true));
    await act(async () => {});
    expect(screen.getByRole("status").textContent).toBe("9");
    await flags.dispose();
  });

  test("a child that first reads a flag in its own render sees the value loaded since its parent rendered", async () => {
    const flags = createFlags();

    const Settings = ({ values }: { values: RegisteredValues }) => {
      const [isOpen, setIsOpen] = useState(false);

      return isOpen ? (
        <output>{JSON.stringify(values.limit)}</output>
      ) : (
        <button onClick={() => setIsOpen(true)}>Open</button>
      );
    };

    const Parent = () => <Settings values={useFlags()} />;

    render(
      <PrismProvider flags={flags}>
        <Parent />
      </PrismProvider>,
    );
    await act(() => flags.start({ context: {} }));
    act(() => screen.getByRole("button").click());
    expect(screen.getByRole("status").textContent).toBe("5");
    await flags.dispose();
  });

  test("spreading the values subscribes to every flag", async () => {
    const flags = createFlags();
    const view = renderFlags(flags, (values) => ({ ...values }), {});
    const before = view.renders();

    act(() => {
      flags.flag("limit").override(9);
    });
    expect(view.result.current).toEqual({ composer: false, limit: 9 });
    expect(view.renders()).toBe(before + 1);
    await flags.dispose();
  });

  test("keeps tracking under Strict Mode and stops after unmount", async () => {
    const flags = createFlags();

    const view = renderHook(() => useFlags().composer, {
      wrapper: ({ children }: PropsWithChildren) => (
        <StrictMode>
          <PrismProvider flags={flags}>{children}</PrismProvider>
        </StrictMode>
      ),
    });

    act(() => {
      flags.flag("composer").override(true);
    });
    expect(view.result.current).toBe(true);
    view.unmount();
    expect(() => flags.flag("composer").override(false)).not.toThrow();
    await flags.dispose();
  });

  test("renders on the server with the current values", async () => {
    const flags = createFlags();

    await flags.start({ context: {} });

    const Composer = () => {
      const { composer, limit } = useFlags();

      return <span>{`${composer === true ? "on" : "off"}:${limit}`}</span>;
    };

    expect(
      renderToString(
        <PrismProvider flags={flags}>
          <Composer />
        </PrismProvider>,
      ),
    ).toBe("<span>on:5</span>");
    await flags.dispose();
  });

  test("needs a PrismProvider", () => {
    expect(() => renderHook(() => useFlags())).toThrow(PrismError);
  });
});
