'use strict';
// ============================================================================
// game.js — the player, cameras, controls, missions, enemies, map and the main loop
// ============================================================================
let state = 'loading', time = 0, paused = false, mapOpen = false, shake = 0, frameNo = 0;
let dino;                                         // the player's raptor
const P = { pos: new V3(), yaw: 0, alt: 0, vy: 0, speed: 0, lean: 0, hearts: 5, fuel: 3, meat: 0, stars: 0, flyT: 0, fireT: 0, invT: 0, stun: 0, chompT: 0, roarT: 0, fuelT: 0, dustT: 0 };
const MAX_HEARTS = 5, MAX_FUEL = 5;
const tmp = new V3(), tmp2 = new V3();

// ---------------------------------------------------------------- cameras
const CAMS = [{ name: 'Follow camera', pitch: .26, dist: 13 }, { name: 'Side camera', pitch: .1, dist: 17 }, { name: 'Camera from above', pitch: 1.2, dist: 48 }, { name: 'High above the planet', pitch: .42, dist: 230 }, { name: 'Free camera (drag to look)', pitch: null, dist: null }];
const FREE_CAM = CAMS.length - 1;
const cam = { mode: 0, yaw: 0, pitch: .12, dist: 11, zoom: 1, target: new V3() };
function setCam(mode) {
  cam.mode = mode;
  if (mode === 1) cam.yaw = P.yaw - Math.PI / 2;
  if (mode === 2) cam.yaw = 0;
  $('camName').textContent = CAMS[mode].name + ' · C to change';
}
function updateCamera(dt) {
  const m = CAMS[cam.mode], k = Math.min(1, dt * 3);
  if (state === 'title') cam.yaw += dt * .12;
  else {
    if (cam.mode === 0 && P.speed > 1) cam.yaw += angDiff(cam.yaw, P.yaw) * Math.min(1, dt * 2.2);
    if (m.pitch !== null) { cam.pitch += (m.pitch - cam.pitch) * k; cam.dist += (m.dist - cam.dist) * k; }
  }
  const d = cam.dist * cam.zoom * (P.flyT > 0 ? 1.35 : 1), cp = Math.cos(cam.pitch);
  cam.target.lerp(tmp.copy(P.pos).setY(P.pos.y + 3.4), Math.min(1, dt * 10));
  tmp.set(cam.target.x + Math.sin(cam.yaw) * cp * d, cam.target.y + Math.sin(cam.pitch) * d, cam.target.z + Math.cos(cam.yaw) * cp * d);
  // The camera lives in the slid-along space where the player is at the centre and the land curves away
  const cx = tmp.x - P.pos.x, cz = tmp.z - P.pos.z;
  tmp.y = Math.max(tmp.y, Math.max(0, getH(tmp.x, tmp.z)) - (cx * cx + cz * cz) / (2 * PLANET_R) + 1.2);   // never under the ground or the water
  tmp.x = cx; tmp.z = cz;
  camera.position.lerp(tmp, 1 - Math.exp(-dt * 9));
  shake = Math.max(0, shake - dt);
  if (shake > 0) camera.position.add(tmp2.set(J(-1, 1), J(-1, 1), 0).multiplyScalar(shake * .5));
  camera.lookAt(tmp2.set(cam.target.x - P.pos.x, cam.target.y, cam.target.z - P.pos.z));
}

// ---------------------------------------------------------------- heads-up display
function hud() {
  $('stars').textContent = '⭐ ' + P.stars + '/' + Object.keys(MISSIONS).length; $('meat').textContent = '🍖 ' + P.meat;
  $('hearts').textContent = '❤️'.repeat(Math.max(0, P.hearts)); $('fuel').textContent = '🔥'.repeat(P.fuel) || '💨';
}
let toastT;
function toast(text, secs = 2.5) { const t = $('toast'); t.textContent = text; t.style.opacity = 1; clearTimeout(toastT); toastT = setTimeout(() => t.style.opacity = 0, secs * 1000); }
function showPrompt(text) { const p = $('prompt'); if (text) { p.textContent = text; p.style.display = 'block'; } else p.style.display = 'none'; }
function showMission() {
  const el = $('mission');
  if (!active) { el.style.display = 'none'; return; }
  const d = active.def, tail = d.type === 'race' ? `Ring ${Math.min(active.progress + 1, active.goal)} of ${active.goal} · ${Math.ceil(active.timeLeft)} s left` : `${active.progress} of ${active.goal}`;
  el.innerHTML = `<b>${d.title}</b><br>${d.text}<br>${tail}`; el.style.display = 'block';
}

