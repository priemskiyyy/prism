import type { Notify } from "src/internal/publish";
import { ValueStore } from "src/internal/ValueStore";
import type { FlagDefinitions } from "src/types/FlagDefinitions";
import type { FlagHandle } from "src/types/FlagHandle";
import type { FlagValues } from "src/types/FlagValues";
import type { ObservableValue } from "src/types/ObservableValue";

type Values = Record<string, unknown>;

const readValues = (handles: FlagHandle<unknown>[]): Values =>
  Object.freeze(
    Object.fromEntries(handles.map((handle) => [handle.key, handle.get()])),
  );

export class FlagValuesStore {
  #handles: FlagHandle<unknown>[];
  #snapshot: Values;
  #isCurrent = true;
  #store: ValueStore<Values>;

  constructor(handles: FlagHandle<unknown>[]) {
    this.#handles = handles;
    this.#snapshot = readValues(handles);
    this.#store = new ValueStore(this.#snapshot);
  }

  observe<S extends FlagDefinitions>(): ObservableValue<FlagValues<S>>;
  observe(): ObservableValue<Values> {
    return {
      get: () => this.#get(),
      subscribe: (listener) => {
        // The store learns of a batch when it is announced, and this one may know it already.
        let known = this.#get();

        return this.#store.observable.subscribe((values) => {
          if (values === known) {
            return;
          }

          known = values;

          return listener(values);
        });
      },
    };
  }

  invalidate(): Notify {
    this.#isCurrent = false;

    return this.#notify;
  }

  close() {
    this.#store.close();
  }

  #notify = () => {
    if (this.#store.isObserved()) {
      this.#store.set(this.#get())();
    }
  };

  #get() {
    if (!this.#isCurrent) {
      this.#snapshot = readValues(this.#handles);
      this.#isCurrent = true;
    }

    return this.#snapshot;
  }
}
