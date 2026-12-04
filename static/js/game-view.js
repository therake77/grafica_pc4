import * as THREE from 'three';
import { createGame } from './game.js';
import { createGameIcon } from './game-icon.js';
import { createRecords, formatRecord } from './records.js';

const SIZE_M = 0.18;
// Metres from the poster centre, for a poster this wide: kept to the left of the guide.
const REFERENCE_WIDTH_M = 0.812;
const SPOTS = [
  [-0.36, 0.28, 0.2], [0.02, 0.32, 0.25], [-0.28, 0.08, 0.3],
  [-0.02, -0.14, 0.25], [-0.36, -0.28, 0.2], [0.04, 0.18, 0.35],
];
const VANISH_S = 0.5;
const COLORS = [0xff7a00, 0x39ff14, 0x59d5fb, 0xffea00, 0xff4fa3, 0xb98cff, 0xff5a4f];

// Stand-in for stops without a model, or whose model fails to load.
function codeIcon(color) {
  const mesh = new THREE.Mesh(
    new THREE.OctahedronGeometry(SIZE_M / 2),
    new THREE.MeshStandardMaterial({ color, flatShading: true }),
  );
  const group = new THREE.Group();
  group.add(mesh);
  return { group, update: (dt) => (group.rotation.y += dt * 1.5), collect() {} };
}

/*
 * The AR side and the panel of the game. loadCopy(src) must return a fresh glTF on every call:
 * skinned models cannot be shared with Object3D.clone().
 */
export function createCatchGame({ parent, stops, loadCopy, elements }) {
  const { panel, status, button, records: recordsBox, list } = elements;
  let storage = null;
  try {
    storage = window.localStorage; // throws when the browser blocks site data
  } catch {}
  const records = createRecords(storage);
  let saved = false; // this game already counted
  const game = createGame({ total: SPOTS.length });
  const root = new THREE.Group();
  root.visible = false;
  parent.add(root);
  const hitGeometry = new THREE.SphereGeometry(SIZE_M * 0.65, 8, 6);
  const hitMaterial = new THREE.MeshBasicMaterial({ visible: false }); // still hit by the raycaster

  const sets = new Map(); // stop id -> items, built the first time they are needed
  const buildSet = (st) => {
    const color = COLORS[stops.indexOf(st) % COLORS.length];
    const group = new THREE.Group();
    group.visible = false;
    root.add(group);
    const items = SPOTS.map((spot, i) => {
      const holder = new THREE.Group();
      holder.position.set(...spot);
      const hitBox = new THREE.Mesh(hitGeometry, hitMaterial);
      hitBox.userData.index = i;
      holder.add(hitBox);
      group.add(holder);
      const item = { holder, hitBox, spot, icon: null, vanish: 0 };
      const use = (icon) => {
        item.icon = icon;
        holder.add(icon.group);
      };
      if (st.gameIcon) {
        loadCopy(st.gameIcon)
          .then((gltf) => use(createGameIcon(gltf, { sizeM: SIZE_M })))
          .catch((err) => {
            console.error('[ar] game icon failed', st.id, err);
            use(codeIcon(color));
          });
      } else {
        use(codeIcon(color));
      }
      return item;
    });
    return { group, items };
  };
  const setFor = (st) => {
    if (!sets.has(st.id)) sets.set(st.id, buildSet(st));
    return sets.get(st.id);
  };

  let current = null; // stop of the game on screen
  let elapsed = 0;
  let painted = '';

  const paint = (show) => {
    const { state, score, total, timeLeftMs } = game;
    const seconds = Math.ceil(timeLeftMs / 1000);
    const key = `${current?.id}|${show}|${state}|${score}|${seconds}`;
    if (key === painted) return;
    painted = key;
    panel.hidden = !show;
    document.body.classList.toggle('is-gaming', state === 'playing' || state === 'paused');
    status.textContent = {
      ready: 'Atrapa los íconos tocándolos',
      playing: `Puntos ${score}/${total} · ${seconds} s`,
      paused: `En pausa: vuelve a apuntar al póster · ${score}/${total}`,
      finished: `${score === total ? '¡Los atrapaste todos!' : 'Fin del juego'} Puntos: ${score}/${total}`,
    }[state];
    button.hidden = state === 'playing' || state === 'paused';
    button.textContent = state === 'finished' ? 'Repetir' : 'Jugar';
    // Records between games only: during one they would cover the icons.
    const best = current ? records.top(current.id) : [];
    recordsBox.hidden = state === 'playing' || state === 'paused' || best.length === 0;
    list.replaceChildren(
      ...best.map((record) => Object.assign(document.createElement('li'), { textContent: formatRecord(record, total) })),
    );
  };

  button.addEventListener('click', () => {
    if (!current) return;
    for (const item of setFor(current).items) {
      item.vanish = 0;
      item.holder.visible = true;
      item.holder.scale.setScalar(1);
    }
    saved = false;
    painted = '';
    game.start();
  });

  return {
    pause: () => game.pause(),
    /* Every rendered frame. unlocked: the guide's dialog is over for this stop. */
    frame({ stop, unlocked, inView, hidden, dt }) {
      if (current !== stop) {
        if (current && sets.has(current.id)) sets.get(current.id).group.visible = false;
        current = stop;
        game.reset();
      }
      if (inView && !hidden) game.resume();
      else game.pause();
      game.tick(dt * 1000);
      // Also covers the last catch, which finishes the game from tap().
      if (game.state === 'finished' && !saved) {
        saved = true;
        records.add(stop.id, game.score, game.elapsedMs);
        painted = '';
      }
      elapsed += dt;

      const active = game.state !== 'ready';
      root.visible = active;
      root.scale.setScalar(stop.posterWidthM / REFERENCE_WIDTH_M);
      if (active) {
        const set = setFor(stop);
        set.group.visible = true;
        set.items.forEach((item, i) => {
          item.holder.position.y = item.spot[1] + Math.sin(elapsed * 2 + i) * 0.025;
          item.icon?.update(dt);
          if (item.vanish > 0) {
            item.vanish = Math.max(0, item.vanish - dt);
            item.holder.scale.setScalar(item.vanish / VANISH_S);
            item.holder.visible = item.vanish > 0;
          }
        });
        if (game.state === 'finished') set.group.visible = set.items.some((item) => item.vanish > 0);
      }
      // Only stops with a themed icon (stops.json "gameIcon") have the game.
      paint(Boolean(stop.gameIcon) && !hidden && (active || (unlocked && inView)));
    },
    /* Raycast against the icons still in play. */
    tap(raycaster) {
      if (game.state !== 'playing') return false;
      root.updateWorldMatrix(true, true);
      const targets = setFor(current).items.filter((_, i) => !game.isCaught(i)).map((item) => item.hitBox);
      const [first] = raycaster.intersectObjects(targets, false);
      if (!first) return false;
      const i = first.object.userData.index;
      if (!game.hit(i)) return false;
      const item = setFor(current).items[i];
      item.vanish = VANISH_S;
      item.icon?.collect();
      return true;
    },
  };
}
