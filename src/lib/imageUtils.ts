export async function compressImageForUpload(
  file: File
): Promise<{ photoDataUrl: string; blurredPhotoDataUrl: string }> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Unsupported image format.'));
    image.src = rawUrl;
  });

  // Full photo: max 760px wide, JPEG 0.78 quality (~60-150KB)
  const maxDim = 760;
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');
  ctx.drawImage(img, 0, 0, w, h);
  const photoDataUrl = canvas.toDataURL('image/jpeg', 0.78);

  // Blurred privacy preview: ultra-low-res 24px wide + heavy blur so fine text/marks cannot be recovered
  const blurW = 28;
  const blurH = Math.max(18, Math.round((h / w) * blurW));
  const blurCanvas = document.createElement('canvas');
  blurCanvas.width = blurW;
  blurCanvas.height = blurH;
  const bCtx = blurCanvas.getContext('2d');
  let blurredPhotoDataUrl = '';
  if (bCtx) {
    bCtx.filter = 'blur(3px)';
    bCtx.drawImage(img, 0, 0, blurW, blurH);
    blurredPhotoDataUrl = blurCanvas.toDataURL('image/jpeg', 0.45);
  }

  return { photoDataUrl, blurredPhotoDataUrl };
}