// ---------------------------------------------------------------- things lying about: meat, rockets, crystals
const pickups = [];
function addPickup(kind, tpl, x, z, dy, mission) {
  const obj = tpl.clone(); obj.position.set(x, Math.max(getH(x, z), 0) + dy, z); scene.add(obj);
  const p = { kind, obj, mission, cool: 0, dy, baseY: obj.position.y, dir: chart.toDir(x, z, new V3()) }; pickups.push(p); return p;
}
const goodLand = (x, z) => { const h = getH(x, z); return h > .8 && h < 95 && getSlope(x, z) < .7 && !nearPlace(x, z, 9); };
function landNear(cx, cz, r0, r1) {
  for (let i = 0; i < 60; i++) { const a = J(0, 6.283), d = J(r0, r1), x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d; if (goodLand(x, z)) return [x, z]; }
  return [cx + r0, cz];
}
function scatterPickups() {
  for (let i = 0; i < 130; i++) {                 // the home valley: mostly beside its roads
    let x, z, n = 0;
    do {
      if (i % 5 < 3) { const road = roads[Math.floor(rnd() * HOME_ROADS.length)], v = { x: 0, z: 0 }, a = R(0, 6.283), d = R(4, 13); chart.toLocal(pick(road.pts), v); x = v.x + Math.cos(a) * d; z = v.z + Math.sin(a) * d; }
      else { x = R(-520, 520); z = R(-520, 520); }
    } while (!goodLand(x, z) && ++n < 30);
    addPickup('meat', meatTpl, x, z, 1.5, false);
  }
  for (const i of [1, 2, 4, 6, 8, 9]) { const v = { x: 0, z: 0 }, pts = roads[i].pts; chart.toLocal(pts[pts.length >> 1], v); addPickup('rocket', rocketTpl, v.x + 5, v.z + 5, 2.2, false); }
  // the rest of the planet: meat along every road, and a rocket half way
  roads.slice(HOME_ROADS.length).forEach(road => {
    const v = { x: 0, z: 0 }, side = () => { const a = R(0, 6.283), d = R(4, 10); return [Math.cos(a) * d, Math.sin(a) * d]; };
    for (let i = 40; i < road.pts.length - 20; i += 45) { chart.toLocal(road.pts[i], v); const [sx, sz] = side(); addPickup('meat', meatTpl, v.x + sx, v.z + sz, 1.5, false); }
    chart.toLocal(road.pts[road.pts.length >> 1], v); addPickup('rocket', rocketTpl, v.x + 5, v.z + 5, 2.2, false);
  });
}
// When the land is re-laid round a new centre, everything that moves is carried across by `move`
function recentreEntities(move) {
  move(P.pos); move(cam.target);
  for (const r of raptors) { move(r.pos); move(r.home); move(r.goal); }
  for (const p of pteros) { move(p.pos); move(p.centre); }
  for (const t of thorns) { move(t.obj.position); t.obj.position.y = getH(t.obj.position.x, t.obj.position.z); }
  if (active) { for (const r of active.rings) move(r.position); for (const l of active.logs) move(l.obj.position); }
  for (const p of pickups) {                      // pickups are fixed to the planet
    const o = p.obj.position; chart.toLocal(p.dir, o);
    if (Math.hypot(o.x, o.z) < PATCH) p.baseY = Math.max(getH(o.x, o.z), 0) + p.dy;
  }
  for (const s of [flames, smoke]) for (const q of s.live) move(q);
}
function updatePickups(dt) {
  for (let i = pickups.length - 1; i >= 0; i--) {
    const p = pickups[i], o = p.obj;
    if (p.cool > 0) { p.cool -= dt; if (p.cool <= 0) o.visible = true; continue; }
    const d = o.position.distanceTo(tmp.copy(P.pos).setY(P.pos.y + 2));
    o.visible = d < 240; if (!o.visible) continue;
    o.rotation.y += dt * 2.4; o.position.y = p.baseY + Math.sin(time * 3 + o.position.x) * .25;
    if (d > 3.4 || state !== 'play') continue;
    burst(o.position.x, o.position.y, o.position.z, 14, [1, .9, .4], [1, .6, .1], 3);
    if (p.kind === 'rocket') { P.flyT = 8; P.fuel = MAX_FUEL; sfx.rocket(); toast('Rocket boost!', 1.5); p.cool = 40; o.visible = false; }
    else {
      sfx.chomp(); P.chompT = .25;
      if (p.kind === 'meat') { P.meat++; if (P.meat % 5 === 0 && P.fuel < MAX_FUEL) P.fuel++; }
      if (p.mission) { missionProgress(); scene.remove(o); pickups.splice(i, 1); } else { p.cool = 120; o.visible = false; }
    }
    hud();
  }
}

