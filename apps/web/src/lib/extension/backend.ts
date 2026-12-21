import 'server-only';

import { ExtensionTokenRepository, getDatabase, JobRepository } from '@lokr/database';

export function getExtensionTokenRepository(): ExtensionTokenRepository {
  return new ExtensionTokenRepository(getDatabase());
}

export function getExtensionJobRepository(): JobRepository {
  return new JobRepository(getDatabase());
}
