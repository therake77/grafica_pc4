# Acciones procedurales de la waifu y voz VOICEVOX

## Jerarquía de grupos en Three.js

El modelo `cute-red.glb` es un mesh estático (1 nodo, sin rig ni clips de animación), por lo que las acciones se aplican de forma procedural sobre grupos padre en `static/js/ar-stop.js`:

```text
holder (yaw / faceCamera)
└── motion (origen en los pies: position.y = salto, scale = squash & stretch)
    └── pitchPivot (origen a media altura: rotation.x = userPitch + bow, rotation.z = sway)
        └── gltf.scene
```

El soporte existente para `stop.model.animation` y `AnimationMixer` permanece intacto para modelos futuros con rig.

## Contrato de `static/js/actions.js`

Módulo puro sin dependencias de Three.js ni del DOM:

- `ACTIONS`: `{ greet: { duration: 1.6 }, jump: { duration: 0.9 } }`.
- `pose(name, t, elapsed, heightM)` → `{ y, squash, bow, sway }`:
  - **Idle** (`name === null`): respiración continua (`squash`) y balanceo lateral (`sway`).
  - **Saludar** (`greet`): reverencia japonesa (*ojigi*) en `bow`.
  - **Saltar** (`jump`): anticipación (squash), arco parabólico en `y` con stretch, y aterrizaje con squash.
- `createActor(voices)`: gestiona la acción en curso, bloquea solapamientos y reproduce el `HTMLAudioElement` correspondiente al iniciar la acción.

## Regenerar o cambiar las frases de voz

Las voces se generan localmente con el contenedor oficial de VOICEVOX (speaker `0`: 四国めたん あまあま) y se comprimen a MP3 mono de 64 kbps:

```sh
docker run --rm -d --name voicevox -p 127.0.0.1:50021:50021 voicevox/voicevox_engine:cpu-latest
say() {
  curl -fsS -G -X POST "http://127.0.0.1:50021/audio_query" --data-urlencode speaker=0 --data-urlencode "text=$1" -o /tmp/q.json
  curl -fsS -X POST "http://127.0.0.1:50021/synthesis?speaker=0" -H 'Content-Type: application/json' -d @/tmp/q.json -o /tmp/v.wav
  ffmpeg -y -i /tmp/v.wav -ac 1 -b:a 64k "$2"
}
say 'こんにちは〜！' static/audio/waifu/greet.mp3
say 'えいっ！'       static/audio/waifu/jump.mp3
docker stop voicevox
```

## Licencia y crédito obligatorio

La licencia de VOICEVOX exige mostrar el crédito `VOICEVOX:四国めたん` de forma visible. Está incluido en la pantalla inicial (`templates/stop.html`) y en `README.md`.
