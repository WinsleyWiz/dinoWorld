'use strict';
// ============================================================================
// engine.js — renderer, sky, asset loading, noise, geometry helpers, particles, sound
// ============================================================================
const V3 = THREE.Vector3;
const $ = id => document.getElementById(id);
const C = h => new THREE.Color(h).convertSRGBToLinear();
const std = o => new THREE.MeshStandardMaterial(o);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
// Shortest signed difference between two angles
const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };

// Seeded random numbers, so the world is the same on every visit
let seed = 20261229;
function rnd() { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }
const R = (a, b) => a + rnd() * (b - a);
const pick = a => a[Math.floor(rnd() * a.length)];

// Value noise
function hash(x, y, z) { const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return h - Math.floor(h); }
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let xf = x - xi, yf = y - yi, zf = z - zi;
  xf = xf * xf * (3 - 2 * xf); yf = yf * yf * (3 - 2 * yf); zf = zf * zf * (3 - 2 * zf);
  const h = (i, j, k) => hash(xi + i, yi + j, zi + k);
  return lerp(lerp(lerp(h(0,0,0), h(1,0,0), xf), lerp(h(0,1,0), h(1,1,0), xf), yf),
              lerp(lerp(h(0,0,1), h(1,0,1), xf), lerp(h(0,1,1), h(1,1,1), xf), yf), zf);
}
const fbm = (x, y, z) => vnoise(x, y, z) * .6 + vnoise(x * 2.1, y * 2.1, z * 2.1) * .3 + vnoise(x * 4.3, y * 4.3, z * 4.3) * .1;

// ---------------------------------------------------------------- renderer
// `root` is what gets drawn. `scene` holds the land and everything on it, and is slid along each frame so that
// the player stands at its centre; the land is then bent downwards with distance, as on a planet.
const PLANET_R = 3200, CURVE = (1 / (2 * PLANET_R)).toFixed(8);
const root = new THREE.Scene(), scene = new THREE.Group(); root.add(scene);
const BEND = 'mvPosition.y -= dot(mvPosition.xz, mvPosition.xz) * ' + CURVE + ';';
THREE.ShaderChunk.project_vertex = `vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
	mvPosition = instanceMatrix * mvPosition;
#endif
mvPosition = modelMatrix * mvPosition;
${BEND}
mvPosition = viewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;`;
{ const w = THREE.ShaderChunk.worldpos_vertex, w2 = w.replace('worldPosition = modelMatrix * worldPosition;', 'worldPosition = modelMatrix * worldPosition;\n\tworldPosition.y -= dot(worldPosition.xz, worldPosition.xz) * ' + CURVE + ';');
  const sp = THREE.ShaderLib.sprite, s2 = sp.vertexShader.replace('vec4 mvPosition = modelViewMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );', 'vec4 mvPosition = modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ); ' + BEND + ' mvPosition = viewMatrix * mvPosition;');
  if (w2 === w || s2 === sp.vertexShader) console.error('curved-world shader patch did not apply');
  THREE.ShaderChunk.worldpos_vertex = w2; sp.vertexShader = s2; }
const camera = new THREE.PerspectiveCamera(58, 1, 0.4, 5000);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.prepend(renderer.domElement);

const sunDir = new V3().fromArray(ASSET_META.sun).normalize();
const HAZE = new THREE.Color().fromArray(ASSET_META.haze).convertSRGBToLinear();
root.fog = new THREE.Fog(HAZE, 160, 1900);
const sun = new THREE.DirectionalLight(0xfff2dc, 2.3);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -75, right: 75, top: 75, bottom: -75, near: 1, far: 600 });
sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.08;
root.add(sun, sun.target);
root.add(new THREE.HemisphereLight(0xdde8ff, 0x6a6a50, 0.25));
// The shadow box follows a point of interest (the player)
function aimSun(p) { sun.target.position.copy(p); sun.position.copy(p).addScaledVector(sunDir, 300); }

// ---------------------------------------------------------------- assets
const TEX = {};
function loadAssets(done) {
  const names = Object.keys(ASSETS), loader = new THREE.TextureLoader();
  let left = names.length;
  const one = () => { $('loadBar').style.width = (1 - left / names.length) * 100 + '%'; if (--left === 0) done(); };
  for (const n of names) {
    const t = TEX[n] = loader.load(ASSETS[n], one, undefined, one);
    t.anisotropy = 8;
    if (!n.endsWith('_n')) t.encoding = THREE.sRGBEncoding;
    if (n.startsWith('tex_')) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  }
}
function setupSky() {
  const sky = TEX.sky; sky.mapping = THREE.EquirectangularReflectionMapping;
  root.background = sky;
  const pmrem = new THREE.PMREMGenerator(renderer);
  root.environment = pmrem.fromEquirectangular(sky).texture;
  pmrem.dispose();
}
// A copy of a tiling texture with its own repeat
function tiled(name, rx, ry) { const t = TEX[name].clone(); t.repeat.set(rx, ry === undefined ? rx : ry); t.needsUpdate = true; return t; }

