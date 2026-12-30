import { IMAGE_TYPES, type ImageInput } from '@shared/session';

/** 模型会把更大的图缩小，先缩好可以少传很多数据。 */
const MAX_SIDE = 2000;
const MAX_BYTES = 3_500_000;
const THUMBNAIL_SIDE = 240;

function draw(bitmap: ImageBitmap, side: number, type: 'image/png' | 'image/jpeg'): string {
  const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas is unavailable');
  if (type === 'image/jpeg') {
    // JPEG 没有透明度，不铺底会变黑。
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL(type, 0.85);
}

function readBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/** 不是支持的图片时返回 `null`。 */
export async function toImageInput(file: File): Promise<ImageInput | null> {
  const mediaType = IMAGE_TYPES.find((type) => type === file.type);
  if (!mediaType) return null;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return null;
  }
  const thumbnail = draw(bitmap, THUMBNAIL_SIDE, 'image/jpeg');
  const fits = Math.max(bitmap.width, bitmap.height) <= MAX_SIDE && file.size <= MAX_BYTES;
  const image: ImageInput = fits
    ? { mediaType, data: await readBase64(file), thumbnail }
    : {
        mediaType: 'image/jpeg',
        data: draw(bitmap, MAX_SIDE, 'image/jpeg').split(',')[1] ?? '',
        thumbnail,
      };
  bitmap.close();
  return image;
}
