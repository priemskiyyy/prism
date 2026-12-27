import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import fc from "fast-check";
import { playStory } from "src/laws/playStory";
import { foldStory, TIMEOUT } from "src/laws/truth/foldStory";
import type { Moment } from "src/laws/types/Moment";
import type { Answer, Person, Step } from "src/laws/types/Step";
import { afterEach, beforeEach, vi } from "vitest";

/*
 * Who it is now, and the last answer that was asked for this person.
 *
 *   start ada, identify, read             // -> ada's flags, and `ready`
 *   ..., context bob                      // -> the fallbacks at once, and nothing of ada any more
 *   ..., context bob, read (ada's)        // -> ada's answer comes late and is nobody's
 *   ..., identify fails, refresh          // -> the switch is tried again before anything is read
 *   ..., refresh, refresh, refresh        // -> one read runs, one waits, and everybody hears its end
 *   ..., a read of a second               // -> TIMEOUT, the values stay, and its answer is dropped
 *   override, context bob                 // -> the override is gone
 *
 * How the oracle knows: `foldStory` walks through the story once and keeps lists. It is compared
 * after each step, so a wrong moment is found and not only a wrong end.
 *
 * Not here: calls from inside of callbacks (orders.test.ts), and `updates` and a switch at the very
 * same moment as an answer (races.tear.ts).
 */
const LAWS = {
  flags:
    "a flag shows the last answer that was asked for the person of now, an override above it, and the fallback before that",
  status:
    "`loading` until the person of now has an answer, `ready` when the flags are theirs, and `error` after a read that failed",
  calls:
    "each call ends when a read that it could wait for ends, when its person is gone, or when the runtime is",
  asked:
    "the provider is switched to each person before it is read for them, one thing at a time",
  heard: "a listener hears of each change once, after the whole batch is there",
  released:
    "the adapter is released once: after the last switch, or a timeout after the end when the provider never answers it",
};

const HISTORY_LENGTH = 24;

const personArbitrary = fc.constantFrom<Person[]>("ada", "bob", "cleo");

const whichArbitrary = fc.constantFrom<("oldest" | "newest")[]>(
  "newest",
  "newest",
  "oldest",
);

const answerArbitrary = fc.constantFrom<Answer[]>(
  "theirs",
  "theirs",
  "another",
  "refused",
  "broken",
  "missing",
  "fails",
);

const stepArbitrary: fc.Arbitrary<Step> = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.record({ op: fc.constant("start"), who: personArbitrary }),
  },
  {
    weight: 6,
    arbitrary: fc.record({ op: fc.constant("context"), who: personArbitrary }),
  },
  { weight: 5, arbitrary: fc.record({ op: fc.constant("refresh") }) },
  { weight: 3, arbitrary: fc.record({ op: fc.constant("invalidate") }) },
  {
    weight: 10,
    arbitrary: fc.record({
      op: fc.constant("identify"),
      how: fc.constantFrom("settles", "settles", "settles", "fails"),
    }),
  },
  {
    weight: 12,
    arbitrary: fc.record({
      op: fc.constant("read"),
      which: whichArbitrary,
      how: answerArbitrary,
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      op: fc.constant("override"),
      value: fc.constantFrom("forced", "nobody", "ada"),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      op: fc.constant("release"),
      which: fc.constantFrom("first", "last"),
    }),
  },
  {
    weight: 4,
    arbitrary: fc.record({
      op: fc.constant("wait"),
      // One before, at, and long after the limit.
      ms: fc.constantFrom(1, TIMEOUT - 1, TIMEOUT, TIMEOUT * 3),
    }),
  },
  { weight: 1, arbitrary: fc.record({ op: fc.constant("dispose") }) },
);

const start: Step = { op: "start", who: "ada" };
const bob: Step = { op: "context", who: "bob" };
const refresh: Step = { op: "refresh" };
const switched: Step = { op: "identify", how: "settles" };

const read = (how: Answer = "theirs", which: "oldest" | "newest" = "newest") =>
  ({ op: "read", which, how }) satisfies Step;

// Left to luck, one story in a hundred gets to the point where somebody has their flags.
const BEGINNINGS: Step[][] = [
  [],
  [start],
  [start, switched],
  [start, switched, read()],
  [start, switched, read()],
  [start, switched, read()],
];

