---
description: "What Prism's tests prove and what they do not: which adapters run against the released SDKs, which laws random stories check, and what has never run on a phone or against a provider's servers."
---

# What is verified

This page says how each part is tested, and what nobody has tried yet.

## How each part is tested

| Part               | How                                                                                                                                                        | What that does not cover                                                   |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Core               | Unit tests, and three laws below                                                                                                                           | Real timers under load                                                     |
| LaunchDarkly web   | The released SDK in jsdom over a fake network                                                                                                              | Streaming, and `dataSystem`, its newer way to load flags                   |
| LaunchDarkly RN    | The released SDK in Node, with a stub in place of `react-native`: polling, the background, a restart with cached flags                                     | A phone, Metro, Hermes, streaming                                          |
| Statsig            | The released client over a fake network: failed fetches, and a restart with cached values. By hand: Statsig itself, 2026-12-31                             | Browser storage                                                            |
| Unleash            | The released client over a fake network, with a poll during a switch, and against a real Unleash 8.4 with `pnpm test:servers`                              | Browser storage                                                            |
| GrowthBook         | The released SDK, with local and remote evaluation. By hand on 2026-12-30 against a real GrowthBook and its proxy: targeting, and a change over the stream | Remote evaluation by a real server, which needs a paid plan                |
| PostHog            | The released client in jsdom, with flags put into it. By hand: PostHog EU itself, 2026-12-31                                                               | React Native                                                               |
| ConfigCat          | The released client with local settings, and in lazy loading mode over a fake network. By hand: auto polling against ConfigCat itself, 2026-12-31          | The other polling modes against ConfigCat itself                           |
| OpenFeature        | The released SDKs with their in-memory provider, and against a real flagd 0.20 with `pnpm test:servers`: its own providers and OFREP                       | The provider of any other vendor                                           |
| HTTP and Simulcast | A local server and a real broadcast channel, rendered by React                                                                                             | A production server                                                        |
| Bindings           | Each framework in jsdom, and server rendering of Vue and Solid. React also ran on 18.2.0, by hand                                                          | Next, Nuxt, SolidStart, SvelteKit, and the oldest supported Vue and Svelte |
| Devtools           | jsdom, and Chromium through the examples                                                                                                                   | Other browsers                                                             |
| Examples           | The web ones in Chromium with Playwright, in CI. The Expo app is type-checked                                                                              | Firefox, Safari, and the Expo app on anything                              |
| `prism-check`      | A local server that answers as the provider's documentation says                                                                                           | The real APIs of LaunchDarkly and PostHog                                  |
| Published packages | The packed files are installed, imported and compiled with TypeScript 5.8, 6 and 7. The packed conformance suite runs on Vitest 4.0.1 and 5.1.2            | The oldest version of each SDK                                             |

## The laws

They hold whatever happens, and are checked with random stories and with every short order. `pnpm attack` runs them at length, every night in CI.

1. Nobody sees the flags of somebody else, not for one tick.
2. `ready` means that the flags are those of the current context.
3. An override wins, and ends when the context changes.
4. Every `start`, `context` and `refresh` ends in time.
5. The provider is switched once at a time, and before anything is read for the new context.
6. A listener hears of each change once, after the whole batch is there.
7. One subscription of `updates` lives, and the adapter is released once: after the last switch, or after `timeout` when the provider never answers it.

## Never tried

- LaunchDarkly has not talked to its provider's servers from this repository. Statsig (`@statsig/js-client` 3.33.9), PostHog (posthog-js 1.468.1) and ConfigCat (`@configcat/sdk` 1.1.0) have, by hand on 2026-12-31: the values were those that the service has for that user, a flag that the service does not know read as its fallback, and with ConfigCat a flag that was switched there changed here by itself.
- No provider's SDK has run on an iOS or Android device, in a simulator or in Hermes. The Expo example has, as Release builds on an iPhone 12 Pro (iOS 18.3) and a Samsung Galaxy A14 (Android 15) on 2026-12-28, with flags over HTTP from its own server: a flag that was changed there showed when the app came back to the foreground, and after a 503 the status was `error` and the last flags stayed.
- Only the SDK versions in this repository were run. The older ones that the peer ranges allow were not.

## Ten minutes with a phone

If you have a phone and a LaunchDarkly project, this is what would help most:

1. Give one flag another value for Alice than for Bob. Start the app as Alice and see her value.
2. Open the notification center, let the app sign in as Bob meanwhile, and close it. Bob never sees Alice's value.
3. Switch on airplane mode, stop the app and start it as Alice. She has her cached value.
4. Still offline, sign in as somebody who never used this phone. They see the fallback, and the status is `error`.
5. Switch off airplane mode and come back to the app. The value arrives by itself.
