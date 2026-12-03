const SAMPLE_W = 64;
const SAMPLE_H = 36;
const SAMPLE_INTERVAL = 10;
const EMA_ALPHA = 0.25;
const MAX_GAIN = 8;

export function computeLevels(lumas) {
  const n = lumas.length;
  if (!n) return { lo: 0, gain: 1, mean: 0.5, clipped: 0 };
  const hist = new Uint32Array(256);
  let sum = 0;
  let clippedCount = 0;
  for (let i = 0; i < n; i++) {
    const v = lumas[i] & 255;
    hist[v] += 1;
    sum += v;
    if (v >= 250) clippedCount += 1;
  }
  const lowTarget = Math.floor(n * 0.01);
  const highTarget = Math.floor(n * 0.99);
  let acc = 0;
  let p1 = 0;
  let p99 = 255;
  let foundLow = false;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (!foundLow && acc >= lowTarget) {
      p1 = i;
      foundLow = true;
    }
    if (acc >= highTarget) {
      p99 = i;
      break;
    }
  }
  const loRaw = p1 / 255;
  const hi = p99 / 255;
  const mean = sum / (n * 255);
  const clipped = clippedCount / n;
  if (hi >= 0.65) {
    return { lo: 0, gain: 1, mean, clipped };
  }
  const lo = Math.min(loRaw, hi * 0.5);
  const span = Math.max(hi - lo, 1 / 255);
  const gain = Math.min(MAX_GAIN, Math.max(1, 1 / span));
  return { lo, gain, mean, clipped };
}

export function normalizeFilterOptions(opts = {}) {
  const clamp = (v, lo, hi, fallback) =>
    Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
  return {
    dualPass: Boolean(opts.dualPass),
    cropRatio: clamp(opts.cropRatio, 0.25, 0.9, 0.5),
    unsharp: clamp(opts.unsharp, 0, 2.5, 0),
    gamma: clamp(opts.gamma, 0.4, 2.5, 1),
    contrast: clamp(opts.contrast, 0.5, 2.5, 1),
    outWidth: Number.isFinite(opts.outWidth) && opts.outWidth > 0 ? Math.round(opts.outWidth) : null,
    outHeight: Number.isFinite(opts.outHeight) && opts.outHeight > 0 ? Math.round(opts.outHeight) : null,
  };
}

export function computeUvRect(dualPass, passIndex, isTracking = false, cropRatio = 0.5) {
  if (!dualPass || isTracking || passIndex % 2 === 0) {
    return { ox: 0, oy: 0, sx: 1, sy: 1, cropped: false };
  }
  const offset = (1 - cropRatio) * 0.5;
  return { ox: offset, oy: offset, sx: cropRatio, sy: cropRatio, cropped: true };
}

export function remapCropTransform(modelViewTransform, cropRatio = 0.5) {
  if (!modelViewTransform || !Number.isFinite(cropRatio) || cropRatio <= 0) return null;
  const next = modelViewTransform.map((row) => row.slice());
  next[2][3] = next[2][3] / cropRatio;
  return next;
}

function compileShader(gl, type, src) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const msg = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(msg || 'Shader compile error');
  }
  return shader;
}

function createProgram(gl, vsSrc, fsSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(prog) || 'Program link error');
  }
  return prog;
}

const VS2 = `#version 300 es
in vec2 a_pos;
uniform vec4 u_uvRect;
out vec2 v_uv;
void main() {
  vec2 b = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  v_uv = u_uvRect.xy + b * u_uvRect.zw;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FS2 = `#version 300 es
