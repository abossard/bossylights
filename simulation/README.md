# Bossylights Theory Lab

The Theory Lab is a separate React and Zustand page. It tests the documented
mechanics. It is not the production app, engine, or output adapter.

| What | Proof |
|---|---|
| Clock | Pause, play, step forward, step back, time travel and external feed readings |
| Mechanics | Pads, holds, Release, Master, Blackout, Identify, channels, looks, matrix, scripts and recording |
| Outputs | USB DMX Pro, sACN, Art-Net and DDP packet bytes at independent rates |
| Coverage | 85 mapped capabilities with exact, reduced and external proof classes |

The browser opens no USB, UDP, audio, controller, or engine connection. Use the
real product and hardware for external behavior.

## Run

```sh
npm ci
npm run dev
```

Open `http://127.0.0.1:5190`.

## Verify

```sh
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Read [TRACEABILITY.md](TRACEABILITY.md) for every capability, source link and
proof limit.
