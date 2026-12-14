# React Native

React Native and Expo use the same package and the same hooks. Refresh when the app returns to the foreground, because a phone may sleep for hours:

```ts
import { AppState } from "react-native";
import { flags } from "src/flags";

AppState.addEventListener("change", (state) => {
  if (state === "active") {
    flags.refresh().catch(reportError);
  }
});
```

- Put this at the entry, or in the runtime's `updates` option.
- For pull to refresh, `await flags.refresh()` on the runtime from `usePrism()`. It resolves when values that started after the pull are on screen.
