# Swapping runtimes

Give the provider another runtime to move a running app to another provider or environment without remounting.

```tsx
import { useState } from "react";
import type { ReactNode } from "react";
import { PrismProvider } from "@priemskiyyy/prism-react";
import type { RegisteredPrism } from "@priemskiyyy/prism-react";

type Environment = "production" | "staging";

type FlagsRootProps = {
  initialRuntime: RegisteredPrism;
  createRuntime: (environment: Environment) => RegisteredPrism;
  children: ReactNode;
};

export const FlagsRoot = ({
  initialRuntime,
  createRuntime,
  children,
}: FlagsRootProps) => {
  const [runtime, setRuntime] = useState(initialRuntime);

  const switchToStaging = () => {
    const staging = createRuntime("staging");

    staging
      .start({ context: { userId: "user-1", workspaceId: "acme" } })
      .catch(reportError);
    runtime.dispose().catch(reportError);
    setRuntime(staging);
  };

  return (
    <PrismProvider flags={runtime}>
      <button type="button" onClick={switchToStaging}>
        Staging flags
      </button>
      {children}
    </PrismProvider>
  );
};
```

- Giving the provider another runtime moves every hook to it.
- Start the new runtime and dispose the old one in the handler that replaces it, not in an effect. Strict Mode runs effects and their cleanups twice, and `start` on a disposed runtime rejects with `DISPOSED`.
- The first runtime starts at the entry, as in Setup, and comes in as `initialRuntime`.
- Give both runtimes the same definitions so the registered types stay true.
