# Captura estática en cámara y controles unificados

## Propósito

En modo cámara real (`/stop/<id>` sin `?mock`), el botón **Tomar foto** permite congelar en cualquier momento el fotograma actual de la cámara sobre `#capture-canvas` y manipular al personaje en 3D sin depender de que el póster siga en cuadro. El mismo panel de controles (rotación izquierda/derecha, zoom `+`/`−`, arrastre táctil/mouse y acciones **Saludar** / **Saltar** con voz) se comparte con `?mock`.

## Flujo y estados

```text
Live camera ──[Tomar foto]──▶ Captured (tracked | centered) ──[Volver a cámara]──▶ Live camera
```

1. **Con póster detectado (`tracked`)**:
   - Copia el fotograma de `<video>` a `#capture-canvas` ajustado con el mismo recorte `cover` que MindAR (`computeVideoCoverRect` / `syncCaptureCanvasLayout`).
   - Desacopla `holder` del anchor activo y lo monta sobre `frozenRoot` en `scene` conservando su matriz de mundo (`activeRoot.matrixWorld.decompose(...)`).
   - El zoom (`+` / `−`) escala `holder` respecto a los pies sobre el póster.
2. **Sin póster detectado (`centered`)**:
   - Congela el fotograma actual de `<video>` en `#capture-canvas`.
   - Coloca `frozenRoot` centrado frente a `camera` dentro del frustum de MindAR (`near = 10`, `far = 100000`, `fov ≈ 45°`): `computeFallbackPose` ubica el grupo a `distance = Math.max(cameraNear * 10, 1000)` y escala `frozenRoot` para que `heightM` ocupe ~55% de la altura visible (`2 * distance * tan(fov/2)`).
   - El zoom escala `frozenRoot` manteniendo centrado al personaje.
3. **Pausa y reanudación limpia de MindAR**:
   - Al capturar se llama `controller.stopProcessVideo()`, se añade `body.is-captured` (que oculta `.mindar-ui-scanning` ante cualquier `onUpdate` en vuelo) y se ignoran callbacks de anchors (`shouldIgnoreTrackingCallbacks()`).
   - No se detiene el `MediaStreamTrack`, evitando volver a pedir permiso de cámara.
   - Al pulsar **Volver a cámara**, se espera a que termine cualquier iteración pendiente de `processVideo` (`processDone` + doble `requestAnimationFrame`, con fallback de 150 ms), se resetea el estado visible de los anchors, se devuelve `holder` a `roots[0]` y se reanuda `controller.processVideo(video)`.

## Contrato de `static/js/capture.js`

- `createTransformState(initial)`: estado unificado `{ scale, yaw, pitch }` con límites `scale ∈ [0.1, 2.0]` y `pitch ∈ [-0.7, 0.7]`.
- `computeFallbackPose({ cameraNear, cameraFovDeg, heightM, fillRatio })`: distancia y escala base dentro del frustum.
- `computeVideoCoverRect({ videoWidth, videoHeight, containerWidth, containerHeight })`: rectángulo `cover` equivalente al de MindAR.
- `freezeVideoFrame(video, canvas, container)` / `syncCaptureCanvasLayout(...)` / `clearCaptureCanvas(canvas)`: manejo de `#capture-canvas`.
- `createCaptureState()`: máquina de estados idempotente (`capture({ tracked, regionIndex })`, `release()`, `shouldIgnoreTrackingCallbacks()`).

## Tests y verificación

- Unit tests: `node --test tests/` (`actions.test.mjs`, `frame-filter.test.mjs`, `capture.test.mjs`).
- Build estático: `uv run python build.py`.
- Verificación E2E en navegador: flujo `?mock` y cámara simulada (casos `tracked`, `centered` y retorno a cámara) en `375×667` y `1280×720`.
