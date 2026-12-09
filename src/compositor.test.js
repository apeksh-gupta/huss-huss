import { describe, it, expect } from 'vitest';
import { createCompositor, randomPopSpec, WATERMARK } from './compositor.js';

/** Canvas stand-in that records fillText calls and accepts any other 2D call. */
function fakeCanvas() {
  const texts = [];
  const ctx = new Proxy(
    { fillText: (t) => texts.push(t), strokeText: () => {}, measureText: () => ({ width: 10 }) },
    { get: (target, k) => (k in target ? target[k] : () => {}), set: () => true },
  );
  return { canvas: { width: 0, height: 0, getContext: () => ctx }, texts };
}

const video = { videoWidth: 640, videoHeight: 480 };

describe('randomPopSpec', () => {
  it('stays within the on-screen pop ranges', () => {
    for (let i = 0; i < 200; i++) {
      const { x, y, r } = randomPopSpec();
      expect(x).toBeGreaterThanOrEqual(0.35);
      expect(x).toBeLessThanOrEqual(0.65);
      expect(y).toBeGreaterThanOrEqual(0.3);
      expect(y).toBeLessThanOrEqual(0.6);
      expect(r).toBeGreaterThanOrEqual(-12);
      expect(r).toBeLessThanOrEqual(12);
    }
  });
});

describe('compositor', () => {
  it('sizes the canvas to the camera frame (portrait or landscape)', () => {
    const { canvas } = fakeCanvas();
    const c = createCompositor({ videoWidth: 480, videoHeight: 640 }, canvas);
    c.draw(0, 0);
    expect([canvas.width, canvas.height]).toEqual([480, 640]);
  });

  it('always draws the counter and watermark', () => {
    const { canvas, texts } = fakeCanvas();
    createCompositor(video, canvas).draw(12, 0);
    expect(texts.some((t) => t.includes('12'))).toBe(true);
    expect(texts).toContain(WATERMARK);
    expect(WATERMARK).toBe('huss-huss-ochre.vercel.app');
  });

  it('draws a pop while it is alive and drops it after it ends', () => {
    const { canvas, texts } = fakeCanvas();
    const c = createCompositor(video, canvas);
    c.addPop({ x: 0.5, y: 0.5, r: 0 }, 1000);
    c.draw(1, 1200);
    expect(texts.filter((t) => t === 'HUSS').length).toBeGreaterThan(0);
    texts.length = 0;
    c.draw(1, 1800);
    expect(texts.filter((t) => t === 'HUSS')).toHaveLength(0);
  });
});
