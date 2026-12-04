# WebXR-demo2 — AR faculty guide

A web app for an AR tour. Each stop is a **poster on a wall**. One scanner page recognizes whichever stop's poster
the camera sees and shows that stop's 3D guide next to it; no QR code is needed.

Built with [MindAR](https://github.com/hiukim/mind-ar-js) 1.2.5 (image tracking) and three.js 0.160.1. Both
are self-hosted in `static/libs/`. Flask serves the pages.

> three.js must stay **≤ r161**: MindAR 1.2.5 imports `sRGBEncoding`, which was removed in r162.

## Run locally

```sh
uv sync
uv run python main.py          # http://127.0.0.1:5000
```

- `/`: the AR scanner. It listens for every stop's poster and shows the guide of the one it detects.
- `/stop/<id>`: the same scanner, with that stop's guide loaded first (keeps printed QR codes working).
- `/?mock&poster=<id>`: **desktop testing**. It feeds that stop's target image to MindAR instead of the camera;
  `mock=<zoom>` sets the starting zoom (e.g. `?mock=0.3&poster=geft`). The guide switches only when the poster is
  detected, as with a real camera.
- `?debug`: shows the live camera→poster distance, where tracking was found and lost, and the distance needed to
  see the whole guide.
- `?sensor=0`: ignores the motion sensor, so the guide's vertical is the poster's. Use it on a computer if the
  guide appears sideways.
- `/range-test`: measures each printed poster's real detection range on a phone (see below).
- `?calibrate`: **on-site calibration**. A panel sets the detected poster's printed image width and the height of
  its bottom edge above the floor (cm); the guide re-places itself live. Values are kept on that phone (only used
  with `?calibrate`); **Copiar valores** copies them as JSON to put into `stops.json` (`posterWidthM`,
  `posterBottomHeightM`, in meters). **Ocultar** folds the card into a small tab in the top-left corner (tap
  **Mostrar** to reopen) so it does not cover the guide while you check its position.

Smooth movement (phones with a gyroscope): the guide follows the phone's turns from the motion sensor
between tracker updates, and the poster's pose is smoothed in a room-fixed frame (poster still → hard
smoothing without lag). `?gyro=0` turns this off to compare; `?latency=<ms>` (default 40) is how old a
camera frame is when the tracker reads it and when it is shown. Raise it if the guide moves ahead of the
poster when you turn or your hand shakes, lower it if she lags behind.

### Testing on a phone

Browsers only allow camera access over **HTTPS** (`localhost` is the one exception). To test on a phone,
put the dev server behind a tunnel, e.g. `cloudflared tunnel --url http://localhost:5000` or `ngrok http 5000`.
Then open the HTTPS URL it prints and point the camera at the target image, shown on a monitor or printed.

## Project layout

```
main.py                 Flask routes + validation of stops.json at startup
stops.json              every stop's configuration
templates/stop.html     AR scanner page (import map, start screen, config injected as JSON)
templates/range-test.html  detection range test page
static/js/ar-stop.js    MindAR setup, per-stop guides (loaded on first detection), capture/actions, render loop
static/js/framing.js    distance needed to see the whole guide; camera→poster distance
static/js/range-test.js /range-test
static/js/capture.js    static capture session, fallback frustum pose, transform state
static/js/actions.js    procedural poses (idle/greet/jump) + VOICEVOX audio
static/js/dialog.js     per-stop guide dialog (one clip per line, subtitles, pause on tracking loss)
tools/dialog-sheet.py   writes the ElevenLabs recording sheet (.docs/frontend/dialog-lines.md) from stops.json
static/js/frame-filter.js  adaptive low-light WebGL level filter for MindAR
static/js/camera.js     720p camera constraints, torch, exposure helpers
static/js/placement.js  poster coordinate system (meters) + model fitting
static/js/loader.js     glTF loader (with meshopt decoder support)
static/js/camera-mock.js  ?mock helper
static/libs/            MindAR + three.js (only the files used)
static/stops/targets.mind  every stop's poster, compiled into one file (index = stop.targetIndex)
static/stops/<id>/      target.png (artwork, flattened on white)
static/models/<name>/   guide models
```

## Adding a stop

1. **Design the poster.** Put feature-rich artwork on top and a strip below it with the QR code and title.
   Only the **artwork area** is the target: crop it out and keep the QR strip outside it.
2. **Add the artwork** as `static/stops/<id>/target.png`, flattened on white (transparent areas are compiled as
   black). It must be the same image you print.
