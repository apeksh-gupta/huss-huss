// Detects the "huss" pump as a fast elbow curl, and fires at the START of the
// curl (not at the top) so the sound lands with the movement.
// Pure logic, no DOM, so it can be unit-tested.

/** MediaPipe Pose landmark indices we use. */
export const LM = {
  L_SHOULDER: 11,
  R_SHOULDER: 12,
  L_ELBOW: 13,
  R_ELBOW: 14,
  L_WRIST: 15,
  R_WRIST: 16,
};

export const DEFAULT_CONFIG = {
  /** Fire when the elbow angle has dropped this many degrees from its recent max… */
  dropDeg: 12,
  /** …and is closing at least this fast (degrees per second, as a positive number). */
  minSpeed: 150,
  /** Re-arm once the angle opens this many degrees from its recent min (hand going down). */
  rearmDeg: 15,
  /** Minimum time between two triggers on the same arm (jitter guard). */
  minRepMs: 120,
  /** Two arms firing within this window count as one huss. */
  mergeMs: 100,
  /** Elbow further than this from the shoulder line (× shoulder width) = punch/wave, not a curl. */
  maxElbowOut: 0.5,
  /** Landmarks below this visibility are ignored. */
  minVisibility: 0.5,
  /** If an arm is unseen for this long, it starts fresh (armed) when it comes back. */
  lostMs: 150,
  /** One-Euro filter on the angle. */
  minCutoff: 1.0,
  beta: 0.1,
  dCutoff: 1.0,
};

/** Angle at the elbow (degrees) between elbow→shoulder and elbow→wrist. */
export function elbowAngle(s, e, w) {
  const ax = s.x - e.x, ay = s.y - e.y, az = (s.z ?? 0) - (e.z ?? 0);
  const bx = w.x - e.x, by = w.y - e.y, bz = (w.z ?? 0) - (e.z ?? 0);
  const dot = ax * bx + ay * by + az * bz;
  const mag = Math.hypot(ax, ay, az) * Math.hypot(bx, by, bz);
  if (mag === 0) return 180;
  return (Math.acos(Math.max(-1, Math.min(1, dot / mag))) * 180) / Math.PI;
}

/** One-Euro filter: little smoothing when moving fast (no lag), more when still (no jitter). */
function createOneEuro(cfg) {
  let x = null, dx = 0, lastT = 0;
  const alpha = (cutoff, dt) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
  return {
    reset() { x = null; dx = 0; },
    filter(value, tSec) {
      if (x === null) {
        x = value;
        lastT = tSec;
        return x;
      }
      const dt = Math.max(1e-3, tSec - lastT);
      lastT = tSec;
      const rawDx = (value - x) / dt;
      dx += alpha(cfg.dCutoff, dt) * (rawDx - dx);
      const cutoff = cfg.minCutoff + cfg.beta * Math.abs(dx);
      x += alpha(cutoff, dt) * (value - x);
      return x;
    },
  };
}

function createArm(config) {
  return {
    filter: createOneEuro(config),
    theta: null,
    history: [], // last few [tMs, theta] for velocity
    velocity: 0,
    armed: true,
    recentMax: -Infinity,
    recentMin: Infinity,
    lastFireMs: -Infinity,
    lastSeenMs: -Infinity,
    visible: false,
  };
}

export function createMotionDetector(overrides = {}) {
  const config = { ...DEFAULT_CONFIG, ...overrides };
  const arms = { left: createArm(config), right: createArm(config) };
  let lastFireMs = -Infinity;

  const visible = (lm) => lm && (lm.visibility ?? 1) >= config.minVisibility;

  function stepArm(arm, idx, landmarks, world, shoulderWidth, nowMs) {
    const [si, ei, wi] = idx;
    if (!visible(landmarks[si]) || !visible(landmarks[ei]) || !visible(landmarks[wi])) {
      arm.visible = false;
      return false;
    }

    // Tracking just came back: start fresh and armed, no warm-up.
    if (nowMs - arm.lastSeenMs > config.lostMs) {
      arm.filter.reset();
      arm.history = [];
      arm.armed = true;
      arm.recentMax = -Infinity;
      arm.recentMin = Infinity;
    }
    arm.visible = true;
    arm.lastSeenMs = nowMs;

    const s = world[si], e = world[ei], w = world[wi];
    const theta = arm.filter.filter(elbowAngle(s, e, w), nowMs / 1000);
    arm.theta = theta;

    arm.history.push([nowMs, theta]);
    if (arm.history.length > 2) arm.history.shift();
    const [t0, th0] = arm.history[0];
    arm.velocity = nowMs > t0 ? ((theta - th0) / (nowMs - t0)) * 1000 : 0;

    const elbowOut = shoulderWidth > 0 ? Math.abs(e.x - s.x) / shoulderWidth : 0;

    if (arm.armed) {
      arm.recentMax = Math.max(arm.recentMax, theta);
      if (
        arm.recentMax - theta >= config.dropDeg &&
        arm.velocity <= -config.minSpeed &&
        nowMs - arm.lastFireMs >= config.minRepMs &&
        elbowOut <= config.maxElbowOut
      ) {
        arm.armed = false;
        arm.recentMin = theta;
        arm.lastFireMs = nowMs;
        return true;
      }
    } else {
      arm.recentMin = Math.min(arm.recentMin, theta);
      if (theta - arm.recentMin >= config.rearmDeg) {
        arm.armed = true;
        arm.recentMax = theta;
      }
    }
    return false;
  }

  const snapshot = (arm) => ({
    theta: arm.visible ? arm.theta : null,
    velocity: arm.velocity,
    armed: arm.armed,
    visible: arm.visible,
  });

  /**
   * @param landmarks  33 normalized pose landmarks (for visibility), or null
   * @param world      33 world landmarks in metres (for 3D angles), or null
   * @param nowMs      timestamp in ms
   */
  function update(landmarks, world, nowMs) {
    let fired = false;
    if (landmarks && world) {
      const shoulderWidth = Math.hypot(
        world[LM.L_SHOULDER].x - world[LM.R_SHOULDER].x,
        world[LM.L_SHOULDER].y - world[LM.R_SHOULDER].y,
      );
      const firedL = stepArm(arms.left, [LM.L_SHOULDER, LM.L_ELBOW, LM.L_WRIST], landmarks, world, shoulderWidth, nowMs);
      const firedR = stepArm(arms.right, [LM.R_SHOULDER, LM.R_ELBOW, LM.R_WRIST], landmarks, world, shoulderWidth, nowMs);
      if ((firedL || firedR) && nowMs - lastFireMs > config.mergeMs) {
        fired = true;
        lastFireMs = nowMs;
      }
    } else {
      arms.left.visible = arms.right.visible = false;
    }
    return { fired, left: snapshot(arms.left), right: snapshot(arms.right) };
  }

  return { update, config };
}
