import type { Channel } from "examples/shared/courier/flags";
import type { z } from "zod";

export type ChannelId = z.infer<typeof Channel>;
