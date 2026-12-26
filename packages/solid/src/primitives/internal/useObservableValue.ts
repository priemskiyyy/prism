import type { ObservableValue } from "@priemskiyyy/prism";
import {
  createEffect,
  createSignal,
  getOwner,
  onCleanup,
  untrack,
} from "solid-js";
import type { Accessor } from "solid-js";

export function useObservableValue<T>(
  observable: Accessor<ObservableValue<T>>,
): Accessor<T> {
  if (!getOwner()) {
    throw new Error("Prism primitives must run within a reactive owner.");
  }

  // A key without a provider is an error here, and not where it is read.
  untrack(observable);

  // It only says that something changed. A copy of the value would be behind while another flag of the same batch is announced.
  const [track, announce] = createSignal(undefined, { equals: false });
  const readUnsubscribed = new Set<T>();
  let isSubscribed = false;

  createEffect(() => {
    const current = observable();

    untrack(() => {
      let active = true;

      let unsubscribe = () => {};

      onCleanup(() => {
        active = false;
        isSubscribed = false;
        unsubscribe();
      });

      const release = current.subscribe(() => {
        if (active) {
          announce();
        }
      });

      if (!active) {
        release();

        return;
      }

      unsubscribe = release;
      isSubscribed = true;

      const value = current.get();

      const isBehind = [...readUnsubscribed].some(
        (known) => !Object.is(known, value),
      );

      readUnsubscribed.clear();

      if (isBehind) {
        announce();
      }
    });
  });

  return () => {
    track();

    const value = observable().get();

    if (!isSubscribed) {
      readUnsubscribed.add(value);
    }

    return value;
  };
}
