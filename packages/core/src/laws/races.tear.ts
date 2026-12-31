import { assert, choice, expect, host, test } from "@anomaly/tear/mbt";
import type { Choice } from "@anomaly/tear/mbt";
import { createFlagAdapter } from "src/createFlagAdapter";
import { flag } from "src/flag";
import { createDeferred } from "src/internal/createDeferred";
import type { Deferred } from "src/internal/createDeferred";
import { ManualTime } from "src/laws/ManualTime.fixture";
import { Prism } from "src/Prism";
import type { StandardSchema } from "src/types/StandardSchema";

/*
 * Who answers first. A provider has a user of its own, as the SDKs of LaunchDarkly or Statsig have, and
 * serves whoever that is. The switch to somebody else is slow, fails, or works after nobody waits for
 * it any more. A read takes its values when it is answered, and not when it was asked.
 *
 * Tear picks the order, and shortens what fails. What it checks is what stays true whatever the order
 * was: docs/context.md, "Stale responses never commit" and "Identify ordering", docs/runtime.md, "One
 * read at a time", docs/errors.md, "Timeouts", and docs/updates.md.
 */

type Person = "ada" | "bob";

type Which = "oldest" | "newest";

type Act =
  | { op: "become"; who: Person }
  | { op: "refresh" }
  | { op: "changed" }
  /** `quietly` is a switch that says nothing about new values, and `loudly` one that does, before it is over. */
  | { op: "switch"; how: "quietly" | "loudly" | "fails" }
  | { op: "read"; which: Which; how: "answers" | "fails" }
  | { op: "override" }
  | { op: "take back" }
  | { op: "pass"; ms: number }
  | { op: "dispose" };

const TIMEOUT = 1_000;
const NOBODY = "nobody";
const FORCED = "forced";

const text: StandardSchema<string> = {
  "~standard": {
    version: 1,
    vendor: "laws",
    validate: (value) =>
      typeof value === "string"
        ? { value }
        : { issues: [{ message: "refused" }] },
  },
};

/** A provider that knows one user, and has nothing for anybody else. */
const createProvider = () => {
  const listeners = new Set<() => void>();
  let switches: { who: Person; done: Deferred<void> }[] = [];
  let reads: Deferred<void>[] = [];
  let user: Person | null = null;
  let overlaps = 0;

  return {
    listeners,
    switchTo: (who: Person) => {
      const done = createDeferred<void>();

      overlaps += Number(switches.length > 0);
      switches = [...switches, { who, done }];

      return done.promise;
    },
    read: async () => {
      const done = createDeferred<void>();

      reads = [...reads, done];
      await done.promise;

      return { name: { value: user } };
    },
    changed: () => {
      for (const listener of listeners) {
        listener();
      }
    },
    answerSwitch: (how: "quietly" | "loudly" | "fails") => {
      const [first, ...rest] = switches;

      if (first === undefined) {
        return;
      }

      switches = rest;

      if (how === "fails") {
        first.done.reject(new Error("the switch failed"));

        return;
      }

      user = first.who;

      if (how === "loudly") {
        for (const listener of listeners) {
          listener();
        }
      }

      first.done.resolve();
    },
    answerRead: (which: Which, how: "answers" | "fails") => {
      const read = reads.at(which === "oldest" ? 0 : -1);

      if (read === undefined) {
        return;
      }

      reads = reads.filter((one) => one !== read);

      if (how === "fails") {
        read.reject(new Error("the read failed"));
      } else {
        read.resolve();
      }
    },
    observe: () => ({ overlaps, isSwitching: switches.length > 0 }),
  };
};

type Call = { op: string; since: number; person: number; isOver: boolean };

