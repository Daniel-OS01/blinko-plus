import { describe, test, expect, mock } from 'bun:test';

mock.module('@server/lib/proxy', () => ({
  fetchWithProxy: async () => fetch,
}));
mock.module('../../../prisma', () => ({ prisma: {} }));

const { AudioProvider } = await import('../../../aiServer/providers/AudioProvider');
const { LLMProvider } = await import('../../../aiServer/providers/LLMProvider');
const { EmbeddingProvider } = await import('../../../aiServer/providers/EmbeddingProvider');

const config = { apiKey: 'k', modelKey: 'm' };

describe('provider endpoints', () => {
  test.each(['openai', 'custom'])('%s audio uses the saved base URL', async (provider) => {
    const voice: any = await new AudioProvider().getAudioModel({ ...config, provider, baseURL: 'http://voice:8000/v1' });
    expect(voice.listeningClient.baseURL).toBe('http://voice:8000/v1');
  });

  test.each([undefined, '', '  '])('custom with base URL %p is refused', async (baseURL) => {
    const custom = { ...config, provider: 'Custom', baseURL };
    await expect(new LLMProvider().getLanguageModel(custom)).rejects.toThrow('no base URL');
    await expect(new EmbeddingProvider().getEmbeddingModel(custom)).rejects.toThrow('no base URL');
  });

  test('custom with a base URL and unknown provider names still build a model', async () => {
    for (const other of [{ ...config, provider: 'custom', baseURL: 'http://llm/v1' }, { ...config, provider: 'somethingelse' }]) {
      expect(await new LLMProvider().getLanguageModel(other)).toBeDefined();
      expect(await new EmbeddingProvider().getEmbeddingModel(other)).toBeDefined();
    }
  });
});
