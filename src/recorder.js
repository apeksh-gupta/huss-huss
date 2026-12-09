// Records the compositor canvas plus the app's own audio with MediaRecorder.
import { pickMimeType, supportedMimeTypes } from './recording.js';

export function isRecordingSupported() {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder) return false;
  if (typeof HTMLCanvasElement === 'undefined' || !HTMLCanvasElement.prototype.captureStream) return false;
  return pickMimeType((t) => MediaRecorder.isTypeSupported(t)) !== null;
}

/** Bare container type for the saved/shared file (share allowlists reject codec params). */
const fileType = (ext) => (ext === 'mp4' ? 'video/mp4' : 'video/webm');

/**
 * @param canvas       canvas to record (the compositor's)
 * @param audioStream  MediaStream of the app's audio (shared: never stopped here)
 * @param maxMs        auto-stop length
 * @param onAutoStop   called when the recording should end without the user pressing stop:
 *                     maxMs reached, or the browser ended it on its own. The caller then calls stop().
 */
export function createRecorder({ canvas, audioStream, maxMs = 60000, onAutoStop = () => {} }) {
  let recorder = null;
  let finished = null; // Promise<{blob, ext}> for the current take, until stop() hands it out
  let timer = null;
  let startedAt = 0;

  /** Throws if no supported format can actually be started. */
  function start() {
    const canvasStream = canvas.captureStream(30);
    const [videoTrack] = canvasStream.getTracks();
    const stream = new MediaStream([...canvasStream.getTracks(), ...audioStream.getTracks()]);

    let lastError = new Error('No supported recording format');
    for (const format of supportedMimeTypes((t) => MediaRecorder.isTypeSupported(t))) {
      let r;
      try {
        r = new MediaRecorder(stream, { mimeType: format.mimeType, videoBitsPerSecond: 4_500_000 });
        const chunks = [];
        let stopRequested = false;
        r.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunks.push(e.data);
        };
        finished = new Promise((resolve) => {
          r.onstop = () => {
            clearTimeout(timer);
            videoTrack?.stop();
            recorder = null;
            resolve({ blob: new Blob(chunks, { type: fileType(format.ext) }), ext: format.ext });
            if (!stopRequested) onAutoStop(); // browser ended it: let the caller open the preview
          };
        });
        r.onerror = () => {
          if (r.state !== 'inactive') r.stop();
        };
        r.requestStop = () => {
          stopRequested = true;
          if (r.state !== 'inactive') r.stop();
        };
        r.start(250);
        recorder = r;
        startedAt = performance.now();
        timer = setTimeout(onAutoStop, maxMs);
        return;
      } catch (err) {
        lastError = err;
        finished = null;
        if (r) r.onstop = null;
      }
    }
    videoTrack?.stop();
    throw lastError;
  }

  /** Resolves with the take ({blob, ext}), or null if nothing was recorded. */
  function stop() {
    clearTimeout(timer);
    if (!finished) return Promise.resolve(null);
    const take = finished;
    finished = null;
    recorder?.requestStop();
    return take;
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
