import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import type { MemberInput, QuestInput } from '@orbiguild/contracts';
import { openStorage, StorageError } from '../src/index.js';
import { MIGRATIONS } from '../src/migrations.js';
import { openDatabase } from '../src/open.js';

const smith: MemberInput = { name: 'Ada', class: 'smith', instructions: 'Be careful.' };
const repair: QuestInput = { title: 'Repair the gate', goal: 'Make it close.', assigneeId: null };

// Windows cannot delete an open database, so cleanup runs newest first.
const cleanups = new WeakMap<TestContext, (() => void)[]>();

function cleanUp(t: TestContext, step: () => void) {
  const steps = cleanups.get(t) ?? [];
  if (steps.length === 0) {
    cleanups.set(t, steps);
    t.after(() => { for (const item of steps.reverse()) item(); });
  }
  steps.push(step);
}

function folder(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'orbiguild-storage-'));
  cleanUp(t, () => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function open(t: TestContext, directory = folder(t)) {
  let time = Date.parse('2027-01-02T10:00:00.000Z');
  const storage = openStorage(directory, { now: () => new Date(time += 1000) });
  cleanUp(t, () => storage.close());
  return { directory, storage };
}

const fails = (code: StorageError['code']) => (error: unknown) => {
  assert.ok(error instanceof StorageError, String(error));
  assert.equal(error.code, code);
  return true;
};

test('records survive close and reopen, oldest first', (t) => {
  const { directory, storage } = open(t);
  assert.deepEqual(storage.readGuild(), { members: [], quests: [] });
  const first = storage.saveMember(randomUUID(), smith);
  const second = storage.saveMember(randomUUID(), { ...smith, name: 'Ada' });
  const quest = storage.saveQuest(randomUUID(), { ...repair, assigneeId: first.id });
  assert.equal(quest.state, 'draft');
  storage.close();
  assert.deepEqual(open(t, directory).storage.readGuild(), { members: [first, second], quests: [quest] });
});

test('saving the same ID again updates one record', (t) => {
  const { storage } = open(t);
  const id = randomUUID();
  const created = storage.saveMember(id, smith);
  const updated = storage.saveMember(id, { ...smith, name: 'Grace', class: 'scout' });
  assert.equal(updated.createdAt, created.createdAt);
  assert.ok(updated.updatedAt > created.updatedAt);
  assert.deepEqual(storage.readGuild().members, [updated]);
  const questId = randomUUID();
  storage.saveQuest(questId, repair);
  const quest = storage.saveQuest(questId, { ...repair, title: 'Paint the gate' });
  assert.deepEqual(storage.readGuild().quests, [quest]);
});

test('text is stored exactly', (t) => {
  const { storage } = open(t);
  const name = `Кузнец ⚒️ <b>"'; DROP TABLE`;
  const goal = 'Первая строка\r\n\t"two" \'three\' %_\\ --\n👩‍🚒';
  assert.equal(storage.saveMember(randomUUID(), { ...smith, name }).name, name);
  storage.saveQuest(randomUUID(), { ...repair, goal });
  const guild = storage.readGuild();
  assert.equal(guild.members[0]?.name, name);
  assert.equal(guild.quests[0]?.goal, goal);
});

test('deleting a member keeps their quests unassigned', (t) => {
  const { storage } = open(t);
  const member = storage.saveMember(randomUUID(), smith);
  const quest = storage.saveQuest(randomUUID(), { ...repair, assigneeId: member.id });
  storage.deleteMember(member.id);
  storage.deleteMember(member.id);
  assert.deepEqual(storage.readGuild(), { members: [], quests: [{ ...quest, assigneeId: null }] });
  storage.deleteQuest(quest.id);
  storage.deleteQuest(quest.id);
  assert.deepEqual(storage.readGuild().quests, []);
});

test('unknown assignees and records beyond the limits are refused', (t) => {
  const { storage } = open(t);
  assert.throws(() => storage.saveQuest(randomUUID(), { ...repair, assigneeId: randomUUID() }), fails('unknown_member'));
  assert.deepEqual(storage.readGuild().quests, []);
  const members = Array.from({ length: 50 }, () => storage.saveMember(randomUUID(), smith));
  assert.throws(() => storage.saveMember(randomUUID(), smith), fails('limit_reached'));
  const quests = Array.from({ length: 200 }, () => storage.saveQuest(randomUUID(), repair));
  assert.throws(() => storage.saveQuest(randomUUID(), repair), fails('limit_reached'));
  assert.equal(storage.saveMember(members[0]?.id ?? '', { ...smith, name: 'Still editable' }).name, 'Still editable');
  assert.equal(storage.saveQuest(quests[0]?.id ?? '', { ...repair, title: 'Still editable' }).title, 'Still editable');
  assert.equal(storage.readGuild().members.length, 50);
  assert.equal(storage.readGuild().quests.length, 200);
});

test('files that are not ours or not readable are refused unchanged', (t) => {
  const write = (name: string, prepare: (path: string) => void, code: StorageError['code']) => {
    const directory = folder(t);
    const path = join(directory, 'guild.db');
    prepare(path);
    const before = readFileSync(path);
    assert.throws(() => openStorage(directory), fails(code), name);
    assert.deepEqual(readFileSync(path), before, name);
    assert.deepEqual(readdirSync(directory), ['guild.db'], name);
  };
  const sql = (text: string) => (path: string) => {
    const database = new DatabaseSync(path);
    database.exec(text);
    database.close();
  };
  write('text', (path) => writeFileSync(path, 'not a database '.repeat(100)), 'unreadable');
  write('short', (path) => writeFileSync(path, 'x'), 'unreadable');
  write('foreign', sql('CREATE TABLE theirs (a); INSERT INTO theirs VALUES (1)'), 'foreign_file');
  write('newer', sql(`PRAGMA application_id = ${0x4f524247}; PRAGMA user_version = 999; CREATE TABLE future (a)`), 'newer_version');
  write('damaged', (path) => {
    const source = folder(t);
    const storage = openStorage(source);
    for (let index = 0; index < 20; index += 1) storage.saveQuest(randomUUID(), { ...repair, goal: 'g'.repeat(4000) });
    storage.close();
    const bytes = readFileSync(join(source, 'guild.db'));
    bytes.fill(0xff, 4096);
    writeFileSync(path, bytes);
  }, 'unreadable');
});

test('a failed migration changes nothing and leaves a readable backup', (t) => {
  const { directory, storage } = open(t);
  const member = storage.saveMember(randomUUID(), smith);
  storage.close();
  const broken = [...MIGRATIONS, 'CREATE TABLE half_done (a) STRICT;', 'ALTER TABLE members ADD COLUMN rank TEXT; SELECT * FROM missing_table;'];
  assert.throws(() => openDatabase(directory, broken), fails('migration_failed'));

  const reopened = open(t, directory).storage;
  assert.deepEqual(reopened.readGuild().members, [member]);
  const backups = readdirSync(directory).filter((name) => name.endsWith('.bak'));
  assert.equal(backups.length, 1);
  assert.match(backups[0] ?? '', /^guild\.v1\.\d{8}T\d{9}Z\.bak$/);

  const restored = folder(t);
  writeFileSync(join(restored, 'guild.db'), readFileSync(join(directory, backups[0] ?? '')));
  assert.deepEqual(open(t, restored).storage.readGuild().members, [member]);
});

test('a successful migration keeps data and is applied once', (t) => {
  const { directory, storage } = open(t);
  const member = storage.saveMember(randomUUID(), smith);
  storage.close();
  const next = [...MIGRATIONS, 'CREATE TABLE later (a INTEGER) STRICT;'];
  for (let run = 0; run < 2; run += 1) {
    const database = openDatabase(directory, next);
    assert.equal(database.prepare('PRAGMA user_version').get()?.user_version, next.length);
    assert.equal(database.prepare('SELECT name FROM members WHERE id = ?').get(member.id)?.name, 'Ada');
    database.close();
  }
  assert.equal(readdirSync(directory).filter((name) => name.endsWith('.bak')).length, 1);
  assert.throws(() => openStorage(directory), fails('newer_version'));
});

test('a blocked write fails without changing data and works again later', (t) => {
  const { directory, storage } = open(t);
  const member = storage.saveMember(randomUUID(), smith);
  const other = new DatabaseSync(join(directory, 'guild.db'));
  cleanUp(t, () => { if (other.isOpen) other.close(); });
  other.exec('BEGIN IMMEDIATE');
  assert.throws(() => storage.saveMember(member.id, { ...smith, name: 'Blocked' }), fails('storage_failed'));
  other.exec('ROLLBACK');
  other.close();
  assert.deepEqual(storage.readGuild().members, [member]);
  assert.equal(storage.saveMember(member.id, { ...smith, name: 'Free' }).name, 'Free');
});

test('the folder and file are private to the user', { skip: process.platform === 'win32' && 'POSIX modes do not apply on Windows' }, (t) => {
  const directory = join(folder(t), 'nested', 'OrbiGuild');
  open(t, directory);
  assert.equal(statSync(directory).mode & 0o777, 0o700);
  assert.equal(statSync(join(directory, 'guild.db')).mode & 0o777, 0o600);
});
