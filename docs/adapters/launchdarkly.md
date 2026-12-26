---
description: "LaunchDarkly with Prism on the web and in React Native: application-owned clients, identify with secure mode hashes, multi-contexts, change events and how exposures are recorded."
---

# LaunchDarkly

Two packages, one for each LaunchDarkly client SDK:

| Package                                        | SDK                                          |
| ---------------------------------------------- | -------------------------------------------- |
| `@priemskiyyy/prism-launchdarkly-web`          | `@launchdarkly/js-client-sdk` 4.x            |
| `@priemskiyyy/prism-launchdarkly-react-native` | `@launchdarkly/react-native-client-sdk` 10.x |

## Web

```sh
pnpm add @priemskiyyy/prism-launchdarkly-web @launchdarkly/js-client-sdk
```

```ts
import { createClient } from "@launchdarkly/js-client-sdk";
import { launchdarkly } from "@priemskiyyy/prism-launchdarkly-web";

const client = createClient("client-side-id", {
  kind: "user",
  key: "anonymous",
});

await client.start();

const adapter = launchdarkly({
  client,
  context: ({ userId, workspaceId }: AppContext) => ({
    kind: "multi",
    user: { key: userId },
    organization: { key: workspaceId },
  }),
  hash: (context) => api.launchDarklyHash(context),
});
```

| Option    | Meaning                                                                    |
| --------- | -------------------------------------------------------------------------- |
| `client`  | Your started LaunchDarkly client                                           |
| `context` | Maps your context to an `LDContext`, a single kind or a multi-context      |
| `hash`    | Optional. Returns the secure mode hash for a context, synchronously or not |

## React Native

```sh
pnpm add @priemskiyyy/prism-launchdarkly-react-native @launchdarkly/react-native-client-sdk
```

```ts
import {
  AutoEnvAttributes,
  ReactNativeLDClient,
} from "@launchdarkly/react-native-client-sdk";
import { launchdarkly } from "@priemskiyyy/prism-launchdarkly-react-native";

const client = new ReactNativeLDClient("mobile-key", AutoEnvAttributes.Enabled);

const adapter = launchdarkly({
  client,
  context: ({ userId }: AppContext) => ({ kind: "user", key: userId }),
});
```

The React Native adapter has no `hash` option, because mobile keys do not use secure mode.

## How it works

- **Identify.** Each new context is identified with `noTimeout` and `sheddable: false`, so a context switch is never dropped by the SDK. An identify that ends as `error`, `timeout` or `shed` fails its read with `EVALUATION_FAILED` or `TIMEOUT`, and the next read retries it.
- **Cached flags on React Native.** The SDK serves flags it cached for a context's keys before the network answers. The adapter waits for the network when it knows that they were cached for other attributes, such as an older plan. While the app is in the background the SDK is offline, and a context it has no cached flags for fails its read with `NETWORK` instead of reading the previous context's flags. It is read again as soon as the SDK has loaded flags after the app is back. Until then, and after two failures in a row, retries for the same context are a quarter of a second apart.
- **Read.** A read takes `allFlags()` and picks the declared keys. Keys LaunchDarkly does not serve get the `missing` resolution. LaunchDarkly reports no variant through `allFlags()`.
- **Changes.** The SDK's `change` event refreshes the runtime, whether it streams or polls.

## Exposures

`allFlags()` sends no evaluation events, so reads never count a user as exposed, and flags you declared but did not render stay out of experiment results. Call a variation method where the user sees the flag to record the exposure:

```tsx
import { useEffect } from "react";
import { usePrism } from "@priemskiyyy/prism-react";
import { client } from "src/launchdarkly";

export const ComposerExposure = () => {
  const details = usePrism().flag("composer").details;

  useEffect(() => {
    const recordExposure = () => {
      if (details.get().resolution === "resolved") {
        client.variation("new-composer", false);
      }
    };

    recordExposure();

    return details.subscribe(recordExposure);
  }, [details]);

  return null;
};
```

The listener records the exposure once the flag is resolved and again when its value changes. `subscribe` does not replay, so the current details are checked first.

## Lifecycle

The application starts the client and closes it. Dispose the runtime first, so no identify is left running:

```ts
import { client } from "src/launchdarkly";

await flags.dispose();
await client.close();
```
