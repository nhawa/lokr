import { describe, expect, it, vi } from 'vitest';

import { retrySchedule } from './job.js';
import { runOnce } from './index.js';

describe('retrySchedule', () => {
  it('only schedules transient failures', () => {
    expect(retrySchedule('unreadable_document', 0)).toBeNull();
    expect(retrySchedule('transient_parser_failure', 3)).toBeNull();
    expect(retrySchedule('transient_parser_failure', 0)).toBeInstanceOf(Date);
  });
});

describe('runOnce', () => {
  it('does nothing when no queued job is available', async () => {
    const repository = { claimNext: vi.fn().mockResolvedValue(null), complete: vi.fn(), fail: vi.fn() };
    const processor = vi.fn();

    await expect(runOnce('worker-1', processor, repository as never)).resolves.toBe(false);

    expect(processor).not.toHaveBeenCalled();
    expect(repository.complete).not.toHaveBeenCalled();
  });

  it('claims once and completes successful work with its lease token', async () => {
    const job = { id: 'job-1', versionId: 'version-1', leaseToken: 'lease-1' };
    const repository = { claimNext: vi.fn().mockResolvedValue(job), complete: vi.fn().mockResolvedValue(true), fail: vi.fn() };

    await expect(runOnce('worker-1', async function processJob() {
      return { status: 'completed' as const, text: 'Extracted text' };
    }, repository as never)).resolves.toBe(true);

    expect(repository.claimNext).toHaveBeenCalledWith('worker-1', expect.any(String));
    expect(repository.complete).toHaveBeenCalledWith('job-1', 'version-1', 'lease-1', 'Extracted text');
  });

  it('does not complete when processing is unavailable', async () => {
    const job = { id: 'job-1', versionId: 'version-1', leaseToken: 'lease-1' };
    const repository = { claimNext: vi.fn().mockResolvedValue(job), complete: vi.fn(), fail: vi.fn() };

    await expect(runOnce('worker-1', async function unavailable() {
      return { status: 'unavailable' as const };
    }, repository as never)).resolves.toBe(true);

    expect(repository.complete).not.toHaveBeenCalled();
    expect(repository.fail).not.toHaveBeenCalled();
  });

  it('persists a terminal processor failure with its lease token', async () => {
    const job = { id: 'job-1', versionId: 'version-1', leaseToken: 'lease-1' };
    const repository = { claimNext: vi.fn().mockResolvedValue(job), complete: vi.fn(), fail: vi.fn().mockResolvedValue(true) };

    await expect(runOnce('worker-1', async function failed() {
      return { status: 'failed' as const, failure: 'unreadable_document' as const };
    }, repository as never)).resolves.toBe(true);

    expect(repository.fail).toHaveBeenCalledWith('job-1', 'version-1', 'lease-1', 'unreadable_document');
    expect(repository.complete).not.toHaveBeenCalled();
  });

  it('maps an unexpected processor error to a safe transient failure', async () => {
    const job = { id: 'job-1', versionId: 'version-1', leaseToken: 'lease-1' };
    const repository = { claimNext: vi.fn().mockResolvedValue(job), complete: vi.fn(), fail: vi.fn().mockResolvedValue(true) };

    await expect(runOnce('worker-1', async function failed() {
      throw new Error('parser detail must not escape');
    }, repository as never)).resolves.toBe(true);

    expect(repository.fail).toHaveBeenCalledWith('job-1', 'version-1', 'lease-1', 'transient_parser_failure');
    expect(repository.complete).not.toHaveBeenCalled();
  });
});
