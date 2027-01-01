import {
  GuildSchema,
  LocalErrorSchema,
  MemberInputSchema,
  QuestInputSchema,
  RecordIdSchema,
  type LocalError,
} from '@orbiguild/contracts';
import { StorageError, type Storage } from '@orbiguild/storage';

type Result = { status: number; value?: unknown };

type DefinitionRoute = {
  methods: readonly string[];
  // Checks the body without touching storage. Returns null when the body is invalid.
  prepare(method: string | undefined, body: unknown): (() => Result) | null;
};

const failure = (status: number, error: LocalError['error']): Result => ({ status, value: LocalErrorSchema.parse({ error }) });

// The original error may quote SQL, a path or user text, so only its code is used.
function attempt(work: () => Result): () => Result {
  return () => {
    try {
      return work();
    } catch (error) {
      if (error instanceof StorageError && (error.code === 'limit_reached' || error.code === 'unknown_member')) {
        return failure(409, error.code);
      }
      return failure(500, 'storage_failed');
    }
  };
}

export function findDefinitionRoute(storage: Storage, path: string): DefinitionRoute | null {
  if (path === '/v2/guild') {
    return {
      methods: ['GET'],
      prepare: () => attempt(() => ({ status: 200, value: GuildSchema.parse({ protocolVersion: 2, ...storage.readGuild() }) })),
    };
  }

  const [, kind, id] = /^\/v2\/(members|quests)\/(.+)$/.exec(path) ?? [];
  if (id === undefined || !RecordIdSchema.safeParse(id).success) return null;
  return {
    methods: ['PUT', 'DELETE'],
    prepare: (method, body) => {
      if (method === 'DELETE') {
        return attempt(() => {
          if (kind === 'members') storage.deleteMember(id);
          else storage.deleteQuest(id);
          return { status: 204 };
        });
      }
      if (kind === 'members') {
        const input = MemberInputSchema.safeParse(body);
        return input.success ? attempt(() => ({ status: 200, value: storage.saveMember(id, input.data) })) : null;
      }
      const input = QuestInputSchema.safeParse(body);
      return input.success ? attempt(() => ({ status: 200, value: storage.saveQuest(id, input.data) })) : null;
    },
  };
}