const isStory = (value: unknown): value is Step[] => Array.isArray(value);

const storyArbitrary = fc
  .tuple(
    fc.nat({ max: BEGINNINGS.length - 1 }),
    fc.array(stepArbitrary, { maxLength: HISTORY_LENGTH, size: "max" }),
  )
  .map(
    ([beginning, rest]) => [...(BEGINNINGS[beginning] ?? []), ...rest],
    // What fails is shortened as a story without a beginning.
    (story): [number, Step[]] => {
      if (!isStory(story)) {
        throw new Error("This is no story.");
      }

      return [0, story];
    },
  );

const append =
  (...story: Step[]) =>
  (generated: Step[]) => [
    ...generated
      // An override from before the start would hide what the story is about.
      .filter(({ op }) => op === "release" || op === "wait")
      .slice(0, HISTORY_LENGTH - story.length),
    ...story,
  ];

const STATES: { name: string; isReached: (moment: Moment) => boolean }[] = [
  { name: "theirs", isReached: ({ name }) => name === "ada resolved" },
  { name: "refused", isReached: ({ name }) => name.endsWith("VALIDATION") },
  { name: "missing", isReached: ({ name }) => name.endsWith("missing") },
  { name: "overridden", isReached: ({ name }) => name.endsWith("override") },
  {
    name: "too late",
    isReached: ({ status }) => status.startsWith("error TIMEOUT"),
  },
  {
    name: "the switch failed",
    isReached: ({ status }) => status.startsWith("error FORBIDDEN"),
  },
  {
    name: "values survive a failure",
    isReached: ({ name, status }) =>
      name.endsWith("resolved") && status.startsWith("error"),
  },
  {
    name: "given up",
    isReached: ({ asked }) => asked.some((text) => text.endsWith("aborted")),
  },
  {
    name: "gone with its waiters",
    isReached: ({ calls }) => calls.some((call) => call.endsWith("=DISPOSED")),
  },
  {
    name: "released",
    isReached: ({ released }) => released === 1,
  },
];

type Trace = Iterable<Observation, unknown, unknown>;

const ASPECTS = [
  { name: "flags", pick: ({ name, limit }: Moment) => [name, limit] },
  { name: "status", pick: ({ status }: Moment) => status },
  { name: "calls", pick: ({ calls }: Moment) => calls },
  { name: "asked", pick: ({ asked }: Moment) => asked },
  { name: "heard", pick: ({ heard, batches }: Moment) => [heard, batches] },
  { name: "released", pick: ({ released }: Moment) => released },
] satisfies { name: keyof typeof LAWS; pick: (moment: Moment) => unknown }[];

