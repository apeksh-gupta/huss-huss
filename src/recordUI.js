// DOM glue for recording: record button, countdown, timer, preview, save/share/retake.
import { createRecorder, isRecordingSupported } from './recorder.js';
import { createRecordFlow, shareClip } from './recordFlow.js';
import { clipFileName, formatTimer } from './recording.js';

const $ = (sel) => document.querySelector(sel);

export function setupRecording({ compositor, audio }) {
  const btn = $('#rec-btn');
  if (!isRecordingSupported()) {
    btn.remove();
    return { isActive: () => false, isPreviewing: () => false };
  }

  const countdownEl = $('#countdown');
  const statusEl = $('#rec-status');
  const timeEl = $('#rec-time');
  const preview = $('#preview');
  const previewVideo = $('#preview-video');
  const shareBtn = $('#share-btn');

  // Keep the recording canvas in the document (off-screen): some browsers
  // don't produce frames from a detached or display:none canvas.
  Object.assign(compositor.canvas.style, { position: 'fixed', left: '-10000px', top: '0', pointerEvents: 'none' });
  compositor.canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(compositor.canvas);

  let timerId = null;
  let clipUrl = null;
  let clipFile = null;

  const recorder = createRecorder({
    canvas: compositor.canvas,
    audioStream: audio.getRecordStream(),
    onAutoStop: () => flow.stop(),
  });

  const flow = createRecordFlow({
    recorder,
    onState(state, data) {
      btn.classList.toggle('stop', state === 'countdown' || state === 'recording');
      btn.setAttribute('aria-label', btn.classList.contains('stop') ? 'Stop' : 'Record');
      countdownEl.hidden = state !== 'countdown';
      statusEl.hidden = state !== 'recording';
      clearInterval(timerId);

      if (state === 'countdown') {
        countdownEl.textContent = data;
        countdownEl.classList.remove('tick');
        void countdownEl.offsetWidth; // restart animation
        countdownEl.classList.add('tick');
      } else if (state === 'recording') {
        const tick = () => (timeEl.textContent = formatTimer(performance.now() - recorder.startedAt));
        tick();
        timerId = setInterval(tick, 250);
      } else if (state === 'preview') {
        showPreview(data);
      } else if (state === 'idle') {
        hidePreview();
        if (data?.error) {
          console.error(data.error);
          const status = $('#status');
          status.textContent = "Recording couldn't start in this browser. Try Chrome or Safari.";
          status.classList.add('error');
        }
      }
    },
  });

  function showPreview({ blob, ext }) {
    clipFile = new File([blob], clipFileName(new Date(), ext), { type: blob.type });
    clipUrl = URL.createObjectURL(blob);
    previewVideo.src = clipUrl;
    shareBtn.hidden = !navigator.canShare?.({ files: [clipFile] });
    preview.hidden = false;
    btn.hidden = true;
    audio.suspend(); // don't play live music over the clip's own audio
    previewVideo.play().catch(() => {});
  }

  function hidePreview() {
    if (preview.hidden) return;
    previewVideo.pause();
    previewVideo.removeAttribute('src');
    previewVideo.load();
    if (clipUrl) URL.revokeObjectURL(clipUrl);
    clipUrl = null;
    clipFile = null;
    preview.hidden = true;
    btn.hidden = false;
    audio.resume();
  }

  function save() {
    const a = document.createElement('a');
    a.href = clipUrl;
    a.download = clipFile.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  btn.addEventListener('click', () => flow.toggle());
  $('#save-btn').addEventListener('click', save);
  $('#retake-btn').addEventListener('click', () => flow.retake());
  shareBtn.addEventListener('click', async () => {
    if ((await shareClip(clipFile)) === 'failed') save();
  });

  return {
    isActive: () => flow.active,
    isPreviewing: () => flow.state === 'preview',
  };
}
