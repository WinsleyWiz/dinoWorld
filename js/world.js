'use strict';
// ============================================================================
// world.js — the home valley, the places and their buildings, and the patch of land laid out round the player
// ============================================================================
const SIZE = 1200, HALF = SIZE / 2, GRID = 384, CELL = SIZE / GRID;      // the home valley, in its own flat coordinates
const LAKE = { x: -230, z: 140 }, VOLCANO = { x: 350, z: -320 }, PEAK = { x: -340, z: -340 };
// Every place has: dir (where on the planet), y (height of its levelled plot), node (its buildings),
// and x, z (where it lies on the current chart, refreshed whenever the chart moves).
const PLACES = [
  { id: 'nest', name: 'Dino Nest', x: 0, z: 40 },
  { id: 'lake', name: 'Lakeside Village', x: -140, z: 108 },
  { id: 'beach', name: 'Sandy Beach', x: -212, z: 220, y: 1.6 },
  { id: 'camp', name: 'Pinewood Camp', x: 215, z: 190 },
  { id: 'stones', name: 'Stone Circle', x: 130, z: -125 },
  { id: 'tower', name: 'Old Tower', x: -250, z: -130 },
  { id: 'peak', name: 'Frost Peak', x: -340, z: -340 },
  { id: 'gate', name: 'Volcano Gate', x: 262, z: -225 }
];
const placeById = id => PLACES.find(p => p.id === id);
const HOME_ROADS = [['nest', 'lake'], ['nest', 'stones'], ['nest', 'camp'], ['lake', 'beach'], ['beach', 'camp'], ['lake', 'tower'], ['tower', 'peak'], ['tower', 'stones'], ['stones', 'gate'], ['gate', 'camp']];
const features = [];                             // other things fixed to the planet (the lava), laid out like places

// ---------------------------------------------------------------- the home valley
const heights = new Float32Array((GRID + 1) * (GRID + 1));
function rawH(x, z) {
  let h = 13 + (fbm(x * .004, 1.3, z * .004) - .5) * 34 + (fbm(x * .016, 5.1, z * .016) - .5) * 7;
  h -= 26 * Math.exp(-((Math.hypot(x - LAKE.x, z - LAKE.z) / 78) ** 2));   // lake basin
  const dv = Math.hypot(x - VOLCANO.x, z - VOLCANO.z);
  h += 125 * Math.max(0, 1 - dv / 175) ** 1.25;
  if (dv < 28) h -= (1 - dv / 28) ** 2 * 30;                      // crater
  h += 95 * Math.max(0, 1 - Math.hypot(x - PEAK.x, z - PEAK.z) / 190) ** 1.5;
  return h;
}
function homeH(x, z) {
  const fx = clamp((x + HALF) / CELL, 0, GRID - .001), fz = clamp((z + HALF) / CELL, 0, GRID - .001);
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * (GRID + 1) + i;
  return lerp(lerp(heights[k], heights[k + 1], u), lerp(heights[k + GRID + 1], heights[k + GRID + 2], u), v);
}
function tangentEast(dir) { const e = new V3().crossVectors(new V3(0, 1, 0), dir); if (e.lengthSq() < 1e-6) e.set(1, 0, 0); return e.normalize(); }
function buildHome() {
  for (const p of PLACES) { p.home = true; if (p.y === undefined) p.y = Math.max(2, rawH(p.x, p.z)); }
  const shaped = (x, z) => { let h = rawH(x, z); for (const p of PLACES) { const d = Math.hypot(x - p.x, z - p.z); if (d < 46) h = lerp(p.y, h, smooth(20, 46, d)); } return h; };
  for (let j = 0; j <= GRID; j++) for (let i = 0; i <= GRID; i++) heights[j * (GRID + 1) + i] = shaped(-HALF + i * CELL, -HALF + j * CELL);
  // Road centre lines: gentle curves between places
  const paths = [];
  for (const [ia, ib] of HOME_ROADS) {
    const a = placeById(ia), b = placeById(ib), dx = b.x - a.x, dz = b.z - a.z;
    const mid = t => new V3(a.x + dx * t - dz * R(-.13, .13), 0, a.z + dz * t + dx * R(-.13, .13));
    const curve = new THREE.CatmullRomCurve3([new V3(a.x, 0, a.z), mid(.33), mid(.66), new V3(b.x, 0, b.z)]);
    const pts = curve.getSpacedPoints(Math.ceil(curve.getLength() / 2)), ty = pts.map(p => Math.max(1.3, homeH(p.x, p.z)));
    gradeRoad(ty);
    paths.push({ a: ia, b: ib, pts, ty, len: curve.getLength() });
  }
  // Level the land across each road
  const w = new Float32Array(heights.length), y = new Float32Array(heights.length);
  for (const path of paths) path.pts.forEach((p, n) => {
    const ci = Math.round((p.x + HALF) / CELL), cj = Math.round((p.z + HALF) / CELL);
    for (let j = cj - 4; j <= cj + 4; j++) for (let i = ci - 4; i <= ci + 4; i++) {
      if (i < 0 || j < 0 || i > GRID || j > GRID) continue;
      const d = Math.hypot(-HALF + i * CELL - p.x, -HALF + j * CELL - p.z), ww = 1 - smooth(4, 11, d), k = j * (GRID + 1) + i;
      if (ww > w[k]) { w[k] = ww; y[k] = path.ty[n]; }
    }
  });
  for (let k = 0; k < heights.length; k++) if (w[k] > 0) heights[k] = lerp(heights[k], y[k], w[k]);
  for (const path of paths) fileRoad({ a: path.a, b: path.b, pts: path.pts.map(p => HOME.toDir(p.x, p.z, new V3())), ty: path.ty, len: path.len });
  for (const p of PLACES) { p.dir = HOME.toDir(p.x, p.z, new V3()); p.dirX = HOME.toDir(p.x + 10, p.z, new V3()); }
}

