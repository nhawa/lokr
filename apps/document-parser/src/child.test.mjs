import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
let directory, child, fixtures;
const requestId = '01900000-0000-7000-8000-000000000001';
const pdf = 'application/pdf';
const docx = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

before(async () => {
  directory = mkdtempSync(resolve(tmpdir(), 'lokr-parser-test-'));
  const result = spawnSync(resolve(root, 'apps/document-parser/node_modules/.bin/tsc'), [
    '--target', 'ES2022', '--module', 'NodeNext', '--moduleResolution', 'NodeNext', '--strict', '--skipLibCheck',
    '--rootDir', root, '--outDir', directory, resolve(root, 'apps/document-parser/src/child.ts'),
  ], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  writeFileSync(resolve(directory, 'package.json'), '{"type":"module"}');
  symlinkSync(resolve(root, 'packages/documents/node_modules'), resolve(directory, 'packages/documents/node_modules'));
  child = resolve(directory, 'apps/document-parser/src/child.js');
  fixtures = await import(pathToFileURL(resolve(directory, 'apps/document-parser/src/fixtures.js')).href);
});
after(() => { if (directory) rmSync(directory, { recursive: true, force: true }); });

function frame(json) {
  const body = Buffer.isBuffer(json) ? json : Buffer.from(json);
  const prefix = Buffer.alloc(4); prefix.writeUInt32BE(body.length);
  return Buffer.concat([prefix, body]);
}
function execute(header, bytes = Buffer.alloc(0)) {
  return new Promise((resolvePromise, reject) => {
    const proc = spawn(process.execPath, [child], { stdio: ['pipe', 'pipe', 'pipe', 'pipe'] });
    const output = [];
    const timer = setTimeout(() => { proc.kill('SIGKILL'); reject(new Error('child timeout')); }, 10000);
    proc.on('error', reject);
    proc.stdout.on('data', (chunk) => output.push(chunk));
    proc.stdio[3].once('data', () => proc.stdin.end(bytes));
    proc.stdin.on('error', () => {});
    proc.stdin.write(frame(header));
    proc.on('close', (code) => { clearTimeout(timer); resolvePromise({ code, output: Buffer.concat(output) }); });
  });
}
function parseResult(output) {
  assert.ok(output.length >= 4);
  const size = output.readUInt32BE(0);
  const control = JSON.parse(output.subarray(4, size + 4).toString('utf8'));
  const body = output.subarray(size + 4);
  assert.equal(body.length, control.ok ? control.byteLength : 0);
  return { control, text: body.toString('utf8') };
}
function header(mimeType, bytes) { return JSON.stringify({ version: 1, type: 'parse', requestId, mimeType, byteLength: bytes.length }); }

describe('isolated document parser child', () => {
  for (const [label, mimeType, fixture] of [['PDF', pdf, 'syntheticPdf'], ['DOCX', docx, 'syntheticDocx']]) {
    it(`extracts real synthetic ${label}`, async () => {
      const bytes = Buffer.from(fixtures[fixture]());
      const result = await execute(header(mimeType, bytes), bytes);
      assert.equal(result.code, 0);
      const parsed = parseResult(result.output);
      assert.equal(parsed.control.requestId, requestId);
      assert.equal(parsed.control.ok, true);
      assert.match(parsed.text, /Lokr readiness/);
    });
  }
  it('rejects malformed PDF with a safe failure', async () => {
    const bytes = Buffer.from('%PDF-1.7\nbroken');
    const result = await execute(header(pdf, bytes), bytes);
    assert.equal(result.code, 0);
    assert.deepEqual(parseResult(result.output).control, { version: 1, type: 'result', requestId, ok: false, failure: 'unreadable_document' });
  });
  for (const [label, mimeType, fixture] of [['PDF active content', pdf, 'syntheticPdf'], ['DOCX external relationship', docx, 'syntheticDocx']]) {
    it(`rejects ${label} through the real parser`, async () => {
      const bytes = Buffer.from(fixtures[fixture](true));
      const result = await execute(header(mimeType, bytes), bytes);
      assert.equal(result.code, 0);
      assert.deepEqual(parseResult(result.output).control, { version: 1, type: 'result', requestId, ok: false, failure: 'unreadable_document' });
    });
  }
  for (const [label, value] of [
    ['duplicate fields', `{"version":1,"version":1,"type":"parse","requestId":"${requestId}","mimeType":"${pdf}","byteLength":1}`],
    ['unknown fields', `{"version":1,"type":"parse","requestId":"${requestId}","mimeType":"${pdf}","byteLength":1,"extra":1}`],
    ['oversized document', `{"version":1,"type":"parse","requestId":"${requestId}","mimeType":"${pdf}","byteLength":10485761}`],
    ['invalid UTF-8', Buffer.from([0xff])],
  ]) {
    it(`rejects ${label} before consuming the document`, async () => {
      const result = await execute(value);
      assert.notEqual(result.code, 0);
      assert.equal(result.output.length, 0);
    });
  }
});
