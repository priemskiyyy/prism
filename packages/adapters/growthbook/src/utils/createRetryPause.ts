// Short, so that a person who tries again is not kept waiting, nor a short timeout passed.
const PAUSE = 250;

/**
 * An application can answer each error with another refresh. A switch that fails without asking anybody
 * would then fail again at once, for ever, and nothing else would get a turn.
 */
export const createRetryPause = () => {
  let failed: { key: string; at: number; times: number } | undefined;

  return {
    /** Waits only when the same switch has failed twice in a row. A first retry is a person, or a page that got the focus. */
    wait: async (key: string) => {
      if (failed?.key !== key || failed.times < 2) {
        return;
      }

      // The clock can go back, and then this waits no longer than the pause.
      const passed = Math.max(0, Date.now() - failed.at);

      if (passed >= PAUSE) {
        return;
      }

      await new Promise<void>((resolve) => {
        setTimeout(resolve, PAUSE - passed);
      });
    },
    noticeFailure: (key: string) => {
      const times = failed?.key === key ? failed.times + 1 : 1;

      failed = { key, at: Date.now(), times };
    },
    clear: () => {
      failed = undefined;
    },
  };
};
