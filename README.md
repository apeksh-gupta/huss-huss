# Huss Huss

Your webcam is on and a track plays. Pump your hands from straight down up to your chest: the track pauses and you hear a "huss" on every pump. Stop for a second and the track picks up where it left off.

## Run

```bash
npm install
npm run dev        # open http://localhost:5173, click Start, allow the camera
npm test           # motion detector + controller tests
```

## Audio

Put your files here (mp3 or wav):

- `public/audio/background.m4a`: the track that plays in the background (compressed from `public/without_huss.wav`)
- `public/audio/huss_only.wav`: your huss clip (if it has several hussess, the app splits them and plays one per pump)

Without the huss clip, a synthesized placeholder breath plays instead.

## Tuning

Press **D** (or ⚙) to show live elbow angle/speed and sliders:

- **Curl start**: how many degrees the elbow must close before a huss fires (it fires at the *start* of the curl)
- **Min speed**: how fast the curl must be; slow arm movement never fires
- **Re-arm**: how far the hand must go back down before the next huss can fire
- **Elbow out limit**: elbow further out than this is a punch or wave, not a curl
- **Resume music after**: how long after the last huss the track comes back

## How it works

MediaPipe Pose runs in the browser and tracks shoulders, elbows and wrists in 3D. `src/motion.js` computes each arm's elbow angle, smooths it with a One-Euro filter, and fires the instant a fast curl starts (≈1–2 camera frames). `src/controller.js` switches between music and huss mode, and `src/audio.js` plays the sounds through Web Audio.

Video never leaves your machine. MediaPipe does send anonymous usage metrics to Google.
