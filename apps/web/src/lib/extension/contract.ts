import { z } from 'zod';

const nullableText = (max: number) => z.string().trim().max(max).nullable().optional();
const webUrl = z.string().trim().max(2048).url().refine((value) => {
  try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password; } catch { return false; }
}, 'Expected an HTTP or HTTPS URL without credentials.');
const bulletList = z.array(z.string().trim().min(1).max(2_000)).max(100).nullable().optional();

export const extensionJobSchema = z.object({
  title: z.string().trim().min(1).max(200),
  company: z.string().trim().max(200).nullable().optional(),
  location: nullableText(500),
  employment_type: z.enum(['full_time', 'part_time', 'contract', 'internship', 'temporary', 'other']).nullable().optional(),
  workplace_type: z.enum(['remote', 'hybrid', 'on_site', 'unspecified']).nullable().optional(),
  salary: nullableText(500),
  description: nullableText(20_000),
  responsibilities: bulletList,
  requirements: bulletList,
  qualifications: bulletList,
  benefits: bulletList,
  experience_level: z.enum(['entry', 'mid', 'senior', 'lead', 'unspecified']).nullable().optional(),
  posted_at: z.string().datetime().nullable().optional(),
  source_url: webUrl,
  source_platform: z.enum(['linkedin', 'jobstreet', 'indeed', 'glints', 'company_website', 'other']),
  company_website: webUrl.nullable().optional(),
}).strip().refine((value) => Buffer.byteLength(JSON.stringify(value), 'utf8') <= 256 * 1024, 'Request payload is too large.');

export const extensionAuthorizeSchema = z.object({
  code_challenge: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/),
  code_challenge_method: z.literal('S256'),
  state: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/),
  redirect_uri: z.string().url(),
}).strict();
