import { createFlags } from "src/createFlags";
import { ToggleHouse } from "src/toggleHouse";
import type { Toggles } from "src/toggleHouse";
import { afterEach, expect, test, vi } from "vitest";

const TOGGLES: Record<string, Toggles> = {
  ada: { "can-prescribe": true, "max-patients": 9 },
  bob: { "can-prescribe": false, "max-patients": 3 },
  cleo: { "max-patients": 0 },
};

const createClinic = () => {
  const server = { isOnline: true, toggles: { ...TOGGLES } };

  const client = new ToggleHouse({
    fetchToggles: async (userId) => {
      if (!server.isOnline) {
        throw new Error("offline");
      }

      return server.toggles[userId] ?? {};
    },
  });

  return { server, client, flags: createFlags({ client }) };
};

const ignore = () => {};

afterEach(() => {
  vi.useRealTimers();
});

test("each nurse has their own flags", async () => {
  const { flags } = createClinic();

  expect(flags.status.get().state).toBe("idle");
  await flags.start({ context: { nurseId: "ada" } });
  expect(flags.values.get()).toEqual({ prescribe: true, maxPatients: 9 });
  await flags.context({ nurseId: "bob" });
  expect(flags.values.get()).toEqual({ prescribe: false, maxPatients: 3 });
});

test("a toggle that is not there is missing, and a wrong one is an error", async () => {
  const { flags } = createClinic();

  await flags.start({ context: { nurseId: "cleo" } });
  expect(flags.flag("prescribe").details.get().resolution).toBe("missing");
  expect(flags.flag("maxPatients").details.get().resolution).toBe("error");
  expect(flags.flag("maxPatients").get()).toBe(5);
});

test("the flags follow a change", async () => {
  const { server, client, flags } = createClinic();

  await flags.start({ context: { nurseId: "bob" } });
  server.toggles.bob = { "can-prescribe": true };
  await client.reload();
  await vi.waitFor(() => expect(flags.flag("prescribe").get()).toBe(true));
});

test("nothing is left at the client, and the client goes on", async () => {
  const { client, flags } = createClinic();

  await flags.start({ context: { nurseId: "ada" } });
  expect(client.listenerCount).toBe(1);
  await flags.dispose();
  expect(client.listenerCount).toBe(0);
  await client.setUser("bob");
  expect(client.getToggles()).toEqual(TOGGLES.bob);
});

test("a nurse who signs in while the tablet is offline never prescribes with the flags of another", async () => {
  const { server, flags } = createClinic();

  await flags.start({ context: { nurseId: "ada" } });
  server.isOnline = false;
  await flags.context({ nurseId: "bob" }).catch(ignore);
  expect(flags.flag("prescribe").get()).toBe(false);
  expect(flags.status.get().state).toBe("error");
});

test("the next read asks again after a switch that failed", async () => {
  const { server, flags } = createClinic();

  server.isOnline = false;
  await flags.start({ context: { nurseId: "ada" } }).catch(ignore);
  server.isOnline = true;
  await flags.refresh();
  expect(flags.values.get()).toEqual({ prescribe: true, maxPatients: 9 });
  expect(flags.status.get().state).toBe("ready");
});

test("a nurse who comes back keeps their flags", async () => {
  const { server, flags } = createClinic();

  await flags.start({ context: { nurseId: "ada" } });
  server.isOnline = false;
  await flags.context({ nurseId: "bob" }).catch(ignore);
  server.isOnline = true;
  await flags.context({ nurseId: "ada" });
  expect(flags.values.get()).toEqual({ prescribe: true, maxPatients: 9 });
});