// ---------------------------------------------------------------- places beyond the valley, and the roads between them
const NAME_A = { desert: ['Dusty', 'Amber', 'Sunbaked', 'Golden', 'Dry'], snow: ['Frosty', 'Icy', 'Snowy', 'Shiver', 'White'], jungle: ['Fern', 'Mossy', 'Jade', 'Tangle', 'Steamy'], green: ['Willow', 'Honey', 'Thunder', 'Misty', 'Boulder', 'Copper', 'Echo', 'Clover'] };
const NAME_B = { village: ['Village', 'Crossing', 'Rest', 'Market'], camp: ['Camp', 'Lodge', 'Hollow'], stones: ['Stones', 'Circle'], tower: ['Tower', 'Lookout'], gate: ['Gate', 'Pass'] };
function makeFarPlaces() {
  const L = {}, L2 = {}, t = new V3(), names = new Set();
  const order = [...Array(170).keys()]; for (let i = 169; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }   // spread evenly, taken in a shuffled order
  for (let q = 0, n = 0; q < 170 && n < 40; q++) {
    const i = order[q], yy = 1 - 2 * (i + .5) / 170, r = Math.sqrt(1 - yy * yy), a = i * 2.399963, dir = new V3(Math.cos(a) * r, yy, Math.sin(a) * r);
    if (arc(dir, HOME.o) < 850) continue;
    landAt(dir, L, true); if (L.h < 4 || L.h > 55) continue;
    const ex = tangentEast(dir), ez = new V3().crossVectors(ex, dir);
    let rough = 0;
    for (const [u, v] of [[30, 0], [-30, 0], [0, 30], [0, -30]]) { t.copy(dir).addScaledVector(ex, u / PLANET_R).addScaledVector(ez, v / PLANET_R).normalize(); rough = Math.max(rough, Math.abs(landAt(t, L2, true).h - L.h)); }
    if (rough > 9 || PLACES.some(p => arc(p.dir, dir) < 650)) continue;
    const biome = L.desert > .5 ? 'desert' : L.snow > .5 ? 'snow' : L.jungle > .5 ? 'jungle' : 'green', kind = ['village', 'camp', 'stones', 'village', 'tower', 'camp', 'gate'][n % 7];
    let name; do { name = pick(NAME_A[biome]) + ' ' + pick(NAME_B[kind]); } while (names.has(name) && names.size < 60); names.add(name);
    const p = { id: 'f' + n, name, dir, dirX: dir.clone().addScaledVector(ex, 10 / PLANET_R).normalize(), y: Math.max(2.5, L.h), biome, kind };
    PLACES.push(p); farPlaces.push(p); n++;
  }
}
function makeRoad(a, b) {
  const dist = arc(a.dir, b.dir), n = Math.ceil(dist / 4), om = dist / PLANET_R, so = Math.sin(om), L = {};
  const side = new V3().crossVectors(a.dir, b.dir).normalize(), bend = dist * R(-.1, .1) / PLANET_R, pts = [], ty = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, d = a.dir.clone().multiplyScalar(Math.sin((1 - t) * om) / so).addScaledVector(b.dir, Math.sin(t * om) / so).addScaledVector(side, bend * Math.sin(Math.PI * t)).normalize();
    pts.push(d); ty.push(Math.max(1.3, landAt(d, L).h));
  }
  ty[0] = a.y; ty[n] = b.y; gradeRoad(ty);
  fileRoad({ a: a.id, b: b.id, pts, ty, len: dist });
}
function linkPlaces() {
  const far = PLACES.filter(p => !p.home), seen = new Set(), nearest = p => far.filter(q => q !== p).sort((u, v) => arc(p.dir, u.dir) - arc(p.dir, v.dir));
  const link = (a, b) => { const k = [a.id, b.id].sort().join('|'); if (!seen.has(k)) { seen.add(k); makeRoad(a, b); } };
  for (const p of far) for (const q of nearest(p).slice(0, 2)) if (arc(p.dir, q.dir) < 2800) link(p, q);
  for (const id of ['camp', 'gate', 'peak', 'beach']) { const p = placeById(id); link(p, nearest(p)[0]); }   // the valley's ways out
}

