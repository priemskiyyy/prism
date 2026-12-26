import type { FlagBackend } from "examples/shared/courier/types/FlagBackend";
import { useSyncExternalStore } from "react";

export const useBackendState = (backend: FlagBackend) =>
  useSyncExternalStore(
    backend.subscribe,
    backend.getSnapshot,
    backend.getSnapshot,
  );