const createApp = () => {
  const time = new ManualTime();

  time.install();

  const provider = createProvider();
  const problems = new Set<string>();
  const calls: Call[] = [];
  const live = new Set<number>();
  let who: Person = "ada";
  let person = 0;
  let isForced = false;
  let isDisposed = false;
  let disposedAt = 0;
  let isLate = false;
  let releases = 0;
  let subscriptions = 0;

  let release = () => {};

  const prism = new Prism({
    flags: { name: flag(text, { fallback: NOBODY }) },
    adapter: createFlagAdapter<{ id: Person; person: number }>({
      name: "races",
      open: ({ invalidate }) => {
        provider.listeners.add(invalidate);

        return {
          identify: ({ id }) => provider.switchTo(id),
          read: () => provider.read(),
          dispose: () => {
            releases += 1;

            if (
              provider.observe().isSwitching &&
              time.now - disposedAt < TIMEOUT
            ) {
              problems.add("it was released halfway through a switch");
            }

            provider.listeners.delete(invalidate);
          },
        };
      },
    }),
    updates: ({ person: number }) => {
      subscriptions += 1;
      live.add(number);

      return () => {
        live.delete(number);
      };
    },
    timeout: TIMEOUT,
  });

  const name = prism.flag("name");

  // Every value that anybody could have seen, in the very moment.
  const look = () => {
    const value = name.get();
    const { state } = prism.status.get();

    if (isDisposed) {
      return;
    }

    if (value !== who && value !== NOBODY && !(isForced && value === FORCED)) {
      problems.add(`${who} saw ${value}`);
    }

    if (state === "ready" && value === NOBODY) {
      problems.add("ready, and the flags are nobody's");
    }

    if (state === "loading" && value !== NOBODY && !isForced) {
      problems.add("loading, and there are flags already");
    }
  };

  name.subscribe(look);
  prism.values.subscribe(look);
  prism.status.subscribe(look);

  const follow = (op: string, promise: Promise<void>) => {
    const call = { op, since: time.now, person, isOver: false };

    calls.push(call);

    const finish = () => {
      call.isOver = true;
    };

    promise.then(finish, finish);
  };

  const actions = {
    become: (next: Person) => {
      if (!isDisposed && next !== who) {
        who = next;
        person += 1;
        isForced = false;
      }

      follow("context", prism.context({ id: next, person }));
    },
    dispose: () => {
      if (!isDisposed) {
        disposedAt = time.now;
      }

      isDisposed = true;
      follow("dispose", prism.dispose());
    },
  };

  const perform = (act: Act) => {
    if (act.op === "become") {
      actions.become(act.who);
    } else if (act.op === "refresh") {
      follow("refresh", prism.refresh());
    } else if (act.op === "changed") {
      provider.changed();
    } else if (act.op === "switch") {
      if (provider.observe().isSwitching && time.waiting === 0) {
        isLate = true;
      }

      provider.answerSwitch(act.how);
    } else if (act.op === "read") {
      provider.answerRead(act.which, act.how);
    } else if (act.op === "override") {
      if (!isDisposed) {
        isForced = true;
        release = name.override(FORCED);
      }
    } else if (act.op === "take back") {
      isForced = false;
      release();
    } else if (act.op === "pass") {
      time.pass(act.ms);
    } else {
      actions.dispose();
    }
  };

  follow("start", prism.start({ context: { id: who, person } }));

  return {
    act: async (act: Act) => {
      try {
        perform(act);
      } catch (error) {
        problems.add(`${act.op} threw ${String(error)}`);
      }

      look();

      // An answer needs a few turns until it is on the flags.
      for (let turn = 0; turn < 20; turn += 1) {
        await Promise.resolve();
        look();
      }
    },
    close: () => {
      actions.dispose();
      time.restore();
    },
    observe: () => ({
      problems: [...problems],
      state: prism.status.get().state,
      value: name.get(),
      error: prism.status.get().error?.code ?? null,
      waiting: calls
        .filter(({ isOver }) => !isOver)
        .map((call) => ({ ...call })),
      person,
      live: [...live],
      subscriptions,
      releases,
      isDisposed,
      endedFor: isDisposed ? time.now - disposedAt : 0,
      isForced,
      isLate,
      now: time.now,
      timers: time.waiting,
      ...provider.observe(),
    }),
  };
};

type App = ReturnType<typeof createApp>;

