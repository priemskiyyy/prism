import { createFlagAdapter } from "src/createFlagAdapter";
import { flag } from "src/flag";
import { Prism } from "src/Prism";
import type { StandardSchema } from "src/types/StandardSchema";

type Person = "ada" | "bob";

export type Action =
  | "start"
  | "ada"
  | "bob"
  | "refresh"
  | "invalidate"
  | "override"
  | "release"
  | "dispose";

/** Where the code of an application or of a provider runs while Prism is at work. */
export type Moment =
  | "nowhere"
  | "open"
  | "identify"
  | "read"
  | "close"
  | "validate"
  | "updates"
  | "stop updates"
  | "value"
  | "details"
  | "values"
  | "status";

export const ACTIONS: Action[] = [
  "start",
  "ada",
  "bob",
  "refresh",
  "invalidate",
  "override",
  "release",
  "dispose",
];

export const MOMENTS: Moment[] = [
  "nowhere",
  "open",
  "identify",
  "read",
  "close",
  "validate",
  "updates",
  "stop updates",
  "value",
  "details",
  "values",
  "status",
];

export function* listOrders<TValue>(
  values: TValue[],
  length: number,
): Generator<TValue[], void, void> {
  if (length === 0) {
    yield [];

    return;
  }

  for (const order of listOrders(values, length - 1)) {
    for (const value of values) {
      yield [...order, value];
    }
  }
}

/** `skip` is how often the moment passes before the action is taken. */
export type Ambush = { at: Moment; then: Action; skip: number };

const FORCED = "forced";
const NOBODY = "nobody";

const settle = async () => {
  for (let turn = 0; turn < 40; turn += 1) {
    await Promise.resolve();
  }
};

/**
 * One Prism over a provider that answers at once with whom it was switched to. Each of `ambushes` runs one
 * more action from inside of a callback, and what is wrong is written down as it is seen.
 */
