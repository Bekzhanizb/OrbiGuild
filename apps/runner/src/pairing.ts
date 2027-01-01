import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { PairingGrantSchema, type PairingGrant } from '@orbiguild/contracts';

const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 10;
const CODE_LIFETIME_MS = 10 * 60_000;
const SESSION_LIFETIME_MS = 60 * 60_000;
const MAX_FAILURES = 5;

const digest = (value: string) => createHash('sha256').update(value).digest();

// 256 is a multiple of the 32-character alphabet, so masking a byte is unbiased.
const randomCode = () => Array.from(randomBytes(CODE_LENGTH), (byte) => CODE_ALPHABET.charAt(byte & 31)).join('');

export function createPairing(options: {
  onCode: (code: string) => void;
  now?: () => number;
}) {
  const now = options.now ?? Date.now;
  let code: { digest: Buffer; expiresAt: number };
  let failures = 0;
  let session: { digest: Buffer; expiresAt: number } | null = null;

  const rotate = () => {
    const value = randomCode();
    code = { digest: digest(value), expiresAt: now() + CODE_LIFETIME_MS };
    failures = 0;
    options.onCode(value);
  };

  const findSession = (token: string) => {
    if (session && now() >= session.expiresAt) session = null;
    return session && timingSafeEqual(session.digest, digest(token)) ? session : null;
  };

  rotate();

  return {
    pair(submitted: string): PairingGrant | null {
      if (now() >= code.expiresAt) {
        rotate();
        return null;
      }
      if (!timingSafeEqual(code.digest, digest(submitted))) {
        failures += 1;
        if (failures >= MAX_FAILURES) rotate();
        return null;
      }
      const token = randomBytes(32).toString('base64url');
      const expiresAt = now() + SESSION_LIFETIME_MS;
      session = { digest: digest(token), expiresAt };
      rotate();
      return PairingGrantSchema.parse({
        protocolVersion: 2,
        token,
        scopes: ['status:read', 'definitions:write'],
        expiresAt: new Date(expiresAt).toISOString(),
      });
    },
    authorize(token: string): { expiresAt: string } | null {
      const found = findSession(token);
      return found && { expiresAt: new Date(found.expiresAt).toISOString() };
    },
    revoke(token: string): boolean {
      if (!findSession(token)) return false;
      session = null;
      return true;
    },
  };
}
