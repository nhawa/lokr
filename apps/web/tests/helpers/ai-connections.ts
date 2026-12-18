import type { Page } from '@playwright/test';

type APIProvider = 'openai' | 'openrouter' | '9router' | 'custom';

const baseURLs: Record<'openai' | 'openrouter', string> = {
  openai: 'https://api.openai.com/v1',
  openrouter: 'https://openrouter.ai/api/v1',
};

export async function seedActiveAPIConnection(
  page: Page,
  input: { provider: APIProvider; model: string; apiKey: string; baseURL?: string; name?: string },
): Promise<void> {
  const id = 'aic_synthetic_active';
  const connection = {
    id,
    kind: 'api' as const,
    name: input.name ?? input.provider,
    provider: input.provider,
    baseURL: input.provider === 'openai' || input.provider === 'openrouter'
      ? baseURLs[input.provider]
      : input.baseURL ?? '',
    model: input.model,
    apiKey: input.apiKey,
    ...(input.provider === '9router' ? { responseFormat: 'json_object' as const } : {}),
    lastTestStatus: null,
  };
  await page.addInitScript(state => {
    localStorage.setItem('lokr.ai.connections.v1', JSON.stringify(state));
  }, { activeId: id, connections: [connection] });
}
