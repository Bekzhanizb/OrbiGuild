export type StorageErrorCode =
  | 'unreadable'
  | 'foreign_file'
  | 'newer_version'
  | 'migration_failed'
  | 'limit_reached'
  | 'unknown_member'
  | 'storage_failed';

// The cause may quote SQL or a path: never send it to a client.
export class StorageError extends Error {
  readonly code: StorageErrorCode;

  constructor(code: StorageErrorCode, cause?: unknown) {
    super(code, { cause });
    this.name = 'StorageError';
    this.code = code;
  }
}
