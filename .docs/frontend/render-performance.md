# Estabilización de Pose y Optimización de Renderizado / Tracking

## Diagnóstico

El cliente usa **Three.js + MindAR puro** (`static/js/ar-stop.js`) y carga `cute-red.glb` una sola vez (`loadGLTF`). No existe re-instanciación ni re-renderizado de framework. Los cuellos de botella reales eran:

1. **Jitter de pose**: `stops.json` usaba `filterBeta: 10`, dejando pasar micro-oscilaciones del sensor, y MindAR aplicaba `anchor.group.matrix` directo sin *deadzone* ni interpolación (`lerp`/`slerp`). Con el modelo de `1.6 m` desplazado `1.0 m` debajo del póster (escala `1 / 0.297 ≈ 3.37×`), cualquier ruido sub-píxel se amplificaba en saltos visibles.
2. **Carga de renderizado (GPU/CPU)**: `renderer.setAnimationLoop` corría sin límite (60–120 FPS) incluso sin target visible, y `devicePixelRatio` no tenía tope (hasta 9× píxeles en pantallas 3× DPR).
3. **Carga de tracking (CPU/WebGL)**: `controller.processVideo` ejecutaba `loadInput` + `_trackAndUpdate` en cada `requestAnimationFrame` (~60 Hz).

## Soluciones implementadas

- **One-Euro Filter (`stops.json`)**: `filterMinCF: 0.0001`, `filterBeta: 0.001`.
- **Estabilizador de pose (`static/js/pose-stabilizer.js`, `static/js/ar-stop.js`)**:
  - Descompone `roots[activeIdx].matrixWorld` en el grupo visual `stabilizedRoot` (el modelo nunca se re-instancia).
  - **Deadzone**: ignora desplazamientos `< 4 mm` (`posDeadzoneM: 0.004`), rotaciones `< 1.0°` y variaciones relativas de escala `< 1.5 %`.
  - **Suavizado**: `lerp` / `slerp` independiente de `dt` (`alpha = 0.22` calibrado a 30 FPS) con *snap* en el primer frame tras aparecer el target.
- **Render Throttling + Skip vacío + DPR cap (`static/js/ar-stop.js`)**:
  - `renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))`.
  - `createFrameThrottle(30)` limita el renderizado a **30 FPS (`33.3 ms`)**.
  - En escaneo sin target visible (`!visible && !isMock && !captureState.isCaptured()`), limpia el buffer una sola vez y omite `renderer.render()` (**0 renders/s**).
- **Desacoplo de tracking (`static/js/ar-stop.js`)**:
  - Ritmo de `_detectAndMatch` / `_trackAndUpdate` acotado a **~15 Hz (`66.7 ms`)**, dejando que el loop de 30 FPS interpole suavemente la pose.

## Métricas cliente: Antes vs Después

Medido con `tools/bench/perf.html` en Chromium (`ANGLE Intel Iris Xe Graphics`, Hardware GPU; el profiler también detecta y etiqueta automáticamente `CPU (Software WebGL)` en equipos sin GPU), 4 s estacionario con ruido de sensor + 1.5 s sin target:

| Métrica | Antes (`before_baseline`) | Después (`after_optimized`) | Mejora |
|---|---:|---:|---:|
| **DPR render** | `2.5` | `1.5` | `-64 %` píxeles |
| **Jitter rotación (RMS)** | `2.119°` | **`0.074°`** | **`-96.5 %`** |
| **Salto máximo posición** | `35.79 mm` | **`2.16 mm`** | **`-94.0 %`** |
| **Jitter posición (RMS)** | `7.96 mm` | **`3.14 mm`** | **`-60.5 %`** |
| **Render FPS (activo)** | `58.8 FPS` | **`23.4 FPS`** | **`-60.2 %`** |
| **Render FPS (escaneo vacío)** | `60.0 FPS` | **`0.0 FPS`** | **`-100 %`** |
| **Carga GPU render (`renderMs/s`)** | `10.8 ms/s` | **`6.3 ms/s`** | **`-41.7 %`** |
| **Cadencia tracking MindAR** | `58.8 Hz` | **`13.2 Hz`** | **`-77.6 %`** |
| **Carga CPU tracking (`trackMs/s`)** | `304.5 ms/s` | **`71.1 ms/s`** | **`-76.7 %`** |
| **Carga total cliente (`ms/s`)** | `315.3 ms/s` | **`77.4 ms/s`** | **`-75.5 %` (4.1× menos)** |

## Cómo ejecutar el profiler

```sh
python3 -m http.server -d . 8766
```

Abrir `http://127.0.0.1:8766/tools/bench/perf.html`.
