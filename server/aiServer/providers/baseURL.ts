/** The Ollama SDK expects a base URL ending in /api. Returns undefined when blank so the SDK default applies. */
export function normalizeOllamaBaseURL(baseURL?: string | null): string | undefined {
  const url = baseURL?.trim().replace(/\/+$/, '');
  if (!url) return undefined;
  return url.endsWith('/api') ? url : `${url}/api`;
}

/** The Anthropic SDK appends only /messages, so the base URL needs /v1. URLs that already contain it are kept. */
export function normalizeAnthropicBaseURL(baseURL?: string | null): string | undefined {
  const url = baseURL?.trim();
  if (!url) return undefined;
  return /\/v1(\/|$)/.test(url) ? url : `${url.replace(/\/+$/, '')}/v1`;
}
