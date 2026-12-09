// Pure helpers for the recorder: format choice, filename, timer text, and the
// HUSS pop animation curve (so pops drawn into the clip match the on-screen ones).

export const MIME_CANDIDATES = [
  ['video/mp4;codecs=avc1,mp4a.40.2', 'mp4'],
  ['video/mp4', 'mp4'],
  ['video/webm;codecs=vp9,opus', 'webm'],
  ['video/webm;codecs=vp8,opus', 'webm'],
  ['video/webm', 'webm'],
];

/** All recording formats the browser claims to support, best first. */
export function supportedMimeTypes(isSupported) {
  return MIME_CANDIDATES.filter(([mimeType]) => isSupported(mimeType)).map(([mimeType, ext]) => ({ mimeType, ext }));
}

/** First recording format the browser supports, MP4 preferred. */
export function pickMimeType(isSupported) {
  return supportedMimeTypes(isSupported)[0] ?? null;
}

const pad = (n) => String(n).padStart(2, '0');

/** huss-huss-YYYYMMDD-HHMMSS.<ext>, local time. */
export function clipFileName(date, ext) {
  const d = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
  const t = `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `huss-huss-${d}-${t}.${ext}`;
}

/** m:ss, floored. */
export function formatTimer(ms) {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${pad(s % 60)}`;
}

export const POP_MS = 700;
const lerp = (a, b, t) => a + (b - a) * t;

/**
 * Pop animation state at a given age, matching the CSS `pop` keyframes:
 * 0% scale .3 / transparent → 20% scale 1.1 / opaque → 70% still opaque →
 * 100% scale 1, floated up 0.3 × font size, transparent. Null once finished.
 */
export function popFrame(ageMs) {
  if (ageMs > POP_MS) return null;
  const inEnd = POP_MS * 0.2;
  const holdEnd = POP_MS * 0.7;
  if (ageMs <= inEnd) {
    const t = ageMs / inEnd;
    return { scale: lerp(0.3, 1.1, t), dy: 0, opacity: t };
  }
  const t = (ageMs - inEnd) / (POP_MS - inEnd);
  const opacity = ageMs <= holdEnd ? 1 : 1 - (ageMs - holdEnd) / (POP_MS - holdEnd);
  return { scale: lerp(1.1, 1, t), dy: lerp(0, -0.3, t), opacity };
}
