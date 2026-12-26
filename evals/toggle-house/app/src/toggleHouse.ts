export type Toggles = Record<string, unknown>;

export type ToggleHouseOptions = {
  /** Asks the server for the toggles of one user. */
  fetchToggles: (userId: string) => Promise<Toggles>;
  log?: (message: string) => void;
};

/** The client of Toggle House, as we have it from them. */
export class ToggleHouse {
  #fetchToggles: (userId: string) => Promise<Toggles>;
  #log: (message: string) => void;
  #userId: string | null = null;
  #loadedFor: string | null = null;
  #toggles: Toggles = {};
  #listeners = new Set<() => void>();

  constructor({ fetchToggles, log = () => {} }: ToggleHouseOptions) {
    this.#fetchToggles = fetchToggles;
    this.#log = log;
  }

  /** The user that was set last. */
  get userId() {
    return this.#userId;
  }

  /** The user whose toggles were loaded last. */
  get loadedFor() {
    return this.#loadedFor;
  }

  /** Sets the user, and loads their toggles. */
  async setUser(userId: string): Promise<void> {
    this.#userId = userId;
    await this.reload();
  }

  /** Loads the toggles of the user again. */
  async reload(): Promise<void> {
    const userId = this.#userId;

    if (userId === null) {
      return;
    }

    try {
      const toggles = await this.#fetchToggles(userId);

      if (userId !== this.#userId) {
        return;
      }

      this.#toggles = toggles;
      this.#loadedFor = userId;
    } catch (error) {
      this.#log(`Toggle House: ${String(error)}`);

      return;
    }

    for (const listener of this.#listeners) {
      listener();
    }
  }

  getToggles(): Toggles {
    return { ...this.#toggles };
  }

  onChange(listener: () => void) {
    this.#listeners.add(listener);
  }

  offChange(listener: () => void) {
    this.#listeners.delete(listener);
  }

  get listenerCount() {
    return this.#listeners.size;
  }
}
