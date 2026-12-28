import {
  ACTIONS,
  listOrders,
  MOMENTS,
  playOrder,
} from "src/laws/orders.fixture";
import type { Action, Ambush, Moment } from "src/laws/orders.fixture";
import { expect, test } from "vitest";

/*
 * Every short order of what an application can do, with one more action from inside of each callback
 * that Prism has. A listener that switches the person, or an `updates` that refreshes at once, calls
 * it while it works.
 *
 * Nothing here is computed the way Prism does it. It is looked at from outside: nobody sees what
 * belongs to somebody else, each call ends, the last thing that a listener heard is what is there, one
 * subscription of `updates` lives and it is the one of the person of now, and what was opened is closed.
 *
 * PRISM_DEPTH says how long the orders are. Each step more takes eight times longer.
 */
const DEPTH = Number(process.env.PRISM_DEPTH ?? "2");

const BEFORE: Action[] = ["start"];

// Something to find what the order has left behind.
const AFTER: Action[] = ["bob", "refresh"];

const getActions = (at: Moment) => {
  if (at === "nowhere") {
    return ACTIONS.slice(0, 1);
  }

  // A schema answers whether a value is right. It can ask for another read, and not change who it is for.
  if (at === "validate") {
    return ACTIONS.filter((action) =>
      ["refresh", "invalidate"].includes(action),
    );
  }

  // An adapter does not know who opens it, so it cannot start that again. It can invalidate.
  return at === "open"
    ? ACTIONS.filter((action) => action !== "start")
    : ACTIONS;
};

// Some callbacks run many times in one story, and the later ones are other places in the code.
const listAmbushes = (at: Moment): Ambush[] =>
  getActions(at).flatMap((then) =>
    (at === "nowhere" ? [0] : [0, 1, 2, 3]).map((skip) => ({ at, then, skip })),
  );

const findProblems = async (length: number, ambushes: Ambush[][]) => {
  const wrong = new Map<string, string>();
  let reached = 0;

  for (const order of listOrders(ACTIONS, length)) {
    const steps = [...BEFORE, ...order, ...AFTER];

    for (const together of ambushes) {
      const { problems, isSprung } = await playOrder(steps, together);

      const inside = together.map(
        ({ at, then, skip }) => `with ${then} inside of ${at}, number ${skip}`,
      );

      for (const problem of problems) {
        if (!wrong.has(problem)) {
          wrong.set(problem, [...steps, ...inside].join(", "));
        }
      }

      reached += Number(isSprung);
    }
  }

  return { wrong: Object.fromEntries(wrong), reached };
};

test.for(MOMENTS)(
  "every order holds, with one more action inside of: %s",
  { timeout: 1_800_000 },
  async (at) => {
    const { wrong, reached } = await findProblems(
      DEPTH,
      listAmbushes(at).map((ambush) => [ambush]),
    );

    expect(wrong).toEqual({});

    // A callback that nothing reaches would make all of this empty.
    if (at !== "nowhere") {
      expect(reached).toBeGreaterThan(0);
    }
  },
);

test.for(MOMENTS)(
  "a schema that asks for another read changes nothing about it: %s",
  { timeout: 1_800_000 },
  async (at) => {
    const { wrong, reached } = await findProblems(
      DEPTH - 1,
      listAmbushes(at).flatMap((ambush) =>
        [0, 1].map((skip): Ambush[] => [
          { at: "validate", then: "refresh", skip },
          ambush,
        ]),
      ),
    );

    expect(wrong).toEqual({});

    if (at !== "nowhere") {
      expect(reached).toBeGreaterThan(0);
    }
  },
);
