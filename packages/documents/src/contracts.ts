import { z } from 'zod';

export const MAX_DOCUMENT_BYTES = 12 * 1024 * 1024;
export const MAX_EXTRACTED_TEXT_BYTES = 5 * 1024 * 1024;
export const MAX_EXTRACTED_CHARACTERS = 1_000_000;

export const documentMimeTypeSchema = z.enum([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

export const documentParseFailureSchema = z.enum([
  'unsupported_document',
  'unreadable_document',
  'transient_parser_failure',
]);

export const documentParseResultSchema = z.object({
  text: z.string().max(MAX_EXTRACTED_CHARACTERS),
  truncated: z.boolean(),
  byteLength: z.number().int().nonnegative().max(MAX_EXTRACTED_TEXT_BYTES),
});

export type DocumentMimeType = z.infer<typeof documentMimeTypeSchema>;
export type DocumentParseFailure = z.infer<typeof documentParseFailureSchema>;
export type DocumentParseResult = z.infer<typeof documentParseResultSchema>;

export type DocumentParseOutcome =
  | Readonly<{ ok: true; result: DocumentParseResult }>
  | Readonly<{ ok: false; failure: DocumentParseFailure }>;

export interface LocalDocumentParser {
  parse(input: Readonly<{ mimeType: DocumentMimeType; bytes: Uint8Array }>): Promise<DocumentParseOutcome>;
}
