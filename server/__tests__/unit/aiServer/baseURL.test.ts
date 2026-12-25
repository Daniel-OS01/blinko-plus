import { describe, test, expect, mock } from 'bun:test';

const requests: string[] = [];
mock.module('@server/lib/proxy', () => ({
  fetchWithProxy: async () => async (url: any) => {
    requests.push(String(url));
    throw new Error('stop');
  },
}));

const { normalizeAnthropicBaseURL, normalizeOllamaBaseURL } = await import('../../../aiServer/providers/baseURL');
const { LLMProvider } = await import('../../../aiServer/providers/LLMProvider');
const { EmbeddingProvider } = await import('../../../aiServer/providers/EmbeddingProvider');

const ollama: [string | undefined | null, string | undefined][] = [
  [undefined, undefined],
  [null, undefined],
  ['', undefined],
  ['   ', undefined],
  ['http://localhost:11434', 'http://localhost:11434/api'],
  ['http://localhost:11434/', 'http://localhost:11434/api'],
  ['http://localhost:11434/api', 'http://localhost:11434/api'],
  [' http://localhost:11434/api/ ', 'http://localhost:11434/api'],
  ['https://proxy.example.com/ollama', 'https://proxy.example.com/ollama/api'],
];

const anthropic: [string | undefined | null, string | undefined][] = [
  [undefined, undefined],
  [null, undefined],
  ['  ', undefined],
  ['https://api.anthropic.com', 'https://api.anthropic.com/v1'],
  ['https://api.anthropic.com/', 'https://api.anthropic.com/v1'],
  ['https://api.anthropic.com/v1', 'https://api.anthropic.com/v1'],
  ['https://proxy.example.com/v1/', 'https://proxy.example.com/v1/'],
  ['https://proxy.example.com/v1/anthropic', 'https://proxy.example.com/v1/anthropic'],
  ['https://v1.example.com', 'https://v1.example.com/v1'],
  ['https://proxy.example.com/anthropic', 'https://proxy.example.com/anthropic'],
  ['http://proxy.example.com:8080/api/v2', 'http://proxy.example.com:8080/api/v2'],
];

async function requestedUrl(run: () => Promise<unknown>) {
  requests.length = 0;
  await run().catch(() => {});
  return requests[0];
}
const chat = (provider: string, baseURL?: string) => requestedUrl(async () => {
  const model = await new LLMProvider().getLanguageModel({ provider, apiKey: 'k', baseURL, modelKey: 'm' });
  await model.doGenerate({
    inputFormat: 'prompt', mode: { type: 'regular' },
    prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
  });
});
const embed = (baseURL?: string) => requestedUrl(async () => {
  const model = await new EmbeddingProvider().getEmbeddingModel({ provider: 'ollama', baseURL, modelKey: 'm' });
  await model!.doEmbed({ values: ['hi'] });
});

describe('provider base URLs', () => {
  test.each(ollama)('ollama %p becomes %p', (input, expected) => {
    expect(normalizeOllamaBaseURL(input)).toBe(expected);
  });

  test.each(anthropic)('anthropic %p becomes %p', (input, expected) => {
    expect(normalizeAnthropicBaseURL(input)).toBe(expected);
  });

  test('ollama chat and embeddings call the /api endpoints', async () => {
    for (const base of ['http://ollama:11434', 'http://ollama:11434/api/']) {
      expect(await chat('ollama', base)).toBe('http://ollama:11434/api/chat');
      expect(await embed(base)).toBe('http://ollama:11434/api/embed');
    }
  });

  test('a blank ollama URL uses the SDK default', async () => {
    expect(await chat('ollama', '')).toBe('http://127.0.0.1:11434/api/chat');
    expect(await embed('')).toBe('http://127.0.0.1:11434/api/embed');
  });

  test('anthropic chat calls /v1/messages', async () => {
    expect(await chat('anthropic', 'https://api.anthropic.com')).toBe('https://api.anthropic.com/v1/messages');
    expect(await chat('anthropic', 'https://proxy.example.com/v1')).toBe('https://proxy.example.com/v1/messages');
  });
});
