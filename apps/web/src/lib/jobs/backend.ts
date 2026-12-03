import 'server-only';

import { getDatabase, JobRepository } from '@lokr/database';

export function getJobRepository(): JobRepository {
  return new JobRepository(getDatabase());
}
