import {
  LocalErrorSchema,
  LocalStatusSchema,
  PairingGrantSchema,
  PairingRequestSchema,
  type LocalStatus,
  type PairingGrant,
} from '@orbiguild/contracts';

const RUNNER_URL = 'http://127.0.0.1:4320';
const TIMEOUT_MS = 5000;

export type RunnerFailure = 'unreachable' | 'pairing_failed' | 'unauthorized' | 'invalid_response';
export type RunnerResult<T> = { ok: true; value: T } | { ok: false; reason: RunnerFailure };
export type RunnerClient = ReturnType<typeof createRunnerClient>;

type Parser<T> = { safeParse(input: unknown): { success: true; data: T } | { success: false } };

const failed = (reason: RunnerFailure) => ({ ok: false, reason }) as const;

export function createRunnerClient(fetchImpl: typeof fetch = (input, init) => fetch(input, init)) {
  async function call<T>(path: string, init: RequestInit, parser: Parser<T>, signal?: AbortSignal): Promise<RunnerResult<T>> {
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    let response: Response;
    let body: unknown;
    try {
      response = await fetchImpl(`${RUNNER_URL}${path}`, {
        ...init,
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      body = response.status === 204 ? null : await response.json().catch((error: unknown) => {
        // A cut connection is a transport failure; text that is not JSON is a bad response.
        if (error instanceof SyntaxError) return undefined;
        throw error;
      });
    } catch {
      return failed('unreachable');
    }
    if (response.ok) {
      const parsed = parser.safeParse(body);
      return parsed.success ? { ok: true, value: parsed.data } : failed('invalid_response');
    }
    const error = LocalErrorSchema.safeParse(body);
    if (response.status === 401 && error.success
      && (error.data.error === 'pairing_failed' || error.data.error === 'unauthorized')) {
      return failed(error.data.error);
    }
    return failed('invalid_response');
  }

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const noContent: Parser<null> = {
    safeParse: (input) => input === null ? { success: true, data: null } : { success: false },
  };

  return {
    async pair(codeText: string, signal?: AbortSignal): Promise<RunnerResult<PairingGrant>> {
      const request = PairingRequestSchema.safeParse({
        protocolVersion: 1,
        code: codeText.toUpperCase().replace(/[\s-]/g, ''),
      });
      if (!request.success) return failed('pairing_failed');
      return call('/v1/pairing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request.data),
      }, PairingGrantSchema, signal);
    },
    status(token: string): Promise<RunnerResult<LocalStatus>> {
      return call('/v1/status', { method: 'GET', headers: bearer(token) }, LocalStatusSchema);
    },
    disconnect(token: string): Promise<RunnerResult<null>> {
      return call('/v1/session', { method: 'DELETE', headers: bearer(token) }, noContent);
    },
  };
}
