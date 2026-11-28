import 'server-only';

export interface ResumeFileStorage {
  put(input: {
    ownerId: string;
    resumeId: string;
    versionId: string;
    bytes: Uint8Array;
    mimeType: string;
  }): Promise<{ storageKey: string }>;
  remove(storageKey: string): Promise<void>;
}

export class ResumeStorageUnavailableError extends Error {
  constructor() {
    super('Private resume file storage is unavailable.');
  }
}

/**
 * The default deliberately refuses uploads until a durable private storage adapter is configured.
 * It does not expose reads or storage keys to the HTTP layer.
 */
export const unavailableResumeFileStorage: ResumeFileStorage = {
  async put(): Promise<{ storageKey: string }> {
    throw new ResumeStorageUnavailableError();
  },
  async remove(): Promise<void> {},
};