// ---------------------------------------------------------------- enemies
const raptors = [], pteros = [], thorns = [];
function addRaptor(x, z, mission) {
  const d = makeRaptor(RAPTOR_LOOK); scene.add(d.group);
  const r = { d, pos: new V3(x, getH(x, z), z), yaw: J(0, 6), home: { x, z }, goal: { x, z }, state: 'idle', t: 0, bite: 0, speed: 0, mission, burnt: false };
  raptors.push(r); return r;
}
function scare(r, secs, burnt) {
  r.state = 'flee'; r.t = secs;
  if (burnt && !r.burnt) { r.burnt = true; sfx.burn(); if (r.mission) missionProgress(); }
}
function updateRaptors(dt) {
  for (let i = raptors.length - 1; i >= 0; i--) {
    const r = raptors[i], dx = P.pos.x - r.pos.x, dz = P.pos.z - r.pos.z, dist = Math.hypot(dx, dz);
    r.d.group.visible = dist < 260; if (!r.d.group.visible && !r.burnt) continue;
    r.bite -= dt; let want = 0, tx = r.goal.x, tz = r.goal.z;
    if (r.state === 'flee') {
      r.t -= dt; want = 13; tx = r.pos.x - dx; tz = r.pos.z - dz;
      if (r.burnt) smoke.emit(r.pos.x, r.pos.y + 1.5, r.pos.z, { vy: 2, life: .8, s0: .6, s1: 2.5, c0: [.2, .2, .2], c1: [.5, .5, .5], a: .5 });
      if (r.t <= 0) {
        if (r.burnt && r.mission) { scene.remove(r.d.group); raptors.splice(i, 1); continue; }
        if (r.burnt) { r.burnt = false; r.pos.set(r.home.x, 0, r.home.z); }     // wild ones come back later
        r.state = 'idle';
      }
    } else if (dist < 36 && P.flyT <= 0 && state === 'play') {
      want = 9.2; tx = P.pos.x; tz = P.pos.z;
      if (dist < 2.8 && r.bite <= 0 && P.alt < 2) { r.bite = 1.6; hurt(r.pos.x, r.pos.z); scare(r, .9, false); }
    } else {
      r.t -= dt; if (r.t <= 0) { r.t = J(2, 5); const a = J(0, 6.28), d = J(3, 16); r.goal = { x: r.home.x + Math.cos(a) * d, z: r.home.z + Math.sin(a) * d }; }
      want = Math.hypot(tx - r.pos.x, tz - r.pos.z) > 1.5 ? 3 : 0;
    }
    const diff = angDiff(r.yaw, Math.atan2(-(tx - r.pos.x), -(tz - r.pos.z)));
    if (want > 0) r.yaw += clamp(diff, -dt * 5, dt * 5);
    r.speed += (want - r.speed) * Math.min(1, dt * 4);
    const nx = r.pos.x - Math.sin(r.yaw) * r.speed * dt, nz = r.pos.z - Math.cos(r.yaw) * r.speed * dt;
    if (getH(nx, nz) > .2 && getSlope(nx, nz) < 1.1) { r.pos.x = nx; r.pos.z = nz; }
    pushOut(r.pos, .6); r.pos.y = getH(r.pos.x, r.pos.z);
    r.d.group.position.copy(r.pos); r.d.group.rotation.y = r.yaw;
    r.d.pose(dt, { v: r.speed, lean: clamp(diff, -1, 1) * .5, time, mouth: r.state === 'idle' ? 0 : .5 });
  }
}
function addPtero(centre) {
  const m = makePtero(); scene.add(m.group);
  pteros.push({ m, centre, ang: J(0, 6.28), rad: J(16, 30), h: J(9, 15), swoop: 0, next: J(3, 8), pos: new V3(centre.x, centre.y + 12, centre.z), burnt: 0 });
}
function updatePteros(dt) {
  for (let i = pteros.length - 1; i >= 0; i--) {
    const p = pteros[i], old = tmp.copy(p.pos);
    if (p.burnt > 0) {                             // scorched: flap away upwards
      p.burnt -= dt; p.pos.y += dt * 14; p.pos.x += dt * 10;
      smoke.emit(p.pos.x, p.pos.y, p.pos.z, { vy: 1, life: .8, s0: .8, s1: 3, c0: [.2, .2, .2], c1: [.5, .5, .5], a: .5 });
      if (p.burnt <= 0) { scene.remove(p.m.group); pteros.splice(i, 1); continue; }
    } else {
      p.ang += dt * .7; p.next -= dt;
      if (p.next <= 0 && p.swoop <= 0) { p.swoop = 3.2; p.next = J(6, 11); }
      tmp2.set(p.centre.x + Math.cos(p.ang) * p.rad, p.centre.y + p.h, p.centre.z + Math.sin(p.ang) * p.rad);
      if (p.swoop > 0) { p.swoop -= dt; if (p.swoop > .9) tmp2.set(P.pos.x, P.pos.y + 2.6, P.pos.z); }
      p.pos.lerp(tmp2, Math.min(1, dt * (p.swoop > 0 ? 1.6 : 1.2)));
      if (p.pos.distanceTo(tmp2.copy(P.pos).setY(P.pos.y + 2.4)) < 2.6 && state === 'play') { hurt(p.pos.x, p.pos.z); p.swoop = .9; }
    }
    // Head the way it is going, nose along the climb or dive, and bank into the turn
    const g = p.m.group, vx = p.pos.x - old.x, vz = p.pos.z - old.z, run = Math.hypot(vx, vz), k = Math.min(1, dt * 4);
    g.position.copy(p.pos);
    if (run > .001) {
      const yaw = Math.atan2(-vx, -vz), turn = angDiff(g.rotation.y, yaw);
      g.rotation.y = yaw;
      g.rotation.z += (clamp(turn / dt * .5, -.7, .7) - g.rotation.z) * k;
      g.rotation.x += (clamp(Math.atan2(p.pos.y - old.y, run), -.8, .8) - g.rotation.x) * k;
    }
    p.m.fly(time + i * 1.7, p.swoop > .9 ? 1 : 0, p.burnt > 0 || p.swoop > .9 ? 0 : .5 + .5 * Math.sin(time * .35 + i * 2));
  }
}
// Everything the fire can catch, as { pos, hit() }
function fireTargets() {
  const list = [];
  for (const t of thorns) if (!t.burning) list.push({ pos: t.obj.position, y: 1.5, hit: () => { t.burning = .7; sfx.burn(); missionProgress(); } });
  for (const r of raptors) if (!r.burnt) list.push({ pos: r.pos, y: 1, hit: () => scare(r, 5, true) });
  for (const p of pteros) if (p.burnt <= 0) list.push({ pos: p.pos, y: 0, hit: () => { p.burnt = 2.5; sfx.burn(); missionProgress(); } });
  treesNear(P.pos.x, P.pos.z, 20, t => { if (!t.state) list.push({ pos: t, y: 3, tree: true, hit: () => { if (igniteTree(t)) sfx.burn(); } }); });
  return list;
}
function updateThorns(dt) {
  for (let i = thorns.length - 1; i >= 0; i--) {
    const t = thorns[i]; if (!t.burning) continue;
    t.burning -= dt; t.obj.scale.multiplyScalar(Math.max(0, 1 - dt * 2.2));
    burst(t.obj.position.x + J(-1, 1), t.obj.position.y + J(.3, 2), t.obj.position.z + J(-1, 1), 4, FIRE0, FIRE1, 2.5);
    if (t.burning <= 0) { scene.remove(t.obj); thorns.splice(i, 1); }
  }
}