3. **Recompile the shared target file with every stop.** Serve the repo (`python3 -m http.server -d . 8765`) and open
   `http://127.0.0.1:8765/tools/compile-targets.html?srcs=` followed by every stop's
   `/static/stops/<id>/target.png`, comma-separated, **in `targetIndex` order** (new stop last). Save the download as
   `static/stops/targets.mind`. The page also lists feature points per scale for each poster.
4. **Add an entry to `stops.json`**, with `targetIndex` = its position in that list:

   ```json
   {
     "id": "library",
     "name": "Biblioteca",
     "targetIndex": 7,
     "targetImage": "stops/library/target.png",
     "mount": "wall",
     "posterWidthM": 0.297,
     "posterBottomHeightM": 1.0,
     "model": {
       "src": "models/cute-red/cute-red.glb",
       "heightM": 1.6,
       "position": [0.45, 0, 0.05],
       "rotationYDeg": 0,
       "faceCamera": true
     }
   }
   ```

The top-level `"targets"` key in `stops.json` points to the shared file. The server checks `stops.json` when it
starts and refuses to run if a key is missing, an id or target index is used twice, or a file doesn't exist.
Optional `targetRegions` (sub-targets of one poster, see below) use consecutive indices from `targetIndex`.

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

**Staying upright:** on phones, the guide's vertical comes from the orientation sensor (gravity), not from the
poster's estimated tilt, so a curled poster or a steep viewing angle can't make it lean; the poster still sets where
it stands and which way the wall faces. `model.position` and the floor drop are measured along true vertical.
Without sensor data (desktop, `?mock`) the poster's up is used. iOS asks for motion-sensor permission when
**Comenzar** is tapped. `?debug` shows how many degrees the sensor is correcting.

**Facing the viewer:** `"faceCamera": true` in `model` turns the model around the vertical axis to face the phone.
`rotationYDeg` then acts as a correction for models whose front isn't +Z.

`hideNodes` lists parts of the model to remove before it is sized, e.g. `["base"]` for a figurine's display stand,
so `heightM` is the character's height and its feet touch the floor.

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

**Real-world range test (`/range-test`):** loads every stop's poster from the shared target file with the same camera and image pipeline as the AR page. Type each poster's printed
image width (cm) in the table, then walk towards the poster until it is detected and away until it is lost, 2–3
times. The table keeps the median detected/lost distances; **Copiar resultados** copies them as tab-separated text.


Print posters on **A3 matte paper** (`posterWidthM: 0.297`) with a solid white background to maximize range and avoid specular glare. Stops can optionally define `targetRegions` (normalized `[x, y, w, h]` sub-targets compiled in the same `.mind`) for occlusion tolerance; see [image-processing.md](.docs/frontend/image-processing.md) for the adaptive low-light filter, benchmark results, and recompilation steps.

## Camera capture & interactive controls

Photo mode and the **Saludar** / **Saltar** buttons are hidden in the tour (the guide bows and jumps on her own during the dialog); the code is kept. When enabled, in real camera mode (`/stop/<id>`), **Tomar foto** freezes the current video frame (keeping the tracked pose if the poster is visible, or centering the character inside the camera frustum otherwise) and enables the unified transform and action controls (`+`/`−`, rotate left/right, touch/mouse drag, **Saludar**, **Saltar**, and **Volver a cámara**); see [camera-capture.md](.docs/frontend/camera-capture.md).

## Minigame: "Atrapa los íconos"

When the guide finishes (or the visitor skips the dialog), **Jugar** appears. Six icons float next to the poster;
tap them before 20 s run out. Only ACECOM, Astronomía, GEFT and GREIC have the game; each
keeps its 3 best games on that phone (`localStorage`). Losing the poster pauses the game; another poster resets it.

- Taps are detected with `THREE.Raycaster`: the touch is turned into canvas coordinates (-1..1) and a ray is cast
  from the camera through that point against an invisible sphere around each icon.
- `gameIcon` in `stops.json` is a stop's glTF icon and enables the game there; if it fails to load, a shape built in code is used.
- Code: `static/js/game.js` (rules, tested), `game-view.js` (objects and panel), `raycast.js` (tap helpers).

## Credits

Character voice clips generated with `VOICEVOX:四国めたん` (see [waifu-actions.md](.docs/frontend/waifu-actions.md)).
Dialog clips generated with ElevenLabs (see [guide-dialog.md](.docs/frontend/guide-dialog.md)).
