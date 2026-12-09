import './style.css';
import { startCamera, createPoseTracker } from './pose.js';
import { createMotionDetector } from './motion.js';
import { createAudioEngine } from './audio.js';
import { createHussController } from './controller.js';
import { createUI } from './ui.js';
import { createCompositor, randomPopSpec } from './compositor.js';
import { setupRecording } from './recordUI.js';

const $ = (sel) => document.querySelector(sel);
const video = $('#video');
const startBtn = $('#start');
const statusEl = $('#status');

const ui = createUI({
  stage: $('#stage'),
  canvas: $('#overlay'),
  popLayer: $('#pops'),
  counterEl: $('#count'),
  modeEl: $('#mode'),
  debugEl: $('#debug'),
});

function setStatus(msg, isError = false) {
  statusEl.textContent = msg;
  statusEl.classList.toggle('error', isError);
}

async function boot() {
  startBtn.disabled = true;
  try {
    setStatus('Starting camera…');
    await startCamera(video);
    ui.resize(video);

    setStatus('Loading body tracking…');
    const [tracker, audio] = await Promise.all([
      createPoseTracker(),
      createAudioEngine({ trackUrl: `${import.meta.env.BASE_URL}audio/background.m4a`, hussUrl: `${import.meta.env.BASE_URL}audio/huss_only.wav` }),
    ]);
    await audio.start();

    const detector = createMotionDetector();
    const controller = createHussController({
      idleMs: 1000,
      playHuss: audio.playHuss,
      pauseTrack: () => {
        audio.pauseTrack();
        ui.setMode('hussing');
      },
      resumeTrack: () => {
        audio.resumeTrack();
        ui.setMode('music');
      },
    });

    ui.buildDebug([
      { label: 'Curl start (° drop)', obj: detector.config, key: 'dropDeg', min: 4, max: 40, step: 1 },
      { label: 'Min speed (°/s)', obj: detector.config, key: 'minSpeed', min: 50, max: 600, step: 10 },
      { label: 'Re-arm (° back down)', obj: detector.config, key: 'rearmDeg', min: 5, max: 60, step: 1 },
      { label: 'Elbow out limit', obj: detector.config, key: 'maxElbowOut', min: 0.2, max: 2, step: 0.05 },
      { label: 'Filter reactivity (beta)', obj: detector.config, key: 'beta', min: 0, max: 0.5, step: 0.01 },
      { label: 'Resume music after (ms)', obj: controller, key: 'idleMs', min: 300, max: 3000, step: 100 },
    ]);
    window.addEventListener('keydown', (e) => {
      if (e.key === 'd' || e.key === 'D') ui.toggleDebug();
    });
    $('#debug-btn').addEventListener('click', ui.toggleDebug);

    document.body.classList.add('running');
    ui.setMode('music');
    setStatus(audio.notes.join(' '));

    const overlay = $('#overlay');
    const compositor = createCompositor(video);
    // Diagnostic switch: ?norecord runs the app without any recorder code, for A/B latency checks.
    const recordingOff = new URLSearchParams(location.search).has('norecord');
    const rec = recordingOff
      ? (document.querySelector('#rec-btn')?.remove(), { isActive: () => false, isPreviewing: () => false })
      : setupRecording({ compositor, audio });
    const perf = { fps: 0, detectMs: 0, audioMs: null, rec: '' };
    let lastFrameAt = 0;
    // Process every camera frame as soon as it arrives. requestVideoFrameCallback
    // fires once per new frame; fall back to requestAnimationFrame elsewhere.
    const hasRVFC = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
    const next = () => (hasRVFC ? video.requestVideoFrameCallback(onFrame) : requestAnimationFrame(onFrame));

    function onFrame() {
      try {
        tick();
      } catch (err) {
        console.error(err); // one bad frame must not stop the loop
      }
      next();
    }

    function tick() {
      const now = performance.now();
      const frame = tracker.detect(video, now);
      if (frame) {
        const detectMs = performance.now() - now;
        perf.detectMs += 0.1 * (detectMs - perf.detectMs);
        if (lastFrameAt) perf.fps += 0.1 * (1000 / (now - lastFrameAt) - perf.fps);
        lastFrameAt = now;
        const state = detector.update(frame.landmarks, frame.world, now);
        // Sound first, everything else after.
        if (state.fired && !rec.isPreviewing()) {
          controller.huss();
          const spec = randomPopSpec();
          ui.pop(spec);
          compositor.addPop(spec, now);
          ui.setCount(controller.count);
        }
        if (video.videoWidth !== overlay.width) ui.resize(video);
        ui.drawFrame(frame.landmarks, state);
        perf.audioMs = audio.latencyMs();
        perf.rec = recordingOff ? 'off (?norecord)' : rec.isActive() ? 'recording' : 'idle';
        ui.updateReadout(state, now, perf);
        if (rec.isActive()) compositor.draw(controller.count, now);
      }
    }
    next();
  } catch (err) {
    console.error(err);
    const msg =
      err?.name === 'NotAllowedError'
        ? 'Camera permission was blocked. Allow camera access in the address bar and try again.'
        : `Something went wrong: ${err?.message ?? err}`;
    setStatus(msg, true);
    startBtn.disabled = false;
  }
}

startBtn.addEventListener('click', boot);
