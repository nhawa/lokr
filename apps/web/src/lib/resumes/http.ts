import type { ZodError } from 'zod';

import { problem, problemResponse, validationProblem } from '../api-contract/problem';
import { ResumeError } from './backend';

export function requestId(): string { return `request_${crypto.randomUUID().replaceAll('-', '')}`; }

export function validationResponse(id: string, error: ZodError): Response {
  return problemResponse(validationProblem(id, error.issues.map((issue) => ({ path: issue.path.join('.') || 'body', code: issue.code, message: issue.message }))));
}

export function resumeErrorResponse(error: unknown, id: string): Response {
  if (error instanceof ResumeError) return problemResponse(problem(error.code, id));
  const details = error instanceof Error ? { name: error.name, message: error.message } : { value: String(error) };
  console.error('Unexpected resume API error', { requestId: id, ...details });
  return problemResponse(problem('internal_error', id));
}
