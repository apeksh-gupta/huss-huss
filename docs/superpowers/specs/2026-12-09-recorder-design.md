# In-app recorder: design

## Intent
Users want to post their huss clips (TikTok, Reels, friends). The app needs a recorder built into it, not screen recording, that captures exactly what makes the moment fun (you, the HUSS pops, the sound) and lets them save or share the clip.

## Goals
- A Record button in the app. A 3‑2‑1 countdown, then recording with a red dot and a timer. ■ stops it, and it auto-stops at 60 s.
- The clip contains:
  - the mirrored camera video
  - the HUSS pops
  - the huss counter
  - a small `huss-huss-ochre.vercel.app` watermark
  - the audio: background music + hussess
- After stopping, a preview loops the clip with **Save** (download), **Share** (only where the browser can share files, i.e. phones) and **Retake** (discard).
- Framing follows the camera as it is: portrait on a phone held upright, landscape on a laptop. No cropping.

## Non-goals
- No microphone audio. No screen/tab capture. No server or upload.
- No arm lines or tuning panel in the clip. No editing or trimming.

## Anti-goals
- Recording must not slow huss detection or delay the sound. Detection stays first in the frame loop.
- No permission prompts beyond the camera one that already exists.

## Approaches
- **Chosen: compositor canvas + MediaRecorder.** Draw each camera frame (mirrored) onto a hidden canvas with the pops, counter and watermark. Record `canvas.captureStream()` plus the app's own audio (routed into a `MediaStreamAudioDestinationNode`) with `MediaRecorder`. Everything runs on-device and works in Chrome, Safari and Firefox, mobile included.
- Rejected: screen recording (`getDisplayMedia`). It needs a tab-picker prompt, captures the UI, and doesn't work on mobile. The user explicitly doesn't want it.
- Rejected: record the raw camera, then render overlays with ffmpeg.wasm. That's a ~25 MB download and a render wait for the same result.

## Decided details
- Format: MP4 (H.264/AAC) when `MediaRecorder.isTypeSupported` allows it (Chrome, Safari), otherwise WebM. The file is named `huss-huss-YYYYMMDD-HHMMSS.mp4|webm`.
- Share: `navigator.canShare({ files: [file] })` decides whether the Share button shows.
- The pops in the clip are drawn on the canvas with the same animation curve as the on-screen ones (pop-in, float up, fade over 0.7 s).
- The compositor only draws while recording or counting down, so idle cost is zero.
- When recording stops, the music keeps its current state. The recorder doesn't touch playback.

## Left to the builder
- Exact visual styling of the record button, timer and preview sheet (match the existing orange/dark look).
- Recording bitrate, around 4–5 Mbps video.
