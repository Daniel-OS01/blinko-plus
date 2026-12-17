import { Icon } from '@/components/Common/Iconify/icons';
import { ModelCapabilities } from '@server/aiServer/types';
// Re-export from shared module for backward compatibility
export { DEFAULT_MODEL_TEMPLATES, inferModelCapabilities } from '@shared/lib/modelTemplates';

export const CAPABILITY_ICONS = {
  inference: <Icon icon="hugeicons:chat" width="16" height="16" />,
  tools: <Icon icon="hugeicons:ai-beautify" width="16" height="16" />,
  image: <Icon icon="hugeicons:view" width="16" height="16" />,
  imageGeneration: <Icon icon="hugeicons:image-01" width="16" height="16" />,
  video: <Icon icon="hugeicons:video-01" width="16" height="16" />,
  audio: <Icon icon="mingcute:voice-line" width="16" height="16" />,
  embedding: <Icon icon="hugeicons:search-list-02" width="16" height="16" />,
  rerank: <Icon icon="hugeicons:arrow-up-down" width="16" height="16" />
};

export const CAPABILITY_LABELS = {
  inference: 'capability-inference',
  tools: 'capability-tools',
  image: 'capability-image',
  imageGeneration: 'capability-imageGeneration',
  video: 'capability-video',
  audio: 'capability-audio',
  embedding: 'capability-embedding',
  rerank: 'capability-rerank'
};

export const CAPABILITY_COLORS = {
  image: 'primary',
  tools: 'secondary',
  inference: 'success',
  imageGeneration: 'warning',
  video: 'danger',
  audio: 'success',
  embedding: 'warning',
  rerank: 'secondary'
} as const;

export const PROVIDER_TEMPLATES = [
  {
    value: 'openai',
    label: 'OpenAI',
    defaultName: 'OpenAI',
    defaultBaseURL: 'https://api.openai.com/v1',
    website: 'https://openai.com',
    docs: 'https://platform.openai.com/docs',
    icon: 'openai',
    description: 'provider-description-openai'
  },
  {
    value: 'anthropic',
    label: 'Anthropic',
    defaultName: 'Anthropic',
    defaultBaseURL: 'https://api.anthropic.com',
    website: 'https://anthropic.com',
    docs: 'https://docs.anthropic.com',
    icon: 'anthropic',
    description: 'provider-description-anthropic'
  },
  {
    value: 'azure',
    label: 'Azure OpenAI',
    defaultName: 'Azure OpenAI',
    defaultBaseURL: 'https://your-resource-name.openai.azure.com',
    website: 'https://azure.microsoft.com/en-us/products/ai-services/openai-service',
    docs: 'https://docs.microsoft.com/en-us/azure/cognitive-services/openai/',
    icon: 'azure',
    description: 'provider-description-azure'
  },
  {
    value: 'google',
    label: 'Google AI',
    defaultName: 'Google AI',
    defaultBaseURL: 'https://generativelanguage.googleapis.com/v1',
    website: 'https://ai.google.dev',
    docs: 'https://ai.google.dev/docs',
    icon: 'google',
    description: 'provider-description-google'
  },
  {
    value: 'ollama',
    label: 'Ollama',
    defaultName: 'Ollama',
    defaultBaseURL: 'http://localhost:11434',
    website: 'https://ollama.ai',
    docs: 'https://ollama.ai/docs',
    icon: 'ollama',
    description: 'provider-description-ollama'
  },
  {
    value: 'openrouter',
    label: 'OpenRouter',
    defaultName: 'OpenRouter',
    defaultBaseURL: 'https://openrouter.ai/api/v1',
    website: 'https://openrouter.ai',
    docs: 'https://openrouter.ai/docs',
    icon: 'openrouter',
    description: 'provider-description-openrouter'
  },
  {
    value: 'deepseek',
    label: 'DeepSeek',
    defaultName: 'DeepSeek',
    defaultBaseURL: 'https://api.deepseek.com',
    website: 'https://www.deepseek.com',
    docs: 'https://api-docs.deepseek.com',
    icon: 'deepseek',
    description: 'provider-description-deepseek'
  },
  {
    value: 'siliconflow',
    label: 'SiliconFlow',
    defaultName: 'SiliconFlow',
    defaultBaseURL: 'https://api.siliconflow.cn/v1',
    website: 'https://siliconflow.cn',
    docs: 'https://docs.siliconflow.cn',
    icon: 'siliconflow',
    description: 'provider-description-siliconflow'
  },
  {
    value: 'grok',
    label: 'Grok (X.AI)',
    defaultName: 'Grok',
    defaultBaseURL: 'https://api.x.ai',
    website: 'https://x.ai',
    docs: 'https://docs.x.ai',
    icon: 'grok',
    description: 'provider-description-grok'
  },
  {
    value: 'voyageai',
    label: 'Voyage AI',
    defaultName: 'Voyage AI',
    defaultBaseURL: 'https://api.voyageai.com/v1',
    website: 'https://www.voyageai.com',
    docs: 'https://docs.voyageai.com',
    icon: 'voyageai',
    description: 'provider-description-voyageai'
  },
  {
    value: 'minimax',
    label: 'MiniMax',
    defaultName: 'MiniMax',
    defaultBaseURL: 'https://api.minimax.io/v1',
    website: 'https://www.minimaxi.com',
    docs: 'https://platform.minimaxi.com/document/introduction',
    icon: 'minimax',
    description: 'provider-description-minimax'
  },
  {
    value: 'litellm',
    label: 'LiteLLM',
    defaultName: 'LiteLLM',
    defaultBaseURL: 'http://localhost:4000/v1',
    website: 'https://litellm.ai',
    docs: 'https://docs.litellm.ai/docs',
    icon: 'litellm',
    description: 'provider-description-litellm'
  }
];