// ---------------------------------------------------------------- buildings and landmarks
let MATS;
function makeMats() {
  MATS = {
    plaster: std({ map: tiled('tex_white_plaster_02', 1), roughness: .9, envMapIntensity: .5 }),
    planks: std({ map: tiled('tex_weathered_brown_planks', 1), normalMap: tiled('tex_weathered_brown_planks_n', 1), roughness: .85, envMapIntensity: .5 }),
    stone: std({ map: tiled('tex_castle_wall_slates', 1), normalMap: tiled('tex_castle_wall_slates_n', 1), roughness: .9, envMapIntensity: .5 }),
    tiles: std({ map: tiled('tex_clay_roof_tiles_02', 1), normalMap: tiled('tex_clay_roof_tiles_02_n', 1), roughness: .8, envMapIntensity: .5 }),
    thatch: std({ map: tiled('tex_thatch_roof_angled', 1), roughness: 1, envMapIntensity: .4 }),
    bark: std({ map: tiled('tex_bark_brown_02', 2, 1), normalMap: tiled('tex_bark_brown_02_n', 2, 1), roughness: .95, envMapIntensity: .4 }),
    rock: std({ map: tiled('tex_rock_face_03', 1), normalMap: tiled('tex_rock_face_03_n', 1), roughness: .9, envMapIntensity: .5 }),
    glass: std({ color: C('#ffd27a'), emissive: C('#7a5a20'), roughness: .2 }),
    dark: std({ color: C('#2b1d12'), roughness: .8 }),
    egg: std({ color: C('#efe6cf'), map: tiled('tex_white_plaster_02', 1), roughness: .6 }),
    flag: std({ color: C('#c8281e'), side: THREE.DoubleSide, roughness: .8 })
  };
}
function solid(parent, parts, mat) { const m = new THREE.Mesh(merge(parts), mat); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; parent.add(m); return m; }
// Stand something in a place, at an offset from its centre; r makes it solid
function putIn(node, obj, dx, dz, ry = 0, r = 0, dy = 0) { obj.position.set(dx, dy, dz); obj.rotation.y = ry; node.add(obj); if (r) node.userData.solid.push({ dx, dz, r }); return obj; }
function cottage(style) {
  const g = new THREE.Group(), w = R(6, 8), d = R(5, 6.5), h = R(3, 3.6), rh = R(2.6, 3.4);
  solid(g, [{ geo: boxUV(w, h, d, 3), matrix: at(0, h / 2, 0) }], style === 'camp' ? MATS.planks : MATS.plaster);
  solid(g, [{ geo: boxUV(w + .3, .9, d + .3, 2.5), matrix: at(0, .45, 0) }, { geo: boxUV(.8, rh + 1.2, .8, 2.5), matrix: at(w * .28, h + rh * .55, 0) }], MATS.stone);
  const beams = [], panes = [[w * .22, d / 2 + .05, 0], [w / 2 + .05, 0, Math.PI / 2], [-w / 2 - .05, 0, Math.PI / 2]];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) beams.push({ geo: boxUV(.25, h, .25, 2), matrix: at(sx * w / 2, h / 2, sz * d / 2) });
  beams.push({ geo: boxUV(w + .15, .22, d + .15, 2), matrix: at(0, h - .11, 0) }, { geo: boxUV(1.1, 2, .14, 2), matrix: at(-w * .2, 1, d / 2 + .04) });
  for (const [x, z, ry] of panes) beams.push({ geo: boxUV(1.25, 1.25, .12, 2), matrix: at(x, h * .56, z, ry) });
  solid(g, beams, MATS.planks);
  solid(g, panes.map(([x, z, ry]) => ({ geo: new THREE.BoxGeometry(.95, .95, .18), matrix: at(x, h * .56, z, ry) })), MATS.glass);
  // Pitched roof: a triangular prism, textured across its slopes
  const roof = flat(new THREE.CylinderGeometry(1, 1, w + 1.1, 3)); roof.rotateY(Math.PI / 2); roof.rotateZ(Math.PI / 2); roof.scale(1, rh / 1.5, (d / 2 + .6) / .866);
  const ru = roof.attributes.uv, rp = roof.attributes.position; for (let i = 0; i < ru.count; i++) ru.setXY(i, rp.getX(i) / 3, rp.getY(i) / 2.2 + Math.abs(rp.getZ(i)) / 4);
  solid(g, [{ geo: roof, matrix: at(0, h + rh / 3, 0) }], style === 'camp' ? MATS.thatch : MATS.tiles);
  const chimney = new THREE.Object3D(); chimney.position.set(w * .28, h + rh + 1.4, 0); g.add(chimney); g.userData.chimney = chimney;
  return g;
}
function addCottage(node, style, dx, dz, ry) { const c = putIn(node, cottage(style), dx, dz, ry, 4.6); node.userData.smokes.push(c.userData.chimney); }
function hamlet(node, n, style, radius) {
  for (let i = 0; i < n; i++) { const a = i / n * 6.283 + R(-.25, .25) + .5, d = radius + R(-2, 4); addCottage(node, style, Math.cos(a) * d, Math.sin(a) * d, -a - Math.PI / 2 + R(-.3, .3)); }
}
function well(node, dx, dz) {
  const g = new THREE.Group();
  solid(g, [{ geo: new THREE.CylinderGeometry(1.3, 1.4, 1.1, 14), matrix: at(0, .55, 0) }], MATS.stone);
  solid(g, [{ geo: boxUV(.2, 2.6, .2), matrix: at(-1.1, 1.8, 0) }, { geo: boxUV(.2, 2.6, .2), matrix: at(1.1, 1.8, 0) }, { geo: boxUV(3, .15, 1.8), matrix: at(0, 3.2, 0) }], MATS.planks);
  putIn(node, g, dx, dz, .4, 1.6);
}
function logPile(node, dx, dz, n, ry) {
  const g = new THREE.Group(), parts = [];
  for (let i = 0; i < n; i++) parts.push({ geo: new THREE.CylinderGeometry(.35, .38, 3.4, 10), matrix: at((i % 3 - 1) * .75 + (i > 2 ? .37 : 0), .36 + (i > 2 ? .62 : 0), 0, 0, Math.PI / 2) });
  solid(g, parts, MATS.bark); putIn(node, g, dx, dz, ry, 1.8);
}
function stoneRing(node) {
  for (let i = 0; i < 11; i++) {
    const a = i / 11 * 6.283, s = R(3.4, 5.2), m = new THREE.Mesh(displace(new THREE.BoxGeometry(1.6, s, 1.1, 4, 8, 3), .18, .9), MATS.rock);
    m.castShadow = m.receiveShadow = true; putIn(node, m, Math.cos(a) * 14, Math.sin(a) * 14, -a + R(-.2, .2), 1.2, s / 2 - .3).rotation.z = R(-.08, .08);
  }
  const altar = new THREE.Mesh(displace(new THREE.BoxGeometry(3.4, 1.1, 1.8, 6, 3, 4), .12, .8), MATS.rock); altar.castShadow = altar.receiveShadow = true; putIn(node, altar, 6, -5, .3, 2, .4);
}
function tower(node, dx, dz) {
  const g = new THREE.Group(), cren = [];
  const body = new THREE.CylinderGeometry(4, 4.6, 17, 24, 1), bu = body.attributes.uv; for (let i = 0; i < bu.count; i++) bu.setXY(i, bu.getX(i) * 9, bu.getY(i) * 6);
  for (let i = 0; i < 10; i++) { const a = i / 10 * 6.283; cren.push({ geo: boxUV(1.3, 1.3, .8, 2.5), matrix: at(Math.cos(a) * 4, 17.6, Math.sin(a) * 4, -a + Math.PI / 2) }); }
  for (const [x, z, l, ry] of [[9, 3, 9, .3], [-8, -6, 7, 1.2], [3, -11, 6, 2.4]]) cren.push({ geo: boxUV(l, R(1.6, 3), 1, 2.5), matrix: at(x, 1, z, ry) });
  solid(g, [{ geo: body, matrix: at(0, 8.5, 0) }, ...cren], MATS.stone);
  const cone = new THREE.ConeGeometry(4.5, 5, 24), cu = cone.attributes.uv; for (let i = 0; i < cu.count; i++) cu.setXY(i, cu.getX(i) * 8, cu.getY(i) * 2.5);
  solid(g, [{ geo: cone, matrix: at(0, 20.6, 0) }], MATS.tiles);
  solid(g, [{ geo: new THREE.BoxGeometry(1.4, 2.6, .3), matrix: at(0, 1.3, 4.5) }], MATS.dark);
  putIn(node, g, dx, dz, .5, 5.2); node.userData.solid.push({ dx: dx + 7, dz: dz + 6, r: 2.5 });
}
function gateArch(node, dx, dz, a) {
  const g = new THREE.Group();
  solid(g, [{ geo: new THREE.CylinderGeometry(.45, .58, 8, 10), matrix: at(-7, 4, 0) }, { geo: new THREE.CylinderGeometry(.45, .58, 8, 10), matrix: at(7, 4, 0) }, { geo: new THREE.CylinderGeometry(.38, .38, 16, 10), matrix: at(0, 7.6, 0, 0, 0, Math.PI / 2) }], MATS.bark);
  solid(g, [{ geo: boxUV(3.6, 2, .22, 2), matrix: at(0, 6.2, 0) }], MATS.planks);
  for (const s of [-1, 1]) {
    const f = glowSprite(0xffa030, 2); f.position.set(s * 6.1, 4.4, .4); g.add(f);
    const torch = new THREE.Object3D(); torch.position.set(s * 6.1, 4.3, .4); g.add(torch); node.userData.torches.push(torch);
    node.userData.solid.push({ dx: dx + Math.cos(a) * 7 * s, dz: dz - Math.sin(a) * 7 * s, r: .8 });
  }
  putIn(node, g, dx, dz, a);
}
function newNode() { const n = new THREE.Group(); n.userData = { solid: [], smokes: [], torches: [] }; n.visible = false; scene.add(n); return n; }
function buildPlaces() {
  makeMats();
  for (const p of PLACES) {
    const node = p.node = newNode();
    if (p.id === 'nest') {                        // a ring of logs round three eggs
      const g = new THREE.Group(), logs = [];
      for (let i = 0; i < 16; i++) { const a = i / 16 * 6.283; logs.push({ geo: new THREE.CylinderGeometry(.3, .34, 2.1, 8), matrix: at(Math.cos(a) * 4.2, .35 + (i % 2) * .3, Math.sin(a) * 4.2, -a, Math.PI / 2 + R(-.15, .15)) }); }
      solid(g, logs, MATS.bark); solid(g, [{ geo: new THREE.CylinderGeometry(3.9, 3.9, .3, 24), matrix: at(0, .15, 0) }], MATS.thatch);
      for (const [x, z] of [[-.7, .2], [.7, .4], [0, -.7]]) { const e = new THREE.Mesh(new THREE.SphereGeometry(.55, 16, 12), MATS.egg); e.scale.y = 1.3; e.position.set(x, .9, z); e.castShadow = true; g.add(e); }
      putIn(node, g, -12, -6, 0, 4.6);
    } else if (p.id === 'lake') { hamlet(node, 6, 'village', 19); well(node, 8, 6); }
    else if (p.id === 'camp') { hamlet(node, 5, 'camp', 18); logPile(node, 9, -3, 5, .4); logPile(node, -6, 10, 5, 1.9); logPile(node, -10, -8, 3, 2.6); }
    else if (p.id === 'beach') {                  // a jetty out into the lake, and a boat hut
      const a = Math.atan2(LAKE.z - p.z, LAKE.x - p.x), g = new THREE.Group(), posts = [];
      solid(g, [{ geo: boxUV(46, .25, 3.2, 2), matrix: at(23, 0, 0) }], MATS.planks);
      for (let i = 0; i < 8; i++) for (const s of [-1, 1]) posts.push({ geo: new THREE.CylinderGeometry(.18, .18, 5, 8), matrix: at(3 + i * 6, -2, s * 1.4) });
      solid(g, posts, MATS.bark); putIn(node, g, Math.cos(a) * 12, Math.sin(a) * 12, -a, 0, 1.9 - p.y);
      addCottage(node, 'camp', 16, 12, 2.4);
    } else if (p.id === 'stones') stoneRing(node);
    else if (p.id === 'tower') tower(node, -12, -8);
    else if (p.id === 'peak') {                   // a cairn and a flag
      const g = new THREE.Group(), stones = [];
      for (let i = 0; i < 9; i++) stones.push({ geo: displace(new THREE.SphereGeometry(1.2 - i * .1, 10, 8), .2, 1.2), matrix: at(R(-.3, .3), .6 + i * .55, R(-.3, .3), R(0, 6)) });
      solid(g, stones, MATS.rock); solid(g, [{ geo: new THREE.CylinderGeometry(.07, .07, 7, 6), matrix: at(0, 6, 0) }], MATS.dark);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.4, 8, 1), MATS.flag); flag.position.set(1.25, 8.6, 0); g.add(flag); features.flag = flag;
      putIn(node, g, 9, 4, 0, 1.8);
    } else if (p.id === 'gate') {
      const a = Math.atan2(VOLCANO.x - p.x, VOLCANO.z - p.z); gateArch(node, Math.sin(a) * 16, Math.cos(a) * 16, a);
      addCottage(node, 'camp', -14, 10, 1); addCottage(node, 'camp', 12, 14, -1.2);
    } else {                                      // places beyond the valley
      const style = p.biome === 'snow' || p.biome === 'jungle' ? 'camp' : 'village';
      if (p.kind === 'village') { hamlet(node, 5, style, 18); well(node, 8, 6); }
      else if (p.kind === 'camp') { hamlet(node, 4, 'camp', 17); logPile(node, 9, -3, 5, .4); logPile(node, -7, 9, 4, 1.9); }
      else if (p.kind === 'stones') stoneRing(node);
      else if (p.kind === 'tower') { tower(node, -12, -8); addCottage(node, style, 13, 9, -2.2); }
      else { const a = R(0, 6.28); gateArch(node, Math.sin(a) * 15, Math.cos(a) * 15, a); addCottage(node, style, -14, 10, 1); addCottage(node, style, 12, 14, -1.2); }
    }
    // A beacon of light at every place, visible from far off
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(.8, .8, 120, 14, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd040, transparent: true, opacity: .14, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    beam.position.y = 60; node.add(beam);
    const ringM = new THREE.Mesh(new THREE.TorusGeometry(3.4, .22, 8, 36), new THREE.MeshBasicMaterial({ color: 0xffd040 })); ringM.rotation.x = Math.PI / 2; ringM.position.y = .35; node.add(ringM);
    p.beam = beam; p.ring = ringM;
  }
  // Lava in the crater
  const lavaY = homeH(VOLCANO.x, VOLCANO.z) + 2.2, node = newNode();
  const lava = new THREE.Mesh(new THREE.CircleGeometry(17, 28), new THREE.MeshBasicMaterial({ color: 0xff5a10, fog: false })); lava.rotation.x = -Math.PI / 2; node.add(lava);
  const glow = glowSprite(0xff6a20, 90); glow.position.y = 8; node.add(glow);
  Object.assign(VOLCANO, { dir: HOME.toDir(VOLCANO.x, VOLCANO.z, new V3()), dirX: HOME.toDir(VOLCANO.x + 10, VOLCANO.z, new V3()), y: lavaY, lavaY, glow, node });
  features.push(VOLCANO);
}

