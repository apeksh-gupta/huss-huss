import { describe, it, expect } from 'vitest';
import { pickMimeType, clipFileName, formatTimer, popFrame } from './recording.js';

describe('pickMimeType', () => {
  it('prefers MP4 with H.264/AAC when supported', () => {
    expect(pickMimeType((t) => t.startsWith('video/mp4'))).toEqual({
      mimeType: 'video/mp4;codecs=avc1,mp4a.40.2',
      ext: 'mp4',
    });
  });

  it('falls back to WebM when MP4 is not supported', () => {
    expect(pickMimeType((t) => t === 'video/webm')).toEqual({ mimeType: 'video/webm', ext: 'webm' });
  });

  it('returns null when the browser supports no format', () => {
    expect(pickMimeType(() => false)).toBeNull();
  });
});

describe('clipFileName', () => {
  it('uses zero-padded local date and time', () => {
    expect(clipFileName(new Date(2026, 11, 9, 15, 30, 45), 'mp4')).toBe('huss-huss-20261209-153045.mp4');
    expect(clipFileName(new Date(2026, 0, 2, 3, 4, 5), 'webm')).toBe('huss-huss-20260102-030405.webm');
  });
});

describe('formatTimer', () => {
  it('formats as m:ss, floored', () => {
    expect(formatTimer(7400)).toBe('0:07');
    expect(formatTimer(60000)).toBe('1:00');
    expect(formatTimer(0)).toBe('0:00');
  });
});

describe('popFrame', () => {
  it('starts small and invisible', () => {
    const f = popFrame(0);
    expect(f.opacity).toBe(0);
    expect(f.scale).toBeCloseTo(0.3);
  });

  it('overshoots to full size at 140ms', () => {
    const f = popFrame(140);
    expect(f.opacity).toBeCloseTo(1);
    expect(f.scale).toBeCloseTo(1.1);
  });

  it('stays fully visible until 490ms', () => {
    expect(popFrame(490).opacity).toBeCloseTo(1);
  });

  it('fades out and floats up by 700ms', () => {
    const f = popFrame(700);
    expect(f.opacity).toBeCloseTo(0);
    expect(f.scale).toBeCloseTo(1);
    expect(f.dy).toBeCloseTo(-0.3);
  });

  it('is gone after 700ms', () => {
    expect(popFrame(701)).toBeNull();
  });
});
