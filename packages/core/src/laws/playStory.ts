import { flag } from "src/flag";
import { TIMEOUT } from "src/laws/truth/foldStory";
import type { Moment } from "src/laws/types/Moment";
import type { Answer, Person, Step } from "src/laws/types/Step";
import { createMockAdapter } from "src/mock";
import type { MockRead } from "src/mock";
import { Prism } from "src/Prism";
import { PrismError } from "src/PrismError";
import type { Evaluations } from "src/types/Evaluations";
import type { StandardSchema } from "src/types/StandardSchema";

type Context = { id: Person };

const createSchema = <T>(
  accepts: (value: unknown) => value is T,
): StandardSchema<T> => ({
  "~standard": {
    version: 1,
    vendor: "laws",
    validate: (value) =>
      accepts(value) ? { value } : { issues: [{ message: "refused" }] },
  },
});

const name = createSchema((value) => typeof value === "string");
const limit = createSchema((value) => typeof value === "number");

const getEvaluations = (who: Person, how: Answer): Evaluations => {
  const max = { value: 2 };

  const names: Record<Answer, Evaluations> = {
    theirs: { name: { value: who } },
    another: { name: { value: `${who}!` } },
    refused: { name: { value: 7 } },
    broken: { name: { error: new Error("no") } },
    missing: {},
    fails: {},
  };

  return { ...names[how], "max-limit": max };
};

const getEnd = (error: unknown) =>
  error instanceof PrismError ? error.code : `a stranger: ${String(error)}`;

type StoryOptions = {
  steps: Step[];
  /** Lets the time pass, and everything that waits for a turn have it. */
  passTime: (ms: number) => Promise<unknown>;
};

/** Plays a story with a real Prism, and writes down what can be seen after each step. */
export const playStory = async ({ steps, passTime }: StoryOptions) => {
  const adapter = createMockAdapter<Context>({
    manualReads: true,
    manualIdentifies: true,
  });

  const { controller } = adapter;

  const prism = new Prism({
    flags: {
      name: flag(name, { fallback: "nobody" }),
      limit: flag(limit, { fallback: 1, key: "max-limit" }),
    },
    adapter,
    timeout: TIMEOUT,
  });

  const calls: { op: string; ended: string }[] = [];
  const heard: string[] = [];
  const batches: string[] = [];
  const releases: (() => void)[] = [];
  // Reads and identifies are two lists at the mock, and one order here.
  const asked: (() => string)[] = [];
  const moments: Moment[] = [];
  const seen = { reads: 0, identifies: 0 };
  // Whether a read was given up while it still waited.
  const open = new Set<MockRead<Context>>();

  prism.flag("name").subscribe((value) => {
    heard.push(value);
  });
  prism.values.subscribe((all) => {
    batches.push(`${all.name} ${all.limit}`);
  });

  const follow = (op: string, promise: Promise<void>) => {
    const call = { op, ended: "waiting" };

    calls.push(call);
    promise.then(
      () => {
        call.ended = "done";
      },
      (error: unknown) => {
        call.ended = getEnd(error);
      },
    );
  };

  const readAsked = () => {
    for (const identify of controller.identifies.slice(seen.identifies)) {
      asked.push(() => `identify ${identify.context.id}`);
    }

    seen.identifies = controller.identifies.length;

    for (const read of controller.reads.slice(seen.reads)) {
      let isGivenUp = false;

      open.add(read);
      asked.push(() => {
        // An answer to a read that is over is no longer interesting, and neither is its signal.
        isGivenUp =
          isGivenUp || (open.has(read) && read.request.signal.aborted);

        return `read ${read.request.context.id}${isGivenUp ? ", aborted" : ""}`;
      });
    }

    seen.reads = controller.reads.length;
  };

  const perform = (step: Step) => {
    if (step.op === "start") {
      follow("start", prism.start({ context: { id: step.who } }));
    } else if (step.op === "context") {
      follow("context", prism.context({ id: step.who }));
    } else if (step.op === "refresh") {
      follow("refresh", prism.refresh());
    } else if (step.op === "invalidate") {
      controller.invalidate();
    } else if (step.op === "identify") {
      const identify = controller.identifies.find(({ settled }) => !settled);

      if (step.how === "settles") {
        identify?.resolve();
      } else {
        identify?.reject(new PrismError({ code: "FORBIDDEN" }));
      }
    } else if (step.op === "read") {
      const read = controller.reads
        .filter(({ settled }) => !settled)
        .at(step.which === "oldest" ? 0 : -1);

      if (read === undefined) {
        return;
      }

      open.delete(read);

      if (step.how === "fails") {
        read.reject(new PrismError({ code: "NETWORK" }));
      } else {
        read.resolve(getEvaluations(read.request.context.id, step.how));
      }
    } else if (step.op === "override") {
      try {
        releases.push(prism.flag("name").override(step.value));
      } catch (error) {
        calls.push({ op: "override", ended: getEnd(error) });
      }
    } else if (step.op === "release") {
      releases.at(step.which === "first" ? 0 : -1)?.();
    } else if (step.op === "dispose") {
      prism.dispose().catch((error: unknown) => {
        calls.push({ op: "dispose", ended: getEnd(error) });
      });
    }
  };

  const describe = (key: "name" | "limit") => {
    const { value, resolution, error } = prism.flag(key).details.get();

    return `${value} ${resolution}${error === undefined ? "" : ` ${error.code}`}`;
  };

  for (const step of steps) {
    perform(step);
    await passTime(step.op === "wait" ? step.ms : 0);
    readAsked();

    const { state, refreshing, error } = prism.status.get();

    moments.push({
      name: describe("name"),
      limit: describe("limit"),
      status: `${state}${error === undefined ? "" : ` ${error.code}`}${refreshing ? ", refreshing" : ""}`,
      calls: calls.map(({ op, ended }) => `${op}=${ended}`),
      asked: asked.map((read) => read()),
      heard: [...heard],
      batches: [...batches],
      released: controller.disposals,
    });
  }

  // Nothing is left behind for the next story. This waits for no promise, because a broken runtime may never end.
  prism.dispose().catch(() => {});

  for (let turn = 0; turn < 3; turn += 1) {
    for (const identify of controller.identifies) {
      identify.resolve();
    }

    await passTime(0);
  }

  return moments;
};
