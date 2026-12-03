import { z } from 'zod';
import { opaqueIdSchema } from '../api-contract/common';

const boundedText = (max: number) => z.string().min(1).max(max).refine(value => /\S/.test(value) && !value.includes('\0'));
export const interviewQuestionSchema = z.object({
  question: boundedText(1000), rationale: boundedText(1000), talkingPoints: z.array(boundedText(500)).min(1).max(6),
  answerStructure: boundedText(2000), jobEvidence: boundedText(1000), cvEvidence: boundedText(1000),
}).strict();
export const interviewResultSchema = z.object({ questions: z.array(interviewQuestionSchema).min(1).max(12) }).strict()
  .refine(value => new TextEncoder().encode(JSON.stringify(value)).length <= 65536, 'Result is too large.');
export const createInterviewSessionSchema = z.object({
  applicationId: opaqueIdSchema, model: z.string().trim().min(1).max(200).refine(value => !value.includes('\0')), consent: z.literal(true), result: interviewResultSchema,
}).strict();
export const updateInterviewSessionSchema = z.object({ answers: z.array(z.string().max(10000).refine(value => !value.includes('\0'))).min(1).max(12) }).strict();
export type InterviewQuestion = z.infer<typeof interviewQuestionSchema>;
export type InterviewResult = z.infer<typeof interviewResultSchema>;
export type InterviewSession = { id: string; applicationId: string; model: string; result: InterviewResult; answers: string[]; createdAt: string };