// ---------------------------------------------------------------- missions
const MISSIONS = {
  lake: { type: 'collect', title: 'The lost picnic', text: 'Find the meat scattered around the village.', goal: 8 },
  camp: { type: 'burn', title: 'Thorny trouble', text: 'Burn the thorn bushes round the camp with fire.', goal: 6 },
  stones: { type: 'raptors', title: 'Raptor pack', text: 'Scare off the raptors with fire. A roar makes them back away.', goal: 5 },
  beach: { type: 'race', title: 'Beach dash', text: 'Race along the road to Pinewood Camp. Jump the logs!', to: 'camp' },
  tower: { type: 'race', title: 'Mountain climb', text: 'Race up the road to Frost Peak. Jump the logs!', to: 'peak' },
  peak: { type: 'pteros', title: 'Sky pests', text: 'Scare off the pterodactyls with fire when they swoop.', goal: 4 },
  gate: { type: 'collect', title: 'Fire crystals', text: 'Collect the glowing crystals on the volcano.', goal: 6, crystals: true }
};
// Every place beyond the valley gets a mission too, taking turns through the kinds
function farMissions() {
  const kinds = ['collect', 'raptors', 'burn', 'race', 'collect', 'pteros', 'raptors', 'race'];
  PLACES.filter(p => !p.home).forEach((p, n) => {
    let type = kinds[n % kinds.length]; const road = roads.find(r => r.a === p.id || r.b === p.id), to = road && placeById(road.a === p.id ? road.b : road.a);
    if (type === 'race' && !to) type = 'collect';
    MISSIONS[p.id] = type === 'collect' ? { type, title: 'Picnic hunt', text: 'Find the meat scattered around ' + p.name + '.', goal: 8 }
      : type === 'raptors' ? { type, title: 'Raptor trouble', text: 'Scare off the raptors with fire. A roar makes them back away.', goal: 5 }
      : type === 'burn' ? { type, title: 'Thorn clearing', text: 'Burn the thorn bushes round ' + p.name + ' with fire.', goal: 6 }
      : type === 'pteros' ? { type, title: 'Sky pests', text: 'Scare off the pterodactyls with fire when they swoop.', goal: 4 }
      : { type, title: 'Road race', text: 'Race along the road to ' + to.name + '. Jump the logs!', to: to.id };
  });
}
let active = null;                                // { place, def, progress, goal, timeLeft, rings, logs }
function route(a, b) {                            // the road from one place to another, as points on the current chart
  const r = roads.find(q => (q.a === a && q.b === b) || (q.a === b && q.b === a));
  return { pts: (r.a === a ? r.pts : [...r.pts].reverse()).map(d => { const v = { x: 0, z: 0 }; chart.toLocal(d, v); return v; }), len: r.len };
}
function startMission(place) {
  const def = MISSIONS[place.id];
  active = { place, def, progress: 0, goal: def.goal, timeLeft: 0, rings: [], logs: [] };
  if (def.type === 'collect') for (let i = 0; i < def.goal; i++) {
    if (def.crystals) {
      let x, z, n = 0; do { const a = J(0, 6.283), d = J(45, 125); x = VOLCANO.x + Math.cos(a) * d; z = VOLCANO.z + Math.sin(a) * d; } while (getSlope(x, z) > .95 && ++n < 40);
      addPickup('crystal', crystalTpl, x, z, 1.6, true);
    } else { const [x, z] = landNear(place.x, place.z, 24, 70); addPickup('meat', meatTpl, x, z, 1.5, true); }
  }
  if (def.type === 'burn') for (let i = 0; i < def.goal; i++) { const [x, z] = landNear(place.x, place.z, 12, 42), obj = thornTpl.clone(); obj.position.set(x, getH(x, z), z); obj.rotation.y = J(0, 6); scene.add(obj); thorns.push({ obj, burning: 0 }); }
  if (def.type === 'raptors') for (let i = 0; i < def.goal; i++) { const [x, z] = landNear(place.x, place.z, 28, 50); addRaptor(x, z, true); }
  if (def.type === 'pteros') for (let i = 0; i < def.goal; i++) addPtero(new V3(place.x, place.y, place.z));
  if (def.type === 'race') {
    const { pts, len } = route(place.id, def.to);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffd040 });
    const gap = Math.max(1, Math.round(Math.max(44, len / 14) / (len / (pts.length - 1))));     // points between rings
    for (let i = gap; i < pts.length; i += gap) {
      const last = i + gap >= pts.length, p = last ? pts[pts.length - 1] : pts[i], q = pts[Math.max(0, (last ? pts.length - 1 : i) - 1)];
      const ring = new THREE.Mesh(new THREE.TorusGeometry(4.6, .35, 10, 40), ringMat.clone());
      ring.position.set(p.x, getH(p.x, p.z) + 4.2, p.z); ring.rotation.y = Math.atan2(p.x - q.x, p.z - q.z); scene.add(ring); active.rings.push(ring);
      if (!last && active.rings.length % 2 === 1) {
        const lp = pts[i + (gap >> 1)], lq = pts[i + (gap >> 1) - 1], log = logTpl.clone();
        log.position.set(lp.x, getH(lp.x, lp.z), lp.z); log.rotation.y = Math.atan2(lp.x - lq.x, lp.z - lq.z); scene.add(log); active.logs.push({ obj: log, cool: 0 });
      }
    }
    active.goal = active.rings.length; active.timeLeft = len / 12.5 * 1.5 + 10;
  }
  place.ring.visible = false; sfx.ring(); toast(def.title); showMission();
}
function missionProgress() {
  if (!active) return;
  active.progress++; sfx.ring();
  if (active.progress >= active.goal) endMission(true); else showMission();
}
function endMission(won) {
  if (!active) return;
  const { place, rings, logs } = active;
  for (const r of rings) scene.remove(r);
  for (const l of logs) scene.remove(l.obj);
  for (let i = pickups.length - 1; i >= 0; i--) if (pickups[i].mission) { scene.remove(pickups[i].obj); pickups.splice(i, 1); }
  for (const t of thorns) scene.remove(t.obj); thorns.length = 0;
  for (let i = raptors.length - 1; i >= 0; i--) if (raptors[i].mission) { scene.remove(raptors[i].d.group); raptors.splice(i, 1); }
  for (const p of pteros) scene.remove(p.m.group); pteros.length = 0;
  active = null; place.ring.visible = true;
  if (won) {
    place.done = true; P.stars++; P.hearts = MAX_HEARTS; P.fuel = MAX_FUEL; sfx.win();
    place.beam.material.color.set(0x40ff70); place.ring.material.color.set(0x40ff70);
    burst(P.pos.x, P.pos.y + 3, P.pos.z, 60, [1, .95, .5], [1, .5, .1], 8);
    toast(P.stars === Object.keys(MISSIONS).length ? 'All stars won! You rule Dino World! 👑' : 'Mission complete! ⭐', 3.5);
  } else { sfx.fail(); toast('Try again at ' + place.name, 3); }
  showMission(); hud();
}
function updateMission(dt) {
  // Offer a mission when standing in a place's ring
  const here = PLACES.find(p => MISSIONS[p.id] && !p.done && Math.hypot(P.pos.x - p.x, P.pos.z - p.z) < 6);
  offered = !active && here ? here : null;
  showPrompt(offered ? `Press E or ⭐ to start: ${MISSIONS[offered.id].title}` : null);
  if (!active || active.def.type !== 'race') return;
  active.timeLeft -= dt;
  const ring = active.rings[active.progress];
  active.rings.forEach((r, i) => { r.material.color.set(i === active.progress ? 0xffe060 : 0x806820); r.visible = i >= active.progress; });
  for (const r of active.rings) if (r.visible) r.position.y = getH(r.position.x, r.position.z) + 4.2;
  for (const l of active.logs) l.obj.position.y = getH(l.obj.position.x, l.obj.position.z);
  if (ring && Math.hypot(P.pos.x - ring.position.x, P.pos.z - ring.position.z) < 6) { missionProgress(); if (!active) return; }
  for (const l of active.logs) {                 // logs must be jumped
    l.cool -= dt;
    const o = l.obj, dx = P.pos.x - o.position.x, dz = P.pos.z - o.position.z, c = Math.cos(o.rotation.y), s = Math.sin(o.rotation.y);
    const along = dx * c - dz * s, across = dx * s + dz * c;
    if (Math.abs(along) < 3.8 && Math.abs(across) < 1.5 && P.alt < 1 && l.cool <= 0) {
      l.cool = .8; P.speed = 0; P.stun = .45; shake = .35; sfx.hit(); dustCloud(P.pos.x, P.pos.y + .5, P.pos.z, 10);
      P.pos.x += Math.sin(P.yaw) * 2; P.pos.z += Math.cos(P.yaw) * 2;
    }
  }
  if (active.timeLeft <= 0) endMission(false); else if (frameNo % 10 === 0) showMission();
}
let offered = null;

