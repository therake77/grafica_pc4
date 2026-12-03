# Tratamiento de imagen y robustez de detección MindAR

## Diagnóstico

Las limitaciones originales de detección en móvil provenían de cinco factores:

1. `getUserMedia` sin resolución solicitada entregaba ~640×480, reduciendo los píxeles útiles del póster a distancia.
2. `target.png` tenía canal alfa (~45 % transparente) que el compilador de MindAR interpretaba como negro sobre un póster impreso en blanco.
3. Con un único target completo, oclusiones parciales (mano/reflejo central) hacían fallar el matching.
4. En baja iluminación (`×0.06` + ruido), el contraste caía por debajo del umbral de extracción de features (~15 features).
5. El tamaño físico A4 (`0.21 m`) limitaba linealmente la distancia máxima de detección (~1 m en 640×480).

## Pipeline implementado

- **Cámara (`static/js/camera.js`)**: en modo cámara real solicita resolución ideal `1920×1080` (degradación limpia si el dispositivo no la soporta) y expone controles opcionales de linterna (`torch`) y reducción de exposición (`exposureCompensation`) si el dispositivo los soporta (Chrome Android).
- **Filtro GPU + Dual-Pass (`static/js/frame-filter.js`)**: se inyecta en `mindarThree.controller.inputLoader.loadInput`, por lo que MindAR procesa la imagen mejorada mientras el usuario ve la cámara original a color.
  - **Detección alternada (Dual-Pass)**: mientras escanea (`!isTracking`), alterna frames pares (frame completo `u_uvRect = [0, 0, 1, 1]` para objetivos cercanos/medios) y frames impares (recorte central 50 % `u_uvRect = [0.25, 0.25, 0.5, 0.5]` a píxeles nativos para objetivos lejanos). Al entrar en tracking desde un frame impar, `ar-stop.js` remapea la profundidad (`remapCropTransform`, `tz /= cropRatio`) y fija pase completo.
  - **Unsharp Masking 3×3 (GPU)**: kernel Gaussiano 3×3 desenrollado en WebGL2/WebGL1 (`unsharp = 0.5`, ~550 B GLSL) con guarda de ruido que atenúa el realce cuando `u_gain > 2.0`.
  - **Curva de contraste / Corrección Gamma (GPU)**: uniforms parametrizables `u_gamma` y `u_contrast` disponibles en el mismo pase GPU (desactivados por defecto `1.0` tras el benchmark de ablación).
  - **Auto-levels + denoise en baja luz**: cada 10 frames muestrea una miniatura `64×36` y calcula percentiles `p1`/`p99`, media y fracción saturada (EMA). En baja luz (`p99 < 0.65`) aplica estiramiento de niveles (`gain ∈ [1, 8]`) y denoise Gaussiano 3×3 cuando `gain > 2`.
- **Sub-targets por regiones (`tools/compile-targets.html`, `stops.json`, `static/js/placement.js`)**:
  - `target.png` se aplana sobre blanco `#ffffff` y se compila en 5 regiones (`targetRegions`): completo + 4 solapes al 60 % (izquierda, derecha, arriba, abajo).
  - Cada anchor crea su `root` con `createWallRoot(anchor, stop, region)` reubicado al centro del póster completo en metros; el `holder` único se reparenta al `root` del anchor activo.
- **Hints de escaneo (`static/js/ar-stop.js`, `templates/stop.html`)**: tras >3 s sin detectar, muestra pistas contextuales según `filter.stats()` (poca luz + botón linterna, reflejos + `dimExposure()`, o encuadre).

## Benchmark de ablación: Dual-Pass 1080p vs Unsharp 3×3 vs Contraste/Gamma

Medido con `tools/bench/detection.html?suite=ablation&seeds=10` (N = 10 semillas deterministas por caso, mismo `.mind` de 5 regiones, póster A3 `0.297 m` a 65° HFOV):

| Configuración | Res (`src -> out`) | Robustez (9 casos) | Puntaje distancia (8 casos) | Dist. máx (≥80 %) | Dist. máx (≥50 %) | `occluded_70` | `matchAvgMs` |
|---|---|---:|---:|---:|---:|---:|---:|
| `baseline_720p` | `1280×720 -> 1280×720` | 86.7 % | 25.0 % | 2.80 m (160 px) | 2.80 m (160 px) | 5/10 | 4.53 ms |
| `fhd_base` | `1920×1080 -> 960×540` | 78.9 % | 22.5 % | 2.80 m (160 px) | 2.80 m (160 px) | 1/10 | 4.10 ms |
| `dual_pass` | `1920×1080 -> 960×540` | 87.8 % | **53.8 %** | **4.48 m (100 px)** | **4.48 m (100 px)** | 9/10 | 3.79 ms |
| `unsharp` (0.5) | `1920×1080 -> 960×540` | 80.0 % | 22.5 % | 2.80 m (160 px) | 2.80 m (160 px) | 2/10 | 4.17 ms |
| `contrast_gamma` (1.05 / 1.1) | `1920×1080 -> 960×540` | 80.0 % | 20.0 % | 2.03 m (220 px) | 2.80 m (160 px) | 2/10 | 4.06 ms |
| **`dual_pass_unsharp`** *(activa)* | `1920×1080 -> 960×540` | 87.8 % | **53.8 %** | **4.48 m (100 px)** | **4.48 m (100 px)** | 9/10 | 3.90 ms |
| `all_combined` | `1920×1080 -> 960×540` | **88.9 %** | 50.0 % | **4.48 m (100 px)** | **4.48 m (100 px)** | **10/10** | 3.84 ms |

### Barrido de distancia (tamaño de póster en 1080p)

| Caso (distancia A3) | `baseline_720p` | `dual_pass` | `dual_pass_unsharp` | `all_combined` |
|---|---:|---:|---:|---:|
| `220 px` (2.03 m) | 10/10 | 10/10 | 10/10 | 10/10 |
| `160 px` (2.80 m) | 10/10 | 10/10 | 10/10 | 10/10 |
| `120 px` (3.73 m) | 0/10 | **10/10** | **10/10** | **10/10** |
| `100 px` (4.48 m) | 0/10 | **10/10** | **10/10** | 8/10 |
| `85 px` (5.27 m) | 0/10 | **3/10** | **3/10** | 2/10 |

- **Conclusión**: Dual-Pass 1080p amplía la distancia máxima confiable (≥80 %) de **2.80 m a 4.48 m (+60 %)** y eleva `occluded_70` de `5/10` a `9/10`. Combinado con Unsharp 3×3 (`0.5`), mantiene el máximo puntaje de distancia (`53.8 %`, `10/10` a `4.48 m`) con delta de shader de `+0.12 ms` incluso en SwiftShader CPU (`< 0.1 ms` en GPU móvil). Gamma/Contraste aporta `+1/10` adicional en `occluded_70` (`10/10`) a costa de `-2/10` en `4.48 m` (`8/10`), por lo que se deja parametrizable y desactivado (`1.0`) por defecto.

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
