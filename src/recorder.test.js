import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRecorder, isRecordingSupported } from './recorder.js';

/** Minimal stand-ins for the browser recording APIs. */
class FakeMediaRecorder {
  static isTypeSupported = (t) => t.startsWith('video/webm');
  static last = null;
  constructor(stream, opts) {
    this.stream = stream;
    this.opts = opts;
    this.state = 'inactive';
    FakeMediaRecorder.last = this;
  }
  start(timeslice) {
    this.state = 'recording';
    this.timeslice = timeslice;
  }
  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['abc']) });
    this.onstop?.();
  }
}
class FakeMediaStream {
  constructor(tracks = []) {
    this.tracks = tracks;
  }
  getTracks() {
    return this.tracks;
  }
}
const track = (kind) => ({ kind, stopped: false, stop() { this.stopped = true; } });

function setup() {
  const videoTrack = track('video');
  const audioTrack = track('audio');
  const canvas = { captureStream: vi.fn(() => new FakeMediaStream([videoTrack])) };
  const audioStream = new FakeMediaStream([audioTrack]);
  return { canvas, audioStream, videoTrack, audioTrack };
}

beforeEach(() => {
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
  vi.stubGlobal('MediaStream', FakeMediaStream);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('recorder', () => {
  it('stop() before start() resolves to null without throwing', async () => {
    const { canvas, audioStream } = setup();
    await expect(createRecorder({ canvas, audioStream }).stop()).resolves.toBeNull();
  });

  it('records canvas video + app audio and returns a blob with its extension', async () => {
    const { canvas, audioStream, videoTrack, audioTrack } = setup();
    const rec = createRecorder({ canvas, audioStream });
    rec.start();
    expect(rec.recording).toBe(true);
    expect(canvas.captureStream).toHaveBeenCalledWith(30);
    expect(FakeMediaRecorder.last.stream.getTracks()).toEqual([videoTrack, audioTrack]);
    expect(FakeMediaRecorder.last.opts.mimeType).toBe('video/webm;codecs=vp9,opus');

    const result = await rec.stop();
    expect(result.ext).toBe('webm');
    expect(result.blob.size).toBe(3);
    expect(result.blob.type).toBe('video/webm'); // bare type: share allowlists reject codec params
    expect(rec.recording).toBe(false);
  });

  it('stops the canvas track but keeps the shared audio track alive', async () => {
    const { canvas, audioStream, videoTrack, audioTrack } = setup();
    const rec = createRecorder({ canvas, audioStream });
    rec.start();
    await rec.stop();
    expect(videoTrack.stopped).toBe(true);
    expect(audioTrack.stopped).toBe(false);
  });

  it('calls onAutoStop when the max length is reached', () => {
    vi.useFakeTimers();
    const onAutoStop = vi.fn();
    const { canvas, audioStream } = setup();
    createRecorder({ canvas, audioStream, maxMs: 60000, onAutoStop }).start();
    vi.advanceTimersByTime(59999);
    expect(onAutoStop).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onAutoStop).toHaveBeenCalledOnce();
  });

  it('does not auto-stop after a manual stop', async () => {
    vi.useFakeTimers();
    const onAutoStop = vi.fn();
    const { canvas, audioStream } = setup();
    const rec = createRecorder({ canvas, audioStream, maxMs: 1000, onAutoStop });
    rec.start();
    await rec.stop();
    vi.advanceTimersByTime(5000);
    expect(onAutoStop).not.toHaveBeenCalled();
  });
});

describe('recorder failure paths', () => {
  it('falls back to the next format when MediaRecorder rejects the first one', () => {
    class PickyRecorder extends FakeMediaRecorder {
      static isTypeSupported = () => true;
      constructor(stream, opts) {
        if (opts.mimeType.startsWith('video/mp4')) throw new Error('NotSupportedError');
        super(stream, opts);
      }
    }
    vi.stubGlobal('MediaRecorder', PickyRecorder);
    const { canvas, audioStream } = setup();
    createRecorder({ canvas, audioStream }).start();
    expect(FakeMediaRecorder.last.opts.mimeType).toBe('video/webm;codecs=vp9,opus');
  });

  it('throws from start() when no format can be started, leaving nothing running', () => {
    class BrokenRecorder extends FakeMediaRecorder {
      static isTypeSupported = () => true;
      start() { throw new Error('boom'); }
    }
    vi.stubGlobal('MediaRecorder', BrokenRecorder);
    const { canvas, audioStream, videoTrack } = setup();
    const rec = createRecorder({ canvas, audioStream });
    expect(() => rec.start()).toThrow();
    expect(rec.recording).toBe(false);
    expect(videoTrack.stopped).toBe(true);
  });

  it('keeps the take when the browser stops the recording on its own', async () => {
    const onAutoStop = vi.fn();
    const { canvas, audioStream } = setup();
    const rec = createRecorder({ canvas, audioStream, onAutoStop });
    rec.start();
    FakeMediaRecorder.last.stop(); // browser-initiated (encoder error, tab loss, …)
    expect(onAutoStop).toHaveBeenCalledOnce();
    const result = await rec.stop();
    expect(result).not.toBeNull();
    expect(result.blob.size).toBe(3);
  });
});

describe('isRecordingSupported', () => {
  it('is false when MediaRecorder is missing', () => {
    vi.stubGlobal('MediaRecorder', undefined);
    expect(isRecordingSupported()).toBe(false);
  });

  it('is false when no format is supported', () => {
    vi.stubGlobal('MediaRecorder', { isTypeSupported: () => false });
    vi.stubGlobal('HTMLCanvasElement', { prototype: { captureStream() {} } });
    expect(isRecordingSupported()).toBe(false);
  });

  it('is true with MediaRecorder, a format and canvas capture', () => {
    vi.stubGlobal('HTMLCanvasElement', { prototype: { captureStream() {} } });
    expect(isRecordingSupported()).toBe(true);
  });
});
