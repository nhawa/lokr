'use client';

import { useState } from 'react';
import type { TailoringFocus } from '../lib/tailoring/client';
import { Button } from './ui/button';

export function useTailoringFocusSelection(focus: TailoringFocus[], onFocusChange: (focus: TailoringFocus[]) => void) {
  const [focusError, setFocusError] = useState('');
  function selectFocus(requirement: string, resumeVersionId: string) {
    const existing = focus.find(entry => entry.requirement === requirement && entry.resumeVersionId === resumeVersionId);
    if (!existing && focus.length >= 12) {
      setFocusError('Choose at most 12 requirements. Remove one before adding another.');
      return;
    }
    if (!existing && requirement.length > 1000) {
      setFocusError('This requirement is too long to use as a focus (maximum 1,000 characters).');
      return;
    }
    setFocusError('');
    const others = focus.filter(entry => entry.requirement !== requirement || entry.resumeVersionId !== resumeVersionId);
    onFocusChange(existing ? others : [...others, { requirement, resumeVersionId }]);
  }
  return { focusError, selectFocus };
}

export function TailoringFocusButton({ requirement, resumeVersionId, focus, onSelect }: { requirement: string; resumeVersionId: string; focus: TailoringFocus[]; onSelect: (requirement: string, resumeVersionId: string) => void }) {
  const selected = focus.some(entry => entry.requirement === requirement && entry.resumeVersionId === resumeVersionId);
  return <Button type="button" variant="secondary" aria-pressed={selected} aria-label={`Toggle tailoring focus for ${requirement}`} onClick={() => onSelect(requirement, resumeVersionId)}>{selected ? 'Remove from Tailored CV' : 'Add to Tailored CV'}</Button>;
}