/** Changes the last text in which `from` stands, as if Prism had said something else. */
const rewrite = (
  trace: Trace,
  { of, from, to }: { of: keyof typeof LAWS; from: string; to: string },
) => {
  const observations = [...trace];

  const at = observations
    .map(
      ({ value }, index) =>
        ASPECTS[index % ASPECTS.length]?.name === of &&
        JSON.stringify(value).includes(from),
    )
    .lastIndexOf(true);

  if (at === -1) {
    return undefined;
  }

  return observations.map((observation, index) => {
    if (index !== at) {
      return observation;
    }

    const text = JSON.stringify(observation.value).replace(from, to);
    const value: unknown = JSON.parse(text);

    return { ...observation, value };
  });
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

oracleProperty({
  id: "prism/person",
  law: {
    statement: `${Object.values(LAWS).join(". ")}.`,
    authority:
      "docs/context.md, docs/runtime.md, docs/overrides.md, docs/details.md and docs/errors.md",
    limits: "One thing happens after the other.",
  },
  owns: [
    "src/Prism.ts",
    "src/internal/Connection.ts",
    "src/internal/FlagRecord.ts",
    "src/internal/FlagValuesStore.ts",
    "src/internal/ValueStore.ts",
  ],
  histories: {
    arbitrary: storyArbitrary,
    runs: 300,
    fixedSeeds: [20_261_226],
    states: STATES.map(({ name }) => name),
    constructed: [
      {
        name: "ada's answer comes after bob",
        enters: ["theirs", "given up"],
        build: append(
          start,
          switched,
          read(),
          refresh,
          bob,
          switched,
          read("theirs", "oldest"),
          read("missing"),
        ),
      },
      {
        name: "bob cannot be switched to, and then he can",
        enters: ["the switch failed", "missing"],
        build: append(
          start,
          switched,
          read("missing"),
          bob,
          { op: "identify", how: "fails" },
          refresh,
          switched,
          read(),
        ),
      },
      {
        name: "an answer is too late",
        enters: ["too late", "values survive a failure"],
        build: append(
          start,
          switched,
          read(),
          refresh,
          refresh,
          { op: "wait", ms: TIMEOUT },
          read("another", "oldest"),
          read("fails"),
        ),
      },
      {
        name: "an override ends with its person",
        enters: ["overridden", "refused"],
        build: append(
          start,
          switched,
          read("refused"),
          { op: "override", value: "forced" },
          bob,
          { op: "release", which: "last" },
        ),
      },
      {
        name: "the provider never answers, and the end comes",
        enters: ["gone with its waiters", "released"],
        build: append(
          start,
          bob,
          { op: "dispose" },
          { op: "wait", ms: TIMEOUT - 1 },
          { op: "wait", ms: 1 },
          switched,
          { op: "wait", ms: TIMEOUT },
        ),
      },
      {
        name: "the end comes halfway",
        enters: ["gone with its waiters", "released"],
        build: append(
          start,
          switched,
          read(),
          bob,
          refresh,
          { op: "dispose" },
          switched,
          refresh,
        ),
      },
    ],
  },
  resolve: (steps) => steps,
  model: foldStory,
  reached: (_steps, _trace, moments) =>
    STATES.filter(({ isReached }) => moments.some(isReached)).map(
      ({ name }) => name,
    ),
  driver: async (steps, observe) => {
    const moments = await playStory({
      steps,
      passTime: (ms) => vi.advanceTimersByTimeAsync(ms),
    });

    for (const moment of moments) {
      for (const { name, pick } of ASPECTS) {
        observe(name, pick(moment));
      }
    }
  },
  check: (_steps, trace, moments) => {
    const seen = [...trace];

    for (const [at, moment] of moments.entries()) {
      for (const [index, { name, pick }] of ASPECTS.entries()) {
        const verdict = differs(
          `${name} ${at}`,
          LAWS[name],
          seen[at * ASPECTS.length + index]?.value ?? "nothing",
          pick(moment),
        );

        if (verdict !== undefined) {
          return verdict;
        }
      }
    }

    return pass;
  },
  calibrations: [
    {
      name: "bob sees what ada had",
      law: LAWS.flags,
      history: { constructed: "ada's answer comes after bob" },
      corrupt: (trace) =>
        rewrite(trace, {
          of: "flags",
          from: "nobody pending",
          to: "ada resolved",
        }),
    },
    {
      name: "a failed switch says ready",
      law: LAWS.status,
      history: { constructed: "bob cannot be switched to, and then he can" },
      corrupt: (trace) =>
        rewrite(trace, { of: "status", from: "error FORBIDDEN", to: "ready" }),
    },
    {
      name: "a call waits for ever",
      law: LAWS.calls,
      history: { constructed: "an answer is too late" },
      corrupt: (trace) =>
        rewrite(trace, { of: "calls", from: "=TIMEOUT", to: "=waiting" }),
    },
    {
      name: "bob is read before the switch to him",
      law: LAWS.asked,
      history: { constructed: "ada's answer comes after bob" },
      corrupt: (trace) =>
        rewrite(trace, {
          of: "asked",
          from: '"identify bob","read bob"',
          to: '"read bob","identify bob"',
        }),
    },
    {
      name: "a change is heard twice",
      law: LAWS.heard,
      history: { constructed: "an answer is too late" },
      corrupt: (trace) =>
        rewrite(trace, { of: "heard", from: '"ada"', to: '"ada","ada"' }),
    },
    {
      name: "it is released twice",
      law: LAWS.released,
      history: { constructed: "the end comes halfway" },
      corrupt: (trace) =>
        rewrite(trace, { of: "released", from: "1", to: "2" }),
    },
  ],
});
