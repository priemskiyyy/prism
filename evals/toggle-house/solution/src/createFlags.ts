import { fromToggleHouse } from "src/fromToggleHouse";
import type { ToggleHouse } from "src/toggleHouse";
import { z } from "zod";
import { flag, Prism } from "@priemskiyyy/prism";

export const createFlags = ({ client }: { client: ToggleHouse }) =>
  new Prism({
    flags: {
      prescribe: flag(z.boolean(), { fallback: false, key: "can-prescribe" }),
      maxPatients: flag(z.number().int().min(1), {
        fallback: 5,
        key: "max-patients",
      }),
    },
    adapter: fromToggleHouse({
      client,
      user: ({ nurseId }: { nurseId: string }) => nurseId,
    }),
  });
