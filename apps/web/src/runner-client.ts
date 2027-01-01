import {
  GuildSchema,
  LocalErrorSchema,
  LocalStatusSchema,
  MemberSchema,
  PairingGrantSchema,
  PairingRequestSchema,
  QuestSchema,
  type Guild,
  type LocalStatus,
  type Member,
  type MemberInput,
  type PairingGrant,
  type Quest,
  type QuestInput,
} from '@orbiguild/contracts';

const RUNNER_URL = 'http://127.0.0.1:4320';
const TIMEOUT_MS = 5000;

export type RunnerFailure =
  | 'unreachable'
  | 'pairing_failed'
  | 'unauthorized'
  | 'limit_reached'
  | 'unknown_member'
  | 'storage_failed'
  | 'invalid_response';
export type RunnerResult<T> = { ok: true; value: T } | { ok: false; reason: RunnerFailure };
export type RunnerClient = ReturnType<typeof createRunnerClient>;

type Parser<T> = { safeParse(input: unknown): { success: true; data: T } | { success: false } };

// An error is believed only with the status it belongs to.
const FAILURES: Record<number, readonly RunnerFailure[]> = {
  401: ['pairing_failed', 'unauthorized'],
  409: ['limit_reached', 'unknown_member'],
  500: ['storage_failed'],
};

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
    const reason = error.success && FAILURES[response.status]?.find((known) => known === error.data.error);
    return failed(reason || 'invalid_response');
  }

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const noContent: Parser<null> = {
    safeParse: (input) => input === null ? { success: true, data: null } : { success: false },
  };

  function put<T>(path: string, token: string, input: unknown, parser: Parser<T>) {
    return call(path, {
      method: 'PUT',
      headers: { ...bearer(token), 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }, parser);
  }
  const remove = (path: string, token: string) => call(path, { method: 'DELETE', headers: bearer(token) }, noContent);

  return {
    async pair(codeText: string, signal?: AbortSignal): Promise<RunnerResult<PairingGrant>> {
      const request = PairingRequestSchema.safeParse({
        protocolVersion: 2,
        code: codeText.toUpperCase().replace(/[\s-]/g, ''),
      });
      if (!request.success) return failed('pairing_failed');
      return call('/v2/pairing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request.data),
      }, PairingGrantSchema, signal);
    },
    status(token: string): Promise<RunnerResult<LocalStatus>> {
      return call('/v2/status', { method: 'GET', headers: bearer(token) }, LocalStatusSchema);
    },
    disconnect(token: string): Promise<RunnerResult<null>> {
      return remove('/v2/session', token);
    },
    guild(token: string): Promise<RunnerResult<Guild>> {
      return call('/v2/guild', { method: 'GET', headers: bearer(token) }, GuildSchema);
    },
    saveMember(token: string, id: string, input: MemberInput): Promise<RunnerResult<Member>> {
      return put(`/v2/members/${id}`, token, input, MemberSchema);
    },
    deleteMember(token: string, id: string): Promise<RunnerResult<null>> {
      return remove(`/v2/members/${id}`, token);
    },
    saveQuest(token: string, id: string, input: QuestInput): Promise<RunnerResult<Quest>> {
      return put(`/v2/quests/${id}`, token, input, QuestSchema);
    },
    deleteQuest(token: string, id: string): Promise<RunnerResult<null>> {
      return remove(`/v2/quests/${id}`, token);
    },
  };
}
