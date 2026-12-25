# Changelog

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

- Uses `zod` 4.6.7 instead of 4.6.5, which can run out of memory while it checks an oversized collection. Nothing else changes.

## @priemskiyyy/prism-check 0.1.0 - 2026-12-14

- Initial npm preview, published under the `next` dist-tag.
- Ships the `check-provider-flags` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.

## @priemskiyyy/prism-devtools 0.1.0 - 2026-12-14

- Initial npm preview, published under the `next` dist-tag.
- `PrismDevtools` mounts an inspector for a running `Prism` into a shadow root: a launcher, every flag's value, resolution, variant and error, local overrides checked by the flag's own schema, and a timeline. `PrismDevtoolsPanel` mounts the same inspector into an element of your own without the launcher.
- `prismDevtoolsPlugin` adds the inspector to TanStack Devtools as a plugin that follows the shell's theme, from the main entry for `TanStackDevtoolsCore` and from `@priemskiyyy/prism-devtools/react` for `@tanstack/react-devtools`. Creating the plugin again for the same `Prism` keeps one panel with its overrides and timeline, and a plugin for another `Prism` rendered into the same pane replaces the inspector.
- `@priemskiyyy/prism-devtools/react` also exports the `PrismDevtools` and `PrismDevtoolsPanel` components; the panel takes a `theme` of `"light"` or `"dark"`. React is an optional peer dependency, needed only for that subpath.
- Ships the `flag-devtools` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.
