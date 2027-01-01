import {
  MAX_MEMBERS,
  MAX_QUESTS,
  MemberSchema,
  QuestSchema,
  type Member,
  type MemberInput,
  type Quest,
  type QuestInput,
} from '@orbiguild/contracts';
import { StorageError } from './errors.js';
import { openDatabase } from './open.js';

export { StorageError, type StorageErrorCode } from './errors.js';
export type Storage = ReturnType<typeof openStorage>;

const MEMBER_COLUMNS = 'id, name, class, instructions, created_at AS createdAt, updated_at AS updatedAt';
const QUEST_COLUMNS = 'id, title, goal, assignee_id AS assigneeId, state, created_at AS createdAt, updated_at AS updatedAt';

export function openStorage(directory: string, options: { now?: () => Date } = {}) {
  const now = options.now ?? (() => new Date());
  const database = openDatabase(directory);

  const members = database.prepare(`SELECT ${MEMBER_COLUMNS} FROM members ORDER BY created_at, id`);
  const member = database.prepare(`SELECT ${MEMBER_COLUMNS} FROM members WHERE id = ?`);
  const countMembers = database.prepare('SELECT count(*) AS total FROM members');
  const upsertMember = database.prepare(`
    INSERT INTO members (id, name, class, instructions, created_at, updated_at)
    VALUES (:id, :name, :class, :instructions, :time, :time)
    ON CONFLICT (id) DO UPDATE SET name = excluded.name, class = excluded.class,
      instructions = excluded.instructions, updated_at = excluded.updated_at`);
  const removeMember = database.prepare('DELETE FROM members WHERE id = ?');

  const quests = database.prepare(`SELECT ${QUEST_COLUMNS} FROM quests ORDER BY created_at, id`);
  const quest = database.prepare(`SELECT ${QUEST_COLUMNS} FROM quests WHERE id = ?`);
  const countQuests = database.prepare('SELECT count(*) AS total FROM quests');
  const upsertQuest = database.prepare(`
    INSERT INTO quests (id, title, goal, assignee_id, state, created_at, updated_at)
    VALUES (:id, :title, :goal, :assigneeId, 'draft', :time, :time)
    ON CONFLICT (id) DO UPDATE SET title = excluded.title, goal = excluded.goal,
      assignee_id = excluded.assignee_id, updated_at = excluded.updated_at`);
  const removeQuest = database.prepare('DELETE FROM quests WHERE id = ?');

  function transaction<T>(begin: 'BEGIN' | 'BEGIN IMMEDIATE', work: () => T): T {
    try {
      database.exec(begin);
      const result = work();
      database.exec('COMMIT');
      return result;
    } catch (error) {
      try {
        if (database.isOpen && database.isTransaction) database.exec('ROLLBACK');
      } catch {
        // Report the original failure, not the cleanup.
      }
      throw error instanceof StorageError ? error : new StorageError('storage_failed', error);
    }
  }

  return {
    readGuild: (): { members: Member[]; quests: Quest[] } => transaction('BEGIN', () => ({
      members: members.all().map((row) => MemberSchema.parse(row)),
      quests: quests.all().map((row) => QuestSchema.parse(row)),
    })),
    saveMember: (id: string, input: MemberInput): Member => transaction('BEGIN IMMEDIATE', () => {
      if (!member.get(id) && Number(countMembers.get()?.total) >= MAX_MEMBERS) throw new StorageError('limit_reached');
      const { name, class: memberClass, instructions } = input;
      upsertMember.run({ id, name, class: memberClass, instructions, time: now().toISOString() });
      return MemberSchema.parse(member.get(id));
    }),
    deleteMember: (id: string): void => transaction('BEGIN IMMEDIATE', () => { removeMember.run(id); }),
    saveQuest: (id: string, input: QuestInput): Quest => transaction('BEGIN IMMEDIATE', () => {
      if (!quest.get(id) && Number(countQuests.get()?.total) >= MAX_QUESTS) throw new StorageError('limit_reached');
      const { title, goal, assigneeId } = input;
      if (assigneeId !== null && !member.get(assigneeId)) throw new StorageError('unknown_member');
      upsertQuest.run({ id, title, goal, assigneeId, time: now().toISOString() });
      return QuestSchema.parse(quest.get(id));
    }),
    deleteQuest: (id: string): void => transaction('BEGIN IMMEDIATE', () => { removeQuest.run(id); }),
    close: (): void => { if (database.isOpen) database.close(); },
  };
}