function canvasTex(size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding; t.anisotropy = 8;
  return t;
}
const glowTex = canvasTex(64, (g, s) => {
  const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.4, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, s, s);
});
const glowSprite = (color, size) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, blending: THREE.AdditiveBlending, depthWrite: false })); s.scale.setScalar(size); return s; };
const waterNormal = (() => {
  const s = 256, c = document.createElement('canvas'); c.width = c.height = s;
  const g = c.getContext('2d'), img = g.createImageData(s, s), TAU = Math.PI * 2;
  const hgt = (x, y) => { const u = x / s * TAU, v = y / s * TAU; return Math.sin(u * 3 + Math.sin(v * 2) * 1.5) + Math.sin(v * 5 + Math.sin(u * 3)) * .6 + Math.sin((u + v) * 7) * .3 + Math.sin(u * 13 - v * 11) * .15; };
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const n = new V3(hgt(x - 1, y) - hgt(x + 1, y), hgt(x, y - 1) - hgt(x, y + 1), .8).normalize(), i = (y * s + x) * 4;
    img.data[i] = (n.x * .5 + .5) * 255; img.data[i + 1] = (n.y * .5 + .5) * 255; img.data[i + 2] = (n.z * .5 + .5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(60, 60);
  return t;
})();

// ---------------------------------------------------------------- geometry helpers
// Push vertices in and out from the centre, for lumpy natural shapes
function displace(g, amp, f) {
  const p = g.attributes.position, v = new V3(), s = R(0, 99);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const d = (fbm(v.x * f + s, v.y * f, v.z * f) - .5) * 2 * amp;
    v.multiplyScalar(1 + d / (v.length() || 1));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}
// Join several placed geometries into one (one draw call per material)
function merge(parts) {
  const pos = [], nor = [], uv = [], v = new V3(), nm = new THREE.Matrix3();
  for (const { geo, matrix } of parts) {
    const g = geo.index ? geo.toNonIndexed() : geo, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
    if (matrix) nm.getNormalMatrix(matrix);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i); if (matrix) v.applyMatrix4(matrix); pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(N, i); if (matrix) v.applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z);
      uv.push(U ? U.getX(i) : 0, U ? U.getY(i) : 0);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}
const at = (x, y, z, ry = 0, rx = 0, rz = 0) => new THREE.Matrix4().compose(new V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new V3(1, 1, 1));
// A box whose texture repeats every `tile` metres on every face
function boxUV(w, h, d, tile = 2) {
  const g = new THREE.BoxGeometry(w, h, d), u = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) { const k = f * 4 + i; u.setXY(k, u.getX(k) * dims[f][0] / tile, u.getY(k) * dims[f][1] / tile); }
  return g;
}
const flat = geo => { const g = geo.toNonIndexed(); g.computeVertexNormals(); return g; };
// A smooth skin stretched over a spine. cp rows are [y, z, halfWidth, halfHeight], running from +z to -z.
function loft(cp, seg = 20, n = 40) {
  const spine = new THREE.CatmullRomCurve3(cp.map(p => new V3(0, p[0], p[1])));
  const radii = new THREE.CatmullRomCurve3(cp.map(p => new V3(p[2], p[3], 0)));
  const pos = [], uv = [], idx = [], tops = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, c = spine.getPoint(t), r = radii.getPoint(t), tg = spine.getTangent(t);
    const rx = Math.max(r.x, .004), ry = Math.max(r.y, .004), ny = -tg.z, nz = tg.y;
    tops.push([c.y + ry * ny, c.z + ry * nz]);
    for (let j = 0; j <= seg; j++) {
      const a = j / seg * Math.PI * 2;
      pos.push(Math.cos(a) * rx, c.y + Math.sin(a) * ry * ny, c.z + Math.sin(a) * ry * nz);
      uv.push(j / seg, t);
    }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < seg; j++) { const a = i * (seg + 1) + j, b = a + seg + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const N = g.attributes.normal;                 // hide the seam where the ring closes
  for (let i = 0; i <= n; i++) {
    const a = i * (seg + 1), b = a + seg;
    const x = N.getX(a) + N.getX(b), y = N.getY(a) + N.getY(b), z = N.getZ(a) + N.getZ(b), l = Math.hypot(x, y, z) || 1;
    N.setXYZ(a, x / l, y / l, z / l); N.setXYZ(b, x / l, y / l, z / l);
  }
  g.userData.top = t => tops[Math.round(t * n)];
  return g;
}

