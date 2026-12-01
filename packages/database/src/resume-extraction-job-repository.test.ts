import { describe, expect, it, vi } from 'vitest';

import { ResumeExtractionJobRepository } from './resume-extraction-job-repository';

function createDatabase(): { transaction: ReturnType<typeof vi.fn> } {
  return {
    transaction: vi.fn(async (callback: (transaction: unknown) => Promise<unknown>) => callback({})),
  };
}

describe('ResumeExtractionJobRepository', () => {
  it('uses a transaction to claim work', async () => {
    const database = createDatabase();
    const repository = new ResumeExtractionJobRepository(database as never);

    await expect(repository.claimNext('worker-1', 'lease-1')).rejects.toThrow();
    expect(database.transaction).toHaveBeenCalledOnce();
  });

  it('uses a transaction to fence a failed completion with its lease', async () => {
    const database = createDatabase();
    const repository = new ResumeExtractionJobRepository(database as never);

    await expect(repository.fail('job-1', 'version-1', 'lease-1', 'unreadable_document')).rejects.toThrow();
    expect(database.transaction).toHaveBeenCalledOnce();
  });
});
