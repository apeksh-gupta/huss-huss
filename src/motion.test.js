import { describe, it, expect } from 'vitest';
import { createMotionDetector, elbowAngle, LM } from './motion.js';

const FRAME_MS = 1000 / 30;

/**
 * Build a pose where each arm's elbow angle is θ (degrees).
 * Upper arm hangs vertically; forearm swings forward (toward the camera, -z).
 * opts per side: number θ, or { theta, vis, elbowOut } ; null = arm not given.
 */
function pose({ left = null, right = null } = {}) {
  const world = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0 }));
  const norm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0 }));
  const sides = [
    [left, LM.L_SHOULDER, LM.L_ELBOW, LM.L_WRIST, 1],
    [right, LM.R_SHOULDER, LM.R_ELBOW, LM.R_WRIST, -1],
  ];
  for (const [v, s, e, w, sign] of sides) {
    // shoulders always present so shoulder width is known
    world[s] = { x: sign * 0.18, y: -0.45, z: 0 };
    norm[s] = { x: 0.5 + sign * 0.1, y: 0.3, z: 0, visibility: 0.95 };
    if (v === null) continue;
    const o = typeof v === 'number' ? { theta: v } : v;
    const vis = o.vis ?? 0.95;
    const out = o.elbowOut ?? 0;
    const rad = (o.theta * Math.PI) / 180;
    const ex = sign * (0.18 + out * 0.36);
    world[e] = { x: ex, y: -0.15, z: 0 };
    world[w] = { x: ex, y: -0.15 - 0.25 * Math.cos(rad), z: -0.25 * Math.sin(rad) };
    norm[e] = { x: 0.5, y: 0.5, z: 0, visibility: vis };
    norm[w] = { x: 0.5, y: 0.6, z: 0, visibility: vis };
  }
  return { landmarks: norm, world };
}

/** Run frames at 30fps; returns indices of frames that fired. */
function run(detector, frames, startFrame = 0) {
  const fired = [];
  frames.forEach((f, i) => {
    const r = detector.update(f.landmarks, f.world, (startFrame + i) * FRAME_MS);
    if (r.fired) fired.push(i);
  });
  return fired;
}

const hold = (n, opts) => Array.from({ length: n }, () => pose(opts));
/** Linear move of one arm's angle over n frames (other arm fixed via extra). */
const move = (from, to, n, side = 'right', extra = {}) =>
  Array.from({ length: n }, (_, i) => pose({ ...extra, [side]: from + ((to - from) * (i + 1)) / n }));

describe('elbowAngle', () => {
  it('is 180° for a straight arm and 90° for a right angle', () => {
    const s = { x: 0, y: -1, z: 0 }, e = { x: 0, y: 0, z: 0 };
    expect(elbowAngle(s, e, { x: 0, y: 1, z: 0 })).toBeCloseTo(180);
    expect(elbowAngle(s, e, { x: 0, y: 0, z: -1 })).toBeCloseTo(90);
  });
});

