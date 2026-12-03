import { z } from 'zod';

const text = z.string().refine((value) => !value.includes('\0'), 'Must not contain null characters.');
const sourceUrl = z.string().trim().max(2048).refine((value) => {
  if (!value) return true;
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password;
  } catch {
    return false;
  }
}, 'Expected an HTTP or HTTPS URL without credentials.');

const fields = {
  title: text.pipe(z.string().trim().min(1).max(200)),
  company: text.pipe(z.string().trim().min(1).max(200)),
  description: text.pipe(z.string().max(100_000)),
  sourceUrl,
};

export const jobSchema = z.object({
  ...fields,
  description: fields.description.default(''),
  sourceUrl: fields.sourceUrl.default(''),
}).strict();

export const updateJobSchema = z.object(fields).partial().strict().refine((value) => Object.keys(value).length > 0, 'At least one field is required.');
