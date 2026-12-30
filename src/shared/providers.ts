/** 供应商的接口格式。`anthropic` 直接转发，另外两种由本地转发服务转换。 */
export type Protocol = 'anthropic' | 'responses' | 'chat';

export const PROTOCOLS: Record<Protocol, { label: string; example: string }> = {
  anthropic: { label: 'Claude 兼容（Messages）', example: 'http://127.0.0.1:3425' },
  chat: { label: 'OpenAI 兼容（Chat Completions）', example: 'https://example.com/v1' },
  responses: { label: 'OpenAI Responses', example: 'https://example.com/v1' },
};

export interface Endpoint {
  id: string;
  label: string;
  baseUrl: string;
  /** 省略时按接口格式推算。 */
  modelsUrl?: string;
}

export interface Vendor {
  id: string;
  name: string;
  protocol: Protocol;
  /** 第一个是默认的。不同地区的密钥不通用。 */
  endpoints: [Endpoint, ...Endpoint[]];
}

const only = (baseUrl: string, modelsUrl?: string): [Endpoint] => [
  { id: 'default', label: '默认', baseUrl, ...(modelsUrl ? { modelsUrl } : {}) },
];

/** 内建的厂商。地址来自各厂商的官方文档。 */
export const VENDORS: Vendor[] = [
  {
    id: 'anthropic',
    name: 'Anthropic',
    protocol: 'anthropic',
    endpoints: only('https://api.anthropic.com', 'https://api.anthropic.com/v1/models?limit=1000'),
  },
  {
    id: 'openai',
    name: 'OpenAI',
    protocol: 'responses',
    endpoints: only('https://api.openai.com/v1'),
  },
  {
    id: 'google',
    name: 'Google Gemini',
    protocol: 'chat',
    endpoints: only('https://generativelanguage.googleapis.com/v1beta/openai'),
  },
  { id: 'xai', name: 'xAI Grok', protocol: 'responses', endpoints: only('https://api.x.ai/v1') },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    protocol: 'anthropic',
    endpoints: only('https://api.deepseek.com/anthropic', 'https://api.deepseek.com/v1/models'),
  },
  {
    id: 'qwen',
    name: '通义千问（阿里云百炼）',
    protocol: 'anthropic',
    endpoints: [
      {
        id: 'default',
        label: '北京',
        baseUrl: 'https://dashscope.aliyuncs.com/apps/anthropic',
        modelsUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1/models',
      },
      {
        id: 'intl',
        label: '新加坡',
        baseUrl: 'https://dashscope-intl.aliyuncs.com/apps/anthropic',
        modelsUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models',
      },
      {
        id: 'coding',
        label: 'Coding Plan',
        baseUrl: 'https://coding.dashscope.aliyuncs.com/apps/anthropic',
        modelsUrl: 'https://coding.dashscope.aliyuncs.com/v1/models',
      },
    ],
  },
  {
    id: 'moonshot',
    name: 'Kimi（月之暗面）',
    protocol: 'anthropic',
    endpoints: [
      {
        id: 'default',
        label: '国内',
        baseUrl: 'https://api.moonshot.cn/anthropic',
        modelsUrl: 'https://api.moonshot.cn/v1/models',
      },
      {
        id: 'intl',
        label: '国际',
        baseUrl: 'https://api.moonshot.ai/anthropic',
        modelsUrl: 'https://api.moonshot.ai/v1/models',
      },
    ],
  },
  {
    id: 'zhipu',
    name: '智谱 GLM',
    protocol: 'anthropic',
    endpoints: [
      {
        id: 'default',
        label: '国内',
        baseUrl: 'https://open.bigmodel.cn/api/anthropic',
        modelsUrl: 'https://open.bigmodel.cn/api/paas/v4/models',
      },
      { id: 'intl', label: '国际（Z.ai）', baseUrl: 'https://api.z.ai/api/anthropic' },
    ],
  },
  {
    id: 'doubao',
    name: '豆包（火山方舟）',
    protocol: 'anthropic',
    endpoints: [
      {
        id: 'default',
        label: '按量付费',
        baseUrl: 'https://ark.cn-beijing.volces.com/api/compatible',
        modelsUrl: 'https://ark.cn-beijing.volces.com/api/v3/models',
      },
      {
        id: 'coding',
        label: 'Coding Plan',
        baseUrl: 'https://ark.cn-beijing.volces.com/api/coding',
      },
    ],
  },
  {
    id: 'minimax',
    name: 'MiniMax',
    protocol: 'anthropic',
    endpoints: [
      { id: 'default', label: '国内', baseUrl: 'https://api.minimaxi.com/anthropic' },
      { id: 'intl', label: '国际', baseUrl: 'https://api.minimax.io/anthropic' },
    ],
  },
  {
    id: 'hunyuan',
    name: '腾讯混元',
    protocol: 'anthropic',
    endpoints: only(
      'https://api.hunyuan.cloud.tencent.com/anthropic',
      'https://api.hunyuan.cloud.tencent.com/v1/models',
    ),
  },
  {
    id: 'qianfan',
    name: '百度千帆',
    protocol: 'anthropic',
    endpoints: only(
      'https://qianfan.baidubce.com/anthropic',
      'https://qianfan.baidubce.com/v2/models',
    ),
  },
  {
    id: 'mimo',
    name: '小米 MiMo',
    protocol: 'anthropic',
    endpoints: only('https://api.xiaomimimo.com/anthropic', 'https://api.xiaomimimo.com/v1/models'),
  },
  {
    id: 'stepfun',
    name: '阶跃星辰',
    protocol: 'chat',
    endpoints: only('https://api.stepfun.com/v1'),
  },
  {
    id: 'siliconflow',
    name: '硅基流动',
    protocol: 'anthropic',
    endpoints: [
      { id: 'default', label: '国内', baseUrl: 'https://api.siliconflow.cn' },
      { id: 'intl', label: '国际', baseUrl: 'https://api.siliconflow.com' },
    ],
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    protocol: 'anthropic',
    endpoints: only('https://openrouter.ai/api'),
  },
];

