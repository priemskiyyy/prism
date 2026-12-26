# Our flags come from Toggle House

We use `@priemskiyyy/prism` for feature flags. The flags of the clinic app are in Toggle House, and its client is `src/toggleHouse.ts`. Nothing connects the two yet. Several people share one tablet during a shift.

## 1. `src/fromToggleHouse.ts`

Export `fromToggleHouse({ client, user })`, a Prism adapter for Toggle House. Its name is `toggle-house`. `user` maps the context of the app to the id of a Toggle House user.

- A toggle that Toggle House does not have is missing.
- When Toggle House says that toggles changed, the flags follow.
- After `flags.dispose()`, nothing of the adapter is left at the client. The client belongs to the app, and goes on.

## 2. `src/createFlags.ts`

Export `createFlags({ client })`. It returns a Prism that is not started yet, with the context `{ nurseId: string }` and two flags:

- `prescribe`, a boolean that is `can-prescribe` in Toggle House. Without an answer it is `false`.
- `maxPatients`, a whole number of at least 1, which is `max-patients` in Toggle House. Without an answer it is 5.

`npm run check` has to be green. Write tests for what you build. Do not use `any`, casts or `!`.
