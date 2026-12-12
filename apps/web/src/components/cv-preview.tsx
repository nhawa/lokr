'use client';

import { useEffect, useRef, useState } from 'react';
import { renderResumeTemplate, toResumeTemplateData } from '../lib/resume-template';

/** Displays the same printable CV template used for PDF export. */
export function CvPreview({ text }: { text: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setScale(Math.min(1, entry.contentRect.width / 816));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return <div ref={box} className="h-[80vh] overflow-hidden rounded-md" role="region" aria-label="CV preview">
    <iframe title="Tailored CV preview" sandbox="" className="block w-[816px] max-w-none border-0 bg-white"
      style={{ height: `calc(80vh / ${scale})`, transform: `scale(${scale})`, transformOrigin: 'top left' }}
      srcDoc={`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"></head><body>${renderResumeTemplate(toResumeTemplateData(text))}<style>@media screen { .resume-document { max-width: 8.5in; min-height: 11in; box-shadow: none; } }</style></body></html>`} />
  </div>;
}
