import { getDocument, type PDFDocumentProxy, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';

const pdfHeader = new TextEncoder().encode('%PDF-');

export type PdfStructuralInspector = Readonly<{
  inspect(bytes: Uint8Array): Promise<void>;
}>;

function hasPrefix(bytes: Uint8Array, prefix: Uint8Array): boolean {
  return bytes.byteLength >= prefix.byteLength && prefix.every(function matches(byte, index) {
    return bytes[index] === byte;
  });
}

function hasValues(value: object | null | undefined): boolean {
  return value !== null && value !== undefined && Object.keys(value).length > 0;
}

async function assertPageIsSafe(page: PDFPageProxy): Promise<void> {
  const [actions, annotations] = await Promise.all([
    page.getJSActions(),
    page.getAnnotations({ intent: 'display' }),
  ]);

  if (hasValues(actions)) throw new Error('PDF contains JavaScript actions');
  if (annotations.some(function hasUnsafeAnnotation(annotation) {
    const safeLink = annotation.subtype === 'Link'
      && typeof annotation.url === 'string'
      && /^(?:https?:|mailto:)/i.test(annotation.url);
    return annotation.js !== undefined
      || annotation.actions !== undefined
      || annotation.action !== undefined
      || (!safeLink && (annotation.unsafeUrl !== undefined || annotation.url !== undefined))
      || annotation.attachment !== undefined
      || annotation.file !== undefined;
  })) {
    throw new Error('PDF contains an unsafe annotation');
  }
}

function containsUnsafePdfToken(bytes: Uint8Array): boolean {
  const source = new TextDecoder('latin1').decode(bytes);
  return /\/(?:Launch|JavaScript|JS|EmbeddedFiles|EmbeddedFile|Filespec)\b/.test(source);
}

async function assertDocumentIsSafe(document: PDFDocumentProxy): Promise<void> {
  const [attachments, actions] = await Promise.all([
    document.getAttachments(),
    document.getJSActions(),
  ]);

  if (hasValues(attachments)) throw new Error('PDF contains attachments');
  if (hasValues(actions)) throw new Error('PDF contains JavaScript actions');

  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    await assertPageIsSafe(await document.getPage(pageNumber));
  }
}

/**
 * Inspects a PDF through PDF.js before text extraction. Any unreadable,
 * encrypted, scripted, launching, or attachment-bearing PDF fails closed.
 */
export class PdfJsStructuralInspector implements PdfStructuralInspector {
  async inspect(bytes: Uint8Array): Promise<void> {
    if (!hasPrefix(bytes, pdfHeader)) throw new Error('Invalid PDF signature');
    if (containsUnsafePdfToken(bytes)) throw new Error('PDF contains an unsafe action or attachment');

    const loadingTask = getDocument({
      data: bytes.slice(),
      disableAutoFetch: true,
      disableRange: true,
      disableStream: true,
      isEvalSupported: false,
      isImageDecoderSupported: false,
      isOffscreenCanvasSupported: false,
      stopAtErrors: true,
      useWasm: false,
      useWorkerFetch: false,
    });

    try {
      await assertDocumentIsSafe(await loadingTask.promise);
    } finally {
      await loadingTask.destroy();
    }
  }
}
