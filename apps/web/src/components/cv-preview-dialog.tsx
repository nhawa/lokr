'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { downloadBlob } from '../lib/pdf-download';
import { CvPreview } from './cv-preview';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';

type Props = {
  open: boolean; onOpenChange: (open: boolean) => void; title: string; text: string;
  loading?: boolean; error?: string; description?: string; returnFocusRef?: RefObject<HTMLButtonElement | null>;
  pdf?: { load: () => Promise<Blob>; unavailableReason?: never } | { unavailableReason: string; load?: never };
};

export function CvPreviewDialog({ open, onOpenChange, title, text, loading, error, description, returnFocusRef, pdf }: Props) {
  const [preparing, setPreparing] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const generation = useRef(0);
  useEffect(() => {
    generation.current++;
    setPreparing(false);
    setDownloadError('');
    return () => { generation.current++; };
  }, [open]);
  async function download() {
    if (!pdf?.load || preparing) return;
    const current = generation.current;
    setPreparing(true); setDownloadError('');
    try {
      const blob = await pdf.load();
      if (generation.current === current) downloadBlob(blob, 'tailored-cv.pdf');
    } catch (reason) {
      if (generation.current === current) setDownloadError(reason instanceof Error ? reason.message : 'PDF could not be prepared.');
    } finally {
      if (generation.current === current) setPreparing(false);
    }
  }
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="h-[90vh] max-w-5xl overflow-y-auto" onCloseAutoFocus={event => { if (returnFocusRef?.current) { event.preventDefault(); returnFocusRef.current.focus(); } }}>
    <DialogHeader><DialogTitle>{title}</DialogTitle>{description && <DialogDescription>{description}</DialogDescription>}</DialogHeader>
    {pdf && <div className="grid gap-2 pr-8"><div><Button type="button" variant="secondary" disabled={!pdf.load || preparing || loading} onClick={() => void download()}>{preparing ? 'Preparing PDF…' : 'Download PDF'}</Button></div>{pdf.unavailableReason && <p>{pdf.unavailableReason}</p>}</div>}
    {downloadError && <p role="alert">{downloadError}</p>}
    {loading ? <p role="status">Loading CV preview…</p> : error ? <p role="alert">{error}</p> : text ? <CvPreview text={text} /> : null}
  </DialogContent></Dialog>;
}
