'use strict';
// ============================================================================
// creatures.js — the dinosaurs, pterodactyls and the things lying about the world
// ============================================================================
// The raptor arrives as packed arrays in RAPTOR (js/raptor.js): a skinned body, rigid teeth, claws and tongue,
// and a skeleton of 33 bones whose rest rotations are all zero, so that turning a bone about x, y or z means
// the same thing everywhere: x pitches (positive lifts whatever lies ahead of the joint), y yaws, z rolls.
const PLAYER_LOOK = { skin: 'raptor_skin', scale: .85, detail: true };
const RAPTOR_LOOK = { skin: 'raptor_skin2', scale: .45, detail: false };
let hideNormal, raptorParts;
const raptorMats = {};
function unpack(text, Type) { const bin = atob(text), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Type(u.buffer); }
function raptorGeometry() {
  if (raptorParts) return raptorParts;
  const BA = THREE.BufferAttribute;
  const skinned = d => {
    const g = new THREE.BufferGeometry(), w8 = unpack(d.sw, Uint8Array), w = new Float32Array(w8.length);
    for (let i = 0; i < w8.length; i += 4) { const s = w8[i] + w8[i + 1] + w8[i + 2] + w8[i + 3] || 1; for (let k = 0; k < 4; k++) w[i + k] = w8[i + k] / s; }
    g.setAttribute('position', new BA(unpack(d.pos, Float32Array), 3)); g.setAttribute('normal', new BA(unpack(d.nor, Int8Array), 3, true)); g.setAttribute('uv', new BA(unpack(d.uv, Float32Array), 2));
    g.setAttribute('skinIndex', new BA(new Uint16Array(unpack(d.si, Uint8Array)), 4)); g.setAttribute('skinWeight', new BA(w, 4)); g.setIndex(new BA(unpack(d.idx, Uint32Array), 1));
    return g;
  };
  const rigid = d => {                             // every vertex follows a single bone
    const g = new THREE.BufferGeometry(), bone = unpack(d.bone, Uint8Array), si = new Uint16Array(bone.length * 4), sw = new Float32Array(bone.length * 4);
    for (let i = 0; i < bone.length; i++) { si[i * 4] = bone[i]; sw[i * 4] = 1; }
    g.setAttribute('position', new BA(unpack(d.pos, Float32Array), 3)); g.setAttribute('skinIndex', new BA(si, 4)); g.setAttribute('skinWeight', new BA(sw, 4)); g.setIndex(new BA(unpack(d.idx, Uint32Array), 1));
    g.computeVertexNormals(); return g;
  };
  return raptorParts = { body: skinned(RAPTOR.body), eyes: skinned(RAPTOR.eyes), teeth: rigid(RAPTOR.teeth), nails: rigid(RAPTOR.nails), tongue: rigid(RAPTOR.tongue) };
}
function setupCreatures() {
  hideNormal = tiled('tex_mud_cracked_dry_03_n', 7, 7);
  for (const look of [PLAYER_LOOK, RAPTOR_LOOK]) raptorMats[look.skin] = std({ map: TEX[look.skin], normalMap: hideNormal, normalScale: new THREE.Vector2(.55, .55), roughness: .55, envMapIntensity: .8, skinning: true });
  Object.assign(raptorMats, {
    eyes: std({ map: TEX.raptor_eye, roughness: .05, envMapIntensity: 1.2, skinning: true }),
    teeth: std({ color: C('#e9e0c6'), roughness: .3, skinning: true }),
    nails: std({ color: C('#241d16'), roughness: .35, skinning: true }),
    tongue: std({ color: C('#a8475a'), roughness: .3, skinning: true })
  });
}
// Build one raptor. Returns the scene object, a mouth marker (for fire), the rocket pack and a pose() function.
function makeRaptor(look) {
  const parts = raptorGeometry(), group = new THREE.Group(), B = {};
  const bones = RAPTOR.bones.map(b => { const o = new THREE.Bone(); o.name = b.name; o.position.fromArray(b.pos); B[b.name] = o; return o; });
  RAPTOR.bones.forEach((b, i) => { if (b.parent >= 0) bones[b.parent].add(bones[i]); });
  const skeleton = new THREE.Skeleton(bones, RAPTOR.bones.map(b => new THREE.Matrix4().makeTranslation(-b.world[0], -b.world[1], -b.world[2])));
  group.add(bones[0]); group.scale.setScalar(look.scale);
  const add = (geo, mat) => { const m = new THREE.SkinnedMesh(geo, mat); m.castShadow = true; m.frustumCulled = false; group.add(m); m.bind(skeleton, new THREE.Matrix4()); };
  add(parts.body, raptorMats[look.skin]); add(parts.eyes, raptorMats.eyes); add(parts.teeth, raptorMats.teeth); add(parts.nails, raptorMats.nails);
  if (look.detail) add(parts.tongue, raptorMats.tongue);
  const world = n => RAPTOR.bones.find(b => b.name === n).world;
  const mouth = new THREE.Object3D(); mouth.position.fromArray(RAPTOR.markers.mouth).sub(new V3().fromArray(world('head'))); mouth.position.y -= .12; B.head.add(mouth);
  // Rocket pack on the back, shown only in flight
  const pack = new THREE.Group(); pack.position.fromArray(RAPTOR.markers.back).sub(new V3().fromArray(world('spine'))); pack.position.y += .22; pack.scale.setScalar(1.5); pack.visible = false; B.spine.add(pack);
  if (look.detail) {
    const steel = std({ color: C('#cfd4da'), metalness: .95, roughness: .22 }), red = std({ color: C('#b8241c'), roughness: .35, metalness: .3 }), dark = std({ color: 0x1a1612, roughness: .6 });
    for (const s of [-1, 1]) {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(.2, .2, 1, 14), steel); tube.rotation.x = Math.PI / 2; tube.position.x = s * .26; pack.add(tube);
      const nose = new THREE.Mesh(new THREE.ConeGeometry(.2, .4, 14), red); nose.rotation.x = -Math.PI / 2; nose.position.set(s * .26, 0, -.7); pack.add(nose);
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(.13, .19, .22, 12), dark); nozzle.rotation.x = Math.PI / 2; nozzle.position.set(s * .26, 0, .6); pack.add(nozzle);
    }
    const strap = new THREE.Mesh(new THREE.TorusGeometry(.5, .04, 6, 20), dark); strap.position.set(0, -.42, 0); strap.scale.set(1, 1.1, 1); pack.add(strap);
  }
  const rootY = B.root.position.y, HIP = RAPTOR.bones[0].world[1], STRIDE = 2 * Math.PI / (2.1 * HIP);
  let phase = Math.random() * 6, k = 1;
  const turn = (bone, x, y = 0, z = 0) => { const r = bone.rotation; r.x += (x - r.x) * k; r.y += (y - r.y) * k; r.z += (z - r.z) * k; };
  // One leg of the run: the thigh swings, and while it travels forwards the knee, ankle and toes fold to lift the foot
  const leg = (S, ph, run) => {
    const swing = Math.sin(ph), lift = Math.max(0, Math.cos(ph)), push = Math.max(0, -Math.sin(ph));
    turn(B['thigh' + S], run * .6 * swing + run * .1); turn(B['shin' + S], -run * .8 * lift); turn(B['foot' + S], run * (.7 * lift - .3 * push)); turn(B['toes' + S], run * (-.5 * lift + .35 * push));
  };
  const legs = (thigh, shin, foot, toes) => { for (const S of ['L', 'R']) { turn(B['thigh' + S], thigh); turn(B['shin' + S], shin); turn(B['foot' + S], foot); turn(B['toes' + S], toes); } };
  // s: { v speed, air, flying, vy, lean, pitch (slope), mouth 0..1, time }
  function pose(dt, s) {
    k = Math.min(1, dt * 12);
    phase += dt * s.v * STRIDE / look.scale;
    const run = Math.min(1, s.v / (9 * look.scale + 3)), sn = Math.sin(phase), lean = s.lean || 0, t = s.time + phase;
    let pitch = s.pitch || 0, drop = 0;
    if (s.flying) { legs(-.75, -.25, -.4, -.3); pitch -= .22; }
    else if (s.air) { legs(.45, -.85, .75, -.4); pitch += clamp(s.vy * .015, -.2, .2); }
    else if (s.v < .4) { legs(0, 0, 0, 0); drop = Math.sin(t * 1.6) * .012; }
    else { leg('L', phase, run); leg('R', phase + Math.PI, run); pitch -= run * .07; drop = run * (.05 - .06 * Math.cos(phase * 2)); }
    B.root.position.y += (rootY - drop - B.root.position.y) * k;
    turn(B.root, pitch, sn * .05 * run, -lean * .22);
    turn(B.spine, Math.sin(t * 1.6) * .012, -sn * .05 * run - lean * .1);
    // The neck and head take back most of the body's pitch, so the eyes stay level
    turn(B.neck1, -pitch * .25 + Math.sin(phase * 2) * .03 * run); turn(B.neck2, -pitch * .25, -lean * .15); turn(B.neck, -pitch * .2, -lean * .15);
    const open = s.mouth || 0;
    turn(B.head, open * .18 + Math.sin(phase * 2 + 1) * .03 * run, -lean * .2 + (s.v < .4 ? Math.sin(t * .7) * .18 : 0)); turn(B.jaw, -open * .6);
    for (let i = 0; i < 10; i++) turn(B['tail' + i], Math.cos(phase * 2 - i * .5) * .025 * run - pitch * .08, Math.sin(phase - i * .45) * .07 * run + Math.sin(t * 1.2 - i * .5) * .03 + lean * .09);
    for (const [S, d] of [['L', 1], ['R', -1]]) { turn(B['arm' + S], d * sn * .3 * run + (s.air || s.flying ? -.4 : 0)); turn(B['forearm' + S], run * .15); }
    pack.visible = !!s.flying;
  }
  return { group, mouth, pack, pose };
}

