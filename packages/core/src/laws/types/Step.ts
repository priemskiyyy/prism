export type Person = "ada" | "bob" | "cleo";

/** What the provider says to one read. `refused` is a value that the schema does not take. */
export type Answer =
  "theirs" | "another" | "refused" | "broken" | "missing" | "fails";

/** One thing that an application, a provider or the time does. */
export type Step =
  | { op: "start"; who: Person }
  | { op: "context"; who: Person }
  | { op: "refresh" }
  /** The provider says that something changed. */
  | { op: "invalidate" }
  /** One of the identifies that nobody answered yet. There is never more than one. */
  | { op: "identify"; how: "settles" | "fails" }
  /** One of the reads that nobody answered yet, also one that was given up. Without one, it is no step. */
  | { op: "read"; which: "oldest" | "newest"; how: Answer }
  | { op: "override"; value: string }
  /** Gives back the first or the last override of the story. */
  | { op: "release"; which: "first" | "last" }
  | { op: "wait"; ms: number }
  | { op: "dispose" };
