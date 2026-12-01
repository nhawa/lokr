import { createInterface } from 'node:readline';

import { handleRequest, verifyConfiguredCliPoc } from './runner.js';

export function start(): void {
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });

  input.on('line', function onLine(line): void {
    let payload: unknown;

    try {
      payload = JSON.parse(line);
    } catch {
      return;
    }

    const response = handleRequest(payload);
    if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
  });
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) {
  if (process.argv[2] === 'verify-poc') {
    verifyConfiguredCliPoc();
  } else {
    start();
  }
}
