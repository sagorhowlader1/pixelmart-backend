import { z } from "zod";

export const mongodbStateSchema = z.enum(["connecting", "connected", "disconnected"]);

export const healthResponseSchema = z.object({
  status: z.literal("ok"),
  service: z.string().min(1),
  timestamp: z.iso.datetime(),
  uptimeSeconds: z.number().nonnegative(),
  checks: z.object({
    mongodb: mongodbStateSchema,
  }),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
export type MongodbState = z.infer<typeof mongodbStateSchema>;
