export type SourcePlatform =
  | 'linkedin'
  | 'jobstreet'
  | 'indeed'
  | 'glints'
  | 'company_website'
  | 'other';

export type EmploymentType =
  | 'full_time'
  | 'part_time'
  | 'contract'
  | 'internship'
  | 'temporary'
  | 'other';

export type WorkplaceType = 'remote' | 'hybrid' | 'on_site' | 'unspecified';

export type ExperienceLevel = 'entry' | 'mid' | 'senior' | 'lead' | 'unspecified';

export interface ExtractedJob {
  title: string;
  company?: string | null;
  location?: string | null;
  employment_type?: string | null;
  workplace_type?: string | null;
  salary?: string | null;
  description?: string | null;
  responsibilities?: string[] | null;
  requirements?: string[] | null;
  qualifications?: string[] | null;
  benefits?: string[] | null;
  experience_level?: string | null;
  posted_at?: string | null;
  source_url: string;
  source_platform: SourcePlatform;
  company_website?: string | null;
}

export interface ExtractionResult {
  status: 'ok' | 'unsupported' | 'failed';
  job?: ExtractedJob;
  source: 'jsonld' | 'adapter' | 'generic';
  warnings: string[];
}

export interface DocElement {
  tagName: string;
  textContent: string | null;
  getAttribute(name: string): string | null;
  querySelectorAll(selector: string): Iterable<DocElement>;
  querySelector(selector: string): DocElement | null;
  children: ArrayLike<DocElement> & Iterable<DocElement>;
  ownText?: string;
}

export interface DocLike {
  querySelectorAll(selector: string): Iterable<DocElement>;
  querySelector(selector: string): DocElement | null;
}
