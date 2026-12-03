import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { once } from 'node:events';
import {
  documentParseFailureSchema, documentParseResultSchema, MAX_PARSER_CONTROL_BYTES,
  parserHelloSchema, parserRequestSchema, parserResponseSchema,
  type DocumentMimeType, type DocumentParseOutcome,
} from '@lokr/documents/contracts';

const BRIDGE = '/usr/local/bin/parser-bridge';
const DEADLINE_MS = 35_000;
const decoder = new TextDecoder('utf-8', { fatal: true });

function frame(value: object): Buffer {
  const payload = Buffer.from(JSON.stringify(value), 'utf8');
  if (payload.length > MAX_PARSER_CONTROL_BYTES) throw new Error('Control frame too large');
  const prefix = Buffer.allocUnsafe(4);
  prefix.writeUInt32BE(payload.length);
  return Buffer.concat([prefix, payload]);
}

class Reader {
  private readonly iterator: AsyncIterator<string | Buffer>;
  private pending: Buffer<ArrayBufferLike> = Buffer.alloc(0);
  constructor(stream: NodeJS.ReadableStream) {
    this.iterator = stream[Symbol.asyncIterator]();
  }
  async read(size: number): Promise<Buffer> {
    const result = Buffer.allocUnsafe(size);
    let offset = 0;
    while (offset < size) {
      if (!this.pending.length) {
        const next = await this.iterator.next();
        if (next.done) throw new Error('Unexpected EOF');
        if (typeof next.value === 'string') throw new Error('Invalid bridge stream');
        this.pending = next.value;
      }
      const count = Math.min(size - offset, this.pending.length);
      this.pending.copy(result, offset, 0, count);
      this.pending = this.pending.subarray(count);
      offset += count;
    }
    return result;
  }
  async control(): Promise<unknown> {
    const size = (await this.read(4)).readUInt32BE();
    if (!size || size > MAX_PARSER_CONTROL_BYTES) throw new Error('Invalid control length');
    return JSON.parse(decoder.decode(await this.read(size)));
  }
  async end(): Promise<void> {
    if (this.pending.length) throw new Error('Trailing data');
    const next = await this.iterator.next();
    if (!next.done) throw new Error('Trailing data');
  }
}

export class ParserReservation {
  private readonly reader: Reader;
  private readonly timer: NodeJS.Timeout;
  private readonly abort: () => void;
  private requestId: string | undefined;
  private closed = false;
  private constructor(private readonly child: ChildProcessWithoutNullStreams, private readonly signal: AbortSignal) {
    this.reader = new Reader(child.stdout);
    // Errors are deliberately not logged: socket/child diagnostics may contain private data.
    child.on('error', () => this.close());
    child.stdin.on('error', () => this.close());
    child.stderr.resume();
    this.abort = () => this.cancel();
    signal.addEventListener('abort', this.abort, { once: true });
    this.timer = setTimeout(() => this.close(), DEADLINE_MS);
    this.timer.unref();
    if (signal.aborted) this.abort();
  }

  static async acquire(signal: AbortSignal): Promise<ParserReservation | null> {
    if (signal.aborted) return null;
    const reservation = new ParserReservation(spawn(BRIDGE, [], { stdio: ['pipe', 'pipe', 'pipe'] }), signal);
    try {
      const hello = parserHelloSchema.parse(await reservation.reader.control());
      if (hello.type !== 'hello' || signal.aborted || reservation.closed) {
        reservation.close();
        return null;
      }
      return reservation;
    } catch {
      reservation.close();
      return null;
    }
  }

  async parse(input: Readonly<{ mimeType: DocumentMimeType; bytes: Uint8Array }>, requestId: string): Promise<DocumentParseOutcome> {
    const request = parserRequestSchema.parse({ version: 1, type: 'parse', requestId, mimeType: input.mimeType, byteLength: input.bytes.byteLength });
    this.requestId = requestId;
    if (this.closed || this.signal.aborted) throw new Error('Parser reservation closed');
    this.child.stdin.write(frame(request));
    if (!this.child.stdin.write(input.bytes)) {
      await Promise.race([
        once(this.child.stdin, 'drain'),
        once(this.child.stdin, 'close').then(() => { throw new Error('Bridge closed'); }),
      ]);
    }
    const response = parserResponseSchema.parse(await this.reader.control());
    if (response.requestId !== requestId) throw new Error('Mismatched request');
    if (!response.ok) {
      await this.reader.end();
      return { ok: false, failure: documentParseFailureSchema.parse(response.failure) };
    }
    const bytes = await this.reader.read(response.byteLength);
    const text = decoder.decode(bytes);
    const result = documentParseResultSchema.parse({ text, truncated: response.truncated, byteLength: bytes.byteLength });
    await this.reader.end();
    return { ok: true, result };
  }

  cancel(): void {
    if (this.requestId && !this.child.stdin.destroyed) {
      this.child.stdin.write(frame({ version: 1, type: 'cancel', requestId: this.requestId }), () => this.close());
      setTimeout(() => this.close(), 100).unref();
    } else this.close();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    this.signal.removeEventListener('abort', this.abort);
    this.child.stdin.destroy();
    this.child.stdout.destroy();
    this.child.kill();
  }
}
