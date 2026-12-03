import 'server-only';
import { getDatabase, InterviewSessionRepository } from '@lokr/database';

export function getInterviewSessionRepository(): InterviewSessionRepository {
  return new InterviewSessionRepository(getDatabase());
}