const application = host<App, Act, null, ReturnType<App["observe"]>>({
  open: () => createApp(),
  act: async (app, act) => {
    await app.act(act);

    return null;
  },
  observe: (app) => app.observe(),
  close: (app) => app.close(),
});

const CHOICES: Choice<Act>[] = [
  choice<Act>({ op: "become", who: "ada" }, 8),
  choice<Act>({ op: "become", who: "bob" }, 8),
  choice<Act>({ op: "refresh" }, 10),
  choice<Act>({ op: "changed" }, 6),
  choice<Act>({ op: "switch", how: "quietly" }, 14),
  choice<Act>({ op: "switch", how: "loudly" }, 8),
  choice<Act>({ op: "switch", how: "fails" }, 6),
  choice<Act>({ op: "read", which: "oldest", how: "answers" }, 8),
  choice<Act>({ op: "read", which: "newest", how: "answers" }, 18),
  choice<Act>({ op: "read", which: "newest", how: "fails" }, 4),
  choice<Act>({ op: "override" }, 3),
  choice<Act>({ op: "take back" }, 3),
  choice<Act>({ op: "pass", ms: 1 }, 5),
  choice<Act>({ op: "pass", ms: TIMEOUT - 1 }, 5),
  choice<Act>({ op: "pass", ms: TIMEOUT }, 5),
  choice<Act>({ op: "dispose" }, 1),
];

export default test<Act, undefined, { application: typeof application }>({
  id: "who-is-it-now",
  description:
    "A provider with a user of its own, slow and failed switches to somebody else, late answers and timeouts, in any order: nobody sees the flags of somebody else, ready means theirs, each call ends in time, and one subscription lives.",
  maxSteps: 40,
  hosts: { application },
  cover: {
    "bob has his flags": 10,
    "a read ran out of time": 10,
    "a switch failed": 5,
    "a switch worked after nobody waited": 2,
    "it ended halfway through a switch": 1,
    // About 2 in 100. A limit near that is missed by bad luck in a run of 300.
    "the end stopped waiting for a switch": 0.1,
  },
  choices: () => CHOICES,
  act: ({ hosts }, act) => {
    hosts.application.send(act);
  },
  check: (world) => {
    const seen = world.snapshots.application;

    if (seen.value === "bob" && seen.state === "ready") {
      world.collect("bob has his flags");
    }

    if (seen.error === "TIMEOUT") {
      world.collect("a read ran out of time");
    }

    if (seen.error === "EVALUATION_FAILED") {
      world.collect("a switch failed");
    }

    if (seen.isLate) {
      world.collect("a switch worked after nobody waited");
    }

    if (seen.isDisposed && seen.isSwitching) {
      world.collect("it ended halfway through a switch");
    }

    if (seen.isSwitching && seen.endedFor >= TIMEOUT) {
      world.collect("the end stopped waiting for a switch");
    }

    expect(seen.problems, "nobody sees what is somebody else's").toEqual([]);
    assert(seen.overlaps === 0, "the provider is switched once at a time");

    const { waiting, isDisposed, isSwitching, endedFor, now } = seen;
    const others = waiting.filter(({ op }) => op !== "dispose");

    // One read can run already, and then the next one has its own time.
    assert(
      others.every(({ since }) => now - since < TIMEOUT * 2),
      "each call ends in time",
    );
    assert(
      others.every(({ person }) => person === seen.person),
      "nobody waits for somebody who is gone",
    );
    assert(others.length === 0 || seen.timers > 0, "something ends what waits");
    assert(!isDisposed || others.length === 0, "the end settles everything");

    const isHeld = isSwitching && endedFor < TIMEOUT;

    assert(
      isHeld || waiting.length === others.length,
      "the end waits for nothing but a switch, and not for ever",
    );
    expect(seen.live, "one subscription lives, of the person of now").toEqual(
      isDisposed ? [] : [seen.person],
    );
    assert(
      seen.releases === Number(isDisposed && !isHeld),
      "the adapter is released once, after the last switch or a timeout",
    );
  },
});
