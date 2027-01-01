import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  GuildSchema,
  MAX_MEMBERS,
  MAX_QUESTS,
  MemberInputSchema,
  MemberSchema,
  QuestInputSchema,
  QuestSchema,
  RecordIdSchema,
} from '../src/index.js';

const id = '0b8f8c1e-6d0e-4f5c-9a53-0a4f5f4b7c11';
const times = { createdAt: '2027-01-02T10:00:00.000Z', updatedAt: '2027-01-02T10:00:00.000Z' };
const memberInput = { name: 'Кузнец ⚒️', class: 'smith', instructions: 'Line one\nLine two' };
const questInput = { title: 'Fix the <b>gate</b>', goal: 'Make it "open"; quietly', assigneeId: id };
const member = { id, ...memberInput, ...times };
const quest = { id, ...questInput, state: 'draft', ...times };
const guild = { protocolVersion: 2, members: [member], quests: [quest] };

test('definitions survive a JSON round trip unchanged', () => {
  for (const [schema, value] of [
    [MemberInputSchema, memberInput], [QuestInputSchema, questInput],
    [MemberSchema, member], [QuestSchema, quest], [GuildSchema, guild],
  ] as const) {
    assert.deepEqual(schema.parse(JSON.parse(JSON.stringify(value)) as unknown), value);
  }
  assert.equal(QuestInputSchema.parse({ ...questInput, assigneeId: null }).assigneeId, null);
});

test('text is trimmed before its length is checked', () => {
  const name = (value: string) => MemberInputSchema.safeParse({ ...memberInput, name: value });
  assert.equal(name('  Ada  ').data?.name, 'Ada');
  assert.ok(name('A').success);
  assert.ok(name(` ${'a'.repeat(40)} `).success);
  for (const value of ['', '   ', 'a'.repeat(41)]) assert.equal(name(value).success, false);

  const title = (value: string) => QuestInputSchema.safeParse({ ...questInput, title: value }).success;
  assert.ok(title('a'.repeat(80)));
  for (const value of ['', ' ', 'a'.repeat(81)]) assert.equal(title(value), false);

  const goal = (value: string) => QuestInputSchema.safeParse({ ...questInput, goal: value }).success;
  assert.ok(goal('a'.repeat(4000)));
  for (const value of ['', '\n', 'a'.repeat(4001)]) assert.equal(goal(value), false);

  const instructions = (value: string) => MemberInputSchema.safeParse({ ...memberInput, instructions: value }).success;
  assert.ok(instructions(''));
  assert.ok(instructions('a'.repeat(4000)));
  assert.equal(instructions('a'.repeat(4001)), false);
});

test('text that storage could not return exactly is rejected', () => {
  for (const text of ['a\0b', 'a\ud800b', 'a\u001bb']) {
    assert.equal(MemberInputSchema.safeParse({ ...memberInput, name: text }).success, false);
    assert.equal(QuestInputSchema.safeParse({ ...questInput, goal: text }).success, false);
  }
  assert.equal(MemberInputSchema.safeParse({ ...memberInput, name: 'two\nlines' }).success, false);
  assert.ok(QuestInputSchema.safeParse({ ...questInput, goal: 'a\tb\r\nc' }).success);
});

test('definitions cannot claim activity, unknown classes or extra data', () => {
  assert.equal(QuestSchema.safeParse({ ...quest, state: 'running' }).success, false);
  assert.equal(MemberInputSchema.safeParse({ ...memberInput, class: 'wizard' }).success, false);
  assert.equal(MemberInputSchema.safeParse({ ...memberInput, apiKey: 'private' }).success, false);
  assert.equal(QuestInputSchema.safeParse({ ...questInput, state: 'draft' }).success, false);
  assert.equal(GuildSchema.safeParse({ ...guild, protocolVersion: 1 }).success, false);
});

test('record IDs are lowercase UUIDs', () => {
  assert.ok(RecordIdSchema.safeParse(id).success);
  for (const value of ['', id.toUpperCase(), `${id}\n`, id.slice(1), '../guild', id.replaceAll('-', '')]) {
    assert.equal(RecordIdSchema.safeParse(value).success, false, JSON.stringify(value));
  }
});

test('a guild cannot exceed the record limits', () => {
  assert.equal(MAX_MEMBERS, 50);
  assert.equal(MAX_QUESTS, 200);
  const many = <T>(value: T, count: number) => Array.from({ length: count }, () => value);
  assert.ok(GuildSchema.safeParse({ ...guild, members: many(member, 50), quests: many(quest, 200) }).success);
  assert.equal(GuildSchema.safeParse({ ...guild, members: many(member, 51) }).success, false);
  assert.equal(GuildSchema.safeParse({ ...guild, quests: many(quest, 201) }).success, false);
});