// ---------------------------------------------------------------- the home valley's own trees and rocks
const TREE_KINDS = ['broadA', 'broadB', 'firA', 'firB', 'pineA', 'pineB'];
const homeTrees = [], homeRocks = [];
function plantHome() {
  const v = new V3(), near = (x, z, r) => PLACES.some(p => p.home && Math.hypot(x - p.x, z - p.z) < r);
  const slope = (x, z) => Math.hypot(homeH(x + 1.6, z) - homeH(x - 1.6, z), homeH(x, z + 1.6) - homeH(x, z - 1.6)) / 3.2;
  for (let n = 0; n < 26000; n++) {
    const x = R(-592, 592), z = R(-592, 592), h = homeH(x, z);
    if (Math.hypot(x, z) > 585 || h < 1.4 || h > 100 || slope(x, z) > .85 || near(x, z, 33) || roadNear(HOME.toDir(x, z, v)) < 8) continue;
    if (rnd() > smooth(.4, .58, fbm(x * .007, 2.2, z * .007)) * .92 + .05) continue;
    const conifer = h > 42 || fbm(x * .004, 8, z * .004) > .52, c = R(.72, 1.05);
    homeTrees.push({ id: 'h' + n, dir: v.clone(), s: R(.75, 1.35), kind: conifer ? pick(['firA', 'firB', 'pineA', 'pineB', 'pineB']) : pick(['broadA', 'broadB', 'broadA', 'broadB', 'firA']), base: [c, c * R(.95, 1.05), c * .92] });
  }
  for (let i = 0; i < 450; i++) {
    let x, z, h, tries = 0;
    do { x = R(-560, 560); z = R(-560, 560); h = homeH(x, z); } while ((h < .5 || near(x, z, 30) || roadNear(HOME.toDir(x, z, v)) < 9) && ++tries < 20);
    homeRocks.push({ dir: HOME.toDir(x, z, new V3()), s: R(.4, 2.4) * (slope(x, z) > .4 ? 1.5 : 1), v: i % 3, rot: [R(0, 6), R(0, 6), R(0, 6)], sq: [R(.8, 1.3), R(.6, 1), R(.8, 1.3)] });
  }
}

// ---------------------------------------------------------------- the patch of land round the player
// Heights are held on a square grid that is fine near the middle and coarse far out.
const PATCH = 1300, PG = 176, PA = .22, gx = new Float32Array(PG + 1);
for (let i = 0; i <= PG; i++) { const u = -1 + 2 * i / PG; gx[i] = PATCH * (PA * u + (1 - PA) * u * u * u); }
function gridCell(x) {
  const t = clamp(x / PATCH, -1, 1); let u = t;
  for (let k = 0; k < 5; k++) u -= (PA * u + (1 - PA) * u * u * u - t) / (PA + 3 * (1 - PA) * u * u);
  let i = clamp(Math.floor((u + 1) / 2 * PG), 0, PG - 1);
  while (i > 0 && x < gx[i]) i--; while (i < PG - 1 && x > gx[i + 1]) i++;
  return i;
}
function sampleGrid(arr, x, z) {
  const i = gridCell(x), j = gridCell(z), u = clamp((x - gx[i]) / (gx[i + 1] - gx[i]), 0, 1), v = clamp((z - gx[j]) / (gx[j + 1] - gx[j]), 0, 1), k = j * (PG + 1) + i;
  return lerp(lerp(arr[k], arr[k + 1], u), lerp(arr[k + PG + 1], arr[k + PG + 2], u), v);
}
let chart = HOME, hts = new Float32Array((PG + 1) ** 2), bio = new Uint8Array((PG + 1) ** 2 * 3);
const texShift = new THREE.Vector2();            // keeps ground textures still when the chart moves
const getH = (x, z) => sampleGrid(hts, x, z);
const getSlope = (x, z) => Math.hypot(getH(x + 1.6, z) - getH(x - 1.6, z), getH(x, z + 1.6) - getH(x, z - 1.6)) / 3.2;
const biomeAt = (x, z, n) => bio[(gridCell(z + 1e-3) * (PG + 1) + gridCell(x + 1e-3)) * 3 + n] / 255;   // n: 0 desert, 1 snow, 2 jungle
const _rd = new V3();
const roadDist = (x, z) => roadNear(chart.toDir(x, z, _rd));
const nearPlace = (x, z, r) => PLACES.find(p => Math.hypot(x - p.x, z - p.z) < r);

