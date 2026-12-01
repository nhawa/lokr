import { z } from 'zod';

export const aiRunnerProtocolVersion = 1;

const taskIdSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/);
const errorCodeSchema = z.enum([
  'AUTH',
  'NOT_INSTALLED',
  'TIMEOUT',
  'LIMIT',
  'BAD_OUTPUT',
  'UNSUPPORTED',
  'INTERNAL',
]);

export const aiRunnerRequestSchema = z.object({
  protocolVersion: z.literal(aiRunnerProtocolVersion),
  requestId: taskIdSchema,
  task: z.object({
    taskId: taskIdSchema,
    type: z.enum(['resume_match', 'resume_tailor', 'interview_prep']),
    schemaVersion: z.literal(1),
    input: z.record(z.string(), z.unknown()),
    options: z.object({
      timeoutMs: z.number().int().positive().max(90_000),
      maxOutputBytes: z.number().int().positive().max(262_144),
    }).strict(),
  }).strict(),
  connection: z.object({
    id: taskIdSchema,
    kind: z.literal('cli'),
    provider: z.string().min(1).max(100),
    model: z.string().min(1).max(200).optional(),
  }).strict(),
}).strict();

export const aiRunnerResponseSchema = z.object({
  protocolVersion: z.literal(aiRunnerProtocolVersion),
  requestId: taskIdSchema,
  result: z.object({
    taskId: taskIdSchema,
    schemaVersion: z.literal(1),
    status: z.enum(['completed', 'failed', 'cancelled']),
    output: z.record(z.string(), z.unknown()).optional(),
    error: z.object({
      code: errorCodeSchema,
      message: z.string().min(1).max(500),
    }).strict().optional(),
  }).strict(),
}).strict().superRefine((response, context) => {
  const { result } = response;
  if (result.status === 'completed' && (!result.output || result.error)) {
    context.addIssue({ code: 'custom', message: 'Completed results require output and no error.', path: ['result'] });
  }
  if (result.status === 'failed' && (!result.error || result.output)) {
    context.addIssue({ code: 'custom', message: 'Failed results require an error and no output.', path: ['result'] });
  }
  if (result.status === 'cancelled' && (result.output || result.error)) {
    context.addIssue({ code: 'custom', message: 'Cancelled results cannot include output or an error.', path: ['result'] });
  }
});

export type AIRunnerRequest = z.infer<typeof aiRunnerRequestSchema>;
export type AIRunnerResponse = z.infer<typeof aiRunnerResponseSchema>;
