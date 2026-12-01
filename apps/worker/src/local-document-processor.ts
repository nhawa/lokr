import type { DocumentMimeType, DocumentParseFailure, LocalDocumentParser } from '@lokr/documents/contracts';
import type { ExtractionFailureCategory } from '@lokr/core/resumes/extraction-job';

export type LocalDocumentSource = Readonly<{
  mimeType: DocumentMimeType;
  bytes: Uint8Array;
}>;

export interface ResumeDocumentSource {
  open(versionId: string): Promise<LocalDocumentSource | null>;
}

export type ResumeExtractionProcessResult =
  | Readonly<{ status: 'completed'; text: string }>
  | Readonly<{ status: 'failed'; failure: DocumentParseFailure | ExtractionFailureCategory }>
  | Readonly<{ status: 'unavailable' }>;

export class LocalDocumentProcessor {
  constructor(
    private readonly source: ResumeDocumentSource,
    private readonly parser: LocalDocumentParser,
  ) {}

  async process(versionId: string): Promise<ResumeExtractionProcessResult> {
    const document = await this.source.open(versionId);
    if (!document) return { status: 'unavailable' };

    try {
      const outcome = await this.parser.parse(document);
      if (!outcome.ok) return { status: 'failed', failure: outcome.failure };
      if (!outcome.result.text) return { status: 'failed', failure: 'unreadable_document' };

      return { status: 'completed', text: outcome.result.text };
    } catch {
      return { status: 'failed', failure: 'transient_parser_failure' };
    }
  }
}
