/** Everything that can be seen from outside, after one step. */
export type Moment = {
  /** The value and where it came from, such as `ada resolved` or `nobody error VALIDATION`. */
  name: string;
  limit: string;
  /** Such as `ready` or `error TIMEOUT, refreshing`. */
  status: string;
  /** How each call to the runtime ended, such as `context=waiting` or `refresh=TIMEOUT`. */
  calls: string[];
  /** What the adapter was asked, in order, such as `identify ada` or `read ada, aborted`. */
  asked: string[];
  /** What a listener of `name` heard. */
  heard: string[];
  /** What a listener of every value heard. */
  batches: string[];
  /** Whether the adapter was released. */
  released: number;
};
