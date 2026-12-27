import type { Moment } from "src/laws/types/Moment";
import type { Answer, Person, Step } from "src/laws/types/Step";

/*
 * The second account of Prism, written from docs/context.md, docs/runtime.md, docs/overrides.md,
 * docs/details.md and docs/errors.md. It walks through the story once. It knows who it is now, and
 * the last answer that was asked for this person.
 */

export const TIMEOUT = 1_000;

type Resolved = { value: string; why: string };

type Call = { op: string; ended: string | null };

type Read = {
  since: number;
  /** The number of the read at the adapter, or `null` while it waits for the identify. */
  asked: number | null;
  waiting: Call[];
};

type Asked = { text: string; person: number; isOpen: boolean };

type Values = { name: Resolved; limit: Resolved };

const NOBODY: Values = {
  name: { value: "nobody", why: "pending" },
  limit: { value: "1", why: "pending" },
};

/** What a person has after an answer. A bad value costs only its own flag. */
const readAnswer = (who: Person, how: Answer): Values => {
  const limit = { value: "2", why: "resolved" };

  const names: Record<Answer, Resolved> = {
    theirs: { value: who, why: "resolved" },
    another: { value: `${who}!`, why: "resolved" },
    refused: { value: "nobody", why: "error VALIDATION" },
    broken: { value: "nobody", why: "error EVALUATION_FAILED" },
    missing: { value: "nobody", why: "missing" },
    fails: { value: "nobody", why: "never" },
  };

  return { name: names[how], limit };
};

