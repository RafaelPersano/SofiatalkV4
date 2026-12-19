/**
 * Processes an uploaded company logo image so it renders cleanly embroidered onto clothing:
 * 1. Removes solid/uniform outer background via 4-edge flood-fill (if image is mostly opaque)
 *    with smooth anti-aliased edge feathering.
 * 2. Tightly auto-crops transparent margins so the emblem fills the embroidery footprint.
 * 3. Exports a compact transparent PNG/WebP data URL ready for Firestore/localStorage.
 */

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

const colorDistSq = (r1: number, g1: number, b1: number, r2: number, g2: number, b2: number) => {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return dr * dr + dg * dg + db * db;
};

function sampleBorderBackground(data: Uint8ClampedArray, w: number, h: number): { hasBg: boolean; bg: Rgba } {
  const borderPixels: Rgba[] = [];
  let transparentCount = 0;
  let totalBorder = 0;

  const pushPixel = (x: number, y: number) => {
    const idx = (y * w + x) * 4;
    const a = data[idx + 3];
    totalBorder++;
    if (a < 32) {
      transparentCount++;
      return;
    }
    borderPixels.push({
      r: data[idx],
      g: data[idx + 1],
      b: data[idx + 2],
      a,
    });
  };

  const stepX = Math.max(1, Math.floor(w / 48));
  const stepY = Math.max(1, Math.floor(h / 48));
  for (let x = 0; x < w; x += stepX) {
    pushPixel(x, 0);
    pushPixel(x, h - 1);
  }
  for (let y = 1; y < h - 1; y += stepY) {
    pushPixel(0, y);
    pushPixel(w - 1, y);
  }

  // If the logo already has transparent borders (PNG cutout), keep original alpha
  if (transparentCount / Math.max(1, totalBorder) >= 0.35 || borderPixels.length < 6) {
    return { hasBg: false, bg: { r: 255, g: 255, b: 255, a: 255 } };
  }

  // Find dominant border color using coarse 16-level buckets
  const buckets = new Map<string, { count: number; rSum: number; gSum: number; bSum: number }>();
  for (const p of borderPixels) {
    const key = `${p.r >> 4},${p.g >> 4},${p.b >> 4}`;
    const entry = buckets.get(key) || { count: 0, rSum: 0, gSum: 0, bSum: 0 };
    entry.count++;
    entry.rSum += p.r;
    entry.gSum += p.g;
    entry.bSum += p.b;
    buckets.set(key, entry);
  }

  let best = { count: 0, rSum: 0, gSum: 0, bSum: 0 };
  for (const entry of buckets.values()) {
    if (entry.count > best.count) best = entry;
  }

  const avgR = Math.round(best.rSum / Math.max(1, best.count));
  const avgG = Math.round(best.gSum / Math.max(1, best.count));
  const avgB = Math.round(best.bSum / Math.max(1, best.count));

  // Verify at least 48% of border pixels are close to this dominant color
  let closeCount = 0;
  const tolSq = 46 * 46;
  for (const p of borderPixels) {
    if (colorDistSq(p.r, p.g, p.b, avgR, avgG, avgB) <= tolSq) {
      closeCount++;
    }
  }

  if (closeCount / borderPixels.length < 0.48) {
    return { hasBg: false, bg: { r: avgR, g: avgG, b: avgB, a: 255 } };
  }

  return { hasBg: true, bg: { r: avgR, g: avgG, b: avgB, a: 255 } };
}

