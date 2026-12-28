import { createDeferred } from "src/internal/createDeferred";
import type { Deferred } from "src/internal/createDeferred";
import type { FlagRecord } from "src/internal/FlagRecord";
import { invokeIsolated } from "src/internal/invokeIsolated";
import { isJsonEqual } from "src/internal/json";
import { publish } from "src/internal/publish";
import type { Notify } from "src/internal/publish";
import { reportUnhandledError } from "src/internal/reportUnhandledError";
import type { ValueStore } from "src/internal/ValueStore";
import { PrismError, toPrismError } from "src/PrismError";
import type { DeclaredFlag } from "src/types/DeclaredFlag";
import type { Evaluation } from "src/types/Evaluation";
import type { FlagSession } from "src/types/FlagSession";
import type { PrismStatus } from "src/types/PrismStatus";
import type { Unsubscribe } from "src/types/Unsubscribe";

type ConnectionOptions<C> = {
  session: FlagSession<C>;
  context: C;
  records: FlagRecord[];
  status: ValueStore<PrismStatus>;
  updates: (context: C, refresh: () => void) => Unsubscribe;
  timeout: number;
};

type Read = {
  controller: AbortController;
  timer: ReturnType<typeof setTimeout>;
  adapterCalled: boolean;
  done: Deferred<void>;
};

type ReadResult = Map<string, Evaluation> | PrismError;
type SettledStatus = Omit<PrismStatus, "refreshing">;

const noop = () => {};

const getSettledStatus = (result: ReadResult): SettledStatus => {
  if (result instanceof PrismError) {
    return { state: "error", error: result };
  }

  return { state: "ready" };
};

const cancelRead = (read: Read) => {
  clearTimeout(read.timer);
  read.controller.abort();
};

export class Connection<C> {
  #session: FlagSession<C>;
  #context: C;
  #records: FlagRecord[];
  #declaredFlags: DeclaredFlag[];
  #status: ValueStore<PrismStatus>;
  #updates: (context: C, refresh: () => void) => Unsubscribe;
  #timeout: number;
  #identity: Promise<void> = Promise.resolve();
  #identityFailed = false;
  #isReadOverdue = false;
  #read: Read | undefined;
  #next: Deferred<void> | undefined;
  #stopUpdates: Unsubscribe = noop;
  #closed = false;
  #isReleased = false;

  constructor({
    session,
    context,
    records,
    status,
    updates,
    timeout,
  }: ConnectionOptions<C>) {
    this.#session = session;
    this.#context = context;
    this.#records = records;
    this.#declaredFlags = records.map((record) => record.declared);
    this.#status = status;
    this.#updates = updates;
    this.#timeout = timeout;
  }

  start(): Promise<void> {
    const context = this.#context;

    this.#identify(context);

    const loading = this.#load([]);

    this.#subscribeUpdates(context);

    return loading;
  }

  apply(context: C): Promise<void> {
    if (isJsonEqual(context, this.#context)) {
      return this.#joinActiveRead();
    }

    return this.#replace(context);
  }

  refresh(): Promise<void> {
    return this.#requestRead();
  }

  invalidate() {
    if (this.#closed) {
      return;
    }

    this.#requestRead().catch(noop);
  }

  close(): Promise<void> {
    this.#closed = true;

    const stopping = Promise.resolve().then(() =>
      invokeIsolated(this.#stopUpdates),
    );

    const disposing = this.#waitForIdentity().then(() => {
      this.#isReleased = true;

      return this.#session.dispose();
    });

    const { read, next } = this.#detachReads();
    const disposed = new PrismError({ code: "DISPOSED" });

    if (read !== undefined) {
      cancelRead(read);
      read.done.reject(disposed);
    }

    next?.reject(disposed);

    return Promise.all([stopping, disposing]).then(noop);
  }

  // A provider that never answers the switch would hold the session, and whoever awaits the disposal, for ever.
  #waitForIdentity(): Promise<void> {
    const { promise, resolve } = createDeferred<void>();
    const timer = setTimeout(resolve, this.#timeout);

    const settled = () => {
      clearTimeout(timer);
      resolve();
    };

    this.#identity.then(settled, settled);

    return promise;
  }

  #joinActiveRead(): Promise<void> {
    if (this.#read !== undefined) {
      return this.#read.done.promise;
    }

    if (this.#status.observable.get().state === "ready") {
      return Promise.resolve();
    }

