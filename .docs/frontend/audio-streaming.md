# Audio en AR: voz al estabilizar y música por streaming HTTP Range

## Resumen

`/stop/<id>` reproduce dos capas de audio diseñadas para no penalizar la carga inicial ni el presupuesto de renderizado (30 FPS cap / 0 FPS en escaneo):

1. **Saludo al quedar estático (`static/audio/waifu/welcome.mp3`, 16 KB)**:
   - Texto sintetizado con **VOICEVOX speaker 0 (四国めたん あまあま)**: `ございます、お兄ちゃん〜！` (*gozaimasu, onichan*), 64 kbps mono (`1.94 s`).
   - Se desbloquea silenciosamente (`unlockAudio`) durante el clic en **Comenzar** para cumplir las políticas de autoplay móvil.
   - `createStaticVoiceTrigger` (`static/js/audio.js`) dispara el clip una sola vez cuando el modelo es visible y `poseStabilizer` permanece convergido (`changed === false`) durante `300 ms` continuos. Se re-arma al perder el póster respetando un cooldown de `5000 ms`.
2. **Música de fondo en captura (`static/audio/bgm/photo-bgm.mp3`, 1.9 MB)**:
   - Preparada con `ffmpeg -vn -map_metadata -1 -c:a copy` para eliminar la carátula PNG embebida (~620 KB ahorrados al inicio del archivo) manteniendo el stream MP3 original a 64 kbps estéreo.
   - `createStreamingBgm` (`static/js/audio.js`) instancia `<audio>` con `preload = 'none'` y asigna `src` de forma perezosa en el primer `play()` al pulsar **Tomar foto**.
   - El navegador solicita fragmentos por **HTTP Range Requests (`206 Partial Content`)** directamente al archivo estático servido por Amplify Hosting / CloudFront (o Flask localmente), descargando **0 bytes** durante la carga inicial y el escaneo.
   - Al pulsar **Saludar** o **Saltar** en modo foto, la música aplica *ducking* (`0.35 -> 0.12`) hasta el evento `ended` de la voz. Al pulsar **Volver a cámara** o cambiar de pestaña (`visibilitychange`), la música se pausa y reinicia (`currentTime = 0`).

## Regla de caché en Amplify Hosting

`amplify.yml` añade `Cache-Control: public, max-age=31536000, immutable` para `/static/**/audio/**` (seguro porque `build.py` publica todos los estáticos bajo `/static/<hash>/`), optimizando la reutilización de rangos en CloudFront.

## Regenerar los assets

```sh
# 1. Voz de bienvenida (VOICEVOX speaker 0)
docker run --rm -d --name voicevox -p 127.0.0.1:50021:50021 voicevox/voicevox_engine:cpu-latest
curl -fsS -G -X POST "http://127.0.0.1:50021/audio_query" --data-urlencode speaker=0 --data-urlencode "text=ございます、お兄ちゃん〜！" -o /tmp/q.json
curl -fsS -X POST "http://127.0.0.1:50021/synthesis?speaker=0" -H 'Content-Type: application/json' -d @/tmp/q.json -o /tmp/v.wav
ffmpeg -y -i /tmp/v.wav -ac 1 -b:a 64k static/audio/waifu/welcome.mp3
docker stop voicevox

# 2. Música sin carátula embebida
ffmpeg -y -i "<origen.mp3>" -vn -map_metadata -1 -c:a copy static/audio/bgm/photo-bgm.mp3
```

## Métricas verificadas

| Métrica | Resultado |
| --- | --- |
| Requests a `photo-bgm.mp3` en carga inicial y escaneo | `0` (0 bytes) |
| Respuesta HTTP al pulsar **Tomar foto** | `206 Partial Content`, `Accept-Ranges: bytes`, `Content-Range` |
| Tamaño `welcome.mp3` | `16 KB` (`1.94 s`, 1 stream MP3) |
| Tamaño `photo-bgm.mp3` | `1.9 MB` (de `2.5 MB` origen; 1 stream MP3, sin PNG) |
| Unit tests (`node --test tests/*.test.mjs`) | `23/23` pass |
| Errores de consola E2E (Playwright) | `0` |
