# Diálogo de cada guía

## Flujo

```text
póster detectado → pose estable 300 ms → ENTRADA → DIÁLOGO → idle (Escuchar otra vez)
```

- **Entrada**: `playEntrance()` en `static/js/ar-stop.js`. Por ahora es una reverencia silenciosa (`greet`, 1.6 s). Cuando haya un modelo con rig, se reemplaza su cuerpo por un clip del glTF (`LoopOnce`, resolver en el evento `finished` del mixer); el resto no cambia.
- **Diálogo**: `createDialogPlayer` (`static/js/dialog.js`) reproduce un clip por línea y cambia el subtítulo al terminar cada uno (`ended`). Si un clip falta o no carga, el subtítulo queda en pantalla su tiempo de lectura.
- **Pérdida del póster**: `createLossDebounce(700)` ignora cortes breves de MindAR; pasado ese margen se pausa. Si vuelve antes de 8 s sigue donde quedó; si tarda más, repite la línea desde el inicio.
- **Progreso por parada**: cambiar de póster pausa el diálogo anterior y lo retoma al volver. Un diálogo terminado (u omitido) no se repite: aparece **Escuchar otra vez**.
- El modo foto y cambiar de pestaña pausan el diálogo. Los botones Saludar, Saltar y Tomar foto están ocultos en el recorrido. Mientras habla, el modelo hace una pose `talk` (rebote y balanceo leves).
- Teclado: `N` pasa a la siguiente línea.

## Escribir los textos

En `stops.json`, cada parada lleva:

```json
"dialog": [
  { "text": "¡Hola! Soy tu guía en GEM." },
  { "text": "Cada semana…" },
  { "text": "¡Te esperamos!", "gesture": "jump" }
]
```

- `text`: subtítulo; debe coincidir con lo que dice el audio de esa línea.
- `gesture` (opcional): `greet` o `jump`, silencioso, al empezar la línea.
- Una línea = una o dos frases (hasta ~170 caracteres): es lo que cabe en el cuadro de subtítulos y un corte natural para el audio.
- `character` (opcional, por parada): la personalidad del guía, como guía para elegir la voz.

`main.py` valida el formato al arrancar y avisa si falta el audio de alguna línea.

## Audios (ElevenLabs)

La lista de archivos y textos está en [dialog-lines.md](dialog-lines.md) (se regenera con `python3 tools/dialog-sheet.py` al cambiar `stops.json`). Se generan a mano en ElevenLabs, **un audio por línea** (no uno por parada: el subtítulo cambia al terminar cada clip y, si se pierde el póster por mucho tiempo, la línea se repite desde su inicio). Conviene esperar a los textos finales.

Nombres, en el orden de las líneas de `stops.json`:

```text
static/stops/<id>/audio/dialog-01.mp3
static/stops/<id>/audio/dialog-02.mp3
…
```

ElevenLabs descarga a 128 kbps estéreo; para que carguen rápido en el celular, pasarlos a MP3 mono de 64 kbps:

```sh
ffmpeg -i descarga.mp3 -ac 1 -b:a 64k -map_metadata -1 static/stops/gem/audio/dialog-01.mp3
```

Si se cambia el texto de una línea, hay que volver a generar su audio. Si se elimina una línea, renumerar los archivos que siguen.

## Licencia

Con el plan gratuito, ElevenLabs exige atribución y no permite uso comercial: el crédito está en la pantalla inicial (`templates/stop.html`) y en `README.md`. Revisar sus términos vigentes antes de publicar.
