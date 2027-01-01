import { z } from 'zod';
import { RunnerStatusSchema } from './runner-status.js';

export * from './definitions.js';
export * from './local-api.js';
export * from './runner-status.js';

export const RunnerHealthSchema = z.strictObject({
  service: z.literal('orbiguild-runner'),
  protocolVersion: z.literal(1),
  status: z.literal('ok'),
  runner: RunnerStatusSchema,
});

export const HealthErrorSchema = z.strictObject({
  error: z.enum(['bad_request', 'forbidden', 'not_found', 'method_not_allowed']),
});

export type RunnerHealth = z.infer<typeof RunnerHealthSchema>;
export type HealthError = z.infer<typeof HealthErrorSchema>;
