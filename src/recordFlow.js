// Record button flow: idle → countdown 3-2-1 → recording → preview → (retake) idle.
// No DOM here; the UI listens through onState.

/**
 * @param recorder  { start(), stop(): Promise<{blob, ext} | null> }
 * @param onState   (state, data) => void. States: 'idle' (data: {error} if recording failed to start), 'countdown' (data: 3|2|1),
 *                  'recording', 'stopping', 'preview' (data: {blob, ext})
 */
export function createRecordFlow({ recorder, onState, countdownFrom = 3, stepMs = 1000 }) {
  let state = 'idle';
  let timer = null;

  const set = (s, data) => {
    state = s;
    onState(s, data);
  };

  function countdown(n) {
    if (n === 0) {
      try {
        recorder.start();
      } catch (error) {
        set('idle', { error });
        return;
      }
      set('recording');
      return;
    }
    set('countdown', n);
    timer = setTimeout(() => countdown(n - 1), stepMs);
  }

  async function stop() {
    if (state !== 'recording') return;
    set('stopping');
    const clip = await recorder.stop();
    if (clip) set('preview', clip);
    else set('idle');
  }

  /** The record / stop button. */
  function toggle() {
    if (state === 'idle') return countdown(countdownFrom);
    if (state === 'countdown') {
      clearTimeout(timer);
      return set('idle');
    }
    if (state === 'recording') return stop();
  }

  function retake() {
    if (state === 'preview') set('idle');
  }

  return {
    toggle,
    stop,
    retake,
    get state() {
      return state;
    },
    /** True while the compositor should draw (countdown warms it up). */
    get active() {
      return state === 'countdown' || state === 'recording';
    },
  };
}

/** Share a clip file via the Web Share API. Never throws. */
export async function shareClip(file, nav = navigator) {
  if (!nav.canShare?.({ files: [file] })) return 'unsupported';
  try {
    await nav.share({ files: [file], title: 'Huss Huss' });
    return 'shared';
  } catch (err) {
    return err?.name === 'AbortError' ? 'cancelled' : 'failed';
  }
}
