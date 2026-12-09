// Drawing + DOM bits: arm overlay, HUSS pop, counter, mode badge, debug panel.
import { LM } from './motion.js';


export function createUI({ stage, canvas, popLayer, counterEl, modeEl, debugEl }) {
  const ctx2d = canvas.getContext('2d');
  let debug = false;

  function resize(video) {
    if (!video.videoWidth) return;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    stage.style.setProperty('--ar', video.videoWidth / video.videoHeight);
  }

  function drawFrame(landmarks, state) {
    const { width: w, height: h } = canvas;
    ctx2d.clearRect(0, 0, w, h);
    if (!landmarks) return;
    const p = (i) => [landmarks[i].x * w, landmarks[i].y * h];

    // Arms
    ctx2d.lineCap = 'round';
    ctx2d.lineWidth = Math.max(4, w / 160);
    for (const [s, e, wr, hand] of [
      [LM.L_SHOULDER, LM.L_ELBOW, LM.L_WRIST, state.left],
      [LM.R_SHOULDER, LM.R_ELBOW, LM.R_WRIST, state.right],
    ]) {
      ctx2d.strokeStyle = hand.armed ? 'rgba(255,122,26,0.85)' : 'rgba(255,255,255,0.55)';
      ctx2d.beginPath();
      ctx2d.moveTo(...p(s));
      ctx2d.lineTo(...p(e));
      ctx2d.lineTo(...p(wr));
      ctx2d.stroke();
      if (hand.visible) {
        ctx2d.fillStyle = hand.armed ? '#ff7a1a' : '#fff';
        ctx2d.beginPath();
        ctx2d.arc(...p(wr), Math.max(8, w / 80), 0, Math.PI * 2);
        ctx2d.fill();
      }
    }

  }

  /** spec: { x, y } as 0–1 fractions of the stage, r in degrees. */
  function pop({ x, y, r }) {
    const el = document.createElement('div');
    el.className = 'huss-pop';
    el.textContent = 'HUSS';
    el.style.setProperty('--x', `${x * 100}%`);
    el.style.setProperty('--y', `${y * 100}%`);
    el.style.setProperty('--r', `${r}deg`);
    popLayer.appendChild(el);
    el.addEventListener('animationend', () => el.remove());
  }

  function setCount(n) {
    counterEl.textContent = n;
    counterEl.parentElement.classList.remove('bump');
    void counterEl.offsetWidth; // restart animation
    counterEl.parentElement.classList.add('bump');
  }

  function setMode(mode) {
    modeEl.textContent = mode === 'music' ? '♪ music' : 'huss mode';
    modeEl.dataset.mode = mode;
  }

  /** Debug panel with live values + sliders bound to config objects. */
  function buildDebug(sliders) {
    debugEl.innerHTML = `
      <h3>Tuning <small>(D to hide)</small></h3>
      <div class="readout"><span>Left</span><b data-r="left">–</b></div>
      <div class="readout"><span>Right</span><b data-r="right">–</b></div>
      <div class="readout"><span>Camera</span><b data-r="fps">–</b></div>
      <div class="readout"><span>Tracking</span><b data-r="detect">–</b></div>
      <div class="readout"><span>Audio delay</span><b data-r="audio">–</b></div>
      <div class="readout"><span>Recorder</span><b data-r="rec">–</b></div>
      <p class="hint">elbow angle · speed (°/s)</p>
    `;
    for (const s of sliders) {
      const row = document.createElement('label');
      row.className = 'slider';
      row.innerHTML = `<span>${s.label}</span><input type="range" min="${s.min}" max="${s.max}" step="${s.step}" value="${s.obj[s.key]}"><output>${s.obj[s.key]}</output>`;
      const input = row.querySelector('input');
      const out = row.querySelector('output');
      input.addEventListener('input', () => {
        s.obj[s.key] = Number(input.value);
        out.textContent = input.value;
      });
      debugEl.appendChild(row);
    }
  }

  let lastReadout = 0;
  /** perf: { fps, detectMs, audioMs, rec } — diagnostics for latency tuning. */
  function updateReadout(state, nowMs, perf) {
    if (!debug || nowMs - lastReadout < 100) return; // keep DOM work off the hot path
    lastReadout = nowMs;
    for (const side of ['left', 'right']) {
      const hand = state[side];
      const el = debugEl.querySelector(`[data-r="${side}"]`);
      el.textContent = hand.theta === null
        ? 'not seen'
        : `${hand.theta.toFixed(0)}° · ${hand.velocity.toFixed(0)}${hand.armed ? ' · armed' : ''}`;
    }
    if (perf) {
      debugEl.querySelector('[data-r="fps"]').textContent = `${perf.fps.toFixed(0)} fps`;
      debugEl.querySelector('[data-r="detect"]').textContent = `${perf.detectMs.toFixed(1)} ms/frame`;
      debugEl.querySelector('[data-r="audio"]').textContent = perf.audioMs == null ? 'n/a' : `${perf.audioMs.toFixed(0)} ms`;
      debugEl.querySelector('[data-r="rec"]').textContent = perf.rec;
    }
  }

  function toggleDebug() {
    debug = !debug;
    debugEl.hidden = !debug;
  }

  return { resize, drawFrame, pop, setCount, setMode, buildDebug, updateReadout, toggleDebug };
}