// ---------------------------------------------------------------- particles (fire, smoke, dust)
class Puffs {
  constructor(n, blending) {
    this.n = n; this.live = [];
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 4); this.size = new Float32Array(n);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('pcol', new THREE.BufferAttribute(this.col, 4));
    this.geo.setAttribute('psize', new THREE.BufferAttribute(this.size, 1));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending, uniforms: { scale: { value: 600 } },
      vertexShader: 'attribute vec4 pcol; attribute float psize; varying vec4 vc; uniform float scale; void main(){ vc = pcol; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = psize * scale / -mv.z; gl_Position = projectionMatrix * mv; }'.replace('vec4 mv = modelViewMatrix * vec4(position, 1.0);', 'vec4 mvPosition = modelMatrix * vec4(position, 1.0); ' + BEND + ' vec4 mv = viewMatrix * mvPosition;'),
      fragmentShader: 'varying vec4 vc; void main(){ float d = length(gl_PointCoord - .5) * 2.; float a = smoothstep(1., 0., d); gl_FragColor = vec4(vc.rgb, vc.a * a * a); }'
    });
    const pts = new THREE.Points(this.geo, this.mat); pts.frustumCulled = false; pts.renderOrder = 5; scene.add(pts);
  }
  emit(x, y, z, o) { if (this.live.length < this.n) this.live.push(Object.assign({ x, y, z, t: 0, vx: 0, vy: 0, vz: 0, life: 1, s0: 1, s1: 2, c0: [1, 1, 1], c1: [1, 1, 1], a: 1 }, o)); }
  update(dt) {
    const a = this.live; let k = 0;
    for (let i = 0; i < a.length; i++) {
      const p = a[i]; p.t += dt; if (p.t >= p.life) continue;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const u = p.t / p.life;
      this.pos[k * 3] = p.x; this.pos[k * 3 + 1] = p.y; this.pos[k * 3 + 2] = p.z;
      for (let c = 0; c < 3; c++) this.col[k * 4 + c] = p.c0[c] + (p.c1[c] - p.c0[c]) * u;
      this.col[k * 4 + 3] = p.a * (1 - u) * Math.min(1, u * 8);
      this.size[k] = p.s0 + (p.s1 - p.s0) * u;
      a[k++] = p;
    }
    a.length = k; this.geo.setDrawRange(0, k);
    for (const n of ['position', 'pcol', 'psize']) this.geo.attributes[n].needsUpdate = true;
  }
}
const flames = new Puffs(1800, THREE.AdditiveBlending), smoke = new Puffs(900, THREE.NormalBlending);
const FIRE0 = [1, .9, .45], FIRE1 = [.9, .12, 0];
const J = (a, b) => a + Math.random() * (b - a);          // unseeded jitter for effects
function burst(x, y, z, n, c0, c1, spread = 4) { for (let i = 0; i < n; i++) flames.emit(x, y, z, { vx: J(-spread, spread), vy: J(0, spread * 1.4), vz: J(-spread, spread), life: J(.3, .7), s0: .5, s1: .1, c0, c1 }); }
function dustCloud(x, y, z, n) { for (let i = 0; i < n; i++) smoke.emit(x + J(-.6, .6), y + J(0, .8), z + J(-.6, .6), { vx: J(-2, 2), vy: J(.5, 3), vz: J(-2, 2), life: J(.5, 1), s0: .6, s1: 2.6, c0: [.6, .5, .38], c1: [.7, .62, .5], a: .5 }); }

// ---------------------------------------------------------------- sound
let AC;
function startAudio() { try { AC = AC || new (window.AudioContext || window.webkitAudioContext)(); AC.resume(); } catch (e) {} }
function tone(f0, f1, d, type = 'sine', vol = .15, delay = 0) {
  if (!AC) return;
  const o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime + delay;
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + d);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + d);
  o.connect(g).connect(AC.destination); o.start(t); o.stop(t + d);
}
function hiss(d, vol, freq) {
  if (!AC) return;
  const n = Math.floor(AC.sampleRate * d), buf = AC.createBuffer(1, n, AC.sampleRate), a = buf.getChannelData(0);
  for (let i = 0; i < n; i++) a[i] = Math.random() * 2 - 1;
  const s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain(), t = AC.currentTime;
  s.buffer = buf; f.type = 'lowpass'; f.frequency.value = freq;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + d);
  s.connect(f).connect(g).connect(AC.destination); s.start();
}
const sfx = {
  jump: () => tone(260, 620, .22, 'triangle'), chomp: () => tone(520, 880, .09, 'square', .07),
  hit: () => { tone(180, 50, .4, 'sawtooth', .2); hiss(.3, .2, 500); },
  fire: () => hiss(1, .35, 1100), burn: () => hiss(.4, .2, 2500),
  rocket: () => { hiss(2.5, .3, 700); tone(120, 520, 1.2, 'sawtooth', .07); },
  roar: () => { tone(170, 55, .9, 'sawtooth', .22); hiss(.9, .22, 400); },
  ring: () => tone(700, 1100, .15, 'triangle', .12),
  win: () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, f, .25, 'triangle', .14, i * .13)); },
  fail: () => { tone(300, 150, .5, 'sawtooth', .12); }
};
