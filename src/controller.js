// Music ⇄ hussing mode switch. The first huss pauses the background track;
// after `idleMs` without a huss the track resumes where it left off.

export function createHussController({ playHuss, pauseTrack, resumeTrack, idleMs = 1000 }) {
  let timer = null;

  const ctrl = {
    mode: 'music',
    idleMs,
    count: 0,

    huss() {
      if (ctrl.mode === 'music') {
        ctrl.mode = 'hussing';
        pauseTrack();
      }
      playHuss();
      ctrl.count++;
      clearTimeout(timer);
      timer = setTimeout(() => {
        ctrl.mode = 'music';
        resumeTrack();
      }, ctrl.idleMs);
    },
  };
  return ctrl;
}
