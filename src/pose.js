// Webcam + MediaPipe Pose Landmarker. Runs fully on-device.
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';

const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm';
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

export async function startCamera(video) {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 }, facingMode: 'user' },
    audio: false,
  });
  video.srcObject = stream;
  await video.play();
}

export async function createPoseTracker() {
  const vision = await FilesetResolver.forVisionTasks(WASM_URL);
  const make = (delegate) =>
    PoseLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate },
      runningMode: 'VIDEO',
      numPoses: 1,
    });

  let landmarker;
  try {
    landmarker = await make('GPU');
  } catch {
    landmarker = await make('CPU');
  }

  let lastVideoTime = -1;

  return {
    /**
     * Runs detection on the current camera frame. Returns null if the camera
     * hasn't produced a new frame since the last call. Otherwise
     * { landmarks, world }: the first person's 33 normalized landmarks (with
     * visibility) and 33 world landmarks in metres (for 3D angles), or nulls.
     */
    detect(video, nowMs) {
      if (video.currentTime === lastVideoTime) return null;
      lastVideoTime = video.currentTime;
      const result = landmarker.detectForVideo(video, nowMs);
      return {
        landmarks: result.landmarks?.[0] ?? null,
        world: result.worldLandmarks?.[0] ?? null,
      };
    },
  };
}