let terrain, water, roadCanvas, roadTex, mapBase;
const MAP_R = 400, ROAD_PX = 2048;
function buildTerrainMesh() {
  const n = PG + 1, idx = new Uint32Array(PG * PG * 6); let q = 0;
  for (let j = 0; j < PG; j++) for (let i = 0; i < PG; i++) { const a = j * n + i, b = a + n; idx[q++] = a; idx[q++] = b; idx[q++] = a + 1; idx[q++] = b; idx[q++] = b + 1; idx[q++] = a + 1; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * n * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * n * 3), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * n * 2), 2)); g.setAttribute('biome', new THREE.BufferAttribute(new Uint8Array(n * n * 3), 3, true));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  roadCanvas = document.createElement('canvas'); roadCanvas.width = roadCanvas.height = ROAD_PX;
  roadTex = new THREE.CanvasTexture(roadCanvas); roadTex.flipY = false; roadTex.anisotropy = 8;
  mapBase = document.createElement('canvas'); mapBase.width = mapBase.height = 256;
  const mat = std({ roughness: .95, metalness: 0, normalMap: TEX.tex_leafy_grass_n, normalScale: new THREE.Vector2(.7, .7), envMapIntensity: .55 });
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { tGrass: { value: TEX.tex_leafy_grass }, tForest: { value: TEX.tex_forrest_ground_01 }, tRock: { value: TEX.tex_rock_face_03 }, tSand: { value: TEX.tex_coast_sand_01 }, tRoad: { value: TEX.tex_rocky_trail }, tSnow: { value: TEX.tex_snow_02 }, tRoadMap: { value: roadTex }, uShift: { value: texShift } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 biome; varying vec3 vWPos; varying vec3 vWNrm; varying vec3 vBiome;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = position; vWNrm = normal; vBiome = biome;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNrm; varying vec3 vBiome; uniform sampler2D tGrass, tForest, tRock, tSand, tRoad, tSnow, tRoadMap; uniform vec2 uShift; vec3 lin(vec3 c){ return pow(c, vec3(2.2)); }')
      .replace('#include <map_fragment>', `
        vec2 p = vWPos.xz + uShift; vec3 q = vec3(p.x, vWPos.y, p.y);
        vec3 gA = lin(texture2D(tGrass, p * 0.17).rgb), gB = lin(texture2D(tGrass, p * 0.021).rgb), fo = lin(texture2D(tForest, p * 0.11).rgb);
        float patchy = smoothstep(0.3, 0.6, texture2D(tRock, p * 0.0035).g);       // large patches break up the tiling
        vec3 col = mix(gA, gB, 0.45); col = mix(col, fo, max(patchy * 0.45, vBiome.z * 0.7));
        float lum = dot(col, vec3(0.3, 0.6, 0.1)); col = mix(col, lum * vec3(0.5, 1.0, 0.28) * mix(1.3, 0.95, vBiome.z), 0.72);   // greener, lusher grass; darker in jungle
        vec3 nn = normalize(vWNrm), an = abs(nn); an /= (an.x + an.y + an.z);
        vec3 rk = lin(texture2D(tRock, q.zy * 0.045).rgb) * an.x + lin(texture2D(tRock, p * 0.045).rgb) * an.y + lin(texture2D(tRock, q.xy * 0.045).rgb) * an.z;
        float slope = sqrt(max(0.0, 1.0 - nn.y * nn.y)) / max(nn.y, 0.05);
        float rock = smoothstep(0.6, 0.95, slope + (gB.g - 0.15) * 0.8);
        float sand = max(1.0 - smoothstep(0.5, 2.4, vWPos.y), smoothstep(0.35, 0.65, vBiome.x + (patchy - 0.5) * 0.2));
        col = mix(col, lin(texture2D(tSand, p * 0.12).rgb) * mix(1.0, 1.15, vBiome.x), sand);
        col = mix(col, rk, rock);
        col = mix(col, lin(texture2D(tRoad, p * 0.14).rgb), smoothstep(0.25, 0.7, texture2D(tRoadMap, vWPos.xz / ${(2 * PATCH).toFixed(1)} + 0.5).r));
        float sn = max(smoothstep(84.0, 108.0, vWPos.y + (gB.g - 0.12) * 70.0), smoothstep(0.4, 0.7, vBiome.y + (patchy - 0.5) * 0.25) * step(0.6, vWPos.y)) * (1.0 - 0.25 * rock);
        col = mix(col, lin(texture2D(tSnow, p * 0.1).rgb) * 1.2, sn);
        diffuseColor.rgb = col;`);
  };
  terrain = new THREE.Mesh(g, mat); terrain.receiveShadow = true; terrain.frustumCulled = false; scene.add(terrain);
  // The sea: a finely divided sheet, so that it too can bend round the planet
  water = new THREE.Mesh(new THREE.PlaneGeometry(PATCH * 2.4, PATCH * 2.4, 72, 72), std({ color: C('#2d6f8f'), metalness: .9, roughness: .08, normalMap: waterNormal, normalScale: new THREE.Vector2(.12, .12), envMapIntensity: 1.2, transparent: true, opacity: .93 }));
  waterNormal.repeat.set(PATCH * 2.4 / 40, PATCH * 2.4 / 40);                 // one ripple tile every 40 m, matching the steps the sheet moves in
  water.rotation.x = -Math.PI / 2; water.frustumCulled = false; scene.add(water);
}

// ---------------------------------------------------------------- things you can bump into
const COLL = 20, colliders = new Map();
function addCollider(x, z, r) { const k = Math.floor(x / COLL) + ',' + Math.floor(z / COLL); if (!colliders.has(k)) colliders.set(k, []); colliders.get(k).push({ x, z, r }); }
// Push a point out of anything solid nearby
function pushOut(p, radius) {
  const ci = Math.floor(p.x / COLL), cj = Math.floor(p.z / COLL);
  for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) {
    const list = colliders.get(i + ',' + j); if (!list) continue;
    for (const c of list) { const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), min = c.r + radius; if (d < min && d > .001) { p.x = c.x + dx / d * min; p.z = c.z + dz / d * min; } }
  }
}

// ---------------------------------------------------------------- plants as photographic cut-outs
const dummy = new THREE.Object3D();
// Two upright crossed cards. For trees the picture is an atlas: two side views in the left half, and a view
// from above in the right half, which goes on a third, level card so the tree also reads from overhead.
function crossGeo(w, h, topAt) {
  const x = w / 2, atlas = topAt !== undefined, a = atlas ? .25 : 1, b0 = atlas ? .25 : 0, b1 = atlas ? .5 : 1;
  const pos = [-x, 0, 0, x, 0, 0, x, h, 0, -x, h, 0, 0, 0, x, 0, 0, -x, 0, h, -x, 0, h, x];
  const uv = [0, 0, a, 0, a, 1, 0, 1, b0, 0, b1, 0, b1, 1, b0, 1];
  const idx = [0, 1, 2, 0, 2, 3, 2, 1, 0, 3, 2, 0, 4, 5, 6, 4, 6, 7, 6, 5, 4, 7, 6, 4];
  if (atlas) { const y = h * topAt; pos.push(-x, y, x, x, y, x, x, y, -x, -x, y, -x); uv.push(.5, 0, 1, 0, 1, 1, .5, 1); idx.push(8, 9, 10, 8, 10, 11); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length / 3).fill([0, 1, 0]).flat(), 3));   // lit like the ground, not like a flat card
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
function cutoutMesh(texName, count, topAt, shadows) {
  const meta = ASSET_META[texName], map = TEX[texName];
  const mesh = new THREE.InstancedMesh(crossGeo(meta.w, meta.h, topAt), std({ map, alphaTest: .45, roughness: 1, metalness: 0, envMapIntensity: .7 }), count);
  mesh.frustumCulled = false; mesh.receiveShadow = true;
  // Cards right in front of the camera are dropped, and a tree's level card shows only from above
  mesh.material.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vHide;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvec4 wp = modelMatrix * instanceMatrix * vec4(transformed, 1.0); vHide = ' + (topAt === undefined ? '0.0' : 'step(0.5, uv.x) * step(cameraPosition.y - wp.y, 7.0)') + ';');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vHide;')
      .replace('#include <map_fragment>', '#include <map_fragment>\nif (vHide > 0.5 || length(vViewPosition) < ' + (topAt === undefined ? '1.5' : '11.0') + ') discard;');
  };
  if (shadows) { mesh.castShadow = true; mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: .45 }); }
  scene.add(mesh);
  return mesh;
}
const TREE_R = 620, TREE_MAX = 3200, TREE_BOX = 32, treeMeshes = {}, rockMeshes = [];
function buildPlantMeshes() {
  for (const k of TREE_KINDS) { treeMeshes[k] = cutoutMesh('tree_' + k, TREE_MAX, k.startsWith('broad') ? .72 : .4, true); treeMeshes[k].setColorAt(0, new THREE.Color(1, 1, 1)); }
  const rockMat = std({ map: tiled('tex_rock_boulder_dry', 1.5), normalMap: tiled('tex_rock_boulder_dry_n', 1.5), roughness: .9, envMapIntensity: .5 });
  for (let v = 0; v < 3; v++) { const m = new THREE.InstancedMesh(displace(new THREE.SphereGeometry(1, 20, 14), .3, 1.3), rockMat, 500); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; scene.add(m); rockMeshes.push(m); }
}