describe('motion detector (curl)', () => {
  it('fires once per fast curl, within 2 frames of the motion starting', () => {
    const d = createMotionDetector();
    const fired = run(d, [...hold(10, { right: 90 }), ...move(90, 40, 4), ...hold(10, { right: 40 })]);
    expect(fired).toHaveLength(1);
    expect(fired[0]).toBeLessThanOrEqual(10 + 1); // 2nd frame of the curl at the latest
  });

  it('does not fire while holding still with jitter', () => {
    const d = createMotionDetector();
    const jitter = Array.from({ length: 60 }, (_, i) => pose({ right: 90 + (i % 2 ? 3 : -3) }));
    expect(run(d, jitter)).toHaveLength(0);
  });

  it('does not fire on a slow curl', () => {
    const d = createMotionDetector();
    expect(run(d, [...hold(5, { right: 90 }), ...move(90, 40, 60)])).toHaveLength(0);
  });

  it('fires 3 times for 3 quick reps that only partly come back down', () => {
    const d = createMotionDetector();
    const rep = [...move(80, 45, 4), ...move(45, 80, 4)];
    expect(run(d, [...hold(5, { right: 80 }), ...rep, ...rep, ...rep])).toHaveLength(3);
  });

  it('re-triggers immediately after lowering and raising again (no lockout)', () => {
    const d = createMotionDetector();
    const frames = [
      ...hold(5, { right: 90 }),
      ...move(90, 40, 4), // rep 1
      ...move(40, 170, 4), // drop hands all the way
      ...move(170, 60, 4), // raise again right away
    ];
    const fired = run(d, frames);
    expect(fired).toHaveLength(2);
    expect(fired[1]).toBeLessThanOrEqual(5 + 4 + 4 + 1);
  });

  it('works for the original down → chest pump (straight arm to curled)', () => {
    const d = createMotionDetector();
    expect(run(d, [...hold(5, { right: 175 }), ...move(175, 40, 5), ...hold(5, { right: 40 })])).toHaveLength(1);
  });

  it('does not double-fire on small wobble after a rep', () => {
    const d = createMotionDetector();
    const wobble = Array.from({ length: 20 }, (_, i) => pose({ right: 45 + (i % 2 ? 10 : 0) }));
    expect(run(d, [...hold(5, { right: 90 }), ...move(90, 45, 4), ...wobble])).toHaveLength(1);
  });

  it('merges both arms curling together into one huss', () => {
    const d = createMotionDetector();
    const both = (from, to, n) =>
      Array.from({ length: n }, (_, i) => {
        const t = from + ((to - from) * (i + 1)) / n;
        return pose({ left: t, right: t });
      });
    expect(run(d, [...both(90, 90, 5), ...both(90, 40, 4), ...both(40, 40, 5)])).toHaveLength(1);
  });

  it('arms are independent: alternating arms both fire', () => {
    const d = createMotionDetector();
    const frames = [
      ...hold(5, { left: 90, right: 90 }),
      ...move(90, 40, 4, 'right', { left: 90 }),
      ...hold(3, { left: 90, right: 40 }),
      ...move(90, 40, 4, 'left', { right: 40 }),
    ];
    expect(run(d, frames)).toHaveLength(2);
  });

  it('ignores the arm while it has low visibility', () => {
    const d = createMotionDetector();
    const frames = [
      ...hold(5, { right: 90 }),
      ...Array.from({ length: 4 }, (_, i) => pose({ right: { theta: 90 - 12 * (i + 1), vis: 0.1 } })),
    ];
    expect(run(d, frames)).toHaveLength(0);
  });

  it('when tracking comes back, the arm is armed right away', () => {
    const d = createMotionDetector();
    const frames = [
      ...hold(5, { right: 90 }),
      ...move(90, 40, 4), // fire, disarmed at the top
      ...hold(10, { right: { theta: 40, vis: 0.1 } }), // lost
      ...hold(1, { right: 85 }), // back, mid-low
      ...move(85, 40, 4), // curl
    ];
    expect(run(d, frames)).toHaveLength(2);
  });

  it('rejects a curl with the elbow flared away from the body (punch / wave)', () => {
    const d = createMotionDetector();
    const out = (theta) => ({ right: { theta, elbowOut: 0.8 } });
    const frames = [
      ...hold(5, out(90)),
      ...Array.from({ length: 4 }, (_, i) => pose(out(90 - 12.5 * (i + 1)))),
    ];
    expect(run(d, frames)).toHaveLength(0);
  });

  it('enforces a minimum time between triggers on the same arm', () => {
    const d = createMotionDetector({ minRepMs: 250 });
    // fire, then a 1-frame re-arm and immediate fast curl (<250ms after)
    const frames = [...hold(5, { right: 90 }), ...move(90, 30, 3), pose({ right: 70 }), ...move(70, 20, 1)];
    expect(run(d, frames)).toHaveLength(1);
  });

  it('reports per-arm state for the debug overlay', () => {
    const d = createMotionDetector();
    const f = pose({ right: 90 });
    const r = d.update(f.landmarks, f.world, 0);
    expect(r.right.visible).toBe(true);
    expect(r.right.theta).toBeCloseTo(90, 0);
    expect(r.right.armed).toBe(true);
    expect(r.left.visible).toBe(false);
  });

  it('handles no pose', () => {
    expect(createMotionDetector().update(null, null, 0).fired).toBe(false);
  });
});
