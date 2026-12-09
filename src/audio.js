// Web Audio engine: a background track that can fade-pause / fade-resume,
// and a low-latency "huss" one-shot that can overlap itself.

const FADE_S = 0.08;

/** Placeholder huss until a real clip is provided: a short breathy noise burst. */
function synthHuss(ctx) {
  const dur = 0.22;
  const n = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / ctx.sampleRate;
    const env = Math.min(1, t / 0.012) * Math.exp(-t / 0.06);
    const white = Math.random() * 2 - 1;
    lp += 0.35 * (white - lp); // soften into a breath
    d[i] = (white - lp * 0.6) * env * 0.8;
  }
  return buf;
}

/**
 * Find separate "huss" hits in a clip so each pump plays exactly one.
 * Splits on loudness onsets (20ms windows). Returns [{start, end}] in seconds;
 * a single-hit clip comes back as one segment.
 */
export function splitHits(channel, sampleRate) {
  const win = Math.floor(sampleRate * 0.02);
  const rms = [];
  for (let i = 0; i < channel.length; i += win) {
    let sum = 0;
    const end = Math.min(i + win, channel.length);
    for (let j = i; j < end; j++) sum += channel[j] * channel[j];
    rms.push(Math.sqrt(sum / (end - i)));
  }
  const max = Math.max(...rms);
  if (max === 0) return [{ start: 0, end: channel.length / sampleRate }];

  const onsets = [];
  let quiet = true;
  rms.forEach((v, i) => {
    if (quiet && v > max * 0.4) {
      onsets.push(i);
      quiet = false;
    } else if (!quiet && v < max * 0.15) {
      quiet = true;
    }
  });

  const tail = 2; // keep 40ms after the sound dies down
  const starts = onsets.map((o, k) => Math.max(0, o - 1, k > 0 ? onsets[k - 1] + 1 : 0));
  return onsets.map((o, k) => {
    const startSample = audibleStart(channel, sampleRate, starts[k] * win, (o + 1) * win);
    const limit = k + 1 < onsets.length ? starts[k + 1] : rms.length;
    // End at the first stretch of quiet (3 windows = 60ms) after the hit,
    // so the silence (and the next hit's soft breath-in) isn't included.
    let endWin = limit;
    for (let i = o, quietRun = 0; i < limit; i++) {
      quietRun = rms[i] < max * 0.05 ? quietRun + 1 : 0;
      if (quietRun === 3) {
        endWin = Math.min(limit, i - 2 + tail);
        break;
      }
    }
    return { start: startSample / sampleRate, end: Math.min(endWin * win, channel.length) / sampleRate };
  });
}

/**
 * First sample in [from, to) where the next 5ms is already above -40 dBFS,
 * so a huss starts making sound the instant it's played (no silent lead-in).
 */
function audibleStart(channel, sampleRate, from, to) {
  const n = Math.max(1, Math.round(sampleRate * 0.005));
  const threshold = 0.01 * 0.01 * n; // sum of squares for RMS 0.01
  let sum = 0;
  for (let i = from; i < Math.min(from + n, channel.length); i++) sum += channel[i] ** 2;
  for (let i = from; i < to && i + n < channel.length; i++) {
    if (sum >= threshold) return i;
    sum += channel[i + n] ** 2 - channel[i] ** 2;
  }
  return from;
}

async function loadBuffer(ctx, url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const type = res.headers.get('content-type') || '';
  if (type.includes('text/html')) throw new Error(`${url}: not found`); // Vite SPA fallback
  return ctx.decodeAudioData(await res.arrayBuffer());
}

async function urlExists(url) {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    const type = res.headers.get('content-type') || '';
    return res.ok && !type.includes('text/html');
  } catch {
    return false;
  }
}

