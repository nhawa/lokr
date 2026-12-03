import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const bridge = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock('node:child_process', () => ({ spawn: bridge.spawn }));
import { ParserReservation } from './parser-bridge.js';

const requestId = '018cc251-f400-7000-8000-000000000001';
const input = { mimeType: 'application/pdf' as const, bytes: Buffer.from('%PDF-') };
function frame(value: object): Buffer {
  const json = Buffer.from(JSON.stringify(value));
  const header = Buffer.alloc(4);
  header.writeUInt32BE(json.length);
  return Buffer.concat([header, json]);
}
function child() {
  const process = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
    kill() { this.stdin.destroy(); this.stdout.destroy(); return true; },
  });
  bridge.spawn.mockReturnValue(process);
  return process;
}

beforeEach(() => bridge.spawn.mockReset());

describe('parser bridge', () => {
  it('reserves before sending bytes and validates a complete result', async () => {
    const process = child();
    const acquiring = ParserReservation.acquire(new AbortController().signal);
    process.stdout.write(frame({ version: 1, type: 'hello' }));
    const reservation = await acquiring;
    expect(reservation).not.toBeNull();
    const result = reservation!.parse(input, requestId);
    process.stdout.end(Buffer.concat([frame({ version: 1, type: 'result', requestId, ok: true, truncated: false, byteLength: 4 }), Buffer.from('text')]));
    await expect(result).resolves.toEqual({ ok: true, result: { text: 'text', truncated: false, byteLength: 4 } });
    reservation!.close();
  });

  it('does not grant capacity for busy or invalid handshakes', async () => {
    for (const greeting of [{ version: 1, type: 'busy' }, { version: 1, type: 'hello', extra: true }]) {
      const process = child();
      const acquiring = ParserReservation.acquire(new AbortController().signal);
      process.stdout.write(frame(greeting));
      await expect(acquiring).resolves.toBeNull();
    }
  });

  it('rejects mismatched IDs, invalid UTF-8 and trailing bytes', async () => {
    for (const [id, payload] of [[requestId.replace('000000000001', '000000000002'), Buffer.from('ok')], [requestId, Buffer.from([0xc0, 0xaf])], [requestId, Buffer.from('ok!')]] as const) {
      const process = child();
      const acquiring = ParserReservation.acquire(new AbortController().signal);
      process.stdout.write(frame({ version: 1, type: 'hello' }));
      const reservation = (await acquiring)!;
      const result = reservation.parse(input, requestId);
      process.stdout.end(Buffer.concat([frame({ version: 1, type: 'result', requestId: id, ok: true, truncated: false, byteLength: 2 }), payload]));
      await expect(result).rejects.toThrow();
      reservation.close();
    }
  });

  it('rejects oversized control frames without allocating their claimed size', async () => {
    const process = child();
    const acquiring = ParserReservation.acquire(new AbortController().signal);
    const header = Buffer.alloc(4);
    header.writeUInt32BE(0xffffffff);
    process.stdout.write(header);
    await expect(acquiring).resolves.toBeNull();
  });

  it('cancels an active parse and rejects its pending result', async () => {
    const process = child();
    const writes: Buffer[] = [];
    process.stdin.on('data', (chunk: Buffer) => writes.push(chunk));
    const acquiring = ParserReservation.acquire(new AbortController().signal);
    process.stdout.write(frame({ version: 1, type: 'hello' }));
    const reservation = (await acquiring)!;
    const result = reservation.parse(input, requestId);
    reservation.cancel();
    await expect(result).rejects.toThrow();
    expect(Buffer.concat(writes).includes(frame({ version: 1, type: 'cancel', requestId }))).toBe(true);
  });
});
