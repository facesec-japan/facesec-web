/**
 * 证件照片上传前在手机上处理：缩到长边 maxSide 以内、重新编码成 JPEG。
 * 重新编码会去掉 EXIF（拍摄地点等），图片只在内存里，不存到手机。
 */
export async function toUploadJpeg(file: Blob, maxSide = 2400, quality = 0.9): Promise<Blob> {
  const source = await loadBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(source.width, source.height));
  const w = Math.round(source.width * scale);
  const h = Math.round(source.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  ctx.drawImage(source.image, 0, 0, w, h);
  source.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new Error("encode");
  return blob;
}

interface Loaded {
  image: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}

async function loadBitmap(file: Blob): Promise<Loaded> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { image: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      /* 老的 Safari：走下面的 Image */
    }
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.decoding = "async";
  img.src = url;
  try {
    await img.decode();
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
  return { image: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
}