    return this.#requestRead();
  }

  #replace(context: C): Promise<void> {
    const { read, next } = this.#detachReads();

    this.#context = context;
    this.#identify(context);

    const loading = this.#load(this.#records.map((record) => record.reset()));

    if (read !== undefined) {
      cancelRead(read);
      read.done.resolve();
    }

    next?.resolve();
    this.#subscribeUpdates(context);

    return loading;
  }

  #identify(context: C) {
    const identity = this.#identity.catch(noop).then(() => {
      if (this.#isReleased || this.#context !== context) {
        return;
      }

      return this.#session.identify(context);
    });

    identity.then(
      () => {
        // The read that waited for it ran out of time, and no change event has to follow.
        if (this.#identity === identity && this.#isReadOverdue) {
          this.invalidate();
        }
      },
      () => {
        if (this.#identity === identity) {
          this.#identityFailed = true;
        }
      },
    );
    this.#identity = identity;
    this.#identityFailed = false;
    this.#isReadOverdue = false;
  }

  #load(notify: Notify[]): Promise<void> {
    const loading = this.#publishStatus({ state: "loading" });
    const done = createDeferred<void>();
    const refreshing = this.#startRead(done);

    publish([...notify, loading, refreshing]);

    return done.promise;
  }

  #subscribeUpdates(context: C) {
    const isCurrent = () => !this.#closed && this.#context === context;

    if (!isCurrent()) {
      return;
    }

    const stopPrevious = this.#stopUpdates;

    this.#stopUpdates = noop;
    invokeIsolated(stopPrevious);

    if (!isCurrent()) {
      return;
    }

    try {
      const stop = this.#updates(context, () => this.invalidate());

      // `updates` can switch the context itself, and then the newer subscription is there already.
      if (!isCurrent()) {
        invokeIsolated(stop);

        return;
      }

      this.#stopUpdates = stop;
    } catch (error) {
      reportUnhandledError(error);
    }
  }

  #detachReads() {
    const read = this.#read;
    const next = this.#next;

    this.#read = undefined;
    this.#next = undefined;

    return { read, next };
  }

  #requestRead(): Promise<void> {
    const active = this.#read;

    if (active === undefined) {
      const done = createDeferred<void>();

      this.#startRead(done)();

      return done.promise;
    }

    if (!active.adapterCalled) {
      return active.done.promise;
    }

    if (this.#next === undefined) {
      this.#next = createDeferred<void>();
    }

    return this.#next.promise;
  }

  #startRead(done: Deferred<void>): Notify {
    const context = this.#context;
    const controller = new AbortController();

    const read: Read = {
      controller,
      done,
      adapterCalled: false,
      timer: setTimeout(() => {
        this.#isReadOverdue = !read.adapterCalled;
        this.#settleRead(read, new PrismError({ code: "TIMEOUT" }));
        controller.abort();
      }, this.#timeout),
    };

    this.#read = read;
    this.#isReadOverdue = false;

    if (this.#identityFailed) {
      this.#identify(context);
    }

    this.#identity
      .then(() => {
        if (controller.signal.aborted) {
          throw new Error(
            "The read was cancelled before the adapter was called.",
          );
        }

        read.adapterCalled = true;

        return this.#session.read({
          context,
          flags: this.#declaredFlags,
          signal: controller.signal,
        });
      })
      .then((evaluations) => new Map(Object.entries(evaluations)))
      .then(
        (evaluations) => this.#settleRead(read, evaluations),
        (cause: unknown) =>
          this.#settleRead(read, toPrismError(cause, "EVALUATION_FAILED")),
      );

    return this.#publishStatus(this.#status.observable.get());
  }

  #settleRead(read: Read, result: ReadResult) {
    if (this.#read !== read) {
      return;
    }

    clearTimeout(read.timer);

    // A schema is code of the application. What it asks for waits for this read, and one that ended it has nothing left to install.
    const installs = this.#receive(result);

    if (this.#read !== read) {
      return;
    }

    const { next } = this.#detachReads();
    const notify = installs.map((install) => install());

    notify.push(this.#publishStatus(getSettledStatus(result)));

    if (next !== undefined) {
      notify.push(this.#startRead(next));
    }

    publish(notify);

    if (result instanceof PrismError) {
      read.done.reject(result);

      return;
    }

    read.done.resolve();
  }

  #receive(result: ReadResult) {
    if (result instanceof PrismError) {
      return [];
    }

    return this.#records.map((record) => record.receive(result));
  }

  #publishStatus(next: SettledStatus): Notify {
    return this.#status.set(
      Object.freeze({ ...next, refreshing: this.#read !== undefined }),
    );
  }
}
