import { once } from 'node:events';
import { createWriteStream } from 'node:fs';
import { documentMimeTypeSchema, documentParseFailureSchema, documentParseResultSchema, MAX_EXTRACTED_TEXT_BYTES } from '../../../packages/documents/src/contracts.js';
import { SafeLocalDocumentParser } from '../../../packages/documents/src/local-parser.js';
import { syntheticDocx, syntheticPdf } from './fixtures.js';

const MAX_FRAME = 64 * 1024;
const MAX_INPUT = 10 * 1024 * 1024;
const decoder = new TextDecoder('utf-8', { fatal: true });
const iterator = process.stdin[Symbol.asyncIterator]();
let buffered = Buffer.alloc(0);

// Parse this flat object explicitly: JSON.parse alone accepts duplicate keys.
function parseHeader(text: string): Record<string, unknown> {
  let position = 0;
  const whitespace = () => { while (position < text.length && /[\x20\t\r\n]/.test(text[position]!)) position++; };
  const token = (): unknown => {
    whitespace();
    const match = /^(?:"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/.exec(text.slice(position));
    if (!match) throw new Error('invalid json');
    position += match[0].length;
    return JSON.parse(match[0]) as unknown;
  };
  whitespace();
  if (text[position++] !== '{') throw new Error('invalid json');
  const result: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  whitespace();
  if (text[position] === '}') position++;
  else for (;;) {
    const key = token();
    if (typeof key !== 'string' || Object.hasOwn(result, key)) throw new Error('invalid key');
    whitespace();
    if (text[position++] !== ':') throw new Error('invalid json');
    result[key] = token();
    whitespace();
    const separator = text[position++];
    if (separator === '}') break;
    if (separator !== ',') throw new Error('invalid json');
  }
  whitespace();
  if (position !== text.length) throw new Error('trailing json');
  return result;
}

async function readExactly(length: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let remaining = length;
  while (remaining) {
    if (!buffered.length) {
      const next = await iterator.next();
      if (next.done) throw new Error('incomplete input');
      buffered = Buffer.from(next.value as Uint8Array);
    }
    const count = Math.min(remaining, buffered.length);
    chunks.push(buffered.subarray(0, count));
    buffered = buffered.subarray(count);
    remaining -= count;
  }
  return chunks.length === 1 ? chunks[0]! : Buffer.concat(chunks, length);
}

async function writeAll(stream: NodeJS.WritableStream, data: Uint8Array): Promise<void> {
  if (!stream.write(data)) await once(stream, 'drain');
}

async function main(): Promise<void> {
  const headerLength = (await readExactly(4)).readUInt32BE();
  if (!headerLength || headerLength > MAX_FRAME) throw new Error('invalid frame');
  const request = parseHeader(decoder.decode(await readExactly(headerLength)));
  if (Object.keys(request).sort().join(',') !== 'byteLength,mimeType,requestId,type,version' ||
      request.version !== 1 || request.type !== 'parse' ||
      typeof request.requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(request.requestId) ||
      !documentMimeTypeSchema.safeParse(request.mimeType).success ||
      !Number.isSafeInteger(request.byteLength) || (request.byteLength as number) <= 0 || (request.byteLength as number) > MAX_INPUT) {
    throw new Error('invalid request');
  }
  const length = request.byteLength as number;
  const ack = Buffer.alloc(4);
  ack.writeUInt32BE(length);
  const control = createWriteStream('', { fd: 3, autoClose: true });
  await writeAll(control, ack);
  control.end();
  const bytes = await readExactly(length);
  if (buffered.length) throw new Error('trailing input');
  const outcome = await new SafeLocalDocumentParser().parse({ mimeType: documentMimeTypeSchema.parse(request.mimeType), bytes: new Uint8Array(bytes) });
  let response: object;
  let text = Buffer.alloc(0);
  if (outcome.ok) {
    const result = documentParseResultSchema.parse(outcome.result);
    text = Buffer.from(result.text, 'utf8');
    if (text.length !== result.byteLength || text.length > MAX_EXTRACTED_TEXT_BYTES) throw new Error('invalid result');
    response = { version: 1, type: 'result', requestId: request.requestId, ok: true, truncated: result.truncated, byteLength: text.length };
  } else {
    response = { version: 1, type: 'result', requestId: request.requestId, ok: false, failure: documentParseFailureSchema.parse(outcome.failure) };
  }
  const payload = Buffer.from(JSON.stringify(response), 'utf8');
  const prefix = Buffer.alloc(4);
  prefix.writeUInt32BE(payload.length);
  await writeAll(process.stdout, prefix);
  await writeAll(process.stdout, payload);
  if (text.length) await writeAll(process.stdout, text);
}

async function selfTest(): Promise<void> {
  const parser = new SafeLocalDocumentParser();
  for (const [mimeType, bytes] of [
    ['application/pdf', syntheticPdf()],
    ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', syntheticDocx()],
  ] as const) {
    const outcome = await parser.parse({ mimeType, bytes });
    if (!outcome.ok || !outcome.result.text.includes('Lokr readiness')) throw new Error('parser self-test failed');
  }
}

const run = process.argv.length === 3 && process.argv[2] === '--self-test' ? selfTest : main;
run().catch(() => { process.stdin.destroy(); process.exitCode = 1; });
