import { describe, expect, it, vi } from 'vitest';

import { retrySchedule } from './job.js';
import { main, runOnce, WORKER_CONCURRENCY } from './index.js';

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

    expect(repository.claimNext).toHaveBeenCalledWith('worker-1', expect.any(String), expect.any(String));
    expect(repository.complete).toHaveBeenCalledWith('job-1', 'version-1', 'lease-1', 'Extracted text');
  });

  it('schedules unavailable processing as a retryable failure', async () => {
    const job = { id: 'job-1', versionId: 'version-1', leaseToken: 'lease-1' };
    const repository = { claimNext: vi.fn().mockResolvedValue(job), complete: vi.fn(), fail: vi.fn() };

    await expect(runOnce('worker-1', async function unavailable() {
      return { status: 'unavailable' as const };
    }, repository as never)).resolves.toBe(true);

    expect(repository.complete).not.toHaveBeenCalled();
    expect(repository.fail).toHaveBeenCalledWith('job-1', 'version-1', 'lease-1', 'processing_unavailable');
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

  it('renews a long-running lease and does not publish after ownership is lost', async () => {
    const job = { id: 'job-1', versionId: 'version-1', leaseToken: 'lease-1' };
    let finish!: (result: { status: 'completed'; text: string }) => void;
    let renewed!: () => void;
    const renewedOnce = new Promise<void>((resolve) => { renewed = resolve; });
    const repository = {
      claimNext: vi.fn().mockResolvedValue(job),
      renewLease: vi.fn().mockImplementation(() => { renewed(); return null; }),
      complete: vi.fn(),
      fail: vi.fn(),
    };
    let processingSignal!: AbortSignal;
    const running = runOnce('worker-1', (_job, signal) => { processingSignal = signal; return new Promise((resolve) => { finish = resolve; }); }, repository as never, 1);
    await renewedOnce;
    finish({ status: 'completed', text: 'Private document' });
    await expect(running).resolves.toBe(true);
    expect(processingSignal.aborted).toBe(true);
    expect(repository.renewLease).toHaveBeenCalledWith(job.id, job.leaseToken);
    expect(repository.complete).not.toHaveBeenCalled();
    expect(repository.fail).not.toHaveBeenCalled();
  });

  it('continues and publishes after a successful heartbeat', async () => {
    const job = { id: 'job-1', versionId: 'version-1', leaseToken: 'lease-1' };
    let finish!: (result: { status: 'completed'; text: string }) => void;
    let renewed!: () => void;
    const renewedOnce = new Promise<void>((resolve) => { renewed = resolve; });
    const repository = {
      claimNext: vi.fn().mockResolvedValue(job),
      renewLease: vi.fn().mockImplementation(async () => { renewed(); return new Date(); }),
      complete: vi.fn().mockResolvedValue(true),
      fail: vi.fn(),
    };
    const running = runOnce('worker-1', () => new Promise((resolve) => { finish = resolve; }), repository, 1);
    await renewedOnce;
    finish({ status: 'completed', text: 'Extracted' });
    await expect(running).resolves.toBe(true);
    expect(repository.complete).toHaveBeenCalledWith(job.id, job.versionId, job.leaseToken, 'Extracted');
  });

  it('keeps polling after an empty queue and stops cleanly on abort', async () => {
    const shutdown = new AbortController();
    let claims = 0;
    const job = { id: 'job-1', versionId: 'version-1', leaseToken: 'lease-1' };
    const repository = {
      claimNext: vi.fn().mockImplementation(async () => ++claims === WORKER_CONCURRENCY + 1 ? job : null),
      renewLease: vi.fn(),
      complete: vi.fn().mockImplementation(async () => { shutdown.abort(); return true; }),
      fail: vi.fn(),
    };
    await main(repository as never, async () => ({ status: 'completed', text: 'Extracted' }), shutdown.signal);
    expect(repository.complete).toHaveBeenCalledWith(job.id, job.versionId, job.leaseToken, 'Extracted');
    expect(claims).toBeGreaterThan(WORKER_CONCURRENCY);
  });

  it('does not claim when parser capacity is unavailable', async () => {
    const shutdown = new AbortController();
    const repository = { claimNext: vi.fn(), renewLease: vi.fn(), complete: vi.fn(), fail: vi.fn() };
    await main(repository as never, vi.fn(), shutdown.signal, async () => {
      shutdown.abort();
      return null;
    });
    expect(repository.claimNext).not.toHaveBeenCalled();
  });
});
