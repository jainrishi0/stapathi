import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface RenderedPdfPage {
  pageCount: number;
  pageNumber: number;
  widthPx: number;
  heightPx: number;
  aspectRatio: number;
  dataUrl: string;
  base64: string;
  mimeType: 'image/png' | 'image/jpeg';
  extractedTextLabels: Array<{ text: string; xNorm: number; yNorm: number }>;
  fullText: string;
}

/**
 * Renders an uploaded architectural PDF page at high resolution onto an offscreen canvas,
 * returning both a crisp preview data URL (for CAD underlay display & AI Vision) and
 * normalized text coordinates + full text extracted directly from the PDF vector text layer.
 */
export async function renderPdfFloorPlanPage(
  arrayBuffer: ArrayBuffer,
  pageNumber = 1,
  maxDimension = 1500
): Promise<RenderedPdfPage> {
  const bytes = new Uint8Array(arrayBuffer);

  let pdf;
  try {
    const loadingTask = pdfjsLib.getDocument({
      data: bytes,
      useSystemFonts: true,
    });
    pdf = await loadingTask.promise;
  } catch (primaryErr) {
    // Fallback: re-point workerSrc to CDN-free inline/relative path or retry with fresh copy
    console.warn('[pdfCanvasRenderer] Primary PDF load failed, retrying:', primaryErr);
    const retryTask = pdfjsLib.getDocument({
      data: new Uint8Array(arrayBuffer.slice(0)),
      useSystemFonts: false,
      disableFontFace: true,
    });
    pdf = await retryTask.promise;
  }

  const clampedPage = Math.max(1, Math.min(pdf.numPages, pageNumber));
  const page = await pdf.getPage(clampedPage);

  const baseViewport = page.getViewport({ scale: 1 });
  const scale = Math.min(
    2.6,
    Math.max(1.0, maxDimension / Math.max(baseViewport.width, baseViewport.height, 1))
  );
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas context unavailable for PDF rendering.');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvasContext: ctx,
    viewport,
    canvas,
  }).promise;

  // Extract vector text annotations with normalized (0..1) coordinates for room-label snapping & brief parsing
  const extractedTextLabels: Array<{ text: string; xNorm: number; yNorm: number }> = [];
  const textParts: string[] = [];
  try {
    const textContent = await page.getTextContent();
    for (const item of textContent.items) {
      if ('str' in item && typeof item.str === 'string') {
        const cleaned = item.str.trim();
        if (cleaned.length > 0) {
          textParts.push(cleaned);
        }
        if (cleaned.length >= 2 && cleaned.length <= 56 && Array.isArray(item.transform)) {
          const tx = item.transform[4] ?? 0;
          const ty = item.transform[5] ?? 0;
          const [vx, vy] = viewport.convertToViewportPoint(tx, ty);
          const xNorm = Math.max(0, Math.min(1, vx / Math.max(1, viewport.width)));
          const yNorm = Math.max(0, Math.min(1, vy / Math.max(1, viewport.height)));
          extractedTextLabels.push({ text: cleaned, xNorm, yNorm });
        }
      }
    }
  } catch {
    // Scanned raster PDFs without a text layer still render crisply via canvas
  }

  // Produce crisp JPEG/PNG that stays well under Firestore / localStorage limits while preserving every CAD line
  let mimeType: 'image/png' | 'image/jpeg' = 'image/png';
  let dataUrl = canvas.toDataURL('image/png');
  if (dataUrl.length > 520_000) {
    mimeType = 'image/jpeg';
    dataUrl = canvas.toDataURL('image/jpeg', 0.88);
  }
  if (dataUrl.length > 680_000) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.76);
  }

  const base64 = dataUrl.split(',')[1] || '';

  return {
    pageCount: pdf.numPages,
    pageNumber: clampedPage,
    widthPx: canvas.width,
    heightPx: canvas.height,
    aspectRatio: canvas.width / Math.max(1, canvas.height),
    dataUrl,
    base64,
    mimeType,
    extractedTextLabels,
    fullText: textParts.join(' '),
  };
}

/**
 * Rasterizes an SVG data URL (or raw SVG markup) into a clean compressed PNG/JPEG
 * so Gemini Vision can inspect open-line CAD/SVG floor plans and so Firestore storage stays compact.
 */
export async function rasterizeDataUrlToImage(
  sourceDataUrl: string,
  maxDimension = 1400
): Promise<{
  dataUrl: string;
  base64: string;
  mimeType: 'image/png' | 'image/jpeg';
  width: number;
  height: number;
}> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const natW = img.naturalWidth || 1200;
      const natH = img.naturalHeight || 900;
      const scale = Math.min(1.5, maxDimension / Math.max(natW, natH, 1));
      const w = Math.max(320, Math.round(natW * scale));
      const h = Math.max(240, Math.round(natH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable.'));
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      let mimeType: 'image/png' | 'image/jpeg' = 'image/png';
      let outUrl = canvas.toDataURL('image/png');
      if (outUrl.length > 520_000) {
        mimeType = 'image/jpeg';
        outUrl = canvas.toDataURL('image/jpeg', 0.86);
      }
      if (outUrl.length > 680_000) {
        outUrl = canvas.toDataURL('image/jpeg', 0.74);
      }
      resolve({
        dataUrl: outUrl,
        base64: outUrl.split(',')[1] || '',
        mimeType,
        width: w,
        height: h,
      });
    };
    img.onerror = () => reject(new Error('Unable to rasterize drawing preview.'));
    img.src = sourceDataUrl;
  });
}
