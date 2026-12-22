// A logo or picture a person adds to their labels and envelopes. It is kept in this browser only.

const KEY = 'yomokit-logo-v1';
const MAX_URL = 500000; // characters of a data address: what fits comfortably in the browser's store

/**
 * A loaded <img> as a canvas no larger than 1000 pixels a side, with the data address to keep it by
 * (empty when even a small copy is too large to keep). `keptUrl` is the address it was restored from.
 */
export function pictureOf(img, keptUrl = '') {
  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  if (!nw || !nh) throw new Error('picture without a size');
  const fit = (max) => {
    const k = Math.min(1, max / Math.max(nw, nh));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(nw * k));
    c.height = Math.max(1, Math.round(nh * k));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c;
  };
  const canvas = fit(1000);
  let url = keptUrl;
  if (!url) {
    for (const max of [1000, 600, 360]) {
      const u = (max === 1000 ? canvas : fit(max)).toDataURL('image/webp', 0.9);
      if (u.length <= MAX_URL) { url = u; break; }
    }
  }
  return { canvas, url };
}

/** Reads a picture file the visitor chose. Rejects when the file is not a picture a browser can show. */
export async function pictureFromFile(file) {
  const address = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = address;
    await img.decode();
    return pictureOf(img);
  } finally {
    URL.revokeObjectURL(address);
  }
}

/** What is kept: { url, place, size }, or null. */
export function keptLogo() {
  try {
    const k = JSON.parse(localStorage.getItem(KEY));
    return k && typeof k === 'object' ? k : null;
  } catch { return null; }
}

/** Keeps the picture and its settings, or forgets them when given nothing. */
export function keepLogo(data) {
  try {
    if (data) localStorage.setItem(KEY, JSON.stringify(data)); else localStorage.removeItem(KEY);
  } catch { /* no room or no storage: the picture simply has to be chosen again next time */ }
}

/** The kept picture, ready to draw: resolves to { canvas, url } or null. */
export function loadKept() {
  const kept = keptLogo();
  if (!kept || typeof kept.url !== 'string' || !kept.url.startsWith('data:image/')) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => { try { resolve(pictureOf(img, kept.url)); } catch { resolve(null); } };
    img.onerror = () => resolve(null);
    img.src = kept.url;
  });
}