// ---------------------------------------------------------------- controls
const held = {}, stick = { x: 0, y: 0 }, pad = { x: 0, y: 0 };
function act(a) {
  if (state === 'title') { if (a !== 'map') { startAudio(); state = 'play'; $('overlay').style.display = 'none'; setCam(0); cam.yaw = P.yaw; sfx.roar(); toast('Explore the planet! Follow the roads to the beams of light.', 4); } return; }
  if (a === 'map') { mapOpen = !mapOpen; $('mapWrap').style.display = mapOpen ? 'flex' : 'none'; if (mapOpen) { globe.yaw = globe.pitch = 0; drawGlobe(); } return; }
  if (a === 'pause') { paused = !paused; toast(paused ? 'Paused' : 'Go!', 1); return; }
  if (mapOpen || paused || state !== 'play') return;
  if (a === 'jump') { if (P.alt < .05 && P.flyT <= 0) { P.vy = 10.5; sfx.jump(); } }
  else if (a === 'fire') { if (P.fuel > 0 && P.fireT <= 0) { P.fuel--; P.fireT = 1; sfx.fire(); hud(); } }
  else if (a === 'roar') { if (P.roarT <= 0) { P.roarT = 3; sfx.roar(); shake = .25; for (const r of raptors) if (!r.burnt && r.pos.distanceTo(P.pos) < 30) scare(r, 4, false); for (const p of pteros) p.swoop = 0; } }
  else if (a === 'cam') setCam((cam.mode + 1) % CAMS.length);
  else if (a === 'go') { if (offered) startMission(offered); }
}
const KEYS = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', Space: 'jump', KeyF: 'fire', KeyX: 'fire', KeyQ: 'roar', KeyR: 'roar', KeyE: 'go', Enter: 'go', KeyC: 'cam', KeyM: 'map', KeyP: 'pause' };
addEventListener('keydown', e => { const a = KEYS[e.code]; if (!a) return; e.preventDefault(); if (e.repeat) return; held[a] = true; act(a); });
addEventListener('keyup', e => { const a = KEYS[e.code]; if (a) held[a] = false; });
// Mouse: drag to look round, wheel to zoom. Touch: left half is a joystick, right half looks round.
const drags = new Map();
addEventListener('pointerdown', e => {
  if (e.target.tagName === 'BUTTON') return;
  if (e.pointerType === 'touch') $('touch').style.display = 'block';
  if (state === 'title') return act('start');
  if (mapOpen) { if (e.target.id === 'bigMap') globe.drag = { x: e.clientX, y: e.clientY }; else act('map'); return; }
  const isStick = e.pointerType === 'touch' && e.clientX < innerWidth / 2;
  drags.set(e.pointerId, { x: e.clientX, y: e.clientY, ox: e.clientX, oy: e.clientY, isStick });
  if (isStick) { const s = $('stick'); s.style.display = 'block'; s.style.left = e.clientX - 60 + 'px'; s.style.top = e.clientY - 60 + 'px'; }
});
addEventListener('pointermove', e => {
  if (globe.drag) { globe.yaw -= (e.clientX - globe.drag.x) * .008; globe.pitch = clamp(globe.pitch - (e.clientY - globe.drag.y) * .008, -1.5, 1.5); globe.drag = { x: e.clientX, y: e.clientY }; drawGlobe(); return; }
  const d = drags.get(e.pointerId); if (!d) return;
  if (d.isStick) { stick.x = clamp((e.clientX - d.ox) / 55, -1, 1); stick.y = clamp(-(e.clientY - d.oy) / 55, -1, 1); return; }
  const dx = e.clientX - d.x, dy = e.clientY - d.y; d.x = e.clientX; d.y = e.clientY;
  if (Math.abs(e.clientX - d.ox) + Math.abs(e.clientY - d.oy) < 6) return;
  if (cam.mode !== FREE_CAM) setCam(FREE_CAM);
  cam.yaw -= dx * .006; cam.pitch = clamp(cam.pitch + dy * .005, -.05, 1.45);
});
const endDrag = e => { globe.drag = null; const d = drags.get(e.pointerId); if (d && d.isStick) { stick.x = stick.y = 0; $('stick').style.display = 'none'; } drags.delete(e.pointerId); };
addEventListener('pointerup', endDrag); addEventListener('pointercancel', endDrag);
addEventListener('wheel', e => { cam.zoom = clamp(cam.zoom * (1 + e.deltaY * .001), .45, 2.6); }, { passive: true });
for (const [id, a] of [['bJump', 'jump'], ['bFire', 'fire'], ['bRoar', 'roar'], ['bGo', 'go'], ['bCam', 'cam'], ['bMap', 'map']]) $(id).addEventListener('pointerdown', e => { e.stopPropagation(); act(a); });
const padWas = {};
function pollPad(dt) {
  const p = navigator.getGamepads && [...navigator.getGamepads()].find(Boolean);
  pad.x = pad.y = 0; if (!p) return;
  const b = i => !!(p.buttons[i] && p.buttons[i].pressed), dead = v => Math.abs(v) > .18 ? v : 0;
  pad.x = dead(p.axes[0]) + (b(15) ? 1 : 0) - (b(14) ? 1 : 0); pad.y = -dead(p.axes[1]) + (b(12) ? 1 : 0) - (b(13) ? 1 : 0);
  const rx = dead(p.axes[2] || 0), ry = dead(p.axes[3] || 0);
  if (rx || ry) { if (cam.mode !== FREE_CAM) setCam(FREE_CAM); cam.yaw -= rx * dt * 2.5; cam.pitch = clamp(cam.pitch + ry * dt * 1.5, -.05, 1.45); }
  const now = { jump: b(0), fire: b(1) || b(2) || b(7), roar: b(3), cam: b(4), go: b(5), map: b(9) || b(8) };
  for (const a in now) { if (now[a] && !padWas[a]) act(a); padWas[a] = now[a]; }
}