function makePtero() {
  const g = new THREE.Group(), hide = std({ color: C('#7d6248'), normalMap: hideNormal, roughness: .65, side: THREE.DoubleSide }), wingMat = std({ color: C('#5a4030'), roughness: .7, side: THREE.DoubleSide });
  g.add(new THREE.Mesh(loft([[0, .9, .02, .02], [0, .5, .13, .13], [.05, 0, .2, .2], [.15, -.4, .11, .11], [.2, -.6, .03, .03]], 10, 14), hide));
  const hd = new THREE.Mesh(new THREE.SphereGeometry(.16, 10, 8), hide); hd.position.set(0, .28, -.68); g.add(hd);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(.08, .8, 8), std({ color: C('#cfae68'), roughness: .5 })); beak.rotation.x = -Math.PI / 2; beak.position.set(0, .24, -1.2); g.add(beak);
  const crest = new THREE.Mesh(new THREE.ConeGeometry(.06, .6, 6), std({ color: C('#b8432c'), roughness: .5 })); crest.rotation.x = Math.PI / 2 + .5; crest.position.set(0, .45, -.4); g.add(crest);
  const wingGeo = new THREE.BufferGeometry();
  wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([0,0,-.3, 0,0,.5, 1.2,0,-.4,  0,0,.5, 1.2,0,.45, 1.2,0,-.4,  1.2,0,-.4, 1.2,0,.45, 2.5,0,.05], 3));
  wingGeo.computeVertexNormals();
  const wings = [];
  for (const s of [-1, 1]) {
    const w = new THREE.Group(); w.position.set(s * .14, .12, 0); w.scale.x = s;
    const m = new THREE.Mesh(wingGeo, wingMat); m.castShadow = true; w.add(m);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(.035, .025, 2.5, 6), hide); arm.rotation.z = Math.PI / 2; arm.position.set(1.25, .01, -.3); arm.rotation.y = -.14; w.add(arm);
    g.add(w); wings.push(w);
  }
  g.scale.setScalar(2.2);
  return { group: g, flap: t => { const f = Math.sin(t * 7) * .5 + .12; wings[0].rotation.z = -f; wings[1].rotation.z = f; } };
}