export async function createAudioEngine({ trackUrl, hussUrl }) {
  const ctx = new AudioContext({ latencyHint: 'interactive' });
  const notes = [];

  // Huss clip
  let hussBuffer;
  try {
    hussBuffer = await loadBuffer(ctx, hussUrl);
  } catch {
    hussBuffer = synthHuss(ctx);
    notes.push('No huss clip found: using a placeholder sound. Add public/audio/huss_only.wav.');
  }
  const hits = splitHits(hussBuffer.getChannelData(0), hussBuffer.sampleRate);
  let nextHit = 0;
  const hussGain = ctx.createGain();
  hussGain.connect(ctx.destination);

  // Background track
  let trackEl = null;
  const trackGain = ctx.createGain();
  trackGain.connect(ctx.destination);
  if (await urlExists(trackUrl)) {
    trackEl = new Audio(trackUrl);
    trackEl.loop = true;
    trackEl.preload = 'auto';
    ctx.createMediaElementSource(trackEl).connect(trackGain);
  } else {
    notes.push('No background track found. Add public/audio/background.m4a.');
  }

  let pauseTimer = null;
  let wantMusic = false; // what the huss controller wants: music on, or paused for hussing
  let suspended = false; // live audio silenced while a recorded clip is previewed

  let recordDest = null;

  return {
    notes,
    hasTrack: !!trackEl,

    /** Browser-reported output delay (ms) from scheduling a sound to hearing it, if known. */
    latencyMs() {
      const l = (ctx.baseLatency || 0) + (ctx.outputLatency || 0);
      return l > 0 ? l * 1000 : null;
    },

    /**
     * The app's own audio (music + hussess) as a MediaStream, for recording.
     * Created once and reused, so repeated recordings don't stack up nodes.
     */
    getRecordStream() {
      if (!recordDest) {
        recordDest = ctx.createMediaStreamDestination();
        trackGain.connect(recordDest);
        hussGain.connect(recordDest);
      }
      return recordDest.stream;
    },

    /**
     * Silence all live audio while a recorded clip is previewed. The music
     * element is paused too (suspending the context alone leaves it running).
     */
    suspend() {
      suspended = true;
      clearTimeout(pauseTimer);
      trackEl?.pause();
      return ctx.suspend();
    },
    /** End the preview: music comes back only if the controller wants it on. */
    resume() {
      suspended = false;
      const p = ctx.resume();
      if (trackEl && wantMusic) {
        trackGain.gain.cancelScheduledValues(ctx.currentTime);
        trackGain.gain.setValueAtTime(1, ctx.currentTime);
        trackEl.play();
      }
      return p;
    },

    async start() {
      await ctx.resume();
      wantMusic = true;
      if (trackEl) await trackEl.play();
    },

    /** Plays the next single huss from the clip (cycling through its hits). */
    playHuss() {
      const { start, end } = hits[nextHit];
      nextHit = (nextHit + 1) % hits.length;
      const dur = end - start;
      const now = ctx.currentTime;

      const src = ctx.createBufferSource();
      src.buffer = hussBuffer;
      // Tiny pitch variation so repeats feel less robotic.
      src.playbackRate.value = 0.96 + Math.random() * 0.08;

      // Short fades so a cut-out segment never clicks.
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, now);
      env.gain.linearRampToValueAtTime(1, now + 0.002);
      env.gain.setValueAtTime(1, now + Math.max(0.006, dur - 0.02));
      env.gain.linearRampToValueAtTime(0, now + dur);

      src.connect(env).connect(hussGain);
      src.start(now, start, dur);
    },

    pauseTrack() {
      wantMusic = false;
      if (!trackEl || suspended) return;
      const g = trackGain.gain;
      g.cancelScheduledValues(ctx.currentTime);
      g.setValueAtTime(g.value, ctx.currentTime);
      g.linearRampToValueAtTime(0, ctx.currentTime + FADE_S);
      clearTimeout(pauseTimer);
      pauseTimer = setTimeout(() => trackEl.pause(), FADE_S * 1000 + 10);
    },

    resumeTrack() {
      wantMusic = true;
      if (!trackEl || suspended) return; // resume() will start it after the preview
      clearTimeout(pauseTimer);
      const g = trackGain.gain;
      g.cancelScheduledValues(ctx.currentTime);
      g.setValueAtTime(0, ctx.currentTime);
      g.linearRampToValueAtTime(1, ctx.currentTime + FADE_S * 2);
      trackEl.play();
    },
  };
}
