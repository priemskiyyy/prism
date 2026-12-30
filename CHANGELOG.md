# Changelog

## @priemskiyyy/prism-openfeature-web 0.1.1 - 2026-12-30

- A default of the provider's own counts as its answer. Prism took everything with the reason `DEFAULT` or `DISABLED` for no answer and served the fallback from your code: instead of flagd's default variant when no rule matched, of GO Feature Flag's default rule, and of the `false` of a flag that is switched off in Flagsmith. Check the flags whose fallback differs from the default at the provider: their value changes with this update.
- The documentation connects flagd in browsers over OFREP. flagd's own browser provider, as of 0.8.0, forgets the current user when a flag changes and its client has a domain, which is what the documentation used to show.

## @priemskiyyy/prism-openfeature 0.1.1 - 2026-12-30

- A default of the provider's own counts as its answer. Prism took everything with the reason `DEFAULT` or `DISABLED` for no answer and served the fallback from your code: instead of flagd's default variant when no rule matched, of GO Feature Flag's default rule, and of the `false` of a flag that is switched off in Flagsmith. Check the flags whose fallback differs from the default at the provider: their value changes with this update.

## @priemskiyyy/prism-growthbook 0.1.2 - 2026-12-30

- It takes version 2 of `@growthbook/growthbook` too. That version compares and hashes attributes more strictly, and a missing saved group counts as no match, so a flag can answer differently there: read [its notes](https://docs.growthbook.io/lib/js#updating-to-2-0-0) before you update it. With version 1 nothing changes.

## @priemskiyyy/prism-check 0.1.2 - 2026-12-30

- Security: the API key only goes to the address that you configured. A provider's answer names its next page, and `launchDarklyFlags` and `postHogFlags` used to send the key to whatever host that was, also over `http`. A next page at another origin now rejects with `PROTOCOL`, before anything is sent there. A PostHog of your own behind a proxy that names its pages with `http://` has to learn its real address.
- A next page that was read before rejects with `PROTOCOL`. The check used to go round for ever.
- `postHogFlags` follows a next page without a host, and one that is not an address rejects with `PROTOCOL`. The raw error used to come through.

## @priemskiyyy/prism 0.1.2 - 2026-12-29

- An `updates` callback that switches the context itself leaves one subscription, the one of the new context. It used to leave one that nothing stopped.
- An identify that lands after its read ran out of time is followed by a read. The flags used to stay on their fallbacks until something else asked.
- A schema that throws refuses its value with `VALIDATION`, also in `override`. The raw error used to come through.
- `start` rejects with `DISPOSED` when the runtime is disposed while the adapter opens. The runtime used to come back to life.
- `dispose()` waits for a context switch that the provider never answers no longer than `timeout`. It used to wait for ever.
- An adapter whose `open` throws fails `start` with a `PrismError` that has the original as its `cause`, as the documentation says. The raw error used to come through.
- `dispose()` from inside an abort listener returns the same promise and releases the adapter once. A listener that hears `disposed` can no longer install an override, and an override that is released afterwards changes nothing.
- A listener that subscribes to `values` during a batch does not hear that batch again.
- A value with a property named `toJSON` keeps its reference while it is equal.
- A schema that calls `refresh()` runs before anything of an answer is installed. Such a refresh could never end, and a listener that switched the context because of it could leave a flag or an override of the old context in the new one.
- A `timeout` between 0 and 1 is refused, as the documentation says.
- `@priemskiyyy/prism/testing` accepts Vitest 5. `npm install` beside it used to fail.
- `testFlagAdapter` checks that `read` rejects after disposal. An adapter whose `identify` rejects and whose `read` still answers passed before and fails now.

## @priemskiyyy/prism-solid 0.1.2 - 2026-12-29

- Accessors read the runtime directly, so a memo or an effect over several flags never sees one flag of the new context beside one of the old, and a changed key is never paired with the value of the key before.

## @priemskiyyy/prism-vue 0.1.2 - 2026-12-29

- Composables show the current value on a server. They used to show the one from the setup of the component.

## @priemskiyyy/prism-devtools 0.1.1 - 2026-12-29

- An override that replaces another one goes straight to the new value, and is validated once, like `handle.override`.

## @priemskiyyy/prism-launchdarkly-react-native 0.1.1 - 2026-12-29

- A context that is switched to while the app is in the background, or offline, and has no cached flags fails its read with `NETWORK`, and is read again when the SDK has loaded flags. It used to read the flags of the context before.
- Flags that were cached for other attributes of the same key, such as an older plan, are not read as the current ones.

## @priemskiyyy/prism-statsig 0.1.1 - 2026-12-29

- A failed fetch for a new context fails its read with `NETWORK`, unless Statsig has cached values for it, and the next read retries. It used to count as a success, with the values of another workspace or none.
- A parameter that the object does not have is `missing`. It used to be an `error`.

## @priemskiyyy/prism-growthbook 0.1.1 - 2026-12-29

- With `remoteEval`, a failed evaluation for a new context fails its read with `NETWORK`. It used to read the features of the context before.
- A feature that a prerequisite blocks is `missing`. It used to be an `error`.

## @priemskiyyy/prism-unleash 0.1.1 - 2026-12-29

- A switch whose fetch is replaced by a poll fetches once more. It used to read the toggles of the context before.

## @priemskiyyy/prism-configcat 0.1.1 - 2026-12-29

- A client in `LazyLoad` mode downloads its settings. Every flag used to stay on its fallback.

## @priemskiyyy/prism-posthog 0.1.1 - 2026-12-29

- A flag named like an object built-in, such as `constructor`, is `missing` when PostHog does not have it.

## @priemskiyyy/prism 0.1.1 - 2026-12-14

- `prism.values` is an observable snapshot of every declared flag value, keyed by local key and typed by the new `FlagValues` type. The snapshot is frozen and keeps its identity until a value changes. It follows refreshes, overrides and context replacement, and notifies once per batch, after the whole batch is installed.
- Ships the `declare-flags`, `prism-runtime`, `write-adapter`, `test-flags` and `migrate-to-prism` agent skills. `npx @tanstack/intent@latest install` adds guidance to load them to an agent config file.

## @priemskiyyy/prism 0.1.0 - 2026-10-30

- Initial npm preview, published under the `next` dist-tag.

## @priemskiyyy/prism-react 0.1.1 - 2026-12-14

- `useFlags()` returns every registered flag value by local key, typed by the new `RegisteredValues` type. A component re-renders only when a flag it has read changes.
- Requires `@priemskiyyy/prism` 0.1.1.
- Ships the `react-flags` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.

## @priemskiyyy/prism-react 0.1.0 - 2026-10-30

- Initial npm preview, published under the `next` dist-tag.

## @priemskiyyy/prism-vue 0.1.1 - 2026-12-14

- `useFlags()` returns a computed ref of every registered flag value by local key, typed by the new `RegisteredValues` type.
- Requires `@priemskiyyy/prism` 0.1.1.
- Ships the `vue-flags` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.

## @priemskiyyy/prism-vue 0.1.0 - 2026-10-30

- Initial npm preview, published under the `next` dist-tag.

## @priemskiyyy/prism-solid 0.1.1 - 2026-12-14

- `useFlags()` returns an accessor of every registered flag value by local key, typed by the new `RegisteredValues` type.
- Requires `@priemskiyyy/prism` 0.1.1.
- Ships the `solid-flags` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.

## @priemskiyyy/prism-solid 0.1.0 - 2026-10-30

- Initial npm preview, published under the `next` dist-tag.

## @priemskiyyy/prism-svelte 0.1.1 - 2026-12-14

- `flagsStore()` is a readable store of every registered flag value by local key, typed by the new `RegisteredValues` type. `flagsStore(select)` holds a selection and updates only when the selection changes.
- Requires `@priemskiyyy/prism` 0.1.1.
- Ships the `svelte-flags` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.

## @priemskiyyy/prism-svelte 0.1.0 - 2026-10-30

- Initial npm preview, published under the `next` dist-tag.

## @priemskiyyy/prism-http 0.1.1 - 2026-12-14

- Ships the `http-adapter` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.

## @priemskiyyy/prism-http 0.1.0 - 2026-10-30

- Initial npm preview, published under the `next` dist-tag.

## @priemskiyyy/prism-memory 0.1.0 - 2026-10-30

- Initial npm preview, published under the `next` dist-tag.

## @priemskiyyy/prism-configcat 0.1.0 - 2026-12-14

- Initial npm preview, published under the `next` dist-tag.

## @priemskiyyy/prism-growthbook 0.1.0 - 2026-12-14

- Initial npm preview, published under the `next` dist-tag.

## @priemskiyyy/prism-launchdarkly-web 0.1.0 - 2026-12-14

- Initial npm preview, published under the `next` dist-tag.
- Ships the `launchdarkly-adapter` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.

## @priemskiyyy/prism-launchdarkly-react-native 0.1.0 - 2026-12-14

- Initial npm preview, published under the `next` dist-tag.

## @priemskiyyy/prism-openfeature 0.1.0 - 2026-12-14

- Initial npm preview, published under the `next` dist-tag.

## @priemskiyyy/prism-openfeature-web 0.1.0 - 2026-12-14

- Initial npm preview, published under the `next` dist-tag.

## @priemskiyyy/prism-posthog 0.1.0 - 2026-12-14

- Initial npm preview, published under the `next` dist-tag.
- Ships the `posthog-adapter` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.

## @priemskiyyy/prism-statsig 0.1.0 - 2026-12-14

- Initial npm preview, published under the `next` dist-tag.

## @priemskiyyy/prism-unleash 0.1.0 - 2026-12-14

- Initial npm preview, published under the `next` dist-tag.

## @priemskiyyy/prism-simulcast 0.1.0 - 2026-12-14

- Initial npm preview, published under the `next` dist-tag.

## @priemskiyyy/prism-check 0.1.1 - 2026-12-25

- Uses `zod` 4.6.7 instead of 4.6.5, which can run out of memory while it checks an oversized collection.
- A value that makes a schema throw is reported as `INVALID_VALUE`, and an address without a scheme rejects with `INVALID_CONFIGURATION`.

## @priemskiyyy/prism-check 0.1.0 - 2026-12-14

- Initial npm preview, published under the `next` dist-tag.
- Ships the `check-provider-flags` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.

## @priemskiyyy/prism-devtools 0.1.0 - 2026-12-14

- Initial npm preview, published under the `next` dist-tag.
- `PrismDevtools` mounts an inspector for a running `Prism` into a shadow root: a launcher, every flag's value, resolution, variant and error, local overrides checked by the flag's own schema, and a timeline. `PrismDevtoolsPanel` mounts the same inspector into an element of your own without the launcher.
- `prismDevtoolsPlugin` adds the inspector to TanStack Devtools as a plugin that follows the shell's theme, from the main entry for `TanStackDevtoolsCore` and from `@priemskiyyy/prism-devtools/react` for `@tanstack/react-devtools`. Creating the plugin again for the same `Prism` keeps one panel with its overrides and timeline, and a plugin for another `Prism` rendered into the same pane replaces the inspector.
- `@priemskiyyy/prism-devtools/react` also exports the `PrismDevtools` and `PrismDevtoolsPanel` components; the panel takes a `theme` of `"light"` or `"dark"`. React is an optional peer dependency, needed only for that subpath.
- Ships the `flag-devtools` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.
