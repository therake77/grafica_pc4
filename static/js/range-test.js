/*
 * Real-world detection range test (/range-test).
 *
 * Loads the shared multi-poster target file (stops.json "targets") with the same camera and image pipeline as
 * the AR page (1080p request, dual-pass + unsharp filter, stops.json tracking settings)
 * and records, per poster, the camera distance where it was first detected and where
 * it was lost. Distances are measured in poster widths and shown in meters using the
 * printed width typed in for each poster, so a wrong width can be fixed afterwards.
 */
import * as THREE from 'three';
import { MindARThree } from 'mindar-image-three';
import { createFrameFilter, remapCropTransform } from './frame-filter.js';
import { preferHdCamera } from './camera.js';

const config = JSON.parse(document.getElementById('range-config').textContent);
const { tracking, staticBase } = config;
// One row per stop, ordered by its index in the shared target file.
const targets = [...config.stops].sort((a, b) => a.targetIndex - b.targetIndex);

const el = (id) => document.getElementById(id);
const live = el('rt-live');
const currentLabel = el('rt-current');
const distanceLabel = el('rt-distance');
const panel = el('rt-panel');
const rows = el('rt-rows');

const WIDTHS_KEY = 'range-test:widths-cm';
const widthsCm = JSON.parse(localStorage.getItem(WIDTHS_KEY) || '{}');
const widthCm = (id) => (Number(widthsCm[id]) > 0 ? Number(widthsCm[id]) : null);

// Per-target results, in poster widths (multiply by the printed width for meters).
const fresh = () => targets.map(() => ({ found: [], lost: [], min: Infinity, max: 0 }));
let results = fresh();

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const meters = (widths, id) => {
  const w = widthCm(id);
  if (widths == null || !Number.isFinite(widths) || widths === 0) return '—';
  return w ? `${((widths * w) / 100).toFixed(2)} m` : `${widths.toFixed(1)} anchos`;
};
const many = (xs, id) => (xs.length ? `${meters(median(xs), id)} (n=${xs.length})` : '—');

function renderTable() {
  rows.replaceChildren(
    ...targets.map((t, i) => {
      const r = results[i];
      const tr = document.createElement('tr');
      const input = document.createElement('input');
      input.type = 'number';
      input.inputMode = 'decimal';
      input.min = '1';
      input.step = '0.1';
      input.placeholder = 'cm';
      input.value = widthsCm[t.id] ?? '';
      input.addEventListener('change', () => {
        widthsCm[t.id] = input.value;
        localStorage.setItem(WIDTHS_KEY, JSON.stringify(widthsCm));
        renderTable();
      });
      const cells = [t.name, input, many(r.found, t.id), many(r.lost, t.id), meters(r.max, t.id), meters(r.min === Infinity ? null : r.min, t.id)];
      for (const c of cells) {
        const td = document.createElement('td');
        td.append(c);
        tr.append(td);
      }
      return tr;
    }),
  );
}

function resultsText() {
  const lines = ['póster\tancho_cm\tdetectado_m(mediana)\tperdido_m(mediana)\tmax_m\tmin_m\tdetectado_todos\tperdido_todos'];
  targets.forEach((t, i) => {
    const r = results[i];
    if (!r.found.length) return;
    const w = (widthCm(t.id) ?? 0) / 100;
    const m = (x) => (x == null || !Number.isFinite(x) ? '' : (x * w).toFixed(2));
    lines.push([
      t.id,
      widthCm(t.id) ?? '?',
      m(median(r.found)),
      m(median(r.lost)),
      m(r.max),
      m(r.min),
      r.found.map(m).join(' '),
      r.lost.map(m).join(' '),
    ].join('\t'));
  });
  lines.push(`ua: ${navigator.userAgent}`);
  return lines.join('\n');
}

el('rt-copy').addEventListener('click', async () => {
  const text = resultsText();
  try {
    await navigator.clipboard.writeText(text);
    el('rt-copy').textContent = 'Copiado ✓';
    setTimeout(() => (el('rt-copy').textContent = 'Copiar resultados'), 1500);
  } catch {
    window.prompt('Copia los resultados:', text);
  }
});
el('rt-reset').addEventListener('click', () => {
  results = fresh();
  renderTable();
});

async function start() {
  preferHdCamera();
  const mindar = new MindARThree({
    container: el('ar-container'),
    imageTargetSrc: staticBase + config.targets,
    maxTrack: 1,
    ...tracking,
  });
  const anchors = targets.map((t) => mindar.addAnchor(t.targetIndex));
  const justFound = new Set();
  anchors.forEach((a, i) => {
    a.onTargetFound = () => justFound.add(i);
  });

  await mindar.start();
  const { video, controller } = mindar;

  // Same image pipeline as the AR page (static/js/ar-stop.js).
  const filter = createFrameFilter(video.videoWidth, video.videoHeight, {
    dualPass: true,
    cropRatio: 0.5,
    unsharp: 0.5,
    gamma: 1,
    contrast: 1,
  });
  const loader = controller.inputLoader;
  const load = loader.loadInput.bind(loader);
  loader.loadInput = (input) => {
    const isTracking = controller.trackingStates?.some((s) => s.isTracking) ?? false;
    if (isTracking && filter.lastPassCropped()) {
      for (const st of controller.trackingStates) {
        if (st.isTracking && st.currentModelViewTransform) {
          st.currentModelViewTransform = remapCropTransform(st.currentModelViewTransform, filter.cropRatio);
        }
      }
    }
    return load(filter.process(input, { isTracking }));
  };

  live.hidden = false;
  panel.hidden = false;
  renderTable();

  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  let lastIdx = -1;
  let lastDist = null;
  let lastPaint = 0;

  const loop = (now) => {
    requestAnimationFrame(loop);
    const idx = anchors.findIndex((a) => a.visible);
    let dist = null;
    if (idx !== -1) {
      const g = anchors[idx].group;
      g.updateMatrixWorld(true);
      g.matrixWorld.decompose(pos, quat, scale);
      // Anchor units are poster widths and the camera sits at the origin.
      dist = scale.x > 0 ? pos.length() / scale.x : null;
    }

    if (lastIdx !== -1 && idx !== lastIdx && lastDist != null) {
      results[lastIdx].lost.push(lastDist);
    }
    if (idx !== -1 && dist != null) {
      const r = results[idx];
      if (idx !== lastIdx || justFound.has(idx)) {
        r.found.push(dist);
        justFound.delete(idx);
      }
      r.min = Math.min(r.min, dist);
      r.max = Math.max(r.max, dist);
    }
    const changed = idx !== lastIdx;
    lastIdx = idx;
    lastDist = dist;

    if (changed || now - lastPaint > 150) {
      lastPaint = now;
      if (idx === -1) {
        currentLabel.textContent = 'Buscando póster…';
        distanceLabel.textContent = '—';
      } else {
        const t = targets[idx];
        currentLabel.textContent = t.name;
        distanceLabel.textContent = meters(dist, t.id);
      }
      if (changed) renderTable();
    }
  };
  requestAnimationFrame(loop);
}

el('start-button').addEventListener(
  'click',
  () => {
    el('start-overlay').hidden = true;
    start().catch((err) => {
      console.error('[range-test]', err);
      el('error-message').textContent = `No se pudo iniciar: ${err?.message ?? err}`;
      el('error-box').hidden = false;
    });
  },
  { once: true },
);
