import 'server-only';

import { ApplicationRepository, getDatabase } from '@lokr/database';

export function getApplicationRepository(): ApplicationRepository {
  return new ApplicationRepository(getDatabase());
}
