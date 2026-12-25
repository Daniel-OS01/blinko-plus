/** The Ollama SDK expects a base URL ending in /api. Returns undefined when blank so the SDK default applies. */
export function normalizeOllamaBaseURL(baseURL?: string | null): string | undefined {
  const url = baseURL?.trim().replace(/\/+$/, '');
  if (!url) return undefined;
  return url.endsWith('/api') ? url : `${url}/api`;
}

/** The Anthropic SDK appends only /messages, so a bare host needs /v1. A URL with a path is a proxy the user chose, and is kept. */
export function normalizeAnthropicBaseURL(baseURL?: string | null): string | undefined {
  const url = baseURL?.trim();
  if (!url) return undefined;
  return /^https?:\/\/[^/]+\/*$/i.test(url) ? `${url.replace(/\/+$/, '')}/v1` : url;
}
