# Diálogo de cada guía

## Flujo

```text
póster detectado → pose estable 300 ms → ENTRADA → DIÁLOGO → idle (Saludar / Saltar / Escuchar otra vez)
```

- **Entrada**: `playEntrance()` en `static/js/ar-stop.js`. Por ahora es una reverencia silenciosa (`greet`, 1.6 s). Cuando haya un modelo con rig, se reemplaza su cuerpo por un clip del glTF (`LoopOnce`, resolver en el evento `finished` del mixer); el resto no cambia.
- **Diálogo**: `createDialogPlayer` (`static/js/dialog.js`) reproduce un clip por línea y cambia el subtítulo al terminar cada uno (`ended`). Si un clip falta o no carga, el subtítulo queda en pantalla su tiempo de lectura.
- **Pérdida del póster**: `createLossDebounce(700)` ignora cortes breves de MindAR; pasado ese margen se pausa. Si vuelve antes de 8 s sigue donde quedó; si tarda más, repite la línea desde el inicio.
- **Progreso por parada**: cambiar de póster pausa el diálogo anterior y lo retoma al volver. Un diálogo terminado (u omitido) no se repite: aparece **Escuchar otra vez**.
- El modo foto y cambiar de pestaña pausan el diálogo. Mientras habla se ocultan Saludar/Saltar y el modelo hace una pose `talk` (rebote y balanceo leves).
- Teclado: `N` pasa a la siguiente línea.

## Escribir los textos

En `stops.json`, cada parada lleva:

```json
"dialog": [
  { "text": "¡Hola! Soy tu guía en GEM." },
  { "text": "Cada semana…", "speech": "Cada semana…" },
  { "text": "¡Te esperamos!", "gesture": "jump" }
]
```

- `text`: subtítulo (y lo que se dice, salvo que haya `speech`).
- `speech` (opcional): cómo pronunciarlo, p. ej. una sigla escrita fonéticamente, sin cambiar el subtítulo.
- `gesture` (opcional): `greet` o `jump`, silencioso, al empezar la línea.
- Breve: 3–4 líneas, 15–20 s en total (el visitante sostiene el celular en alto).

`main.py` valida el formato al arrancar y avisa si algún clip falta o no coincide con el texto.

## Generar las voces

```sh
uv run tools/dialog-voices.py           # solo las líneas que cambiaron
uv run tools/dialog-voices.py --force   # todas
```

Usa Piper TTS offline con la voz `es_AR-daniela-high` (se descarga una vez en `~/.cache/piper-voices`) y `ffmpeg` para comprimir a MP3 mono de 64 kbps en `static/stops/<id>/audio/dialog-NN.mp3`. `tools/dialog-voices.lock.json` guarda qué dice cada clip; los clips de líneas eliminadas se borran.

## Licencia

El dataset de la voz (OpenSLR 61) es CC BY-SA 4.0: el crédito está en la pantalla inicial (`templates/stop.html`) y en `README.md`.
