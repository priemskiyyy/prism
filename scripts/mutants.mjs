const connection = "packages/core/src/internal/Connection.ts";
const record = "packages/core/src/internal/FlagRecord.ts";
const store = "packages/core/src/internal/ValueStore.ts";
const values = "packages/core/src/internal/FlagValuesStore.ts";
const json = "packages/core/src/internal/json.ts";
const prism = "packages/core/src/Prism.ts";
const flag = "packages/core/src/flag.ts";
const adapter = "packages/core/src/createFlagAdapter.ts";

// The mistakes that `pnpm test:mutation` plants, one at a time. Each fits exactly one place, and a fixed test has to notice it.
export const mutants = [
  // The end comes, whatever the provider does.
  {
    file: "packages/core/src/internal/Connection.ts",
    find: "    const timer = setTimeout(resolve, this.#timeout);",
    replace: "    const timer = setTimeout(() => {}, this.#timeout);",
    describes: "a provider that never answers a switch holding the end",
  },
  {
    file: "packages/core/src/internal/Connection.ts",
    find: "this.#isReleased || this.#context !== context",
    replace: "this.#context !== context",
    describes: "a switch asked of an adapter that is gone",
  },
  {
    file: "packages/core/src/Prism.ts",
    find: '      throw toPrismError(cause, "EVALUATION_FAILED");',
    replace: "      throw cause;",
    describes: "an adapter that cannot open failing with its raw error",
  },
  {
    describes: "a new person keeps the flags of the one before",
    file: connection,
    find: "this.#load(this.#records.map((record) => record.reset()))",
    replace: "this.#load([])",
  },
  {
    describes: "an override goes along to the next person",
    file: record,
    find: "  reset(): Notify {\n    this.#lease = undefined;\n",
    replace: "  reset(): Notify {\n",
  },
  {
    describes: "an answer for somebody who is gone is taken",
    file: connection,
    find: "    if (this.#read !== read) {\n      return;\n    }\n\n    clearTimeout(read.timer);\n\n    // A schema is code of the application. What it asks for waits for this read, and one that ended it has nothing left to install.\n    const installs = this.#receive(result);\n\n    if (this.#read !== read) {\n      return;\n    }\n",
    replace: "    const installs = this.#receive(result);\n",
  },
  {
    describes: "a schema is asked about an answer that nobody waits for",
    file: connection,
    find: "    if (this.#read !== read) {\n      return;\n    }\n\n    clearTimeout(read.timer);",
    replace: "    clearTimeout(read.timer);",
  },
  {
    describes: "a read does not wait for the switch to its person",
    file: connection,
    find: "    this.#identity\n      .then(() => {\n        if (controller",
    replace:
      "    Promise.resolve()\n      .then(() => {\n        if (controller",
  },
  {
    describes: "two switches run at once",
    file: connection,
    find: "const identity = this.#identity.catch(noop).then(() => {",
    replace: "const identity = Promise.resolve().then(() => {",
  },
  {
    describes: "somebody who is gone already is switched to",
    file: connection,
    find: "if (this.#isReleased || this.#context !== context) {",
    replace: "if (this.#isReleased) {",
  },
  {
    describes: "a switch that failed is not tried again",
    file: connection,
    find: "    if (this.#identityFailed) {",
    replace: "    if (this.#identityFailed && false) {",
  },
  {
    describes: "each read switches again",
    file: connection,
    find: "    if (this.#identityFailed) {",
    replace: "    if (this.#identityFailed || true) {",
  },
  {
    describes: "a read never runs out of time",
    file: connection,
    find: '        this.#settleRead(read, new PrismError({ code: "TIMEOUT" }));\n',
    replace: "",
  },
  {
    describes: "a read that ran out of time is not aborted",
    file: connection,
    find: '{ code: "TIMEOUT" }));\n        controller.abort();',
    replace: '{ code: "TIMEOUT" }));',
  },
  {
    describes: "a read for somebody who is gone is not aborted",
    file: connection,
    find: "  clearTimeout(read.timer);\n  read.controller.abort();",
    replace: "  clearTimeout(read.timer);",
  },
  {
    describes: "whoever waited for the person before waits for ever",
    file: connection,
    find: "      cancelRead(read);\n      read.done.resolve();",
    replace: "      cancelRead(read);",
  },
  {
    describes:
      "whoever waited for the next read of the person before waits for ever",
    file: connection,
    find: "    next?.resolve();\n",
    replace: "",
  },
  {
    describes: "whoever waited for the next read at the end waits for ever",
    file: connection,
    find: "    next?.reject(disposed);\n",
    replace: "",
  },
  {
    describes: "a refresh is answered by a read that ran before it",
    file: connection,
    find: "    if (!active.adapterCalled) {",
    replace: "    if (active.adapterCalled) {",
  },
  {
    describes: "a change during a read is lost",
    file: connection,
    find: "    if (next !== undefined) {\n      notify.push(this.#startRead(next));\n    }\n",
    replace: "    next?.resolve();\n",
  },
  {
    describes: "each change during a read costs a read of its own",
    file: connection,
    find: "    if (this.#next === undefined) {\n      this.#next = createDeferred<void>();\n    }\n",
    replace: "    this.#next = createDeferred<void>();\n",
  },
  {
    describes: "a read that failed says ready",
    file: connection,
    find: 'return { state: "error", error: result };',
    replace: 'return { state: "ready" };',
  },
  {
    describes: "the same person again is a new one",
    file: connection,
    find: "    if (isJsonEqual(context, this.#context)) {",
    replace: "    if (context === this.#context) {",
  },
  {
    describes: "the same person again after a failure is told that all is well",
    file: connection,
    find: 'if (this.#status.observable.get().state === "ready") {',
    replace: 'if (this.#status.observable.get().state !== "loading") {',
  },
  {
    describes: "the updates of the person before go on",
    file: connection,
    find: "    invokeIsolated(stopPrevious);\n",
    replace: "",
  },
  {
    describes: "a switch from inside of updates leaves two subscriptions",
    file: connection,
    find: "      if (!isCurrent()) {\n        invokeIsolated(stop);\n\n        return;\n      }\n",
    replace: "",
  },
  {
    describes: "the updates go on after the end",
    file: connection,
    find: "      invokeIsolated(this.#stopUpdates),",
    replace: "      undefined,",
  },
  {
    describes: "the adapter is released halfway through a switch",
    file: connection,
    find: "const disposing = this.#waitForIdentity().then(() => {",
    replace: "const disposing = Promise.resolve().then(() => {",
  },
  {
    describes: "a listener hears of a batch that is half there",
    file: connection,
    find: "    const notify = installs.map((install) => install());",
    replace:
      "    const notify = installs.map((install) => {\n      install()();\n\n      return noop;\n    });",
  },
  {
    describes: "a listener switches the context while an answer is half there",
    file: connection,
    find: "    const installs = this.#receive(result);\n",
    replace:
      "    this.#read = undefined;\n\n    const installs = this.#receive(result);\n\n    this.#read = read;\n",
  },
  {
    describes:
      "a schema that switches the context gets the answer of the one before",
    file: connection,
    find: "    if (this.#read !== read) {\n      return;\n    }\n\n    const { next }",
    replace: "    const { next }",
  },
  {
    describes: "an override that was for the context before",
    file: record,
    find: "if (this.#resets !== resets) {",
    replace: "if (this.#resets !== resets && false) {",
  },
  {
    describes: "a bad value keeps the good one before it",
    file: record,
    find: "      return () => this.#setBase(this.#getErrorDetails(error), undefined);\n    }\n  }\n\n  close",
    replace:
      "      error.toString();\n\n      return () => noop;\n    }\n  }\n\n  close",
  },
  {
    describes: "a missing flag keeps its last value",
    file: record,
    find: 'this.#setBase(this.#getFallbackDetails("missing"), undefined);',
    replace: "noop;",
  },
  {
    describes: "taking back an old override takes the new one",
    file: record,
    find: "this.#closed || this.#lease !== lease",
    replace: "this.#closed",
  },
  {
    describes: "an override is not validated",
    file: record,
    find: '      value: this.#definition.validate(value),\n      resolution: "override",',
    replace: '      value,\n      resolution: "override",',
  },
  {
    describes: "an override works after the end",
    file: record,
    find: "    if (this.#closed) {",
    replace: "    if (this.#closed && false) {",
  },
  {
    describes: "a value that did not change is validated again",
    file: record,
    find: "    if (this.#isUnchanged(evaluation.value, evaluation.variant)) {",
    replace:
      "    if (this.#isUnchanged(evaluation.value, evaluation.variant) && false) {",
  },
  {
    describes: "an equal value gets a new reference",
    file: record,
    find: "const value = shareJson(previous.value, selected.value);",
    replace: "const value = shareJson(undefined, selected.value);",
  },
  {
    describes: "a listener that is gone still hears",
    file: store,
    find: "        if (this.#listeners.has(listener)) {",
    replace: "        if (this.#listeners.has(listener) || true) {",
  },
  {
    describes: "an older pass goes on after a newer one",
    file: store,
    find: "this.#closed || this.#value !== next",
    replace: "this.#closed",
  },
  {
    describes: "a listener of a value hears of its details too",
    file: store,
    find: "          if (Object.is(next, current)) {\n            return;\n          }\n",
    replace: "",
  },
  {
    describes: "a listener hears after the end",
    file: store,
    find: "    this.#closed = true;\n    this.#listeners.clear();",
    replace: "",
  },
  {
    describes: "all values are the old ones after a change",
    file: values,
    find: "    this.#isCurrent = false;\n",
    replace: "",
  },
  {
    describes: "two values that differ deep inside are equal",
    file: json,
    find: "    if (!isJsonEqual(Reflect.get(left, key), Reflect.get(right, key))) {\n      return false;\n    }\n",
    replace: "",
  },
  {
    describes: "a value can be changed by whoever reads it",
    file: json,
    find: "    return deepFreeze(JSON.parse(text));",
    replace: "    return JSON.parse(text);",
  },
  {
    describes: "NaN becomes null",
    file: json,
    find: "JSON.stringify(input, rejectNonFinite)",
    replace: "JSON.stringify(input)",
  },
  {
    describes: "a schema that answers later is taken",
    file: flag,
    find: '    if ("then" in result) {',
    replace: '    if ("then" in result && false) {',
  },
  {
    describes: "two flags with one provider key are allowed",
    file: prism,
    find: "    if (providerKeys.has(providerKey)) {",
    replace: "    if (providerKeys.has(providerKey) && false) {",
  },
  {
    describes: "calls after the end are not refused",
    file: prism,
    find: '      throw new PrismError({ code: "DISPOSED" });',
    replace: '      return { phase: "IDLE" };',
  },
  {
    describes: "an adapter that is closed still says that something changed",
    file: adapter,
    find: "        if (disposal === undefined) {\n          observer.invalidate();\n        }",
    replace: "        observer.invalidate();",
  },
  {
    describes: "an adapter is closed twice",
    file: adapter,
    find: "        if (disposal !== undefined) {\n          return disposal;\n        }\n",
    replace: "",
  },
  {
    describes: "an identify that lands too late is never read for",
    file: "packages/core/src/internal/Connection.ts",
    find: "        if (this.#identity === identity && this.#isReadOverdue) {",
    replace: "        if (this.#identity === identity && false) {",
  },
  {
    describes: "a timeout of half a millisecond is allowed",
    file: "packages/core/src/Prism.ts",
    find: "timeout >= 1 &&",
    replace: "timeout > 0 &&",
  },
  {
    describes: "an end while the adapter opens is undone",
    file: "packages/core/src/Prism.ts",
    find: "    if (this.#state !== state) {",
    replace: "    if (false) {",
  },
  {
    describes: "an override is let in while the end is announced",
    file: "packages/core/src/Prism.ts",
    find: "    for (const record of this.#records.values()) {\n      record.close();\n    }\n\n    this.#status.set(DISPOSED_PRISM_STATUS)();",
    replace:
      "    this.#status.set(DISPOSED_PRISM_STATUS)();\n\n    for (const record of this.#records.values()) {\n      record.close();\n    }",
  },
  {
    describes: "an override is taken back after the end",
    file: "packages/core/src/internal/FlagRecord.ts",
    find: "this.#closed || this.#lease !== lease",
    replace: "this.#lease !== lease",
  },
  {
    describes: "a new listener of all values hears the batch it came in",
    file: "packages/core/src/internal/FlagValuesStore.ts",
    find: "          if (values === known) {\n            return;\n          }\n",
    replace: "",
  },
  {
    describes: "a schema that throws throws at the caller",
    file: "packages/core/src/flag.ts",
    find: '    throw createValidationError(\n      cause instanceof Error ? cause.message : "The flag schema failed.",\n      cause,\n    );',
    replace: "    throw cause;",
  },
  {
    describes: "the conformance suite does not look at read after the end",
    file: "packages/core/src/testing/testFlagAdapter.ts",
    find: '      await expect(\n        (async () => fixture.read(fixture.context))(),\n      ).rejects.toMatchObject({ code: "DISPOSED" });\n',
    replace: "",
  },
  {
    describes: "http asks for nothing",
    file: "packages/adapters/http/src/http.ts",
    find: "keys: flags.map((flag) => flag.key)",
    replace: "keys: []",
  },
  {
    describes: "http does not hand on the signal",
    file: "packages/adapters/http/src/http.ts",
    find: "keys: flags.map((flag) => flag.key), signal }",
    replace:
      "keys: flags.map((flag) => flag.key), signal: new AbortController().signal }",
  },
  {
    describes: "memory answers for flags it does not have",
    file: "packages/adapters/memory/src/memory.ts",
    find: "          if (!evaluated.has(key)) {\n            continue;\n          }\n",
    replace: "",
  },
  {
    describes: "memory does not look at the context",
    file: "packages/adapters/memory/src/memory.ts",
    find: "values(context)",
    replace: 'values(JSON.parse("{}"))',
  },
  {
    describes: "openfeature serves the fallback of the provider as its answer",
    file: "packages/adapters/openfeature/src/openFeature.ts",
    find: 'details.reason === "DEFAULT" || details.reason === "DISABLED"',
    replace: "false",
  },
  {
    describes:
      "openfeature serves the fallback for a default of the provider's own",
    file: "packages/adapters/openfeature/src/openFeature.ts",
    find: "    details.value === fallback\n",
    replace: "    true\n",
  },
  {
    describes: "openfeature calls a value missing that equals the fallback",
    file: "packages/adapters/openfeature/src/openFeature.ts",
    find: "    isDefaulted &&\n",
    replace: "",
  },
  {
    describes: "openfeature goes on listening after the end",
    file: "packages/adapters/openfeature/src/openFeature.ts",
    find: "            client.removeHandler(event, invalidate);\n",
    replace: "",
  },
  {
    describes:
      "openfeature-web serves the fallback of the provider as its answer",
    file: "packages/adapters/openfeature-web/src/openFeature.ts",
    find: 'details.reason === "DEFAULT" || details.reason === "DISABLED"',
    replace: "false",
  },
  {
    describes:
      "openfeature-web serves the fallback for a default of the provider's own",
    file: "packages/adapters/openfeature-web/src/openFeature.ts",
    find: "    details.value === fallback\n",
    replace: "    true\n",
  },
  {
    describes: "openfeature-web calls a value missing that equals the fallback",
    file: "packages/adapters/openfeature-web/src/openFeature.ts",
    find: "    isDefaulted &&\n",
    replace: "",
  },
  {
    describes: "openfeature-web goes on listening after the end",
    file: "packages/adapters/openfeature-web/src/openFeature.ts",
    find: "            client.removeHandler(event, invalidate);\n",
    replace: "",
  },
  {
    describes: "openfeature-web reads for a provider that could not switch",
    file: "packages/adapters/openfeature-web/src/openFeature.ts",
    find: "if (client.providerStatus !== ProviderStatus.ERROR) {",
    replace: "if (client.providerStatus !== ProviderStatus.ERROR || true) {",
  },
  {
    describes: "openfeature-web sets the context of everybody",
    file: "packages/adapters/openfeature-web/src/openFeature.ts",
    find: "  return OpenFeature.setContext(domain, context);",
    replace: "  return OpenFeature.setContext(context);",
  },
  {
    describes: "launchdarkly-web takes a failed switch for a good one",
    file: "packages/adapters/launchdarkly-web/src/launchdarkly.ts",
    find: 'if (result.status === "completed") {',
    replace: 'if (result.status !== "shed") {',
  },
  {
    describes: "launchdarkly-web goes on listening after the end",
    file: "packages/adapters/launchdarkly-web/src/launchdarkly.ts",
    find: '        dispose: () => {\n          client.off("change", invalidate);\n',
    replace: "        dispose: () => {\n",
  },
  {
    describes: "launchdarkly-react-native takes a failed switch for a good one",
    file: "packages/adapters/launchdarkly-react-native/src/launchdarkly.ts",
    find: 'if (result.status === "completed") {',
    replace: 'if (result.status !== "shed") {',
  },
  {
    describes: "launchdarkly-react-native goes on listening after the end",
    file: "packages/adapters/launchdarkly-react-native/src/launchdarkly.ts",
    find: 'stopLoaded();\n          client.off("change", invalidate);',
    replace: "stopLoaded();",
  },
  {
    describes: "launchdarkly-web forgets the hash",
    file: "packages/adapters/launchdarkly-web/src/launchdarkly.ts",
    find: "{ ...IDENTIFY_OPTIONS, hash: secureHash }",
    replace: "IDENTIFY_OPTIONS",
  },
  {
    describes: "launchdarkly-react-native refuses cached flags offline",
    file: "packages/adapters/launchdarkly-react-native/src/launchdarkly.ts",
    find: "            hasNewFlags = true;\n",
    replace: "",
  },
  {
    describes: "unleash serves the user before when a fetch fails",
    file: "packages/adapters/unleash/src/unleash.ts",
    find: "          if (error === undefined) {\n            return;\n          }\n",
    replace: "          return;\n",
  },
  {
    describes: "unleash serves the user before when a poll takes over",
    file: "packages/adapters/unleash/src/unleash.ts",
    find: "              await client.updateToggles();\n",
    replace: "",
  },
  {
    describes: "unleash fetches twice for each switch",
    file: "packages/adapters/unleash/src/unleash.ts",
    find: "if (updates === 0 && client",
    replace: "if (client",
  },
  {
    describes: "unleash serves a variant that is off",
    file: "packages/adapters/unleash/src/unleash.ts",
    find: "  if (!toggle.variant.enabled) {\n    return undefined;\n  }\n",
    replace: "",
  },
  {
    describes: "statsig takes a failed fetch for a good one",
    file: "packages/adapters/statsig/src/statsig.ts",
    find: "          if (success) {",
    replace: "          if (success || true) {",
  },
  {
    describes: "statsig serves null for a parameter that is not there",
    file: "packages/adapters/statsig/src/statsig.ts",
    find: "if (value === null && !hasParameter(result, resource.parameter)) {",
    replace: "if (value === undefined) {",
  },
  {
    describes: "statsig drops a parameter that is null",
    file: "packages/adapters/statsig/src/statsig.ts",
    find: "if (value === null && !hasParameter(result, resource.parameter)) {",
    replace: "if (value === null) {",
  },
  {
    describes: "posthog reads for a user that it does not know",
    file: "packages/adapters/posthog/src/posthog.ts",
    find: "        if (actual !== expected) {",
    replace: "        if (false) {",
  },
  {
    describes: "posthog finds flags that nobody made",
    file: "packages/adapters/posthog/src/posthog.ts",
    find: "  if (!client.featureFlags.getFlags().includes(resource.flag)) {",
    replace: "  if (false) {",
  },
  {
    describes: "configcat never loads for a lazy client",
    file: "packages/adapters/configcat/src/configcat.ts",
    find: "          await client.getAllKeysAsync();\n",
    replace: "",
  },
  {
    describes: "configcat evaluates for nobody",
    file: "packages/adapters/configcat/src/configcat.ts",
    find: "snapshot.getValueDetails(key, null, configcatUser)",
    replace: "snapshot.getValueDetails(key, null)",
  },
  {
    describes: "configcat goes on listening after the end",
    file: "packages/adapters/configcat/src/configcat.ts",
    find: '          client.off("configChanged", invalidate);\n',
    replace: "",
  },
  {
    describes: "growthbook serves what was evaluated for somebody else",
    file: "packages/adapters/growthbook/src/growthbook.ts",
    find: "client.isRemoteEval() &&",
    replace: "false &&",
  },
  {
    describes: "growthbook refuses whoever comes back offline",
    file: "packages/adapters/growthbook/src/growthbook.ts",
    find: "          key !== owner &&\n",
    replace: "",
  },
  {
    describes: "growthbook reads before it knows who it is",
    file: "packages/adapters/growthbook/src/growthbook.ts",
    find: "        await client.setAttributes(next);",
    replace: "        client.setAttributes({});",
  },
  {
    describes: "growthbook answers null for a blocked feature",
    file: "packages/adapters/growthbook/src/utils/constants/unansweredSources.ts",
    find: '  "prerequisite",\n',
    replace: "",
  },
  {
    describes: "simulcast refreshes on what is no change of flags",
    file: "packages/integrations/simulcast/src/simulcastUpdates.ts",
    find: "      if (!decode(publication)) {\n        return;\n      }\n",
    replace: "",
  },
  {
    describes: "simulcast misses what happened while it was away",
    file: "packages/integrations/simulcast/src/simulcastUpdates.ts",
    find: "      if (wasSubscribed || !subscribed) {",
    replace: "      if (wasSubscribed || subscribed) {",
  },
  {
    describes: "simulcast goes on after its context",
    file: "packages/integrations/simulcast/src/simulcastUpdates.ts",
    find: "      stopPublications();\n",
    replace: "",
  },
  {
    describes: "solid misses a change between the first read and the mount",
    file: "packages/solid/src/primitives/internal/useObservableValue.ts",
    find: "      if (isBehind) {",
    replace: "      if (isBehind && false) {",
  },
  {
    describes: "solid keeps a subscription after it is gone",
    file: "packages/solid/src/primitives/internal/useObservableValue.ts",
    find: "        active = false;\n        isSubscribed = false;\n        unsubscribe();",
    replace: "        isSubscribed = false;",
  },
  {
    describes: "solid finds a missing provider only when it reads",
    file: "packages/solid/src/primitives/internal/useObservableValue.ts",
    find: "  untrack(observable);\n",
    replace: "",
  },
  {
    describes: "vue shows the value from the setup",
    file: "packages/vue/src/composables/internal/useObservableValue.ts",
    find: "  return computed(() => {\n    toValue(version);\n\n    return observable().get();",
    replace:
      "  const shown = observable().get();\n\n  return computed(() => {\n    return toValue(version) === 0 ? shown : observable().get();",
  },
  {
    describes: "vue keeps a subscription after it is gone",
    file: "packages/vue/src/composables/internal/useObservableValue.ts",
    find: "          active = false;\n          unsubscribe();",
    replace: "",
  },
  {
    describes: "react renders for flags that nobody read",
    file: "packages/react/src/hooks/useFlags.ts",
    find: "        if (hasReadFlagChanged(previous, next, readKeys)) {",
    replace:
      "        if (hasReadFlagChanged(previous, next, readKeys) || true) {",
  },
  {
    describes: "react keeps the handle before after a new key",
    file: "packages/react/src/hooks/internal/useObservableValue.ts",
    find: "(listener: () => void) => observable.subscribe(listener),\n    [observable],",
    replace:
      "(listener: () => void) => observable.subscribe(listener),\n    [],",
  },
  {
    describes: "svelte keeps a subscription after it is gone",
    file: "packages/svelte/src/stores/internal/observableStore.ts",
    find: "        stop();\n        unsubscribe();",
    replace: "        stop();",
  },
  {
    describes: "svelte misses a change while it subscribes",
    file: "packages/svelte/src/stores/internal/observableStore.ts",
    find: "      update();\n\n      const stop",
    replace: "      const stop",
  },
  {
    describes: "the devtools let go of an override before the new one is there",
    file: "packages/devtools/src/internal/createInspector.ts",
    find: "    releases.set(flag.key, flag.handle.override(value));",
    replace:
      "    release(flag);\n    releases.set(flag.key, flag.handle.override(value));",
  },
  {
    describes: "the devtools validate twice",
    file: "packages/devtools/src/internal/createInspector.ts",
    find: "flag.handle.override(value)",
    replace: "flag.handle.override(flag.definition.validate(value))",
  },
  {
    describes: "check does not know a stale flag",
    file: "packages/check/src/postHogFlags.ts",
    find: '  if (status === "STALE") {\n    return "STALE";\n  }\n',
    replace: "",
  },
  {
    describes: "check reads one page",
    file: "packages/check/src/launchDarklyFlags.ts",
    find: "next: page._links.next?.href",
    replace: "next: undefined",
  },
  {
    describes: "check takes the key from https to http",
    file: "packages/check/src/internal/readAllPages.ts",
    find: "nextUrl.origin !== url.origin",
    replace: "nextUrl.host !== url.host",
  },
  {
    describes: "check takes the key to whoever a page names",
    file: "packages/check/src/internal/readAllPages.ts",
    find: "nextUrl.origin !== url.origin",
    replace: "false",
  },
  {
    describes: "check reads a page again and again",
    file: "packages/check/src/internal/readAllPages.ts",
    find: "    addresses.add(current.href);\n",
    replace: "",
  },
  {
    describes: "check says Invalid URL",
    file: "packages/check/src/internal/createApiUrl.ts",
    find: "    throw new PrismError({",
    replace: "    throw cause ?? new PrismError({",
  },
  {
    describes:
      "launchdarkly-react-native serves the user before while it is offline",
    file: "packages/adapters/launchdarkly-react-native/src/launchdarkly.ts",
    find: "              isOffline &&\n",
    replace: "              false &&\n",
  },
  {
    describes:
      "launchdarkly-react-native refuses somebody with equal flags offline",
    file: "packages/adapters/launchdarkly-react-native/src/launchdarkly.ts",
    find: "              !owners.isServed(next, flags) &&\n",
    replace: "",
  },
  {
    describes:
      "launchdarkly-react-native takes equal attributes for equal flags",
    file: "packages/adapters/launchdarkly-react-native/src/utils/createFlagOwners.ts",
    find: "        owner?.attributes === JSON.stringify(context) &&\n        owner.flags === describeFlags(flags)",
    replace: "        owner?.attributes === JSON.stringify(context)",
  },
  {
    describes: "launchdarkly-react-native serves the flags of an older plan",
    file: "packages/adapters/launchdarkly-react-native/src/utils/createFlagOwners.ts",
    find: "        owner !== undefined && owner.attributes !== JSON.stringify(context)",
    replace: "        false",
  },
  {
    describes:
      "launchdarkly-react-native never reads again when the app is back",
    file: "packages/adapters/launchdarkly-react-native/src/launchdarkly.ts",
    find: "              isStranded = true;\n",
    replace: "",
  },
  {
    describes: "launchdarkly-react-native leaves a listener for the connection",
    file: "packages/adapters/launchdarkly-react-native/src/launchdarkly.ts",
    find: "          stopLoaded();\n",
    replace: "",
  },
  {
    describes: "launchdarkly-react-native lets a listener stop the application",
    file: "packages/adapters/launchdarkly-react-native/src/launchdarkly.ts",
    find: "              pause.noticeFailure(key);\n",
    replace: "",
  },
  {
    describes: "growthbook lets a listener stop the application",
    file: "packages/adapters/growthbook/src/growthbook.ts",
    find: "            pause.noticeFailure(key);\n",
    replace: "",
  },
  {
    describes:
      "launchdarkly-react-native keeps somebody who tries again waiting for too long",
    file: "packages/adapters/launchdarkly-react-native/src/utils/createRetryPause.ts",
    find: "const PAUSE = 250;",
    replace: "const PAUSE = 1_000;",
  },
  {
    describes: "growthbook keeps somebody who tries again waiting for too long",
    file: "packages/adapters/growthbook/src/utils/createRetryPause.ts",
    find: "const PAUSE = 250;",
    replace: "const PAUSE = 1_000;",
  },
  {
    describes: "launchdarkly-react-native lets a first retry wait",
    file: "packages/adapters/launchdarkly-react-native/src/utils/createRetryPause.ts",
    find: "failed.times < 2",
    replace: "failed.times < 1",
  },
  {
    describes:
      "launchdarkly-react-native counts failures from before somebody was served",
    file: "packages/adapters/launchdarkly-react-native/src/launchdarkly.ts",
    find: "            pause.clear();\n            owners",
    replace: "            owners",
  },
  {
    describes: "growthbook lets a first retry wait",
    file: "packages/adapters/growthbook/src/utils/createRetryPause.ts",
    find: "failed.times < 2",
    replace: "failed.times < 1",
  },
  {
    describes: "growthbook counts failures from before somebody was served",
    file: "packages/adapters/growthbook/src/growthbook.ts",
    find: "          pause.clear();\n          owner =",
    replace: "          owner =",
  },
  {
    describes: "launchdarkly-react-native waits with a connection",
    file: "packages/adapters/launchdarkly-react-native/src/launchdarkly.ts",
    find: "if (isClientOffline(client)) {",
    replace: "if (client !== undefined) {",
  },
  {
    describes: "statsig serves the values of another workspace",
    file: "packages/adapters/statsig/src/utils/createValueOwners.ts",
    find: "        return owner === describeUser(user);",
    replace: "        return true;",
  },
  {
    describes: "statsig drops what it cached before a restart",
    file: "packages/adapters/statsig/src/utils/createValueOwners.ts",
    find: "      return hasId(user);",
    replace: "      return false;",
  },
  {
    describes: "statsig serves anybody's values to somebody without an id",
    file: "packages/adapters/statsig/src/utils/createValueOwners.ts",
    find: "      return hasId(user);",
    replace: "      return true;",
  },
  {
    describes: "statsig drops values that came with the page",
    file: "packages/adapters/statsig/src/utils/createValueOwners.ts",
    find: "        return isSamePerson(delivered, user);",
    replace: "        return false;",
  },
  {
    describes: "statsig serves the page's values to anybody",
    file: "packages/adapters/statsig/src/utils/createValueOwners.ts",
    find: "        return isSamePerson(delivered, user);",
    replace: "        return true;",
  },
  {
    describes: "statsig fails without a network that nobody wants",
    file: "packages/adapters/statsig/src/utils/createValueOwners.ts",
    find: "        return networkConfig?.preventAllNetworkTraffic === true;",
    replace: "        return false;",
  },
];
