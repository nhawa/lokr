import { workerConfiguration } from './index.js';

export type WorkerHealth = Readonly<{ live: true; claimState: 'disabled' | 'enabled' }>;

/** The worker remains live while claims are disabled during staged deployment. */
export function workerHealth(claimState: WorkerHealth['claimState'] = 'disabled'): WorkerHealth {
  void workerConfiguration();
  return { live: true, claimState };
}