// ---------------------------------------------------------------- the player
function hurt(fromX, fromZ) {
  if (P.invT > 0 || P.flyT > 0) return;
  P.hearts--; P.invT = 1.6; shake = .5; sfx.hit();
  const dx = P.pos.x - fromX, dz = P.pos.z - fromZ, d = Math.hypot(dx, dz) || 1; P.pos.x += dx / d * 2.5; P.pos.z += dz / d * 2.5;
  if (P.hearts <= 0) {                            // no game over: back to the nest, hearts refilled
    const n = placeById('nest'); layPatchNow(n.dir); P.pos.set(n.x, n.y, n.z); cam.target.copy(P.pos); P.hearts = MAX_HEARTS; P.speed = 0; P.alt = 0;
    if (active) endMission(false); toast('Ouch! Back to the nest for a rest.', 3);
  }
  hud();
}
const canGo = (x, z, from, flying) => flying || !(getH(x, z) > from + .02 && getSlope(x, z) > 1.1);     // too steep to climb?
function updatePlayer(dt) {
  let ix = (held.right ? 1 : 0) - (held.left ? 1 : 0) + stick.x + pad.x, iy = (held.up ? 1 : 0) - (held.down ? 1 : 0) + stick.y + pad.y;
  if (state !== 'play') ix = iy = 0;
  const mag = Math.min(1, Math.hypot(ix, iy)), flying = P.flyT > 0;
  // Steering is relative to the camera: "up" runs away from the viewer
  const mx = -Math.sin(cam.yaw) * iy + Math.cos(cam.yaw) * ix, mz = -Math.cos(cam.yaw) * iy - Math.sin(cam.yaw) * ix;
  let turn = 0;
  if (mag > .1) { const d = angDiff(P.yaw, Math.atan2(-mx, -mz)), rate = dt * (flying ? 2.6 : 6.5); turn = clamp(d, -1, 1); P.yaw += clamp(d, -rate, rate); }
  P.lean += (turn - P.lean) * Math.min(1, dt * 6);
  const ground = getH(P.pos.x, P.pos.z), swimming = ground < -.7 && !flying;
  const top = flying ? 30 : swimming ? 5.5 : roadDist(P.pos.x, P.pos.z) < 3.6 ? 15 : 11.5;
  P.stun -= dt;
  const want = flying ? Math.max(22, top * mag) : P.stun > 0 ? 0 : top * mag * (1 - Math.abs(turn) * .35);
  P.speed += (want - P.speed) * Math.min(1, dt * (want > P.speed ? 3 : 7));
  const sx = -Math.sin(P.yaw) * P.speed * dt, sz = -Math.cos(P.yaw) * P.speed * dt;
  if (canGo(P.pos.x + sx, P.pos.z + sz, ground, flying)) { P.pos.x += sx; P.pos.z += sz; }
  else if (canGo(P.pos.x + sx, P.pos.z, ground, flying)) P.pos.x += sx;
  else if (canGo(P.pos.x, P.pos.z + sz, ground, flying)) P.pos.z += sz;
  else P.speed *= .5;
  if (!flying) pushOut(P.pos, 1.1);
  if (flying) { P.flyT -= dt; P.vy = 0; P.alt += (12 - P.alt) * Math.min(1, dt * 2); if (P.flyT <= 0) P.invT = 1.5; }
  else { P.vy -= 26 * dt; P.alt += P.vy * dt; if (P.alt <= 0) { P.alt = 0; P.vy = 0; } }
  const g2 = getH(P.pos.x, P.pos.z);
  P.pos.y = Math.max(g2, -1.3) + P.alt;
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
  const pitch = P.alt > .1 || swimming ? 0 : clamp(Math.atan2(getH(P.pos.x + fx * 1.6, P.pos.z + fz * 1.6) - getH(P.pos.x - fx * 1.6, P.pos.z - fz * 1.6), 3.2), -.5, .5);
  P.chompT -= dt; P.roarT -= dt; P.invT -= dt; P.fireT -= dt;
  const mouth = P.fireT > 0 || P.roarT > 2.2 ? .95 : P.chompT > 0 ? .7 * Math.sin(P.chompT / .25 * Math.PI) : 0;
  dino.group.position.copy(P.pos); dino.group.rotation.y = P.yaw;
  dino.pose(dt, { v: P.speed, air: P.alt > .1 && !flying, flying, vy: P.vy, lean: P.lean, pitch, mouth, time });
  dino.group.visible = P.invT <= 0 || Math.floor(time * 14) % 2 === 0;
  scene.position.set(-P.pos.x, 0, -P.pos.z); scene.updateMatrix(); scene.matrixWorld.copy(scene.matrix);   // the land slides, the player stays at the centre
  dino.group.updateMatrixWorld(true);
  P.fuelT += dt; if (P.fuelT > 10) { P.fuelT = 0; if (P.fuel < MAX_FUEL) { P.fuel++; hud(); } }

  // Effects: dust, splashes, rocket exhaust, fire
  P.dustT -= dt;
  if (P.speed > 4 && P.alt < .1 && P.dustT <= 0) {
    P.dustT = .1;
    if (swimming || g2 < .1) smoke.emit(P.pos.x + J(-.8, .8), .2, P.pos.z + J(-.8, .8), { vy: J(1, 3), life: .5, s0: .5, s1: 1.8, c0: [.9, .95, 1], c1: [.8, .9, 1], a: .5 });
    else smoke.emit(P.pos.x + J(-.5, .5), P.pos.y + .2, P.pos.z + J(-.5, .5), { vy: J(.3, 1), life: .6, s0: .5, s1: 1.9, c0: [.6, .52, .4], c1: [.7, .62, .5], a: .3 });
  }
  if (flying) for (const s of [-.3, .3]) {
    scene.worldToLocal(dino.pack.localToWorld(tmp.set(s, 0, .75)));
    for (let i = 0; i < 3; i++) flames.emit(tmp.x, tmp.y, tmp.z, { vx: -fx * 14 + J(-1, 1), vy: J(-1, 1), vz: -fz * 14 + J(-1, 1), life: J(.15, .3), s0: 1, s1: .2, c0: [.7, .85, 1], c1: [1, .4, .05] });
    smoke.emit(tmp.x - fx * 1.5, tmp.y, tmp.z - fz * 1.5, { vy: J(-.5, .5), life: 1.3, s0: .7, s1: 3.5, c0: [.85, .85, .85], c1: [.95, .95, .95], a: .3 });
  }
  if (P.fireT > 0) {
    scene.worldToLocal(dino.mouth.getWorldPosition(tmp));
    // Aim help: lean the flame towards the nearest thing that can burn
    const reach = Math.min(18, (1.05 - P.fireT) * 60), aim = tmp2.set(fx, 0, fz); let best = null, bestD = 1e9;
    for (const t of fireTargets()) {
      const dx = t.pos.x - P.pos.x, dz = t.pos.z - P.pos.z, dy = t.pos.y + t.y - tmp.y, d = Math.hypot(dx, dz);
      if (d > 22 || d < .5 || (dx * fx + dz * fz) / d < .8 || Math.abs(dy) > 9) continue;
      if (d < bestD && !t.tree) { bestD = d; best = t; aim.set(dx, dy, dz).normalize(); }
      if (d < reach) t.hit();
    }
    for (let i = 0; i < 9; i++) { const sp = J(20, 32); flames.emit(tmp.x, tmp.y, tmp.z, { vx: aim.x * sp + J(-3, 3), vy: aim.y * sp + J(-1.5, 3), vz: aim.z * sp + J(-3, 3), life: J(.35, .6), s0: .7, s1: J(2.6, 4.4), c0: FIRE0, c1: FIRE1, a: .55 }); }
    smoke.emit(tmp.x + aim.x * 9, tmp.y + 1, tmp.z + aim.z * 9, { vx: aim.x * 5, vy: 3, vz: aim.z * 5, life: .9, s0: 1, s1: 4, c0: [.15, .15, .15], c1: [.3, .3, .3], a: .22 });
    fireLight.position.set(tmp.x + aim.x * 4, tmp.y, tmp.z + aim.z * 4); fireLight.intensity = 2.4 + Math.sin(time * 40) * .5;
  } else fireLight.intensity = 0;
  // Lava burns
  if (Math.hypot(P.pos.x - VOLCANO.x, P.pos.z - VOLCANO.z) < 16 && P.pos.y < VOLCANO.lavaY + .6 && !flying) { hurt(VOLCANO.x, VOLCANO.z); P.vy = 13; P.alt = .2; }
  // Arriving somewhere
  const where = nearPlace(P.pos.x, P.pos.z, 42);
  if (where !== P.where) { P.where = where; if (where && state === 'play') toast(where.name, 2); }
  $('bar').style.display = flying ? 'block' : 'none'; if (flying) $('barFill').style.width = P.flyT / 8 * 100 + '%';
}
const fireLight = new THREE.PointLight(0xff7a20, 0, 26); scene.add(fireLight);

