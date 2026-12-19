import { z } from 'zod';
import { opaqueIdSchema } from '../api-contract/common';

const boundedText = (max: number) => z.string().min(1).max(max).refine(value => /\S/.test(value) && !value.includes('\0'));
export const interviewLanguageSchema = z.enum(['job', 'id', 'en']);
const answerText = z.string().max(10000).refine(value => !value.includes('\0'));
export const interviewTipsSchema = z.object({
  lookingFor: boundedText(1000),
  pointsToCover: z.array(boundedText(500)).min(1).max(6),
  framework: boundedText(1000),
  industry: z.object({
    metrics: z.array(boundedText(300)).max(6), tools: z.array(boundedText(300)).max(6), terminology: z.array(boundedText(300)).max(6),
  }).strict(),
  mistakes: z.array(boundedText(500)).min(1).max(6),
  proTip: boundedText(1000),
}).strict();
export const answerEvaluationSchema = z.object({
  score: z.number().int().min(0).max(100),
  strengths: z.array(boundedText(500)).min(1).max(6),
  improvements: z.array(boundedText(500)).min(1).max(6),
  missingPoints: z.array(boundedText(500)).max(6),
  relevance: boundedText(1000),
  relevanceScore: z.number().int().min(0).max(100),
  suggestedAnswer: boundedText(3000),
}).strict();
export const interviewQuestionSchema = z.object({
  question: boundedText(1000), rationale: boundedText(1000), talkingPoints: z.array(boundedText(500)).min(1).max(6),
  answerType: z.enum(['experience', 'technical', 'gap']).optional(), answerStructure: boundedText(2000),
  jobEvidence: boundedText(1000), cvEvidence: boundedText(1000), tips: interviewTipsSchema.optional(),
}).strict();
export const interviewResultSchema = z.object({ questions: z.array(interviewQuestionSchema).min(1).max(12) }).strict()
  .refine(value => new TextEncoder().encode(JSON.stringify(value)).length <= 65536, 'Result is too large.');
export const createInterviewSessionSchema = z.object({
  applicationId: opaqueIdSchema, model: z.string().trim().min(1).max(200).refine(value => !value.includes('\0')), consent: z.literal(true), result: interviewResultSchema,
}).strict();
export const createInterviewRunSchema = z.object({
  applicationId: opaqueIdSchema,
  model: z.string().trim().min(1).max(200).refine(value => !value.includes('\0')),
  consent: z.literal(true),
  questionCount: z.number().int().min(4).max(12),
  language: interviewLanguageSchema,
  cvSource: z.enum(['tailored', 'source']),
  result: interviewResultSchema,
}).strict();
export const saveAnswerSchema = z.object({ index: z.number().int().min(0).max(11), text: answerText }).strict();
export const saveEvaluationSchema = z.object({ index: z.number().int().min(0).max(11), evaluation: answerEvaluationSchema }).strict();
export const updateInterviewSessionSchema = z.object({ answers: z.array(z.string().max(10000).refine(value => !value.includes('\0'))).min(1).max(12) }).strict();
export type InterviewQuestion = z.infer<typeof interviewQuestionSchema>;
export type InterviewResult = z.infer<typeof interviewResultSchema>;
export type AnswerEvaluation = z.infer<typeof answerEvaluationSchema>;
export type InterviewTips = z.infer<typeof interviewTipsSchema>;
export type InterviewSession = {
  id: string; applicationId: string; model: string; result: InterviewResult; answers: string[]; createdAt: string;
  status: 'legacy' | 'in_progress' | 'completed'; questionCount: number | null;
  language: 'job' | 'id' | 'en' | null; cvSource: 'tailored' | 'source' | null;
  answerState: ('draft' | 'submitted' | 'evaluated')[];
  evaluations: (AnswerEvaluation | null)[];
  completedAt: string | null; updatedAt: string;
};
