import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRecordFlow, shareClip } from './recordFlow.js';

function fakeRecorder(result = { blob: new Blob(['x']), ext: 'mp4' }) {
  return { start: vi.fn(), stop: vi.fn(async () => result) };
}

describe('record flow', () => {
  let states, recorder, flow;
  beforeEach(() => {
    vi.useFakeTimers();
    states = [];
    recorder = fakeRecorder();
    flow = createRecordFlow({ recorder, onState: (s, d) => states.push([s, d]) });
  });
  afterEach(() => vi.useRealTimers());

  it('counts down 3-2-1 then starts recording', () => {
    flow.toggle();
    expect(states).toEqual([['countdown', 3]]);
    vi.advanceTimersByTime(1000);
    vi.advanceTimersByTime(1000);
    expect(recorder.start).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(states.map((s) => s[0])).toEqual(['countdown', 'countdown', 'countdown', 'recording']);
    expect(states.slice(0, 3).map((s) => s[1])).toEqual([3, 2, 1]);
    expect(recorder.start).toHaveBeenCalledOnce();
  });

  it('is active (compositor drawing) during countdown and recording only', () => {
    expect(flow.active).toBe(false);
    flow.toggle();
    expect(flow.active).toBe(true);
    vi.advanceTimersByTime(3000);
    expect(flow.active).toBe(true);
  });

  it('stopping during the countdown cancels without starting the recorder', () => {
    flow.toggle();
    vi.advanceTimersByTime(1500);
    flow.toggle();
    vi.advanceTimersByTime(5000);
    expect(recorder.start).not.toHaveBeenCalled();
    expect(states.at(-1)).toEqual(['idle', undefined]);
    expect(flow.active).toBe(false);
  });

  it('stopping while recording opens the preview with the clip', async () => {
    flow.toggle();
    vi.advanceTimersByTime(3000);
    await flow.toggle();
    const [state, clip] = states.at(-1);
    expect(state).toBe('preview');
    expect(clip.ext).toBe('mp4');
    expect(flow.active).toBe(false);
  });

  it('stop() (auto-stop) while recording also opens the preview', async () => {
    flow.toggle();
    vi.advanceTimersByTime(3000);
    await flow.stop();
    expect(states.at(-1)[0]).toBe('preview');
  });

  it('retake goes back to idle and can record again', async () => {
    flow.toggle();
    vi.advanceTimersByTime(3000);
    await flow.toggle();
    flow.retake();
    expect(states.at(-1)[0]).toBe('idle');
    flow.toggle();
    vi.advanceTimersByTime(3000);
    expect(recorder.start).toHaveBeenCalledTimes(2);
  });

  it('goes back to idle with an error if the recorder fails to start', () => {
    recorder.start.mockImplementation(() => { throw new Error('boom'); });
    flow.toggle();
    vi.advanceTimersByTime(3000);
    const [state, data] = states.at(-1);
    expect(state).toBe('idle');
    expect(data.error).toBeInstanceOf(Error);
    expect(flow.active).toBe(false);
  });

  it('ignores toggle while showing the preview', async () => {
    flow.toggle();
    vi.advanceTimersByTime(3000);
    await flow.toggle();
    const n = states.length;
    flow.toggle();
    expect(states.length).toBe(n);
  });
});

describe('shareClip', () => {
  const file = { name: 'clip.mp4' };

  it('returns "unsupported" when the browser cannot share files', async () => {
    expect(await shareClip(file, {})).toBe('unsupported');
    expect(await shareClip(file, { canShare: () => false, share: vi.fn() })).toBe('unsupported');
  });

  it('returns "shared" on success', async () => {
    const nav = { canShare: () => true, share: vi.fn(async () => {}) };
    expect(await shareClip(file, nav)).toBe('shared');
    expect(nav.share).toHaveBeenCalledWith({ files: [file], title: 'Huss Huss' });
  });

  it('returns "cancelled" when the user closes the share sheet', async () => {
    const err = Object.assign(new Error('cancel'), { name: 'AbortError' });
    const nav = { canShare: () => true, share: vi.fn(async () => { throw err; }) };
    expect(await shareClip(file, nav)).toBe('cancelled');
  });

  it('returns "failed" on any other error', async () => {
    const nav = { canShare: () => true, share: vi.fn(async () => { throw new Error('nope'); }) };
    expect(await shareClip(file, nav)).toBe('failed');
  });
});
