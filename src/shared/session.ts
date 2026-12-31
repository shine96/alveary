export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type Effort = (typeof EFFORTS)[number];

export const EFFORT_LABEL: Record<Effort, string> = {
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '很高',
  max: '最高',
};

export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const;
export type ImageType = (typeof IMAGE_TYPES)[number];
export const MAX_IMAGES = 6;
export const MAX_FILES = 10;

export interface ImageInput {
  mediaType: ImageType;
  /** base64，不带 `data:` 前缀。 */
  data: string;
  /** 对话里显示的缩略图，是 data URL。原图不留在会话里，否则每次更新都要重传。 */
  thumbnail: string;
}

export interface Skill {
  /** `来源:名称`。界面只拿到它，不接触文件路径。 */
  id: string;
  name: string;
  description: string;
  source: 'project' | 'user';
}

export interface PromptInput {
  /** 项目的 id。不在项目里、直接和 Bot 对话时是 Bot 的 id。 */
  hiveId: string;
  /** 项目的 id 表示交给整个团队，Bot 的 id 表示单独和它说。 */
  threadId: string;
  text: string;
  skillId?: string;
  images: ImageInput[];
  /** 附上的文件的完整路径，必须是用户在系统对话框里选过的。 */
  files: string[];
  /** 省略时每个 Bot 用自己设置的模型。 */
  model?: string;
}

export type SessionItem =
  | {
      id: string;
      kind: 'user';
      text: string;
      skill?: string;
      thumbnails: string[];
      files?: string[];
    }
  /** `writing` 表示还没写完。 */
  | { id: string; kind: 'agent'; beeId: string; text: string; writing?: boolean }
  | { id: string; kind: 'error'; beeId: string; text: string }
  /** 代理给出的思考过程，通常是摘要。`seconds` 在结束后才准确。 */
  | {
      id: string;
      kind: 'thinking';
      beeId: string;
      text: string;
      state: 'running' | 'done';
      seconds: number;
    }
  /** Bot 之间派活、认领或传话。`to` 是 Bot 的 id，或 `hive`。 */
  | {
      id: string;
      kind: 'team';
      beeId: string;
      to: string;
      act: 'assign' | 'claim' | 'tell';
      text: string;
    }
  | {
      id: string;
      kind: 'tool';
      beeId: string;
      summary: string;
      state: 'running' | 'done' | 'failed' | 'denied';
    }
  | {
      id: string;
      kind: 'approval';
      beeId: string;
      summary: string;
      /** 触发询问的规则，给用户看的名字。 */
      rule: string;
      state: 'pending' | 'allowed' | 'denied';
    };

/** 你和一个项目团队，或和一个 Bot 的对话。保存在本机，见 `ConversationStore`。 */
export interface Session {
  hiveId: string;
  threadId: string;
  running: boolean;
  items: SessionItem[];
}
