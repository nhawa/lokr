import { createHash } from 'node:crypto';
import { open } from 'node:fs/promises';
import path from 'node:path';

import type { DatabaseClient } from '@lokr/database/worker';
import { resumeFiles } from '@lokr/database/worker';
import { MAX_PARSER_DOCUMENT_BYTES, type LocalDocumentParser } from '@lokr/documents/contracts';
import { eq } from 'drizzle-orm';

import { LocalDocumentProcessor } from './local-document-processor.js';

function storagePath(storageKey: string): string | null {
  if (!/^[a-f0-9]{64}$/.test(storageKey)) return null;

  const root = path.resolve(process.env.RESUME_STORAGE_PATH ?? path.resolve(process.cwd(), '.data', 'resumes'));
  const file = path.resolve(root, storageKey);
  return path.dirname(file) === root ? file : null;
}

async function readVerifiedFile(filePath: string, expectedSize: bigint, expectedChecksum: string): Promise<Uint8Array | null> {
  const handle = await open(filePath, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || BigInt(stat.size) !== expectedSize || stat.size > MAX_PARSER_DOCUMENT_BYTES) return null;

    const bytes = await handle.readFile();
    const checksum = `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
    return checksum === expectedChecksum ? bytes : null;
  } finally {
    await handle.close();
  }
}

export function createLocalDocumentProcessor(database: DatabaseClient, parser: LocalDocumentParser): LocalDocumentProcessor {
  return new LocalDocumentProcessor({
    async open(versionId: string) {
      const [file] = await database
        .select({
          storageKey: resumeFiles.storageKey,
          mimeType: resumeFiles.mimeType,
          byteSize: resumeFiles.byteSize,
          checksum: resumeFiles.checksum,
        })
        .from(resumeFiles)
        .where(eq(resumeFiles.versionId, versionId))
        .limit(1);
      if (!file) return null;

      const filePath = storagePath(file.storageKey);
      if (!filePath) return null;

      try {
        const bytes = await readVerifiedFile(filePath, file.byteSize, file.checksum);
        if (!bytes) return null;

        return {
          mimeType: file.mimeType as 'application/pdf' | 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          bytes,
        };
      } catch {
        return null;
      }
    },
  }, parser);
}
