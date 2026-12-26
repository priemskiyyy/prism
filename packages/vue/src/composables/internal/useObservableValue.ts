import type { ObservableValue } from "@priemskiyyy/prism";
import {
  computed,
  getCurrentInstance,
  onMounted,
  shallowRef,
  toValue,
  watch,
} from "vue";
import type { ComputedRef } from "vue";

export function useObservableValue<T>(
  observable: () => ObservableValue<T>,
): ComputedRef<T> {
  if (!getCurrentInstance()) {
    throw new Error("Prism composables must run during component setup.");
  }

  // It only says that something changed. A server never mounts, so a copy from the setup would stay behind there.
  const version = shallowRef(0);

  onMounted(() => {
    watch(
      observable,
      (current, _previous, onCleanup) => {
        let active = true;

        let unsubscribe = () => {};

        onCleanup(() => {
          active = false;
          unsubscribe();
        });

        const release = current.subscribe(() => {
          if (active) {
            version.value += 1;
          }
        });

        if (!active) {
          release();

          return;
        }

        unsubscribe = release;
        version.value += 1;
      },
      { immediate: true, flush: "sync" },
    );
  });

  return computed(() => {
    toValue(version);

    return observable().get();
  });
}