export const playOrder = async (steps: Action[], ambushes: Ambush[]) => {
  const problems = new Set<string>();
  const calls: { action: Action; isOver: boolean }[] = [];
  const subscriptions: { who: Person; stops: number }[] = [];
  let waiting = ambushes;
  let who: Person | null = null;
  let isDisposed = false;
  let isForced = false;
  let sessions = 0;
  let closed = 0;
  let served: Person | null = null;

  let invalidate = () => {};

  let release: { stop: () => void; number: number } | null = null;
  let overrides = 0;
  let isBuilt = false;
  let isOpening = false;
  let heard = { value: NOBODY, details: NOBODY, values: NOBODY };

  const spring = (at: Moment) => {
    // Flags are declared before there is a runtime that could be called.
    if (!isBuilt) {
      return;
    }

    const ambush = waiting.find((one) => one.at === at);

    if (ambush === undefined) {
      return;
    }

    const others = waiting.filter((one) => one !== ambush);

    if (ambush.skip > 0) {
      waiting = [...others, { ...ambush, skip: ambush.skip - 1 }];

      return;
    }

    waiting = others;
    perform(ambush.then);
  };

  const schema: StandardSchema<string> = {
    "~standard": {
      version: 1,
      vendor: "laws",
      validate: (value) => {
        spring("validate");

        return typeof value === "string"
          ? { value }
          : { issues: [{ message: "refused" }] };
      },
    },
  };

  const adapter = createFlagAdapter<{ id: Person }>({
    name: "orders",
    open: (observer) => {
      sessions += 1;
      invalidate = observer.invalidate;
      isOpening = true;
      spring("open");
      isOpening = false;

      return {
        identify: ({ id }) => {
          served = id;
          spring("identify");
        },
        read: ({ context, signal }) => {
          if (served !== context.id && !signal.aborted) {
            problems.add("somebody was read before the switch to them");
          }

          const answer = { name: { value: served } };

          spring("read");

          return answer;
        },
        dispose: () => {
          closed += 1;
          spring("close");
        },
      };
    },
  });

  const prism = new Prism({
    flags: { name: flag(schema, { fallback: NOBODY }) },
    adapter,
    updates: ({ id }) => {
      const subscription = { who: id, stops: 0 };

      subscriptions.push(subscription);
      spring("updates");

      return () => {
        subscription.stops += 1;
        spring("stop updates");
      };
    },
  });

  const name = prism.flag("name");

  isBuilt = true;

  const look = (value: string) => {
    const isTheirs = value === who || value === NOBODY;

    // What was there at the end stays there.
    if (!isTheirs && !(isForced && value === FORCED) && !isDisposed) {
      problems.add(`${String(who)} saw ${value}`);
    }

    if (prism.status.get().state === "ready" && value === NOBODY) {
      problems.add("ready, and the flags are nobody's");
    }
  };

  const follow = (action: Action, promise: Promise<void>) => {
    const call = { action, isOver: false };

    calls.push(call);

    const finish = () => {
      call.isOver = true;
    };

    promise.then(finish, finish);
  };

  const become = (action: "ada" | "bob") => {
    // Before the start there is nobody to become.
    if (sessions > 0 && !isOpening && !isDisposed) {
      isForced = isForced && who === action;
      who = action;
    }

    follow(action, prism.context({ id: action }));
  };

  const actions: Record<Action, () => void> = {
    start: () => {
      if (!isDisposed) {
        isForced = isForced && (who === null || who === "ada");
        who = "ada";
      }

      follow("start", prism.start({ context: { id: "ada" } }));
    },
    ada: () => become("ada"),
    bob: () => become("bob"),
    refresh: () => follow("refresh", prism.refresh()),
    invalidate: () => invalidate(),
    override: () => {
      if (isDisposed) {
        return;
      }

      overrides += 1;

      const number = overrides;

      isForced = true;
      release = { stop: name.override(FORCED), number };
    },
    release: () => {
      // A listener hears of an override before `override` has given anything back.
      if (release === null) {
        return;
      }

      // One that a newer one has replaced takes nothing back.
      isForced = isForced && release.number !== overrides;
      release.stop();
    },
    dispose: () => {
      isDisposed = true;
      follow("dispose", prism.dispose());
    },
  };

  const perform = (action: Action) => {
    try {
      actions[action]();
    } catch (error) {
      problems.add(`${action} threw ${String(error)}`);
    }
  };

  name.subscribe((value) => {
    heard = { ...heard, value };
    look(value);
    spring("value");
  });
  name.details.subscribe(({ value }) => {
    heard = { ...heard, details: value };
    look(value);
    spring("details");
  });
  prism.values.subscribe((values) => {
    heard = { ...heard, values: values.name };
    look(values.name);
    spring("values");
  });
  prism.status.subscribe(() => {
    look(name.get());
    spring("status");
  });

  for (const step of steps) {
    perform(step);
    look(name.get());
    await settle();
    look(name.get());
  }

  const last = { value: name.get(), state: prism.status.get().state };

  if (!isDisposed) {
    for (const [listener, value] of Object.entries(heard)) {
      if (value !== last.value) {
        problems.add(`a listener of ${listener} heard ${value} last`);
      }
    }

    const live = subscriptions.filter(({ stops }) => stops === 0);

    if (live.length !== 1 || live[0]?.who !== who) {
      problems.add(
        `${String(who)} has updates of ${live.map((one) => one.who).join(" and ") || "nobody"}`,
      );
    }

    if (last.state !== "ready" || (!isForced && last.value !== who)) {
      problems.add(`it ended as ${last.state} with ${last.value}`);
    }
  }

  perform("dispose");
  await settle();

  const open = calls.find(({ isOver }) => !isOver);

  if (open !== undefined) {
    problems.add(`${open.action} never ends`);
  }

  if (subscriptions.some(({ stops }) => stops !== 1)) {
    problems.add("updates were not stopped once");
  }

  if (closed !== sessions) {
    problems.add(`${sessions} sessions were opened and ${closed} closed`);
  }

  return { problems: [...problems], isSprung: waiting.length === 0 };
};
