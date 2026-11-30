/** Extracts up to 5 dominant, distinct, reasonably saturated colours from an image. */
export async function extractPalette(dataUrl: string): Promise<string[]> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error('Could not read that image'));
    i.src = dataUrl;
  });
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d')!;
  g.drawImage(img, 0, 0, size, size);
  const { data } = g.getImageData(0, 0, size, size);

  const buckets = new Map<number, { count: number; weight: number; r: number; g: number; b: number }>();
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const gg = data[i + 1];
    const b = data[i + 2];
    if (data[i + 3] < 128) continue;
    const max = Math.max(r, gg, b);
    const min = Math.min(r, gg, b);
    const sat = max === 0 ? 0 : (max - min) / max;
    if (max < 40 || (sat < 0.18 && max > 225)) continue; // skip near-black and near-white
    const key = ((r >> 4) << 8) | ((gg >> 4) << 4) | (b >> 4);
    const e = buckets.get(key) ?? { count: 0, weight: 0, r: 0, g: 0, b: 0 };
    e.count += 1;
    e.weight += 1 + sat * 2; // favour colourful pixels
    e.r += r;
    e.g += gg;
    e.b += b;
    buckets.set(key, e);
  }

  const out: [number, number, number][] = [];
  for (const e of [...buckets.values()].sort((a, b) => b.weight - a.weight)) {
    const avg: [number, number, number] = [e.r / e.count, e.g / e.count, e.b / e.count];
    if (out.every((o) => Math.hypot(o[0] - avg[0], o[1] - avg[1], o[2] - avg[2]) > 60)) out.push(avg);
    if (out.length >= 5) break;
  }
  return out.map((c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''));
}
