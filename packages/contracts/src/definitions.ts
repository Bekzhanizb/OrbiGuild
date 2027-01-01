import { z } from 'zod';

export const MAX_MEMBERS = 50;
export const MAX_QUESTS = 200;

// Lone surrogates and control characters would not survive storage and display unchanged.
const line = (max: number) => z.string().trim().min(1).max(max).regex(/^[^\p{Cc}\p{Cs}]*$/u);
const multiline = () => z.string().trim().max(4000).regex(/^(?:[^\p{Cc}\p{Cs}]|[\n\r\t])*$/u);

export const RecordIdSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

// A class is a label only. It never grants a capability.
export const MemberClassSchema = z.enum(['scribe', 'smith', 'scout', 'warden']);

const recordFields = {
  id: RecordIdSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
};

export const MemberInputSchema = z.strictObject({
  name: line(40),
  class: MemberClassSchema,
  instructions: multiline(),
});

export const MemberSchema = z.strictObject({ ...MemberInputSchema.shape, ...recordFields });

export const QuestInputSchema = z.strictObject({
  title: line(80),
  goal: multiline().min(1),
  assigneeId: RecordIdSchema.nullable(),
});

// Nothing can run a quest yet, so no other state can be represented.
export const QuestSchema = z.strictObject({
  ...QuestInputSchema.shape,
  ...recordFields,
  state: z.literal('draft'),
});

export const GuildSchema = z.strictObject({
  protocolVersion: z.literal(2),
  members: z.array(MemberSchema).max(MAX_MEMBERS),
  quests: z.array(QuestSchema).max(MAX_QUESTS),
});

export type RecordId = z.infer<typeof RecordIdSchema>;
export type MemberClass = z.infer<typeof MemberClassSchema>;
export type MemberInput = z.infer<typeof MemberInputSchema>;
export type Member = z.infer<typeof MemberSchema>;
export type QuestInput = z.infer<typeof QuestInputSchema>;
export type Quest = z.infer<typeof QuestSchema>;
export type Guild = z.infer<typeof GuildSchema>;
