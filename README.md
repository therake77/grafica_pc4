# WebXR-demo2 — AR faculty guide

A web app for an AR tour. Each stop is a **poster on a wall**. Its QR code opens `/stop/<id>`, and while the
camera sees the poster, a 3D guide appears next to it.

Built with [MindAR](https://github.com/hiukim/mind-ar-js) 1.2.5 (image tracking) and three.js 0.160.1. Both
are self-hosted in `static/libs/`. Flask serves the pages.

> three.js must stay **≤ r161**: MindAR 1.2.5 imports `sRGBEncoding`, which was removed in r162.

## Run locally

```sh
uv sync
uv run python main.py          # http://127.0.0.1:5000
```

- `/`: list of stops
- `/stop/<id>`: the AR page for one stop (this is the URL the poster's QR code points to)
- `/stop/<id>?mock`: **desktop testing**. It feeds the stop's target image to MindAR instead of the camera.
- `/stop/<id>?debug`: shows the live camera→poster distance, where tracking was found and lost, and the distance needed to see the whole guide. Use it on a phone to measure a poster's real detection range.

### Testing on a phone

Browsers only allow camera access over **HTTPS** (`localhost` is the one exception). To test on a phone,
put the dev server behind a tunnel, e.g. `cloudflared tunnel --url http://localhost:5000` or `ngrok http 5000`.
Then open the HTTPS URL it prints and point the camera at the target image, shown on a monitor or printed.

## Project layout

```
main.py                 Flask routes + validation of stops.json at startup
stops.json              every stop's configuration
templates/stop.html     AR page (import map, start screen, config injected as JSON)
templates/index.html    list of stops
static/js/ar-stop.js    MindAR setup, capture/actions wiring, render loop
static/js/capture.js    static capture session, fallback frustum pose, transform state
static/js/actions.js    procedural poses (idle/greet/jump) + VOICEVOX audio
static/js/frame-filter.js  adaptive low-light WebGL level filter for MindAR
static/js/camera.js     720p camera constraints, torch, exposure helpers
static/js/placement.js  poster coordinate system (meters) + model fitting
static/js/loader.js     glTF loader (with meshopt decoder support)
static/js/camera-mock.js  ?mock helper
static/libs/            MindAR + three.js (only the files used)
static/stops/<id>/      target.png (artwork) + target.mind (compiled target)
static/models/<name>/   guide models
```

## Adding a stop

1. **Design the poster.** Put feature-rich artwork on top and a strip below it with the QR code and title.
   Only the **artwork area** is the target: crop it out and keep the QR strip outside it.
2. **Compile the target.** Run the artwork crop through the MindAR image target compiler and save
   `static/stops/<id>/target.png` and `target.mind`. The `.mind` must be compiled from the same image you print.
3. **Add an entry to `stops.json`:**

   ```json
   {
     "id": "library",
     "name": "Biblioteca",
     "target": "stops/library/target.mind",
     "targetImage": "stops/library/target.png",
     "targetIndex": 0,
     "mount": "wall",
     "posterWidthM": 0.21,
     "model": {
       "src": "models/guide/guide.glb",
       "heightM": 0.3,
       "position": [0, -0.15, 0.05],
       "rotationYDeg": 0,
       "animation": "idle"
     }
   }
   ```

4. **Make the QR code.** It should point to `https://<your-domain>/stop/library`.

The server checks `stops.json` when it starts and refuses to run if a key is missing, an id is used twice,
or a file doesn't exist.

## Placement (wall mount)

All placement values are in **meters**, measured from the **center of the poster artwork**:

- `+X`: to the right of the poster
- `+Y`: up the wall
- `+Z`: out of the wall, towards the viewer

`posterWidthM` is the **printed width of the artwork area**. It turns MindAR's "poster width" units into meters,
so if it's wrong, the model comes out the wrong size. The model is scaled to `heightM`, and its feet are placed
at `position`. Example: to stand a 1.6 m guide on the floor in front of a poster whose center is 1.4 m high,
use `"heightM": 1.6, "position": [0.4, -1.4, 0.3]`. Keep offsets small, though: jitter grows with distance
from the poster.

**Standing on the floor:** set `posterBottomHeightM` on the stop (floor → bottom edge of the artwork, in meters).
Then `position`'s Y is measured from the floor instead of the poster center, so `[0, 0, 0.05]` means "on the floor,
5 cm out from the wall". The artwork's height comes from `targetImage`'s aspect ratio, so only `posterWidthM` and
`posterBottomHeightM` need measuring. The further the feet are from the poster, the more tracking jitter shows;
hang posters low and print them large.

**Framing:** with `posterBottomHeightM` set, the page works out how far back the visitor must stand to see the guide from feet to head while aiming at the poster (portrait, ~66° vertical FOV), and the scan hint tells them that distance. Larger posters are detected from further away; a lower poster centre shortens the distance needed.

**Facing the viewer:** `"faceCamera": true` in `model` turns the model around the vertical axis to face the phone.
`rotationYDeg` then acts as a correction for models whose front isn't +Z.

`animation` is the exact clip name inside the glTF. If no clip has that name, the console lists the names that exist.

## Tracking settings (`stops.json` → `tracking`)

| Option | MindAR default | Effect |
|---|---|---|
| `filterMinCF` | 0.001 | Lower = less jitter while the poster is still |
| `filterBeta` | 1000 | Lower = less jitter when moving, but more lag |
| `warmupTolerance` | 5 | Frames the poster must be seen before "found" (prevents false detections) |
| `missTolerance` | 5 | Frames the poster can be missing before "lost" |

## Models

Keep each model at ≤ 5 MB, ≤ 50k triangles, with one or two 1024 px textures. To optimize one:

```sh
npx @gltf-transform/cli optimize in.glb out.glb --compress meshopt --texture-compress webp --texture-size 1024
```

The `acecom` stop uses the ACECOM logo as its target. `static/models/placeholder-raccoon/` is a leftover
from the original demo and is no longer used by any stop.

## Poster detection & image processing

**Real-world range test (`/range-test`):** loads every poster from `static/stops/targets.mind` (index → poster in
`static/stops/targets.json`) with the same camera and image pipeline as the AR page. Type each poster's printed
image width (cm) in the table, then walk towards the poster until it is detected and away until it is lost, 2–3
times. The table keeps the median detected/lost distances; **Copiar resultados** copies them as tab-separated text.


Print posters on **A3 matte paper** (`posterWidthM: 0.297`) with a solid white background to maximize range and avoid specular glare. Stops can optionally define `targetRegions` (normalized `[x, y, w, h]` sub-targets compiled in the same `.mind`) for occlusion tolerance; see [image-processing.md](.docs/frontend/image-processing.md) for the adaptive low-light filter, benchmark results, and recompilation steps.

## Camera capture & interactive controls

In real camera mode (`/stop/<id>`), **Tomar foto** freezes the current video frame (keeping the tracked pose if the poster is visible, or centering the character inside the camera frustum otherwise) and enables the unified transform and action controls (`+`/`−`, rotate left/right, touch/mouse drag, **Saludar**, **Saltar**, and **Volver a cámara**); see [camera-capture.md](.docs/frontend/camera-capture.md).

## Credits

Character voice clips generated with `VOICEVOX:四国めたん` (see [waifu-actions.md](.docs/frontend/waifu-actions.md)).