// Working out a new patch takes a while, so it is done a slice at a time (a generator), spread over many frames.
function* planPatch(c) {
  const n = PG + 1, H = new Float32Array(n * n), B = new Uint8Array(n * n * 3), L = {}, d = new V3(), v = { x: 0, z: 0 };
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) { landAt(c.toDir(gx[i], gx[j], d), L); const k = j * n + i; H[k] = L.h; B[k * 3] = L.desert * 255; B[k * 3 + 1] = L.snow * 255; B[k * 3 + 2] = L.jungle * 255; }
    if (j % 5 === 4) yield;
  }
  // the ground mesh's own arrays, ready to be copied in
  chart.toLocal(c.o, v); const shift = new THREE.Vector2(texShift.x + v.x, texShift.y + v.z);
  const pos = new Float32Array(n * n * 3), nor = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i, i0 = Math.max(0, i - 1), i1 = Math.min(PG, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(PG, j + 1);
    pos[k * 3] = gx[i]; pos[k * 3 + 1] = H[k]; pos[k * 3 + 2] = gx[j];
    const nx = (H[j * n + i0] - H[j * n + i1]) / (gx[i1] - gx[i0]), nz = (H[j0 * n + i] - H[j1 * n + i]) / (gx[j1] - gx[j0]), l = Math.hypot(nx, 1, nz);
    nor[k * 3] = nx / l; nor[k * 3 + 1] = 1 / l; nor[k * 3 + 2] = nz / l;
    uv[k * 2] = (gx[i] + shift.x) * .22; uv[k * 2 + 1] = (gx[j] + shift.y) * .22;
  }
  yield;
  const hAt = (x, z) => sampleGrid(H, x, z), bAt = (x, z, m) => B[(gridCell(z) * n + gridCell(x)) * 3 + m] / 255;
  // the little map's picture
  const map = new Uint8ClampedArray(256 * 256 * 4);
  for (let py = 0; py < 256; py++) {
    for (let qx = 0; qx < 256; qx++) {
      const x = (qx + .5) / 256 * 2 * MAP_R - MAP_R, z = (py + .5) / 256 * 2 * MAP_R - MAP_R, h = hAt(x, z), col = landColour(h, bAt(x, z, 0), bAt(x, z, 1), bAt(x, z, 2));
      const shade = h < 0 ? 1 : clamp(1 + (hAt(x + 3, z) - hAt(x, z + 3)) * .18, .55, 1.4), m = (py * 256 + qx) * 4;
      map[m] = col[0] * shade; map[m + 1] = col[1] * shade; map[m + 2] = col[2] * shade; map[m + 3] = 255;
    }
    if (py % 32 === 31) yield;
  }
  const slopeAt = (x, z) => Math.hypot(hAt(x + 1.6, z) - hAt(x - 1.6, z), hAt(x, z + 1.6) - hAt(x, z - 1.6)) / 3.2;
  const plots = PLACES.map(p => ({ d: c.toLocal(p.dir, v), x: v.x, z: v.z })).filter(p => p.d < TREE_R + 40);
  const trees = [], rocks = [];
  for (const t of homeTrees) if (c.toLocal(t.dir, v) < TREE_R) trees.push({ id: t.id, x: v.x, z: v.z, y: hAt(v.x, v.z), s: t.s, kind: t.kind, base: t.base });
  for (const r of homeRocks) if (c.toLocal(r.dir, v) < TREE_R) rocks.push({ x: v.x, z: v.z, y: hAt(v.x, v.z), s: r.s, v: r.v, rot: r.rot, sq: r.sq });
  yield;
  // Beyond the valley, trees and rocks grow from fixed "seed boxes" in space, so the same ones appear on every visit
  const boxes = new Set();
  for (let x = -TREE_R; x <= TREE_R; x += 16) for (let z = -TREE_R; z <= TREE_R; z += 16) {
    if (x * x + z * z > TREE_R * TREE_R) continue;
    c.toDir(x, z, d); boxes.add(Math.floor(d.x * PLANET_R / TREE_BOX) + ',' + Math.floor(d.y * PLANET_R / TREE_BOX) + ',' + Math.floor(d.z * PLANET_R / TREE_BOX));
  }
  let done = 0;
  for (const key of boxes) {
    const [bi, bj, bk] = key.split(',').map(Number);
    for (let m = 0; m < 13; m++) {
      d.set(bi + hash(bi + m * .37, bj, bk), bj + hash(bi, bj + m * .37, bk + 5), bk + hash(bi + 9, bj, bk + m * .37)).normalize();
      if (d.dot(HOME.o) > .9831) continue;                         // inside the valley (within about 590 m): its own trees stand there
      if (c.toLocal(d, v) > TREE_R) continue;
      const h = hAt(v.x, v.z), rr = hash(bi * 1.7 + m, bj * 2.3, bk * 3.1), desert = bAt(v.x, v.z, 0), snow = bAt(v.x, v.z, 1), jungle = bAt(v.x, v.z, 2);
      if (m === 12) {                              // the last seed in each box may be a boulder
        if (rr < .35 + desert * .4 && h > .4 && roadNear(d) > 9 && !plots.some(p => Math.hypot(v.x - p.x, v.z - p.z) < 30)) rocks.push({ x: v.x, z: v.z, y: h, s: .5 + rr * 4.5, v: Math.floor(rr * 97) % 3, rot: [rr * 40, rr * 70, rr * 90], sq: [1, .8, 1.1] });
        continue;
      }
      if (h < 1.4 || h > 100 || slopeAt(v.x, v.z) > .85 || roadNear(d) < 8 || plots.some(p => Math.hypot(v.x - p.x, v.z - p.z) < 33)) continue;
      const px = d.x * PLANET_R, py = d.y * PLANET_R, pz = d.z * PLANET_R;
      let grow = smooth(.4, .58, fbm(px * .007, py * .007, pz * .007)) * .92 + .05;
      grow = Math.max(grow, jungle * .85) * (1 - desert * .94) * (1 - snow * .25);
      if (rr > grow) continue;
      const r2 = hash(bk + m, bi, bj * 1.3), conifer = snow > .4 || h > 42 || (jungle < .4 && fbm(px * .004, py * .004 + 8, pz * .004) > .52), c0 = .72 + r2 * .33;
      const kind = desert > .4 ? 'broadB' : conifer ? ['firA', 'firB', 'pineA', 'pineB', 'pineB'][Math.floor(r2 * 5)] : ['broadA', 'broadB', 'broadA', 'broadB', 'firA'][Math.floor(r2 * 5)];
      const frost = snow * .55, dry = desert * .25;
      trees.push({ id: key + ':' + m, x: v.x, z: v.z, y: h, s: .75 + hash(bj, bk + m, bi) * .6, kind, base: [lerp(c0, 1.25, frost) + dry, lerp(c0, 1.3, frost), lerp(c0 * .92, 1.35, frost) - dry] });
    }
    if (++done % 60 === 0) yield;
  }
  yield;
  // where each tree card goes, ready to be copied in
  const mats = {}, cols = {}, count = {};
  for (const k of TREE_KINDS) { count[k] = 0; const m = Math.min(TREE_MAX, trees.reduce((s, t) => s + (t.kind === k), 0)); mats[k] = new Float32Array(m * 16); cols[k] = new Float32Array(m * 3); }
  for (const t of trees) {
    const i = count[t.kind]; if (i >= TREE_MAX) { t.i = -1; continue; } count[t.kind]++;
    dummy.position.set(t.x, t.y - .25, t.z); dummy.rotation.set(0, hash(t.s, t.base[0], 3) * 6.28, 0); dummy.scale.setScalar(t.s); dummy.updateMatrix();
    dummy.matrix.toArray(mats[t.kind], i * 16); cols[t.kind].set(t.base, i * 3); t.i = i;
  }
  return { chart: c, H, B, trees, rocks, pos, nor, uv, shift, map, mats, cols, count };
}
// Put a planned patch into use: everything on the flat sheet is re-laid round the new centre
const treeGrid = new Map(), TREE_CELL = 12, _v = { x: 0, z: 0 }, _d = new V3();
function usePatch(p) {
  const old = chart;
  texShift.copy(p.shift);
  chart = p.chart; hts = p.H; bio = p.B;
  const g = terrain.geometry;
  g.attributes.position.array.set(p.pos); g.attributes.normal.array.set(p.nor); g.attributes.uv.array.set(p.uv); g.attributes.biome.array.set(bio);
  for (const a of ['position', 'normal', 'uv', 'biome']) g.attributes[a].needsUpdate = true;
  // places and features: where they lie on this chart, and which way they face
  colliders.clear();
  for (const q of [...PLACES, ...features]) {
    const d = chart.toLocal(q.dir, _v); q.x = _v.x; q.z = _v.z;
    chart.toLocal(q.dirX, _v); const ry = Math.atan2(-(_v.z - q.z), _v.x - q.x), node = q.node;
    node.visible = d < 1500; node.position.set(q.x, q.y, q.z); node.rotation.y = ry;
    if (d < 800) for (const s of node.userData.solid) addCollider(q.x + Math.cos(ry) * s.dx + Math.sin(ry) * s.dz, q.z - Math.sin(ry) * s.dx + Math.cos(ry) * s.dz, s.r);
  }
  // trees, rocks
  treeGrid.clear(); const byId = new Map();
  for (const t of p.trees) {
    if (t.i < 0) continue;
    t.mesh = treeMeshes[t.kind]; t.h = ASSET_META['tree_' + t.kind].h * t.s; byId.set(t.id, t);
    const key = Math.floor(t.x / TREE_CELL) + ',' + Math.floor(t.z / TREE_CELL); if (!treeGrid.has(key)) treeGrid.set(key, []); treeGrid.get(key).push(t);
    addCollider(t.x, t.z, t.kind === 'broadB' ? .9 : .5);
  }
  for (const k of TREE_KINDS) { const m = treeMeshes[k]; m.instanceMatrix.array.set(p.mats[k]); m.instanceColor.array.set(p.cols[k]); m.count = p.count[k]; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }
  for (const f of alight) { f.tree = byId.get(f.id) || null; if (f.tree) f.tree.fire = f; }   // fires carry on in the trees still in sight
  const rc = [0, 0, 0];
  for (const r of p.rocks) {
    const i = rc[r.v]; if (i >= 500) continue; rc[r.v]++;
    dummy.position.set(r.x, r.y - r.s * .25, r.z); dummy.rotation.set(r.rot[0], r.rot[1], r.rot[2]); dummy.scale.set(r.s * r.sq[0], r.s * r.sq[1], r.s * r.sq[2]); dummy.updateMatrix();
    rockMeshes[r.v].setMatrixAt(i, dummy.matrix); if (r.s > 1.1) addCollider(r.x, r.z, r.s * .85);
  }
  rockMeshes.forEach((m, i) => { m.count = rc[i]; m.instanceMatrix.needsUpdate = true; });
  // roads painted onto the ground, and the little map
  const rg = roadCanvas.getContext('2d'), px = v => (v + PATCH) / (2 * PATCH) * ROAD_PX, local = [];
  rg.shadowBlur = 0; rg.fillStyle = '#000'; rg.fillRect(0, 0, ROAD_PX, ROAD_PX);
  rg.strokeStyle = rg.fillStyle = '#fff'; rg.lineWidth = 6.5 / (2 * PATCH) * ROAD_PX; rg.lineJoin = rg.lineCap = 'round'; rg.shadowColor = '#fff'; rg.shadowBlur = 3;
  for (const road of roads) {
    if (chart.toLocal(road.pts[road.pts.length >> 1], _v) > PATCH * 1.5 + road.len / 2) continue;
    const line = road.pts.filter((q, i) => i % 2 === 0 || i === road.pts.length - 1).map(q => { chart.toLocal(q, _v); return [_v.x, _v.z]; });
    rg.beginPath(); line.forEach(([x, z], i) => i ? rg.lineTo(px(x), px(z)) : rg.moveTo(px(x), px(z))); rg.stroke(); local.push(line);
  }
  for (const q of PLACES) if (Math.hypot(q.x, q.z) < PATCH * 1.4) { rg.beginPath(); rg.arc(px(q.x), px(q.z), 15 / (2 * PATCH) * ROAD_PX, 0, 7); rg.fill(); }
  roadTex.needsUpdate = true;
  const mg = mapBase.getContext('2d'), mp = v => (v + MAP_R) / (2 * MAP_R) * 256;
  mg.putImageData(new ImageData(p.map, 256, 256), 0, 0); mg.strokeStyle = '#e0be82'; mg.lineWidth = 2.6; mg.lineJoin = 'round';
  for (const line of local) { mg.beginPath(); line.forEach(([x, z], i) => i ? mg.lineTo(mp(x), mp(z)) : mg.moveTo(mp(x), mp(z))); mg.stroke(); }
  // the rest of the game moves its own things across
  recentreEntities(v3 => { old.toDir(v3.x, v3.z, _d); chart.toLocal(_d, v3); });
  coverAt.set(1e9, 0, 0);
}
// The colour of land on a map
function landColour(h, desert, snow, jungle) {
  if (h < 0) return [52 + h * 2, 110 + h * 2, 160 + h * 2];
  let c = [96 - h * .25, 150 - h * .35, 74 - h * .1];
  c = c.map((v, n) => lerp(v, [60, 120, 55][n], jungle)); c = c.map((v, n) => lerp(v, [222, 200, 140][n], Math.max(desert, 1 - smooth(.5, 2.4, h))));
  return c.map((v, n) => lerp(v, [240, 244, 250][n], Math.max(snow, smooth(84, 108, h))));
}
// Keep the patch centred near the player: start planning a new one when they have strayed, switch when it is ready
let planning = null;
function tendPatch(px, pz) {
  if (!planning && Math.hypot(px, pz) > 240) planning = planPatch(new Chart(chart.toDir(px, pz, new V3()), chart.ex));
  if (!planning) return;
  const t0 = performance.now();
  for (;;) { const step = planning.next(); if (step.done) { planning = null; usePatch(step.value); return; } if (performance.now() - t0 > 5) return; }
}
// Lay a patch somewhere at once (the start of the game, or after a long jump)
function layPatchNow(dir) { planning = null; const job = planPatch(new Chart(dir, chart.ex)); let step; do { step = job.next(); } while (!step.done); usePatch(step.value); }

