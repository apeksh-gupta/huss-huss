import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createHussController } from './controller.js';

describe('huss controller', () => {
  let calls, ctrl;
  beforeEach(() => {
    vi.useFakeTimers();
    calls = [];
    ctrl = createHussController({
      idleMs: 1000,
      playHuss: () => calls.push('huss'),
      pauseTrack: () => calls.push('pause'),
      resumeTrack: () => calls.push('resume'),
    });
  });
  afterEach(() => vi.useRealTimers());

  it('starts in music mode', () => {
    expect(ctrl.mode).toBe('music');
  });

  it('first huss pauses the track and plays the huss', () => {
    ctrl.huss();
    expect(calls).toEqual(['pause', 'huss']);
    expect(ctrl.mode).toBe('hussing');
  });

  it('more hussess while hussing do not pause again', () => {
    ctrl.huss();
    ctrl.huss();
    ctrl.huss();
    expect(calls).toEqual(['pause', 'huss', 'huss', 'huss']);
  });

  it('resumes the track after idleMs with no huss', () => {
    ctrl.huss();
    vi.advanceTimersByTime(999);
    expect(calls).not.toContain('resume');
    vi.advanceTimersByTime(1);
    expect(calls).toEqual(['pause', 'huss', 'resume']);
    expect(ctrl.mode).toBe('music');
  });

  it('each huss restarts the idle timer', () => {
    ctrl.huss();
    vi.advanceTimersByTime(800);
    ctrl.huss();
    vi.advanceTimersByTime(800);
    expect(calls).not.toContain('resume');
    vi.advanceTimersByTime(200);
    expect(calls.at(-1)).toBe('resume');
  });

  it('idleMs can be changed live', () => {
    ctrl.idleMs = 300;
    ctrl.huss();
    vi.advanceTimersByTime(300);
    expect(calls.at(-1)).toBe('resume');
  });
});
