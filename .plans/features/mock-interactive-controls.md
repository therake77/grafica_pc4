# Plan: Controles interactivos de zoom, rotación e instrucciones en modo `?mock`

Rama de trabajo: `fix/mock-default-framing` (continúa la resolución del problema de encuadre y control en modo mock; opcionalmente en worktree dedicado si se paraleliza).

## Métricas de éxito (criterios de aceptación)

1. **URL y escala por defecto (`?mock=1.0`)**: Abrir `/stop/acecom?mock` normaliza la URL a `?mock=1.0` y arranca el stream mock con escala `1.0` (verificable en URL y en el indicador visual).
2. **Zoom bidireccional live (`+` / `-` y scroll)**:
   - Hacer scroll hacia arriba o pulsar `+` aumenta la escala (acerca el póster/modelo) dentro del rango permitido (ej. `[0.10, 2.00]`).
   - Hacer scroll hacia abajo o pulsar `-` reduce la escala (aleja el póster/modelo) sin recargar la página ni perder el tracking de MindAR (`ar:target-found` activo).
   - Los botones `+` y `-` están ubicados en la esquina superior derecha usando los SVG provistos por el usuario.
3. **Rotación del modelo y bloqueo independiente de rotación por mouse**:
   - Mover el mouse sobre la escena rota el modelo cuando la rotación con mouse está activa.
   - Las teclas de flecha (`ArrowLeft`, `ArrowRight`, `ArrowUp`, `ArrowDown`) rotan el modelo en todo momento.
   - Pulsar el botón con icono de rotación (o la tecla `R`) alterna `mouseRotationEnabled` (`aria-pressed`): cuando se desactiva, mover el mouse (por ejemplo hacia `-`) ya no rota el modelo, pero **no** bloquea las flechas del teclado ni el zoom (scroll o `+`/`-`).
4. **Instrucciones iniciales claras**: La pantalla inicial (`#start-overlay`) en modo `?mock` muestra instrucciones breves y directas para zoom, rotación y bloqueo de rotación con mouse antes de pulsar "Comenzar".
5. **Sin regresiones en modo cámara real**: Sin `?mock`, la página `/stop/<id>` mantiene intactos su overlay original y flujo sin controles mock visibles.
6. **Verificación E2E con Playwright y cero errores en consola**: Todas las interacciones anteriores probadas en Chromium real contra `http://127.0.0.1:5000/stop/acecom?mock`, sin errores JS en consola.

## Fases y dependencias

- **Fase 1 (Bloqueante) — Soporte dinámico de escala en `camera-mock.js`**:
  - Depende de: nada.
  - Refactorizar `mockWithImage(path, scale)` para usar un `<canvas>` de dimensiones fijas y exponer un controlador (`setScale(scale)`, `getScale()`) que redibuja la imagen centrada sobre `#777` sin reiniciar el `MediaStream` ni romper MindAR.
- **Fase 2 (Paralela tras análisis de contrato, depende de Fase 1 para integración) — UI, SVG e instrucciones en `stop.html` y `ar.css`**:
  - Skills: `modern-web-guidance` (iconos SVG accesibles, `aria-pressed`, `:focus-visible`, tamaños de objetivo >= 44px).
  - Añadir en `templates/stop.html` el contenedor `#mock-controls` (oculto con `hidden` por defecto, esquina superior derecha) con botones `+`, `-`, toggle de rotación con icono SVG y etiqueta de escala actual, más el bloque de instrucciones iniciales en `#start-overlay` para modo mock.
  - Estilizar `#mock-controls`, estados activo/pausado del botón de rotación e instrucciones iniciales en `static/css/ar.css`.
- **Fase 3 (Bloqueante tras Fases 1 y 2) — Lógica de zoom, rotación e historial en `ar-stop.js`**:
  - Normalizar `?mock` a `?mock=1.0` (`history.replaceState`) y actualizar el query param al cambiar escala.
  - Conectar eventos `wheel`, botones `+`/`-`, `mousemove` (condicionado a `mouseRotationEnabled`), flechas del teclado y tecla `R` + botón toggle de rotación.
  - Integrar `userYaw` y `userPitch` en el loop de render de `ar-stop.js` (compatible con `faceCamera: true` y `false`).
- **Fase 4 (Bloqueante tras Fase 3) — Verificación con Playwright**:
  - Levantar servidor Flask local (`uv run python main.py`), abrir `/stop/acecom?mock` con Playwright, comprobar redirección/normalización a `?mock=1.0`, instrucciones iniciales, click en "Comenzar", zoom con scroll y botones `+`/`-`, rotación con mouse y flechas, desactivación de rotación con botón y tecla `R` verificando que flechas y zoom siguen funcionando, y ausencia de errores de consola.
- **Fase 5 (Final) — Code Review y cierre en Engram**:
  - Skills: `code-review-and-quality` / `ponytail-review`, `verification-before-completion`.
  - Revisar el diff completo contra las métricas de éxito, confirmar que el modo sin `?mock` no fue afectado, guardar aprendizaje/decisión en Engram y dejar commits atómicos siguiendo Conventional Commits.

## Archivos a modificar

- `static/js/camera-mock.js`
- `static/js/ar-stop.js`
- `templates/stop.html`
- `static/css/ar.css`
