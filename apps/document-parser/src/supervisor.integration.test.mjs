import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import test from 'node:test';

import { syntheticPdf } from './fixtures.ts';

// Explicit opt-in: point at an isolated parser container with its worker stopped.
const container = process.env.LOKR_TEST_PARSER_CONTAINER;
const client = String.raw`
const net = require('node:net');
const socket = net.createConnection('/run/lokr-parser/parser.sock');
let pending = Buffer.alloc(0), admitted = false, response = [];
socket.on('error', () => process.exit(1));
socket.on('data', chunk => {
  if (admitted) { response.push(chunk); return; }
  pending = Buffer.concat([pending, chunk]);
  if (pending.length < 4 || pending.length < 4 + pending.readUInt32BE(0)) return;
  const length = pending.readUInt32BE(0);
  const hello = JSON.parse(pending.subarray(4, 4 + length).toString());
  if (hello.type !== 'hello' || pending.length !== 4 + length) process.exit(1);
  admitted = true; console.log('READY');
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', data => { input += data; });
  process.stdin.on('end', () => {
    const doc = Buffer.from(input, 'base64');
    const json = Buffer.from(JSON.stringify({ version: 1, type: 'parse', requestId: '018f1234-5678-7abc-8def-0123456789ab', mimeType: 'application/pdf', byteLength: doc.length }));
    const header = Buffer.alloc(4); header.writeUInt32BE(json.length);
    socket.write(header); socket.write(json); socket.write(doc);
  });
});
socket.on('end', () => console.log('RESULT ' + Buffer.concat(response).toString('base64')));
setTimeout(() => process.exit(1), 10000).unref();
`;

test('supervisor reserves lazily and extracts a synthetic PDF', { skip: !container, timeout: 15000 }, async () => {
  const proc = spawn('docker', ['exec', '-i', '-u', '20002:21000', container, 'node', '-e', client], { stdio: ['pipe', 'pipe', 'pipe'] });
  const closed = once(proc, 'close');
  const lines = createInterface({ input: proc.stdout });
  try {
    assert.equal((await once(lines, 'line'))[0], 'READY');
    const processes = execFileSync('docker', ['top', container, '-eo', 'pid,args'], { encoding: 'utf8' });
    assert.doesNotMatch(processes, /node \/app\/apps\/document-parser\/src\/child\.js/);
    const resultLine = once(lines, 'line');
    proc.stdin.end(Buffer.from(syntheticPdf()).toString('base64'));
    const [line] = await resultLine;
    assert.match(line, /^RESULT /);
    const output = Buffer.from(line.slice(7), 'base64');
    const size = output.readUInt32BE(0);
    const result = JSON.parse(output.subarray(4, 4 + size).toString('utf8'));
    assert.equal(result.ok, true);
    assert.equal(result.requestId, '018f1234-5678-7abc-8def-0123456789ab');
    assert.equal(output.subarray(4 + size).toString('utf8'), 'Lokr readiness');
    const [code] = await closed;
    assert.equal(code, 0);
  } finally {
    lines.close();
    proc.kill();
  }
});