precision mediump float;
uniform sampler2D u_frame;
uniform vec2 u_texel;
uniform float u_lo;
uniform float u_gain;
uniform float u_sharp;
uniform float u_gamma;
uniform float u_contrast;
in vec2 v_uv;
out vec4 o;
float luma(vec2 uv) {
  return dot(texture(u_frame, uv).rgb, vec3(0.299, 0.587, 0.114));
}
float gauss3x3(vec2 uv) {
  vec2 t = u_texel;
  float c = luma(uv) * 4.0;
  float e = (luma(uv + vec2(t.x, 0.0)) + luma(uv - vec2(t.x, 0.0)) + luma(uv + vec2(0.0, t.y)) + luma(uv - vec2(0.0, t.y))) * 2.0;
  float d = luma(uv + t) + luma(uv - t) + luma(uv + vec2(t.x, -t.y)) + luma(uv + vec2(-t.x, t.y));
  return (c + e + d) * 0.0625;
}
void main() {
  float y = luma(v_uv);
  if (u_gain > 2.0 || u_sharp > 0.001) {
    float b = gauss3x3(v_uv);
    if (u_gain > 2.0) {
      y = mix(y, b, smoothstep(2.0, 4.0, u_gain));
    } else {
      float s = u_sharp * (1.0 - smoothstep(1.5, 2.0, u_gain));
      y = clamp(y + s * (y - b), 0.0, 1.0);
    }
  }
  float v = clamp((y - u_lo) * u_gain, 0.0, 1.0);
  if (abs(u_gamma - 1.0) > 0.001) {
    v = pow(max(v, 0.0), u_gamma);
  }
  if (abs(u_contrast - 1.0) > 0.001) {
    v = clamp((v - 0.5) * u_contrast + 0.5, 0.0, 1.0);
  }
  o = vec4(v, v, v, 1.0);
}`;

const VS1 = `
attribute vec2 a_pos;
uniform vec4 u_uvRect;
varying vec2 v_uv;
void main() {
  vec2 b = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  v_uv = u_uvRect.xy + b * u_uvRect.zw;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FS1 = `
precision mediump float;
uniform sampler2D u_frame;
uniform vec2 u_texel;
uniform float u_lo;
uniform float u_gain;
uniform float u_sharp;
uniform float u_gamma;
uniform float u_contrast;
varying vec2 v_uv;
float luma(vec2 uv) {
  return dot(texture2D(u_frame, uv).rgb, vec3(0.299, 0.587, 0.114));
}
float gauss3x3(vec2 uv) {
  vec2 t = u_texel;
  float c = luma(uv) * 4.0;
  float e = (luma(uv + vec2(t.x, 0.0)) + luma(uv - vec2(t.x, 0.0)) + luma(uv + vec2(0.0, t.y)) + luma(uv - vec2(0.0, t.y))) * 2.0;
  float d = luma(uv + t) + luma(uv - t) + luma(uv + vec2(t.x, -t.y)) + luma(uv + vec2(-t.x, t.y));
  return (c + e + d) * 0.0625;
}
void main() {
  float y = luma(v_uv);
  if (u_gain > 2.0 || u_sharp > 0.001) {
    float b = gauss3x3(v_uv);
    if (u_gain > 2.0) {
      y = mix(y, b, smoothstep(2.0, 4.0, u_gain));
    } else {
      float s = u_sharp * (1.0 - smoothstep(1.5, 2.0, u_gain));
      y = clamp(y + s * (y - b), 0.0, 1.0);
    }
  }
  float v = clamp((y - u_lo) * u_gain, 0.0, 1.0);
  if (abs(u_gamma - 1.0) > 0.001) {
    v = pow(max(v, 0.0), u_gamma);
  }
  if (abs(u_contrast - 1.0) > 0.001) {
    v = clamp((v - 0.5) * u_contrast + 0.5, 0.0, 1.0);
  }
  gl_FragColor = vec4(v, v, v, 1.0);
}`;

export function createFrameFilter(width, height, rawOpts = {}) {
  const opts = normalizeFilterOptions(rawOpts);
  const outW = opts.outWidth ?? width;
  const outH = opts.outHeight ?? height;
  const mustScale = outW !== width || outH !== height;
  const alwaysEnhance =
    opts.unsharp > 0.001 ||
    Math.abs(opts.gamma - 1) > 0.001 ||
    Math.abs(opts.contrast - 1) > 0.001;

  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;

  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = SAMPLE_W;
  sampleCanvas.height = SAMPLE_H;
  const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  const lumas = new Uint8Array(SAMPLE_W * SAMPLE_H);

  let gl = out.getContext('webgl2', { antialias: false, depth: false, stencil: false, alpha: false });
  const isWebGL2 = Boolean(gl);
  if (!gl) {
    gl = out.getContext('webgl', { antialias: false, depth: false, stencil: false, alpha: false });
  }

  let prog = null;
  let tex = null;
  let uUvRect = null;
  let uTexel = null;
  let uLo = null;
  let uGain = null;
  let uSharp = null;
  let uGamma = null;
  let uContrast = null;

  if (gl) {
    prog = createProgram(gl, isWebGL2 ? VS2 : VS1, isWebGL2 ? FS2 : FS1);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    gl.useProgram(prog);
    gl.uniform1i(gl.getUniformLocation(prog, 'u_frame'), 0);
    uUvRect = gl.getUniformLocation(prog, 'u_uvRect');
    uTexel = gl.getUniformLocation(prog, 'u_texel');
    uLo = gl.getUniformLocation(prog, 'u_lo');
    uGain = gl.getUniformLocation(prog, 'u_gain');
    uSharp = gl.getUniformLocation(prog, 'u_sharp');
    uGamma = gl.getUniformLocation(prog, 'u_gamma');
    uContrast = gl.getUniformLocation(prog, 'u_contrast');
    gl.viewport(0, 0, outW, outH);
    gl.uniform2f(uTexel, 1 / width, 1 / height);
    gl.uniform1f(uSharp, opts.unsharp);
    gl.uniform1f(uGamma, opts.gamma);
    gl.uniform1f(uContrast, opts.contrast);
  }

  let frame = 0;
  let initialized = false;
  let lastCropped = false;
  let last = { lo: 0, gain: 1, mean: 0.5, clipped: 0 };

  const updateStats = (input) => {
    sampleCtx.drawImage(input, 0, 0, SAMPLE_W, SAMPLE_H);
    const data = sampleCtx.getImageData(0, 0, SAMPLE_W, SAMPLE_H).data;
    for (let i = 0, p = 0; i < lumas.length; i++, p += 4) {
      lumas[i] = Math.round(0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]);
    }
    const next = computeLevels(lumas);
    if (!initialized) {
      last = next;
      initialized = true;
    } else {
      last = {
        lo: last.lo + EMA_ALPHA * (next.lo - last.lo),
        gain: last.gain + EMA_ALPHA * (next.gain - last.gain),
        mean: last.mean + EMA_ALPHA * (next.mean - last.mean),
        clipped: last.clipped + EMA_ALPHA * (next.clipped - last.clipped),
      };
    }
  };

  return {
    cropRatio: opts.cropRatio,
    lastPassCropped: () => lastCropped,
    process(input, callOpts = {}) {
      if (frame % SAMPLE_INTERVAL === 0) updateStats(input);
      const passIndex = Number.isInteger(callOpts.forcePass) ? callOpts.forcePass : frame;
      const rect = computeUvRect(opts.dualPass, passIndex, Boolean(callOpts.isTracking), opts.cropRatio);
      frame += 1;
      lastCropped = rect.cropped;

      const needsLevels = last.gain > 1.01 || last.lo > 0.005;
      if (!gl || (!mustScale && !rect.cropped && !needsLevels && !alwaysEnhance)) {
        return input;
      }

      gl.useProgram(prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, input);
      gl.uniform4f(uUvRect, rect.ox, rect.oy, rect.sx, rect.sy);
      gl.uniform1f(uLo, last.lo);
      gl.uniform1f(uGain, last.gain);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return out;
    },
    stats: () => ({ ...last }),
  };
}
