import { z } from 'zod';

// Stage 00 deliberately cannot represent a connected agent or execution.
export const RunnerStatusSchema = z.strictObject({
  stage: z.literal('foundation'),
  state: z.literal('idle'),
  connectedAgents: z.literal(0),
});

export type RunnerStatus = z.infer<typeof RunnerStatusSchema>;
