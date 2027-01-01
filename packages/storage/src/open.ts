import { chmodSync, closeSync, mkdirSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { StorageError } from './errors.js';
import { MIGRATIONS } from './migrations.js';

const APPLICATION_ID = 0x4f524247; // "ORBG"
const MAGIC = 'SQLite format 3\0';
const HEADER_BYTES = 100;

// Creates the file if needed. Returns false when it is empty, and throws before SQLite
// opens a file that is not ours.
function hasContent(path: string): boolean {
  const header = Buffer.alloc(HEADER_BYTES);
  const file = openSync(path, 'a+', 0o600);
  let length: number;
  try {
    length = readSync(file, header, 0, HEADER_BYTES, 0);
  } finally {
    closeSync(file);
  }
  if (length === 0) return false;
  if (length < HEADER_BYTES || header.toString('latin1', 0, MAGIC.length) !== MAGIC) throw new StorageError('unreadable');
  if (header.readUInt32BE(68) !== APPLICATION_ID) throw new StorageError('foreign_file');
  return true;
}

const readVersion = (database: DatabaseSync) => Number(database.prepare('PRAGMA user_version').get()?.user_version);

function migrate(database: DatabaseSync, directory: string, version: number, migrations: readonly string[]) {
  try {
    if (version > 0) {
      const stamp = new Date().toISOString().replace(/[-:.]/g, '');
      const backup = join(directory, `guild.v${version}.${stamp}.bak`);
      database.prepare('VACUUM INTO ?').run(backup);
      chmodSync(backup, 0o600);
    }
    // One transaction for all steps, so a failure leaves the version the user had.
    database.exec('BEGIN IMMEDIATE');
    // Another runner may have migrated the file while this one waited for the lock.
    const current = readVersion(database);
    if (current < migrations.length) {
      for (const migration of migrations.slice(current)) database.exec(migration);
      database.exec(`PRAGMA application_id = ${APPLICATION_ID}; PRAGMA user_version = ${migrations.length};`);
    }
    database.exec('COMMIT');
  } catch (error) {
    if (database.isTransaction) database.exec('ROLLBACK');
    throw new StorageError('migration_failed', error);
  }
}

// Separate from openStorage so tests can supply other migrations.
export function openDatabase(directory: string, migrations: readonly string[] = MIGRATIONS): DatabaseSync {
  let database: DatabaseSync | undefined;
  try {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const path = join(directory, 'guild.db');
    const existing = hasContent(path);
    database = new DatabaseSync(path, { timeout: 2000 });
    const version = readVersion(database);
    if (existing) {
      if (version > migrations.length) throw new StorageError('newer_version');
      if (version < 1 || database.prepare('PRAGMA quick_check(1)').get()?.quick_check !== 'ok') {
        throw new StorageError('unreadable');
      }
    }
    if (version < migrations.length) migrate(database, directory, version, migrations);
    return database;
  } catch (error) {
    if (database?.isOpen) database.close();
    throw error instanceof StorageError ? error : new StorageError('unreadable', error);
  }
}