// ---------------------------------------------------------------- forest fire
// A tree set alight burns for a few seconds, may pass the fire to its neighbours, stands charred for a
// couple of minutes, then greens up again. A fire record is kept by the tree's id, so it survives the
// land being re-laid: { id, tree (or null when out of sight), state 1 burning / 2 charred, t, life }.
const alight = [], treeCol = new THREE.Color(), HOT = [1.7, .75, .25], CHAR = [.1, .09, .08];
function treesNear(x, z, r, fn) {
  const c = Math.ceil(r / TREE_CELL), ci = Math.floor(x / TREE_CELL), cj = Math.floor(z / TREE_CELL);
  for (let i = ci - c; i <= ci + c; i++) for (let j = cj - c; j <= cj + c; j++) { const list = treeGrid.get(i + ',' + j); if (list) for (const t of list) if (Math.hypot(t.x - x, t.z - z) < r) fn(t); }
}
function igniteTree(t) { if (t.fire) return false; const life = J(7, 11); alight.push(t.fire = { id: t.id, tree: t, state: 1, t: life, life, spread: false }); return true; }
function paintTree(t, a, b, u) { t.mesh.setColorAt(t.i, treeCol.setRGB(lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u))); t.mesh.instanceColor.needsUpdate = true; }
function updateTreeFires(dt, focus) {
  let burningNow = 0; for (const f of alight) if (f.state === 1) burningNow++;
  const share = Math.min(1, 45 / (burningNow || 1));          // flames are shared out, so a big fire stays affordable
  for (let i = alight.length - 1; i >= 0; i--) {
    const f = alight[i], t = f.tree; f.t -= dt;
    if (f.state === 1) {
      const u = 1 - f.t / f.life;
      if (t) {
        if (u < .25) paintTree(t, t.base, HOT, u / .25); else paintTree(t, HOT, CHAR, (u - .25) / .75);
        if (!f.spread && u > .35) { f.spread = true; treesNear(t.x, t.z, 9, o => { if (o !== t && Math.random() < .45) igniteTree(o); }); }
        if (Math.random() < share && Math.hypot(t.x - focus.x, t.z - focus.z) < 190) {
          const w = t.h * .22;
          flames.emit(t.x + J(-w, w), t.y + J(.15, .85) * t.h, t.z + J(-w, w), { vx: J(-.6, .6), vy: J(2, 5), vz: J(-.6, .6), life: J(.5, 1.1), s0: J(2.2, 4), s1: .5, c0: FIRE0, c1: FIRE1, a: .65 });
          if (Math.random() < .25) smoke.emit(t.x + J(-w, w), t.y + t.h * .9, t.z + J(-w, w), { vx: J(.5, 2), vy: J(3, 6), life: J(3, 5), s0: 3, s1: 11, c0: [.12, .11, .1], c1: [.45, .45, .46], a: .5 });
        }
      }
      if (f.t <= 0) { f.state = 2; f.t = J(100, 160); }
    } else if (f.t <= 0) { if (t) { paintTree(t, t.base, t.base, 1); t.fire = null; } alight.splice(i, 1); }
    else if (t) paintTree(t, t.base, CHAR, Math.min(1, f.t / 8));   // charred, then slowly greening up again
  }
}