function removeOuterBackground(data: Uint8ClampedArray, w: number, h: number) {
  const { hasBg, bg } = sampleBorderBackground(data, w, h);
  if (!hasBg) return;

  const total = w * h;
  const visited = new Uint8Array(total);
  const removed = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const hardTolSq = 42 * 42;
  const softTolSq = 68 * 68;

  const trySeed = (x: number, y: number) => {
    const pos = y * w + x;
    if (visited[pos]) return;
    const idx = pos * 4;
    if (data[idx + 3] < 24 || colorDistSq(data[idx], data[idx + 1], data[idx + 2], bg.r, bg.g, bg.b) <= hardTolSq) {
      visited[pos] = 1;
      queue[tail++] = pos;
    }
  };

  for (let x = 0; x < w; x++) {
    trySeed(x, 0);
    trySeed(x, h - 1);
  }
  for (let y = 1; y < h - 1; y++) {
    trySeed(0, y);
    trySeed(w - 1, y);
  }

  while (head < tail) {
    const pos = queue[head++];
    removed[pos] = 1;
    const x = pos % w;
    const y = (pos - x) / w;

    const neighbors = [
      x > 0 ? pos - 1 : -1,
      x < w - 1 ? pos + 1 : -1,
      y > 0 ? pos - w : -1,
      y < h - 1 ? pos + w : -1,
    ];

    for (let i = 0; i < 4; i++) {
      const nPos = neighbors[i];
      if (nPos < 0 || visited[nPos]) continue;
      const idx = nPos * 4;
      const a = data[idx + 3];
      if (a < 24) {
        visited[nPos] = 1;
        queue[tail++] = nPos;
        continue;
      }
      const dSq = colorDistSq(data[idx], data[idx + 1], data[idx + 2], bg.r, bg.g, bg.b);
      if (dSq <= hardTolSq) {
        visited[nPos] = 1;
        queue[tail++] = nPos;
      }
    }
  }

  // Zero alpha for flood-filled background, and feather 1px fringe pixels for crisp embroidery cutout
  let nonBgCount = 0;
  for (let pos = 0; pos < total; pos++) {
    const idx = pos * 4;
    if (removed[pos]) {
      data[idx + 3] = 0;
    } else if (data[idx + 3] > 20) {
      nonBgCount++;
    }
  }

  // Guard: if flood fill accidentally wiped >97% of pixels, abort removal
  if (nonBgCount < total * 0.025) {
    return;
  }

  // Soft anti-aliased edge feathering on immediate neighbors of removed background
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const pos = y * w + x;
      if (removed[pos]) continue;
      const touchesRemoved =
        removed[pos - 1] || removed[pos + 1] || removed[pos - w] || removed[pos + w];
      if (!touchesRemoved) continue;
      const idx = pos * 4;
      const dSq = colorDistSq(data[idx], data[idx + 1], data[idx + 2], bg.r, bg.g, bg.b);
      if (dSq < softTolSq) {
        const factor = Math.max(0.12, (Math.sqrt(dSq) - 24) / (68 - 24));
        data[idx + 3] = Math.round(data[idx + 3] * Math.min(1, factor));
      }
    }
  }
}

export async function processCompanyLogoFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler arquivo do logotipo.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Imagem inválida.'));
      img.onload = () => {
        const workMax = 320;
        const scale = Math.min(1, workMax / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(16, Math.round((img.width || 160) * scale));
        const h = Math.max(16, Math.round((img.height || 160) * scale));

        const workCanvas = document.createElement('canvas');
        workCanvas.width = w;
        workCanvas.height = h;
        const wCtx = workCanvas.getContext('2d', { willReadFrequently: true });
        if (!wCtx) {
          resolve(typeof reader.result === 'string' ? reader.result : '');
          return;
        }

        wCtx.clearRect(0, 0, w, h);
        wCtx.drawImage(img, 0, 0, w, h);
        const imgData = wCtx.getImageData(0, 0, w, h);
        const rawBackup = new Uint8ClampedArray(imgData.data);
        removeOuterBackground(imgData.data, w, h);

        // Check remaining visible bounding box
        let minX = w;
        let minY = h;
        let maxX = -1;
        let maxY = -1;
        const d = imgData.data;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const a = d[(y * w + x) * 4 + 3];
            if (a > 24) {
              if (x < minX) minX = x;
              if (y < minY) minY = y;
              if (x > maxX) maxX = x;
              if (y > maxY) maxY = y;
            }
          }
        }

        // Fallback if image was completely cleared
        if (maxX <= minX || maxY <= minY) {
          imgData.data.set(rawBackup);
          minX = 0;
          minY = 0;
          maxX = w - 1;
          maxY = h - 1;
        }

        wCtx.putImageData(imgData, 0, 0);

        const pad = 3;
        const cropX = Math.max(0, minX - pad);
        const cropY = Math.max(0, minY - pad);
        const cropW = Math.min(w - cropX, maxX - minX + 1 + pad * 2);
        const cropH = Math.min(h - cropY, maxY - minY + 1 + pad * 2);

        const outMax = 200;
        const outScale = Math.min(1, outMax / Math.max(cropW, cropH));
        const outW = Math.max(24, Math.round(cropW * outScale));
        const outH = Math.max(24, Math.round(cropH * outScale));

        const outCanvas = document.createElement('canvas');
        outCanvas.width = outW;
        outCanvas.height = outH;
        const oCtx = outCanvas.getContext('2d');
        if (!oCtx) {
          resolve(workCanvas.toDataURL('image/png'));
          return;
        }
        oCtx.clearRect(0, 0, outW, outH);
        oCtx.drawImage(workCanvas, cropX, cropY, cropW, cropH, 0, 0, outW, outH);

        // Prefer compact WebP with alpha; fallback to PNG if browser doesn't encode WebP
        let dataUrl = outCanvas.toDataURL('image/webp', 0.88);
        if (!dataUrl.startsWith('data:image/webp')) {
          dataUrl = outCanvas.toDataURL('image/png');
        }
        resolve(dataUrl);
      };
      img.src = typeof reader.result === 'string' ? reader.result : '';
    };
    reader.readAsDataURL(file);
  });
}
