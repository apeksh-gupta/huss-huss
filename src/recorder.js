// Records the compositor canvas plus the app's own audio with MediaRecorder.
import { pickMimeType } from './recording.js';

export function isRecordingSupported() {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder) return false;
  if (typeof HTMLCanvasElement === 'undefined' || !HTMLCanvasElement.prototype.captureStream) return false;
  return pickMimeType((t) => MediaRecorder.isTypeSupported(t)) !== null;
}

/**
 * @param canvas       canvas to record (the compositor's)
 * @param audioStream  MediaStream of the app's audio (shared: never stopped here)
 * @param maxMs        auto-stop length
 * @param onAutoStop   called when maxMs is reached; the caller then calls stop()
 */
export function createRecorder({ canvas, audioStream, maxMs = 60000, onAutoStop = () => {} }) {
  let recorder = null;
  let videoTrack = null;
  let format = null;
  let chunks = [];
  let timer = null;
  let startedAt = 0;

  function start() {
    format = pickMimeType((t) => MediaRecorder.isTypeSupported(t));
    const canvasStream = canvas.captureStream(30);
    [videoTrack] = canvasStream.getTracks();
    const stream = new MediaStream([...canvasStream.getTracks(), ...audioStream.getTracks()]);
    chunks = [];
    recorder = new MediaRecorder(stream, { mimeType: format.mimeType, videoBitsPerSecond: 4_500_000 });
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };
    recorder.start(250);
    startedAt = performance.now();
    timer = setTimeout(onAutoStop, maxMs);
  }

  function stop() {
    clearTimeout(timer);
    if (!recorder || recorder.state === 'inactive') return Promise.resolve(null);
    const r = recorder;
    return new Promise((resolve) => {
      r.onstop = () => {
        videoTrack?.stop();
        recorder = null;
        resolve({ blob: new Blob(chunks, { type: format.mimeType }), ext: format.ext });
      };
      r.stop();
    });
  }

  return {
    start,
    stop,
    get recording() {
      return recorder !== null && recorder.state !== 'inactive';
    },
    get startedAt() {
      return startedAt;
    },
  };
}