// ---------------------------------------------------------------- the map
function mapMarks(g, toXY, big) {
  const dot = (x, z, r, fill, edge) => { const [px, py] = toXY(x, z, edge); g.beginPath(); g.arc(px, py, r, 0, 7); g.fillStyle = fill; g.fill(); g.lineWidth = 1.5; g.strokeStyle = '#000'; g.stroke(); return [px, py]; };
  for (const p of PLACES) {
    if (Math.hypot(p.x - P.pos.x, p.z - P.pos.z) > 1700 && !(active && active.def.to === p.id)) continue;
    const [px, py] = dot(p.x, p.z, big ? 9 : 6, p.done ? '#40e070' : MISSIONS[p.id] ? '#ffd040' : '#fff', true);
    if (big) { g.font = 'bold 17px system-ui'; g.textAlign = 'center'; g.lineWidth = 4; g.strokeStyle = '#000'; g.strokeText(p.name, px, py - 14); g.fillStyle = '#fff'; g.fillText(p.name, px, py - 14); }
  }
  for (const p of pickups) if (p.mission) dot(p.obj.position.x, p.obj.position.z, 4, '#ffe060', true);
  for (const p of pickups) if (p.kind === 'rocket' && p.cool <= 0) dot(p.obj.position.x, p.obj.position.z, 4, '#50c8ff', false);
  for (const t of thorns) dot(t.obj.position.x, t.obj.position.z, 4, '#ffe060', true);
  for (const r of raptors) dot(r.pos.x, r.pos.z, 4, '#ff4030', r.mission);
  for (const p of pteros) dot(p.pos.x, p.pos.z, 4, '#ff4030', true);
  if (active && active.rings[active.progress]) { const r = active.rings[active.progress].position; dot(r.x, r.z, 6, '#ffe060', true); }
  const [px, py] = toXY(P.pos.x, P.pos.z, true);  // the player: an arrow pointing the way it faces
  g.save(); g.translate(px, py); g.rotate(-P.yaw); g.beginPath(); g.moveTo(0, -10); g.lineTo(7, 8); g.lineTo(0, 4); g.lineTo(-7, 8); g.closePath(); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#000'; g.stroke(); g.restore();
}
function drawMini() {
  const g = $('mini').getContext('2d'), S = 180, span = 300, sc = S / span, k = mapBase.width / (2 * MAP_R);
  g.save(); g.beginPath(); g.arc(S / 2, S / 2, S / 2, 0, 7); g.clip();
  g.fillStyle = '#5a6a70'; g.fillRect(0, 0, S, S);
  g.drawImage(mapBase, (P.pos.x - span / 2 + MAP_R) * k, (P.pos.z - span / 2 + MAP_R) * k, span * k, span * k, 0, 0, S, S);
  mapMarks(g, (x, z, edge) => {                   // far-off places sit on the rim, showing the way
    let dx = (x - P.pos.x) * sc, dy = (z - P.pos.z) * sc; const d = Math.hypot(dx, dy), max = S / 2 - 7;
    if (d > max) { if (!edge) return [-99, -99]; dx *= max / d; dy *= max / d; }
    return [S / 2 + dx, S / 2 + dy];
  }, false);
  g.restore();
}
// The globe: the whole planet as a ball, the player's spot facing the viewer and north at the top. Drag to turn it.
const globe = { yaw: 0, pitch: 0, drag: null };
function drawGlobe() {
  const c = $('bigMap'), g = c.getContext('2d'), S = c.width, rad = S / 2 - 10, img = g.createImageData(S, S), d = img.data;
  const right = chart.ex.clone(), up = new V3(), front = chart.toDir(P.pos.x, P.pos.z, new V3());
  right.addScaledVector(front, -right.dot(front)).normalize(); up.crossVectors(front, right);
  right.applyAxisAngle(up, globe.yaw); front.applyAxisAngle(up, globe.yaw); up.applyAxisAngle(right, globe.pitch); front.applyAxisAngle(right, globe.pitch);
  for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
    const sx = (px - S / 2) / rad, sy = -(py - S / 2) / rad, r2 = sx * sx + sy * sy, k = (py * S + px) * 4;
    if (r2 > 1) { const halo = Math.max(0, 1 - (Math.sqrt(r2) - 1) * 12); d[k] = 20 + 90 * halo; d[k + 1] = 28 + 130 * halo; d[k + 2] = 48 + 170 * halo; d[k + 3] = 255; continue; }
    const sz = Math.sqrt(1 - r2), x = right.x * sx + up.x * sy + front.x * sz, y = right.y * sx + up.y * sy + front.y * sz, z = right.z * sx + up.z * sy + front.z * sz;
    const i = clamp(Math.floor((Math.atan2(z, x) / (2 * Math.PI) + .5) * GLOBE_W), 0, GLOBE_W - 1), j = clamp(Math.floor((.5 - Math.asin(clamp(y, -1, 1)) / Math.PI) * GLOBE_H), 0, GLOBE_H - 1), m = (j * GLOBE_W + i) * 3, sh = .5 + .5 * sz;
    d[k] = globePix[m] * sh; d[k + 1] = globePix[m + 1] * sh; d[k + 2] = globePix[m + 2] * sh; d[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const spot = dir => { const z = dir.dot(front); return z > .04 ? [S / 2 + dir.dot(right) * rad, S / 2 - dir.dot(up) * rad, z] : null; };
  g.textAlign = 'center'; g.lineJoin = 'round';
  for (const p of PLACES) {
    const s = spot(p.dir); if (!s) continue;
    g.beginPath(); g.arc(s[0], s[1], 6, 0, 7); g.fillStyle = p.done ? '#40e070' : MISSIONS[p.id] ? '#ffd040' : '#fff'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = '#000'; g.stroke();
    if (s[2] > .8) { g.font = 'bold 14px system-ui'; g.lineWidth = 3.5; g.strokeText(p.name, s[0], s[1] - 10); g.fillStyle = '#fff'; g.fillText(p.name, s[0], s[1] - 10); }
  }
  const v = spot(VOLCANO.dir); if (v) { g.font = '24px system-ui'; g.fillText('🌋', v[0], v[1] + 8); }
  const me = spot(chart.toDir(P.pos.x, P.pos.z, new V3()));
  if (me) { g.save(); g.translate(me[0], me[1]); g.rotate(-P.yaw); g.beginPath(); g.moveTo(0, -12); g.lineTo(8, 9); g.lineTo(0, 5); g.lineTo(-8, 9); g.closePath(); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#000'; g.stroke(); g.restore(); }
  const todo = PLACES.filter(p => MISSIONS[p.id] && !p.done).map(p => [Math.hypot(p.x - P.pos.x, p.z - P.pos.z), p]).sort((a, b) => a[0] - b[0]).slice(0, 7);
  $('mapList').innerHTML = `<b style="font-size:24px">Planet Dino</b><br>⭐ ${P.stars} of ${Object.keys(MISSIONS).length} stars won<br><br><b>Nearest missions</b><br>` +
    todo.map(([dist, p]) => `☆ ${p.name}: ${MISSIONS[p.id].title} · ${dist < 950 ? Math.round(dist / 10) * 10 + ' m' : (dist / 1000).toFixed(1) + ' km'}`).join('<br>') +
    '<br><br>🟡 mission &nbsp; 🟢 done<br>Drag the globe to turn it<br>Press M or tap here to close';
}

// ---------------------------------------------------------------- main loop
function step(dt) {
  pollPad(dt);
  if (paused || mapOpen || state === 'loading') return;
  time += dt; frameNo++;
  tendPatch(P.pos.x, P.pos.z);
  updatePlayer(dt);
  updateRaptors(dt); updatePteros(dt); updateThorns(dt); updatePickups(dt);
  if (state === 'play') updateMission(dt);
  updateCover(P.pos.x, P.pos.z);
  updateAmbience(dt, time, P.pos); updateTreeFires(dt, P.pos);
  for (const p of PLACES) { p.ring.rotation.z = time; p.beam.material.opacity = .13 + Math.sin(time * 2 + p.x) * .04; }
  flames.update(dt); smoke.update(dt);
  updateCamera(dt);
  aimSun(tmp.set(0, P.pos.y, 0));
  if (frameNo % 4 === 0) drawMini();
}
function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.fov = innerWidth < innerHeight ? 74 : 58; camera.updateProjectionMatrix();
  const px = renderer.getDrawingBufferSize(new THREE.Vector2()).y * .5 / Math.tan(camera.fov * Math.PI / 360);
  flames.mat.uniforms.scale.value = smoke.mat.uniforms.scale.value = px;
}
addEventListener('resize', resize);
function init() {
  setupSky(); buildWorld(); layPatchNow(HOME.o); farMissions();
  setupCreatures();
  dino = makeRaptor(PLAYER_LOOK); scene.add(dino.group);
  makeItemModels(); scatterPickups();
  for (const [x, z] of [[-40, -150], [60, 300], [330, 30], [-330, 20]]) for (let i = 0; i < 3; i++) { const [rx, rz] = landNear(x, z, 2, 14); addRaptor(rx, rz, false); }
  PLACES.filter(p => !p.home).forEach((p, n) => { if (n % 3 === 0) { const a = R(0, 6.28); for (let i = 0; i < 3; i++) addRaptor(p.x + Math.cos(a) * 70 + R(-8, 8), p.z + Math.sin(a) * 70 + R(-8, 8), false); } });
  const n = placeById('nest'); P.pos.set(n.x, n.y, n.z); P.yaw = 2.4; cam.target.copy(P.pos); cam.yaw = P.yaw + 2.6;
  for (const p of PLACES) if (!MISSIONS[p.id]) { p.beam.material.color.set(0xffffff); p.ring.material.color.set(0xffffff); }
  resize(); hud(); setCam(0);
  $('help').innerHTML = 'Move: WASD or arrows · Jump: Space · Fire: F · Roar: Q · Start mission: E<br>Camera: C, drag to look, wheel to zoom · Map: M · Pause: P';
  $('overlay').innerHTML = '<div><h1>Dino World</h1><p style="font-size:26px">Press Space or tap to start</p></div><div><p>Roam a whole planet: follow the roads to the beams of light, and win a star at every place.</p></div>';
  $('loading').style.display = 'none';
  state = 'title';
  let last = performance.now();
  const frame = now => { requestAnimationFrame(frame); const dt = Math.min((now - last) / 1000, .05); last = now; step(dt); renderer.render(root, camera); };
  requestAnimationFrame(frame);
}
loadAssets(() => setTimeout(init, 30));
