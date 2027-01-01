import { z } from 'zod';
import { RunnerStatusSchema } from './runner-status.js';

// Reading status and editing definitions. Neither allows anything to run.
const ScopesSchema = z.tuple([z.literal('status:read'), z.literal('definitions:write')]);

export const PairingRequestSchema = z.strictObject({
  protocolVersion: z.literal(2),
  // Crockford base32: no I, L, O or U.
  code: z.string().regex(/^[0-9A-HJKMNP-TV-Z]{10}$/),
});

export const PairingGrantSchema = z.strictObject({
  protocolVersion: z.literal(2),
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  scopes: ScopesSchema,
  expiresAt: z.iso.datetime(),
});

export const LocalStatusSchema = z.strictObject({
  protocolVersion: z.literal(2),
  scopes: ScopesSchema,
  expiresAt: z.iso.datetime(),
  runner: RunnerStatusSchema,
});

export const LocalErrorSchema = z.strictObject({
  error: z.enum([
    'bad_request',
    'forbidden',
    'not_found',
    'method_not_allowed',
    'pairing_failed',
    'unauthorized',
    'limit_reached',
    'unknown_member',
    'storage_failed',
  ]),
});

export type PairingRequest = z.infer<typeof PairingRequestSchema>;
export type PairingGrant = z.infer<typeof PairingGrantSchema>;
export type LocalStatus = z.infer<typeof LocalStatusSchema>;
export type LocalError = z.infer<typeof LocalErrorSchema>;