// ---------------------------------------------------------------- grass, ferns and flowers: a patch that travels with the player
const COVER = 76, coverSets = [];
function buildCover() {
  for (const [name, count, scale] of [['plant_grass0', 1700, 3], ['plant_grass1', 1700, 3.4], ['plant_grass2', 1500, 3], ['plant_fern0', 260, 1.7], ['plant_fern1', 260, 1.9], ['plant_flower0', 220, 2.6], ['plant_flower1', 220, 3]]) {
    const mesh = cutoutMesh(name, count, undefined, false), items = [];
    if (name.includes('grass')) mesh.material.color = new THREE.Color(.5, .72, .3);
    for (let i = 0; i < count; i++) items.push({ u: R(0, COVER), v: R(0, COVER), rot: R(0, 6.28), s: scale * R(.7, 1.3), fern: name.includes('fern') });
    coverSets.push({ mesh, items });
  }
}
const coverAt = new V3(1e9, 0, 0);
function updateCover(px, pz) {
  if (Math.hypot(px - coverAt.x, pz - coverAt.z) < 3) return;
  coverAt.set(px, 0, pz);
  const mod = (a, n) => ((a % n) + n) % n, sx = texShift.x, sz = texShift.y;
  for (const { mesh, items } of coverSets) {
    items.forEach((it, i) => {
      // seeds are fixed to the ground (hence the shift), and wrap round as the player moves on
      const x = px + mod(it.u - px - sx, COVER) - COVER / 2, z = pz + mod(it.v - pz - sz, COVER) - COVER / 2, h = getH(x, z);
      const desert = biomeAt(x, z, 0), snow = biomeAt(x, z, 1), jungle = biomeAt(x, z, 2);
      const ok = h > .4 && h < 92 && desert < .45 && snow < .5 && (it.fern ? true : jungle < .7) && roadDist(x, z) > 5 && fbm((x + sx) * .03, 6, (z + sz) * .03) > .3 - jungle * .2;
      dummy.position.set(x, h - .03, z); dummy.rotation.set(0, it.rot, 0); dummy.scale.setScalar(ok ? it.s : 0); dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- smoke, torch flames, lava: the small moving details of the land
const _w = new V3();
function updateAmbience(dt, time, focus) {
  waterNormal.offset.set(time * .006 + texShift.x / 40, time * .01 - texShift.y / 40);
  water.position.set(Math.round(focus.x / 40) * 40, 0, Math.round(focus.z / 40) * 40);
  for (const p of PLACES) {
    if (!p.node.visible || Math.hypot(p.x - focus.x, p.z - focus.z) > 260) continue;
    for (const c of p.node.userData.smokes) if (Math.random() < dt * 4) { scene.worldToLocal(c.getWorldPosition(_w)); smoke.emit(_w.x, _w.y, _w.z, { vx: J(.2, .9), vy: J(1.2, 2), life: J(3, 5), s0: .8, s1: 5, c0: [.5, .5, .5], c1: [.8, .8, .82], a: .35 }); }
    for (const t of p.node.userData.torches) { scene.worldToLocal(t.getWorldPosition(_w)); flames.emit(_w.x + J(-.08, .08), _w.y, _w.z, { vy: J(1.5, 3), life: J(.25, .5), s0: .8, s1: .15, c0: FIRE0, c1: FIRE1 }); }
  }
  const dv = Math.hypot(focus.x - VOLCANO.x, focus.z - VOLCANO.z);
  if (dv < 1400 && Math.random() < dt * 3) smoke.emit(VOLCANO.x + J(-10, 10), VOLCANO.lavaY + 4, VOLCANO.z + J(-10, 10), { vx: J(2, 5), vy: J(7, 12), life: J(12, 18), s0: 14, s1: 70, c0: [.2, .18, .17], c1: [.6, .6, .62], a: .7 });
  if (dv < 300 && Math.random() < dt * 6) flames.emit(VOLCANO.x + J(-12, 12), VOLCANO.lavaY + .5, VOLCANO.z + J(-12, 12), { vx: J(-3, 3), vy: J(6, 16), vz: J(-3, 3), life: J(.8, 1.6), s0: 1.6, s1: .3, c0: FIRE0, c1: FIRE1 });
  VOLCANO.glow.material.opacity = .7 + Math.sin(time * 3) * .2;
  if (features.flag) { const f = features.flag.geometry.attributes.position; for (let i = 0; i < f.count; i++) f.setZ(i, Math.sin(f.getX(i) * 2.5 - time * 6) * .18 * (f.getX(i) + 1.2) / 2.4); f.needsUpdate = true; }
}

// ---------------------------------------------------------------- a picture of the whole planet, for the globe map
let globePix;
const GLOBE_W = 720, GLOBE_H = 360;
function paintGlobe() {
  globePix = new Uint8Array(GLOBE_W * GLOBE_H * 3); const L = {}, d = new V3();
  for (let j = 0; j < GLOBE_H; j++) for (let i = 0; i < GLOBE_W; i++) {
    const lat = (.5 - (j + .5) / GLOBE_H) * Math.PI, lon = ((i + .5) / GLOBE_W - .5) * 2 * Math.PI;
    landAt(d.set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)), L, true);
    const c = landColour(L.h, L.desert, L.snow, L.jungle), sh = L.h < 0 ? 1 : .8 + clamp(L.h / 120, 0, .35), k = (j * GLOBE_W + i) * 3;
    globePix[k] = clamp(c[0] * sh, 0, 255); globePix[k + 1] = clamp(c[1] * sh, 0, 255); globePix[k + 2] = clamp(c[2] * sh, 0, 255);
  }
}

function buildWorld() {
  buildHome(); makeFarPlaces(); linkPlaces();
  buildTerrainMesh(); buildPlantMeshes(); buildCover(); buildPlaces(); plantHome(); paintGlobe();
}
