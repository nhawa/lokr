# Local document parser compatibility spike

## Decision

The local parser uses the following pinned Node dependencies:

- `pdf-parse@2.4.5` (Apache-2.0), backed by the direct, pinned `pdfjs-dist@5.4.296` dependency (Apache-2.0), for PDF text extraction and structural inspection. It supports Node `>=20.16.0 <21 || >=22.3.0`; Lokr runs on Node 22 or later.
- `yauzl@3.4.0` (MIT) for bounded DOCX ZIP archive inspection.
- `saxes@6.0.0` (ISC) for strict DOCX XML parsing.

All parsing is local. No parser accepts URLs, executes macros, or follows external document relationships.

## Enforced limits and rejection behavior

- Input is capped at 12 MiB before parsing.
- DOCX accepts at most 64 non-directory ZIP entries, 32 MiB combined expanded content, a maximum 20:1 compression ratio per entry, and 5 MiB XML entry reads.
- Invalid ZIP paths, symlinks, duplicate entries, malformed XML, DTD/entity declarations, external relationships, missing main document XML, and parser failures are rejected as `unreadable_document`.
- PDF extraction disables evaluation, range/stream/autofetching, worker fetching, WebAssembly, image decoders, OffscreenCanvas, and partial-error recovery. Invalid and encrypted PDFs are rejected as `unreadable_document`.
- Extracted output is normalized and constrained by the shared 5 MiB/1,000,000-character limits.

## PDF structural gate

The worker enables PDF extraction only after `PdfJsStructuralInspector`, using the direct pinned `pdfjs-dist@5.4.296` API, parses the document. It rejects the document before `pdf-parse` is called when PDF.js reports document JavaScript actions, named attachments, page JavaScript actions, or unsafe action-bearing/file-attachment annotations. Ordinary HTTP, HTTPS and mailto links are accepted but never opened or fetched during extraction; other URL schemes are rejected. This includes launch actions, which PDF.js exposes as unsafe annotation actions. A load failure (including encrypted PDFs requiring a password), malformed cross-reference data, or an inspection error fails closed as `unreadable_document`.

The inspector receives bytes only, disables range/stream/autofetching, worker fetching, WebAssembly, image decoders, OffscreenCanvas, and JavaScript evaluation. It never executes PDF actions; it interrogates PDF.js metadata and annotations before extraction. PDF.js is maintained upstream and is already the parser engine transitive to `pdf-parse`, so making it a direct pinned dependency avoids an unreviewed secondary inspector.

## Validation

The document parser unit suite covers adapter normalization, PDF signature and malformed-file rejection, parser-error containment, DOCX signature handling, and unsupported media. The structural inspector corpus covers a safe PDF plus JavaScript, launch, and embedded-file PDFs; malformed PDFs fail closed. Password-encrypted PDFs are rejected by the PDF.js loading task because no password is supplied. Typechecking verifies the maintained dependency APIs compile under NodeNext module resolution.