/** 用户自己填地址的供应商，例如 magpie、Ollama 或公司内部的网关。 */
export const CUSTOM_VENDOR = 'custom';

/** 界面能看到的供应商信息，不含密钥。 */
export interface Provider {
  id: string;
  vendor: string;
  endpoint: string;
  name: string;
  protocol: Protocol;
  baseUrl: string;
  models: string[];
  hasKey: boolean;
}

export interface ProviderDraft {
  /** 省略时是新添加的。 */
  id?: string;
  vendor: string;
  endpoint: string;
  /** 下面三项只有自定义供应商用。 */
  name: string;
  protocol: Protocol;
  baseUrl: string;
  /** 省略时沿用已保存的密钥。 */
  key?: string;
  models: string[];
}

export type ModelsResult = { ok: true; models: string[] } | { ok: false; message: string };
export type SaveProviderResult =
  { ok: true; providers: Provider[] } | { ok: false; message: string };

/** 旧版本把 magpie 的模型直接存成 `厂商/模型`，迁移后都归这个供应商。 */
export const MAGPIE = { id: 'magpie', name: 'magpie', baseUrl: 'http://127.0.0.1:3425' };

export const modelRef = (providerId: string, model: string): string => `${providerId}:${model}`;

/** 不属于任何供应商时返回 `null`：空字符串或 `opus` 这样的别名，用 Claude Code 自己的登录账号。 */
export function parseModelRef(ref: string): { providerId: string; model: string } | null {
  const [, providerId, model] = /^([\w-]+):(.+)$/.exec(ref) ?? [];
  if (providerId && model) return { providerId, model };
  return ref.includes('/') ? { providerId: MAGPIE.id, model: ref } : null;
}

/** Claude Code 认识的别名，总是指向该系列的最新模型。 */
export const CLAUDE_MODELS = [
  { id: 'fable', name: 'Claude Fable' },
  { id: 'opus', name: 'Claude Opus' },
  { id: 'sonnet', name: 'Claude Sonnet' },
  { id: 'haiku', name: 'Claude Haiku' },
];

/** 给用户看的模型名。 */
export function describeModel(ref: string, providers: Provider[]): string {
  const parsed = parseModelRef(ref);
  if (!parsed) return CLAUDE_MODELS.find((model) => model.id === ref)?.name ?? ref;
  const provider = providers.find((candidate) => candidate.id === parsed.providerId);
  return `${parsed.model}（${provider?.name ?? '供应商已删除'}）`;
}
