import { IMAGE_TYPES, MAX_FILES, MAX_IMAGES } from '@shared/session';
import { z } from 'zod';

/** 5 MB 的图片编码成 base64 后的长度，这是模型接口的上限。 */
const MAX_IMAGE_CHARS = Math.ceil((5 * 1024 * 1024) / 3) * 4;

export const promptInput = z.object({
  hiveId: z.string().max(64),
  threadId: z.string().max(64),
  text: z.string().trim().max(100_000),
  skillId: z.string().max(300).optional(),
  images: z
    .array(
      z.object({
        mediaType: z.enum(IMAGE_TYPES),
        data: z.base64().min(1).max(MAX_IMAGE_CHARS),
        thumbnail: z.string().startsWith('data:image/').max(200_000),
      }),
    )
    .max(MAX_IMAGES),
  files: z.array(z.string().min(1).max(4096)).max(MAX_FILES),
  model: z.string().trim().min(1).max(260).optional(),
});