export const foldStory = (steps: Step[]): Moment[] => {
  const calls: Call[] = [];
  const asked: Asked[] = [];
  const heard: string[] = [];
  const batches: string[] = [];
  const overrides: string[] = [];
  let now = 0;
  let phase: "idle" | "started" | "disposed" = "idle";
  let isOpen = false;
  let who: Person = "ada";
  // Each switch is another person, also when ada comes back.
  let person = 0;

  // Who the provider was last switched to, and whether that worked.
  let identified: { person: number; is: "asked" | "done" | "failed" } | null =
    null;

  let state = "idle";
  let values = NOBODY;
  let forced: number | null = null;
  let read: Read | null = null;
  // Somebody whose read ran out of time while the provider was still switched to them.
  let isOverdue = false;
  let next: Call[] | null = null;
  let released = 0;
  let disposedAt = 0;

  const show = (): Values =>
    forced === null
      ? values
      : {
          ...values,
          name: { value: overrides[forced] ?? "", why: "override" },
        };

  let told = { name: "nobody", all: "nobody 1" };

  // A batch is installed whole, and then everybody hears of it once.
  const tell = () => {
    const { name, limit } = show();
    const all = `${name.value} ${limit.value}`;

    if (told.name !== name.value) {
      heard.push(name.value);
    }

    if (told.all !== all) {
      batches.push(all);
    }

    told = { name: name.value, all };
  };

  const end = (waiting: Call[], how: string) => {
    for (const call of waiting) {
      call.ended = how;
    }
  };

  const giveUp = (one: Read) => {
    const entry = one.asked === null ? undefined : asked[one.asked];

    if (entry?.isOpen === true) {
      entry.text += ", aborted";
    }
  };

  /** The adapter is gone, and nothing is asked of it any more. */
  const leave = () => {
    released += 1;
    isOpen = false;
  };

  /** What the provider can be asked now: one identify at a time, and a read for whom it was switched to. */
  const ask = () => {
    if (!isOpen) {
      return;
    }

    const isSwitching = identified?.is === "asked";

    if (!isSwitching && identified?.person !== person) {
      identified = { person, is: "asked" };
      asked.push({ text: `identify ${who}`, person, isOpen: true });
    }

    if (
      read !== null &&
      read.asked === null &&
      identified?.person === person &&
      identified.is === "done"
    ) {
      read.asked = asked.length;
      asked.push({ text: `read ${who}`, person, isOpen: true });
    }

    // The adapter is released once nothing is halfway: the last switch that was asked for is finished.
    if (phase === "disposed" && identified?.is !== "asked") {
      leave();
    }
  };

  const startRead = (waiting: Call[]) => {
    read = { since: now, asked: null, waiting };
    isOverdue = false;

    // A switch that failed is tried again by the next read.
    if (identified?.is === "failed") {
      identified = null;
    }
  };

  const request = (call: Call | null) => {
    const waiting = call === null ? [] : [call];

    if (read === null) {
      startRead(waiting);
    } else if (read.asked === null) {
      read.waiting.push(...waiting);
    } else {
      next = [...(next ?? []), ...waiting];
    }
  };

  const settle = (how: string) => {
    const over = read;
    const after = next;

    read = null;
    next = null;
    state = how === "done" ? "ready" : `error ${how}`;

    if (after !== null) {
      startRead(after);
    }

    if (over !== null) {
      end(over.waiting, how);
    }
  };

  const become = (one: Person, call: Call) => {
    who = one;
    person += 1;
    values = NOBODY;
    state = "loading";

    if (read !== null) {
      giveUp(read);
      end(read.waiting, "done");
    }

    end(next ?? [], "done");
    next = null;
    startRead([call]);
  };

  const enter = (one: Person, call: Call) => {
    if (phase === "disposed") {
      call.ended = "DISPOSED";
    } else if (phase === "idle" && call.op === "context") {
      call.ended = "NOT_STARTED";
    } else if (phase === "idle") {
      phase = "started";
      isOpen = true;
      become(one, call);
    } else if (one !== who) {
      // An override from before the start stays, and one of somebody else goes.
      forced = null;
      become(one, call);
    } else if (read !== null) {
      read.waiting.push(call);
    } else if (state === "ready") {
      call.ended = "done";
    } else {
      startRead([call]);
    }
  };

  const pass = (ms: number) => {
    const until = now + ms;

    // A queued read starts when the one before it runs out of time, and can run out as well.
    while (read !== null && read.since + TIMEOUT <= until) {
      now = read.since + TIMEOUT;

      const isWaitingForSwitch = read.asked === null;

      giveUp(read);
      settle("TIMEOUT");
      isOverdue = isWaitingForSwitch;
      ask();
    }

    // A provider that never answers a switch holds the end for as long as it would hold a read.
    if (phase === "disposed" && isOpen && disposedAt + TIMEOUT <= until) {
      leave();
    }

    now = until;
  };

  const answerRead = (which: "oldest" | "newest", how: Answer) => {
    const open = [...asked.entries()].filter(
      ([, { text, isOpen }]) => isOpen && text.startsWith("read"),
    );

    const found = open.at(which === "oldest" ? 0 : -1);

    if (found === undefined) {
      return;
    }

    const [at, entry] = found;

    entry.isOpen = false;

    // Somebody else's answer, or one that came too late, is nobody's.
    if (read?.asked !== at) {
      return;
    }

    if (how === "fails") {
      settle("NETWORK");
    } else {
      values = readAnswer(who, how);
      settle("done");
    }
  };

  const answerIdentify = (how: "settles" | "fails") => {
    const entry = asked.find(
      ({ text, isOpen }) => isOpen && text.startsWith("identify"),
    );

    if (entry === undefined || identified === null) {
      return;
    }

    entry.isOpen = false;
    identified = {
      ...identified,
      is: how === "settles" ? "done" : "failed",
    };

    // Only the switch to the person of now can cost them their read.
    if (how === "fails" && identified.person === person && read !== null) {
      settle("FORBIDDEN");
    }

    if (
      how === "settles" &&
      identified.person === person &&
      isOverdue &&
      phase === "started"
    ) {
      request(null);
    }
  };

  const perform = (step: Step) => {
    if (step.op === "start" || step.op === "context") {
      const call: Call = { op: step.op, ended: null };

      calls.push(call);
      enter(step.who, call);
    } else if (step.op === "refresh") {
      const call: Call = { op: "refresh", ended: null };

      calls.push(call);

      if (phase === "disposed") {
        call.ended = "DISPOSED";
      } else if (phase === "idle") {
        call.ended = "NOT_STARTED";
      } else {
        request(call);
      }
    } else if (step.op === "invalidate") {
      if (phase === "started") {
        request(null);
      }
    } else if (step.op === "identify") {
      answerIdentify(step.how);
    } else if (step.op === "read") {
      answerRead(step.which, step.how);
    } else if (step.op === "override") {
      if (phase === "disposed") {
        calls.push({ op: "override", ended: "DISPOSED" });
      } else {
        forced = overrides.length;
        overrides.push(step.value);
      }
    } else if (step.op === "release") {
      const last = overrides.length - 1;

      // Only the override that stands can be taken back.
      if (
        phase !== "disposed" &&
        forced === (step.which === "first" ? 0 : last)
      ) {
        forced = null;
      }
    } else if (step.op === "wait") {
      pass(step.ms);
    } else if (phase !== "disposed") {
      if (read !== null) {
        giveUp(read);
        end(read.waiting, "DISPOSED");
      }

      end(next ?? [], "DISPOSED");
      read = null;
      next = null;
      phase = "disposed";
      disposedAt = now;
      state = "disposed";
    }
  };

  return steps.map((step) => {
    perform(step);
    ask();

    if (state !== "disposed") {
      tell();
    }

    const { name, limit } = show();

    return {
      name: `${name.value} ${name.why}`,
      limit: `${limit.value} ${limit.why}`,
      status: read === null ? state : `${state}, refreshing`,
      calls: calls.map(({ op, ended }) => `${op}=${ended ?? "waiting"}`),
      asked: asked.map(({ text }) => text),
      heard: [...heard],
      batches: [...batches],
      released,
    };
  });
};
