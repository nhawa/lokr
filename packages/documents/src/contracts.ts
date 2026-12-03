import { z } from 'zod';

export const MAX_DOCUMENT_BYTES = 12 * 1024 * 1024;
export const MAX_EXTRACTED_TEXT_BYTES = 5 * 1024 * 1024;
export const MAX_EXTRACTED_CHARACTERS = 1_000_000;
export const MAX_PARSER_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const MAX_PARSER_CONTROL_BYTES = 64 * 1024;

const parserRequestId = z.uuid().refine((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id));
export const parserHelloSchema = z.strictObject({ version: z.literal(1), type: z.enum(['hello', 'busy']) });
export const parserRequestSchema = z.strictObject({
  version: z.literal(1), type: z.literal('parse'), requestId: parserRequestId,
  mimeType: z.enum(['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']),
  byteLength: z.number().int().positive().max(MAX_PARSER_DOCUMENT_BYTES),
});
export const parserCancelSchema = z.strictObject({ version: z.literal(1), type: z.literal('cancel'), requestId: parserRequestId });
export const parserResponseSchema = z.discriminatedUnion('ok', [
  z.strictObject({
    version: z.literal(1), type: z.literal('result'), requestId: parserRequestId,
    ok: z.literal(true), truncated: z.boolean(),
    byteLength: z.number().int().nonnegative().max(MAX_EXTRACTED_TEXT_BYTES),
  }),
  z.strictObject({
    version: z.literal(1), type: z.literal('result'), requestId: parserRequestId,
    ok: z.literal(false), failure: z.enum(['unsupported_document', 'unreadable_document', 'transient_parser_failure']),
  }),
]);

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
