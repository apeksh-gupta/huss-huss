import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { splitHits, createAudioEngine } from './audio.js';

/** Minimal 16-bit PCM WAV reader → first channel as Float32Array. */
function readWav(path) {
  const buf = readFileSync(path);
  let off = 12, fmt, data;
  while (off < buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === 'fmt ') fmt = { channels: buf.readUInt16LE(off + 10), rate: buf.readUInt32LE(off + 12) };
    if (id === 'data') data = buf.subarray(off + 8, off + 8 + size);
    off += 8 + size + (size % 2);
  }
  const frames = data.length / 2 / fmt.channels;
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) out[i] = data.readInt16LE(i * 2 * fmt.channels) / 32768;
  return { channel: out, rate: fmt.rate };
}

function synthHits(times, rate = 44100, total = 1) {
  const ch = new Float32Array(rate * total);
  for (const t of times) {
    const s = Math.floor(t * rate);
    for (let i = 0; i < rate * 0.08; i++) ch[s + i] = Math.sin(i / 3) * Math.exp(-i / (rate * 0.03));
  }
  return ch;
}

describe('splitHits', () => {
  it('finds each separate hit in a synthetic clip', () => {
    const hits = splitHits(synthHits([0.1, 0.4, 0.7]), 44100);
    expect(hits).toHaveLength(3);
    expect(hits[0].start).toBeLessThan(0.1);
    expect(hits[1].start).toBeGreaterThan(0.1);
    expect(hits[1].start).toBeLessThan(0.4);
  });

  it('trims trailing silence before the next hit', () => {
    // hits are ~0.15s of sound, with a long gap after the 2nd
    const hits = splitHits(synthHits([0.05, 0.25, 0.9], 44100, 1.2), 44100);
    expect(hits).toHaveLength(3);
    expect(hits[1].end - hits[1].start).toBeLessThan(0.35);
  });

  it('returns one segment for a single hit', () => {
    expect(splitHits(synthHits([0.2]), 44100)).toHaveLength(1);
  });

  it('returns one whole segment for silence', () => {
    expect(splitHits(new Float32Array(4410), 44100)).toEqual([{ start: 0, end: 0.1 }]);
  });

  const real = 'public/audio/huss_only.wav';
  it.runIf(existsSync(real))('splits the real huss clip into 30 short hussess', () => {
    const { channel, rate } = readWav(real);
    const hits = splitHits(channel, rate);
    expect(hits).toHaveLength(30);
    hits.forEach((h) => expect(h.end).toBeGreaterThan(h.start));
    hits.forEach((h) => expect(h.end - h.start).toBeLessThan(0.4));
    // Sound must start right away: first 5ms already above -40 dBFS (0.01).
    for (const h of hits) {
      const s = Math.round(h.start * rate), n = Math.round(0.005 * rate);
      let sum = 0;
      for (let i = s; i < s + n; i++) sum += channel[i] ** 2;
      expect(Math.sqrt(sum / n)).toBeGreaterThanOrEqual(0.01);
    }
    console.log(hits.map((h) => `${h.start.toFixed(2)}–${h.end.toFixed(2)}s`).join(', '));
  });
});

describe('audio engine: preview suspend/resume', () => {
  let audioEl;

  class FakeAudio {
    constructor() { this.paused = true; audioEl = this; }
    play() { this.paused = false; return Promise.resolve(); }
    pause() { this.paused = true; }
  }
  const param = () => ({ value: 1, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime() {} });
  class FakeCtx {
    constructor() { this.currentTime = 0; this.sampleRate = 44100; this.destination = {}; }
    createGain() { return { gain: param(), connect: (n) => n }; }
    createBuffer(ch, n, sr) { return { getChannelData: () => new Float32Array(n), sampleRate: sr }; }
    createMediaElementSource() { return { connect() {} }; }
    resume() { return Promise.resolve(); }
    suspend() { return Promise.resolve(); }
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('AudioContext', FakeCtx);
    vi.stubGlobal('Audio', FakeAudio);
    vi.stubGlobal('fetch', async (url, opts) => ({
      ok: url.includes('track') && opts?.method === 'HEAD',
      status: 404,
      headers: { get: () => 'audio/mp4' },
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  const engine = () => createAudioEngine({ trackUrl: '/track.m4a', hussUrl: '/huss.wav' });

  it('pauses the music element during the preview and resumes it afterwards', async () => {
    const a = await engine();
    await a.start();
    a.suspend();
    expect(audioEl.paused).toBe(true);
    a.resume();
    expect(audioEl.paused).toBe(false);
  });

  it('a resumeTrack() from the idle timer during the preview does not start the music', async () => {
    const a = await engine();
    await a.start();
    a.pauseTrack(); // hussing
    vi.advanceTimersByTime(200);
    a.suspend(); // preview opens
    a.resumeTrack(); // controller idle timer fires during preview
    expect(audioEl.paused).toBe(true);
    a.resume(); // retake: music comes back now
    expect(audioEl.paused).toBe(false);
  });

  it('music that was paused for hussing stays paused after the preview', async () => {
    const a = await engine();
    await a.start();
    a.pauseTrack();
    vi.advanceTimersByTime(200);
    a.suspend();
    a.resume();
    expect(audioEl.paused).toBe(true);
  });
});
