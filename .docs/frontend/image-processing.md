# Tratamiento de imagen y robustez de detección MindAR

## Diagnóstico

Las limitaciones originales de detección en móvil provenían de cinco factores:

1. `getUserMedia` sin resolución solicitada entregaba ~640×480, reduciendo los píxeles útiles del póster a distancia.
2. `target.png` tenía canal alfa (~45 % transparente) que el compilador de MindAR interpretaba como negro sobre un póster impreso en blanco.
3. Con un único target completo, oclusiones parciales (mano/reflejo central) hacían fallar el matching.
4. En baja iluminación (`×0.06` + ruido), el contraste caía por debajo del umbral de extracción de features (~15 features).
5. El tamaño físico A4 (`0.21 m`) limitaba linealmente la distancia máxima de detección (~1 m en 640×480).

## Pipeline implementado

- **Cámara (`static/js/camera.js`)**: en modo cámara real solicita resolución ideal `1280×720` y expone controles opcionales de linterna (`torch`) y reducción de exposición (`exposureCompensation`) si el dispositivo los soporta (Chrome Android).
- **Filtro adaptativo (`static/js/frame-filter.js`)**: se inyecta en `mindarThree.controller.inputLoader.loadInput`, por lo que MindAR procesa la imagen mejorada mientras el usuario ve la cámara original a color.
  - Cada 10 frames muestrea una miniatura `64×36` y calcula percentiles `p1`/`p99`, media y fracción saturada (suavizados con EMA).
  - En escenas normales o brillantes (`p99 >= 0.65`) hace *bypass* directo sin coste GPU (`lo = 0, gain = 1`).
  - En baja luz aplica estiramiento de niveles WebGL2/WebGL1 (`gain ∈ [1, 8]`) y desenfoque `3×3` condicional cuando `gain > 2`.
- **Sub-targets por regiones (`tools/compile-targets.html`, `stops.json`, `static/js/placement.js`)**:
  - `target.png` se aplana sobre blanco `#ffffff` y se compila en 5 regiones (`targetRegions`): completo + 4 solapes al 60 % (izquierda, derecha, arriba, abajo).
  - Cada anchor crea su `root` con `createWallRoot(anchor, stop, region)` reubicado al centro del póster completo en metros; el `holder` único se reparenta al `root` del anchor activo.
- **Hints de escaneo (`static/js/ar-stop.js`, `templates/stop.html`)**: tras >3 s sin detectar, muestra pistas contextuales según `filter.stats()` (poca luz + botón linterna, reflejos + `dimExposure()`, o encuadre).

## Benchmark: Baseline vs Nuevo

Medido con `tools/bench/detection.html` (N = 10 semillas por caso, jitter ±40 px y ±10°):

| Caso | Baseline 640×480 (1 target, sin filtro) | Nuevo 640×480 (5 targets, filtro) | Nuevo 1280×720 (5 targets, filtro) |
|---|---:|---:|---:|
| `control_180px` | 10/10 | 10/10 | 10/10 |
| `far_100px` | 10/10 | 10/10 | 4/10* |
| `far_90px` | 8/10 | 10/10 | 0/10* |
| `near_1400px` | 10/10 (5.0/9 crops) | 10/10 (7.9/9 crops) | 10/10 (8.2/9 crops) |
| `low_light` (×0.06 + σ3) | **0/10** (15 feat) | **10/10** (418 feat) | **10/10** (419 feat) |
| `bright_global` | 10/10 | 10/10 | 10/10 |
| `glare_local` (r=60) | **0/10** | **10/10** | **10/10** |
| `occluded_50` | 10/10 | 10/10 | 10/10 |
| `occluded_70` | **0/10** | **5/10** | **5/10** |
| `blur_2px` | 10/10 | 10/10 | 10/10 |
| `filterAvgMs` | 0 ms | **0.07 ms** | **0.69 ms** |
| `matchAvgMs` | 3.00 ms | 13.25 ms | 6.30 ms |

\*En `1280×720`, `CropDetector` recorta `360×360` y reescala a `256×256` (`0.71×`), por lo que 100 px en 720p equivalen a ~71 px en 480p. A la misma distancia física (~3 m con póster A3), una cámara 720p proyecta el póster a ~140–200 px, donde la detección es 10/10.

## Cómo ejecutar el benchmark

```sh
python3 -m http.server -d . 8765
```

Abrir en el navegador:
- `http://127.0.0.1:8765/tools/bench/detection.html?res=640x480&filter=1`
- `http://127.0.0.1:8765/tools/bench/detection.html?res=1280x720&filter=1`

Parámetros soportados: `mind`, `img`, `res` (`WxH`), `filter` (`0|1`), `seeds`.

## Cómo recompilar targets y añadir regiones a otra parada

1. Servir el repositorio localmente (`python3 -m http.server -d . 8765`).
2. Abrir `http://127.0.0.1:8765/tools/compile-targets.html?src=/static/stops/<id>/target.png`.
3. Descargar `target.png` (aplanado sobre blanco) y `target.mind` (5 regiones) en `static/stops/<id>/`.
4. Añadir `targetRegions` en `stops.json` y actualizar `posterWidthM` (recomendado **0.297 m / A3 mate**). `main.py` valida automáticamente las coordenadas `[x, y, w, h]` en `[0, 1]`.

## Nota de mantenimiento

La inyección en `mindarThree.controller.inputLoader.loadInput` depende de la estructura interna de MindAR 1.2.x; verificar siempre con el E2E al actualizar la librería.
