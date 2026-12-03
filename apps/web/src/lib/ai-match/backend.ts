import 'server-only';
import { AiMatchTaskRepository, getDatabase } from '@lokr/database';

export function getAiMatchTaskRepository(): AiMatchTaskRepository {
  return new AiMatchTaskRepository(getDatabase());
}
