/**
 * Client-side product photo compressor & URL sanitizer.
 * Resizes uploaded product images into compact JPEG/WebP thumbnails (~8-24KB)
 * so catalog items and order cards stay lightweight in Firestore and localStorage.
 */

export const MAX_PRODUCT_PHOTO_URL_LENGTH = 48_000;

export function sanitizeProductImageUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_PRODUCT_PHOTO_URL_LENGTH) return undefined;
  if (/^https?:\/\/\S+$/i.test(trimmed)) return trimmed;
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  return undefined;
}

export async function compressProductPhotoFile(
  file: File,
  maxDimension = 220,
  quality = 0.74
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selecione um arquivo de imagem (JPG, PNG ou WebP).');
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error('Imagem muito grande. Escolha uma foto de até 8 MB.');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Não foi possível ler a imagem selecionada.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Formato de imagem inválido ou corrompido.'));
    image.src = dataUrl;
  });

  const srcW = img.naturalWidth || img.width || maxDimension;
  const srcH = img.naturalHeight || img.height || maxDimension;
  const scale = Math.min(1, maxDimension / Math.max(srcW, srcH));
  const targetW = Math.max(48, Math.round(srcW * scale));
  const targetH = Math.max(48, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Não foi possível processar a imagem neste navegador.');
  }
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  let compressed = canvas.toDataURL('image/jpeg', quality);
  if (compressed.length > MAX_PRODUCT_PHOTO_URL_LENGTH) {
    compressed = canvas.toDataURL('image/jpeg', 0.56);
  }
  if (compressed.length > MAX_PRODUCT_PHOTO_URL_LENGTH) {
    const smaller = document.createElement('canvas');
    smaller.width = Math.max(48, Math.round(targetW * 0.75));
    smaller.height = Math.max(48, Math.round(targetH * 0.75));
    const sCtx = smaller.getContext('2d');
    if (sCtx) {
      sCtx.fillStyle = '#0F172A';
      sCtx.fillRect(0, 0, smaller.width, smaller.height);
      sCtx.drawImage(img, 0, 0, smaller.width, smaller.height);
      compressed = smaller.toDataURL('image/jpeg', 0.55);
    }
  }

  return compressed;
}
