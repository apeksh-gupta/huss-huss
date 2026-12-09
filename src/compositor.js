// Hidden canvas that redraws what the recording should contain: the mirrored
// camera frame, HUSS pops, the counter and a watermark. Only drawn while recording.
import { popFrame, POP_MS } from './recording.js';

export const WATERMARK = 'huss-huss-ochre.vercel.app';
const ORANGE = '#ff7a1a';
const INK = '#f4f1ea';
const DISPLAY_FONT = "Anton, Impact, 'Arial Narrow', sans-serif";
const BODY_FONT = "'Space Grotesk', system-ui, sans-serif";

/** Random pop placement, shared by the on-screen pop and the recorded one. */
export function randomPopSpec() {
  return {
    x: 0.35 + Math.random() * 0.3,
    y: 0.3 + Math.random() * 0.3,
    r: -12 + Math.random() * 24,
  };
}

export function createCompositor(video, canvas = document.createElement('canvas')) {
  const ctx = canvas.getContext('2d');
  let pops = []; // { x, y, r, born }

  function addPop(spec, nowMs) {
    // Pops are added on every huss, even when not recording: prune old ones here.
    pops = pops.filter((p) => nowMs - p.born <= POP_MS);
    pops.push({ ...spec, born: nowMs });
  }

  function drawPop(pop, f, w, h) {
    const size = h * 0.14;
    ctx.save();
    ctx.globalAlpha = f.opacity;
    ctx.translate(pop.x * w, pop.y * h + f.dy * size);
    ctx.rotate((pop.r * Math.PI) / 180);
    ctx.scale(f.scale, f.scale);
    ctx.font = `${size}px ${DISPLAY_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const shadow = size * 0.06;
    ctx.fillStyle = ORANGE;
    ctx.fillText('HUSS', shadow, shadow);
    ctx.lineWidth = size * 0.03;
    ctx.strokeStyle = '#111';
    ctx.strokeText('HUSS', 0, 0);
    ctx.fillStyle = INK;
    ctx.fillText('HUSS', 0, 0);
    ctx.restore();
  }

  function draw(count, nowMs) {
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    // Mirrored camera frame, like the live view.
    ctx.save();
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, w, h);
    ctx.restore();

    pops = pops.filter((p) => {
      const f = popFrame(nowMs - p.born);
      if (f) drawPop(p, f, w, h);
      return f !== null;
    });

    // Counter, top-left.
    const pad = h * 0.04;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = h * 0.02;
    ctx.fillStyle = INK;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.font = `${h * 0.035}px ${DISPLAY_FONT}`;
    const label = 'HUSS ×';
    ctx.fillText(label, pad, pad + h * 0.02);
    const labelW = ctx.measureText(label).width;
    ctx.font = `${h * 0.08}px ${DISPLAY_FONT}`;
    ctx.fillText(String(count), pad + labelW + h * 0.012, pad);
    ctx.restore();

    // Watermark, bottom-right.
    ctx.save();
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = '#fff';
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = h * 0.01;
    ctx.font = `600 ${h * 0.03}px ${BODY_FONT}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(WATERMARK, w - pad, h - pad);
    ctx.restore();
  }

  return { canvas, addPop, draw };
}
