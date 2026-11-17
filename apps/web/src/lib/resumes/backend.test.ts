import { describe, expect, it } from 'vitest';

import { ResumeError, resumeBackend, type OwnerContext } from './backend';

const owner: OwnerContext = { ownerId: 'owner_test0001' };
const otherOwner: OwnerContext = { ownerId: 'owner_test0002' };
const pdf = new TextEncoder().encode('%PDF-1.7 resume');
const metadata = { filename: 'resume.pdf', mimeType: 'application/pdf' as const, byteSize: pdf.byteLength };

describe('resume backend owner and lifecycle boundaries', () => {
  it('isolates owners and requires ready content before review', () => {
    const resume = resumeBackend.create(owner, 'Senior Engineer CV');
    const uploaded = resumeBackend.upload(owner, resume.id, metadata, pdf);
    expect(uploaded.extractionStatus).toBe('queued');
    expect(() => resumeBackend.detailFor(otherOwner, resume.id, uploaded.id)).toThrow(ResumeError);
    expect(() => resumeBackend.review(owner, resume.id, uploaded.id, uploaded.content?.revision ?? 'rev_missing')).toThrow(ResumeError);
  });

  it('enforces optimistic updates, resets review state, and authorizes only reviewed export', () => {
    const resume = resumeBackend.create(owner, 'Platform CV');
    const uploaded = resumeBackend.upload(owner, resume.id, metadata, pdf);
    const ready = resumeBackend.completeExtraction(owner, resume.id, uploaded.id, 'Parsed resume text');
    const edited = resumeBackend.updateContent(owner, resume.id, uploaded.id, 'Edited resume text', 'owner_edit', ready.content!.revision);
    expect(edited.reviewStatus).toBe('needs_review');
    expect(() => resumeBackend.updateContent(owner, resume.id, uploaded.id, 'Other edit', 'owner_edit', ready.content!.revision)).toThrow(ResumeError);
    expect(() => resumeBackend.exportContent(owner, resume.id, uploaded.id, edited.content!.revision)).toThrow(ResumeError);
    const reviewed = resumeBackend.review(owner, resume.id, uploaded.id, edited.content!.revision);
    expect(resumeBackend.exportContent(owner, resume.id, uploaded.id, reviewed.content!.revision).text).toBe('Edited resume text');
  });

  it('rejects a disguised file before it is accepted as a version', () => {
    const resume = resumeBackend.create(owner, 'Security CV');
    expect(() => resumeBackend.upload(owner, resume.id, metadata, new TextEncoder().encode('<html>not pdf</html>'))).toThrow(ResumeError);
  });
});