// ---------------------------------------------------------------- things to find
let meatTpl, rocketTpl, crystalTpl, thornTpl, logTpl;
function makeItemModels() {
  { // roast drumstick
    const g = new THREE.Group(), inner = new THREE.Group();
    const prof = [[0, 0], [.14, .02], [.32, .2], [.38, .45], [.32, .7], [.17, .88], [.07, .96]].map(p => new THREE.Vector2(p[0], p[1]));
    const meat = new THREE.Mesh(new THREE.LatheGeometry(prof, 16), std({ color: C('#9a4226'), normalMap: hideNormal, roughness: .4, envMapIntensity: .9 }));
    const bone = new THREE.Mesh(merge([{ geo: new THREE.CylinderGeometry(.055, .065, .5, 8), matrix: at(0, 1.15, 0) }, { geo: new THREE.SphereGeometry(.1, 8, 6), matrix: at(-.07, 1.42, 0) }, { geo: new THREE.SphereGeometry(.1, 8, 6), matrix: at(.07, 1.42, 0) }]), std({ color: C('#efe8d2'), roughness: .5 }));
    meat.castShadow = true; inner.add(meat, bone); inner.position.y = -.7; inner.rotation.z = .5; g.add(inner, glowSprite(0xffc040, 3)); g.scale.setScalar(1.3); meatTpl = g;
  }
  { // rocket
    const g = new THREE.Group(), red = std({ color: C('#b8241c'), roughness: .35, metalness: .3 });
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(.26, .26, 1.1, 16), std({ color: C('#f0f0f0'), metalness: .6, roughness: .25 })));
    const fins = [{ geo: new THREE.ConeGeometry(.26, .5, 16), matrix: at(0, .8, 0) }];
    for (let i = 0; i < 3; i++) { const a = i / 3 * 6.283; fins.push({ geo: new THREE.BoxGeometry(.05, .5, .4), matrix: at(Math.sin(a) * .34, -.45, Math.cos(a) * .34, a) }); }
    g.add(new THREE.Mesh(merge(fins), red), glowSprite(0x50c8ff, 4.5)); g.scale.setScalar(1.6); rocketTpl = g;
  }
  { // fire crystal
    const g = new THREE.Group(), m = new THREE.Mesh(new THREE.OctahedronGeometry(.6), std({ color: C('#ff7a1a'), emissive: C('#c23a00'), roughness: .1, metalness: .2, flatShading: true }));
    m.scale.y = 1.7; g.add(m, glowSprite(0xff7020, 4)); crystalTpl = g;
  }
  { // thorn bush
    const g = new THREE.Group(), blobs = [], thorns = [];
    for (let i = 0; i < 4; i++) { const r = J(.6, .85); blobs.push({ geo: displace(new THREE.SphereGeometry(r, 14, 10), r * .25, 2), matrix: at(J(-.6, .6), r + J(0, .5), J(-.45, .45)) }); }
    for (let i = 0; i < 44; i++) {
      const d = new V3(J(-1, 1), J(-.2, 1), J(-1, 1)).normalize(), q = new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), d);
      thorns.push({ geo: new THREE.ConeGeometry(.06, .85, 5), matrix: new THREE.Matrix4().compose(new V3(d.x * 1.35, 1.05 + d.y * 1.1, d.z * 1.2), q, new V3(1, 1, 1)) });
    }
    const a = new THREE.Mesh(merge(blobs), std({ color: C('#2c4a26'), map: tiled('tex_forrest_ground_01', 2), roughness: .9 })), b = new THREE.Mesh(merge(thorns), std({ color: C('#c2aa78'), roughness: .6 }));
    a.castShadow = b.castShadow = true; g.add(a, b); g.scale.setScalar(1.5); thornTpl = g;
  }
  { // fallen log across a road
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(.6, .66, 7, 16, 1, true), MATS.bark); trunk.rotation.z = Math.PI / 2; trunk.position.y = .6; trunk.castShadow = true; g.add(trunk);
    const ends = [], endMat = std({ color: C('#c29a62'), roughness: .8 });
    for (const s of [-1, 1]) ends.push({ geo: new THREE.CircleGeometry(.63, 16), matrix: at(s * 3.5, .6, 0, s * Math.PI / 2) });
    g.add(new THREE.Mesh(merge(ends), endMat)); logTpl = g;
  }
}
