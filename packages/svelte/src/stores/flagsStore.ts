import type { Readable } from "svelte/store";
import { getPrism } from "src/context/getPrism";
import { observableStore } from "src/stores/internal/observableStore";
import type { RegisteredValues } from "src/types/Register";

export function flagsStore(): Readable<RegisteredValues>;
export function flagsStore<Selection>(
  select: (values: RegisteredValues) => Selection,
): Readable<Selection>;

export function flagsStore(
  select?: (values: RegisteredValues) => unknown,
): Readable<unknown> {
  return observableStore(getPrism().values, select);
}
