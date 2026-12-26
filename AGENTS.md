# Agent guide

Prism is a typed, reactive feature flag runtime with provider adapters and
framework bindings. Its siblings are Silo, Simulcast and Flare, and it follows
their conventions. Before changing code, read `CONTRIBUTING.md` for layout and
style, `docs/internals/architecture.md` for the invariants, and the tests beside
the file you touch.

- The model: one `Prism` per application over one adapter and one context. The
  core owns validation, freezing, overrides, publication, timeouts and the order
  of `identify` and `read`. An adapter maps the declared keys onto one provider
  and nothing more. The core never branches on an adapter name.
- Nobody sees the flags of another context, not for one tick. A new context
  resets every flag to its fallback before anything is asked, and an answer for
  an older context is dropped.
- A read is installed whole and announced afterwards. A listener never sees half
  a batch.
- Every `start`, `context` and `refresh` settles, whatever the adapter does.
- An adapter takes the client the application created. It never initializes or
  closes an SDK. A provider SDK has a cache and a user of its own, so ask what
  it answers right after a restart, and after a switch that failed.
- Integrating Prism in an application: `docs/getting-started.md`, then the page
  of the framework and of the provider. Writing an adapter:
  `docs/writing-an-adapter.md`. Every adapter runs `testFlagAdapter` from
  `@priemskiyyy/prism/testing`.
- Style: `type` over `interface`, no `enum`, no `switch`, no `any`, no `as`
  casts or `as const`, no non-null `!`, no `void` operator, no `readonly`, no
  `??=`, `||=` or `&&=`, braces on every `if`, no `else` after a `return`, early
  returns, a blank line around declarations, blocks and returns, `src/...`
  imports, re-exports only at package entry points. The only interface is
  `Register`, because an application extends it. Comments only say what the code
  cannot. No em dashes in code, comments or prose.
- A public name, type or answer changes only when the owner says so.
- `packages/core/src/laws` says what is true whatever happens. After a change of
  the core or an adapter, run `pnpm attack`. A fixed bug gets a mistake in
  `scripts/mutants.mjs`.
- A new test is watched failing before it is trusted, and a gate in `scripts/`
  is tried on something broken. When the implementation came first, break it on
  purpose and confirm that the test goes red.
- Verify with `pnpm check`. It ends with one line, and names what failed. Do not
  commit, push or publish unless asked, and never add an agent attribution
  trailer or footer anywhere.
