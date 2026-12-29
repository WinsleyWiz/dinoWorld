'use strict';
// ============================================================================
// planet.js — the round world: flat "charts" laid on the sphere, the shape of the land, biomes, roads
// ============================================================================
// The game itself runs on a flat sheet (x, z, with y up). A Chart says where on the planet that sheet is
// laid: its centre touches the sphere at `o`, and distances and directions from the centre are true. When
// the player has gone some way, a new chart is laid under them (see world.js), so the sheet never has to
// stretch far. Anything that must stay put on the planet is remembered as a direction from the planet's centre.
class Chart {
  constructor(o, ex) {
    this.o = o.clone().normalize();
    this.ex = ex.clone().addScaledVector(this.o, -ex.dot(this.o)).normalize();
    this.ez = new V3().crossVectors(this.ex, this.o);
  }
  toDir(x, z, out) {
    const d = Math.hypot(x, z);
    if (d < 1e-6) return out.copy(this.o);
    const th = d / PLANET_R, s = Math.sin(th) / d;
    return out.copy(this.o).multiplyScalar(Math.cos(th)).addScaledVector(this.ex, x * s).addScaledVector(this.ez, z * s);
  }
  // Writes x and z into `out`; returns the distance from the chart's centre
  toLocal(dir, out) {
    const th = Math.acos(clamp(dir.dot(this.o), -1, 1)), tx = dir.dot(this.ex), tz = dir.dot(this.ez), k = th * PLANET_R / (Math.hypot(tx, tz) || 1);
    out.x = tx * k; out.z = tz * k;
    return th * PLANET_R;
  }
}
const HOME = new Chart(new V3(0, 1, 0), new V3(1, 0, 0));       // the home valley sits at the top of the planet
const arc = (a, b) => Math.acos(clamp(a.dot(b), -1, 1)) * PLANET_R;   // distance over the ground between two directions

// ---------------------------------------------------------------- roads, found quickly from any point
// Every road is a line of points. The points are filed in a coarse 3D grid so "how far is the nearest road?"
// only has to look in one box.
const roads = [];                                // { a, b, pts: [V3 dir], ty: [road height], len }
const ROAD_BOX = 24, roadBoxes = new Map();
const boxKey = (i, j, k) => (i * 73856093) ^ (j * 19349663) ^ (k * 83492791);
function fileRoad(road) {
  road.pts.forEach((d, n) => {
    const x = d.x * PLANET_R, y = d.y * PLANET_R, z = d.z * PLANET_R, rec = [x, y, z, road.ty[n]];
    const ci = Math.floor(x / ROAD_BOX), cj = Math.floor(y / ROAD_BOX), ck = Math.floor(z / ROAD_BOX);
    for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) for (let k = ck - 1; k <= ck + 1; k++) {
      const key = boxKey(i, j, k); let list = roadBoxes.get(key); if (!list) roadBoxes.set(key, list = []); list.push(rec);
    }
  });
  roads.push(road);
}
const nearRoad = { d: 1e9, y: 0 };
function roadNear(dir) {                         // fills nearRoad with the distance to, and height of, the nearest road
  const x = dir.x * PLANET_R, y = dir.y * PLANET_R, z = dir.z * PLANET_R;
  const list = roadBoxes.get(boxKey(Math.floor(x / ROAD_BOX), Math.floor(y / ROAD_BOX), Math.floor(z / ROAD_BOX)));
  let best = 1e18, by = 0;
  if (list) for (const r of list) { const d = (r[0] - x) ** 2 + (r[1] - y) ** 2 + (r[2] - z) ** 2; if (d < best) { best = d; by = r[3]; } }
  nearRoad.d = Math.sqrt(best); nearRoad.y = by;
  return nearRoad.d;
}
// Smooth a road's heights along its length, so it climbs and falls gently
function gradeRoad(ty) {
  for (let pass = 0; pass < 4; pass++) for (let i = 1; i < ty.length - 1; i++) {
    let s = 0, n = 0; for (let k = Math.max(0, i - 5); k <= Math.min(ty.length - 1, i + 5); k++) { s += ty[k]; n++; }
    ty[i] = Math.max(1.3, s / n);
  }
}

// ---------------------------------------------------------------- the shape of the land
const farPlaces = [];                            // places beyond the home valley: { dir, y }, each on a levelled plot
const _h = { x: 0, z: 0 };
// Height and biome at a point of the planet. out: { h, desert, snow, jungle }. `bare` leaves out roads and plots.
function landAt(dir, out, bare) {
  const x = dir.x * PLANET_R, y = dir.y * PLANET_R, z = dir.z * PLANET_R;
  const cont = fbm(x * .00042 + 11, y * .00042 + 3, z * .00042 + 7);                 // continents and seas
  const warm = vnoise(x * .0005 + 40, y * .0005, z * .0005 + 9), wet = vnoise(x * .00055 + 5, y * .00055 + 70, z * .00055);
  const ridge = 1 - Math.abs(vnoise(x * .0011 + 20, y * .0011, z * .0011) * 2 - 1);
  const range = smooth(.55, .75, vnoise(x * .0007 + 3, y * .0007 + 8, z * .0007)) * ridge * ridge;   // mountain ranges
  let h = (cont - .43) * 90;
  h = h > 0 ? 4 + h * .55 : h * 1.3;
  h += (fbm(x * .004, y * .004, z * .004) - .5) * 30 * smooth(-2, 8, h) + (vnoise(x * .016, y * .016, z * .016) - .5) * 5 * smooth(0, 6, h) + range * 150 * smooth(2, 14, h);
  let desert = smooth(.56, .66, warm) * (1 - smooth(.4, .55, wet)), jungle = smooth(.54, .64, warm) * smooth(.5, .62, wet), snow = 1 - smooth(.37, .47, warm);
  const hd = HOME.toLocal(dir, _h);              // the home valley keeps its own hand-made shape
  if (hd < 600) { const w = 1 - smooth(520, 600, hd); h = lerp(h, homeH(_h.x, _h.z), w); desert *= 1 - w; jungle *= 1 - w; snow *= 1 - w; }
  if (!bare) {
    for (const p of farPlaces) { const c = dir.dot(p.dir); if (c > .99988) { const d = Math.acos(Math.min(1, c)) * PLANET_R; h = lerp(p.y, h, smooth(22, 48, d)); } }
    if (roadNear(dir) < 11) h = lerp(h, nearRoad.y, 1 - smooth(4, 11, nearRoad.d));
  }
  out.h = h; out.desert = desert; out.snow = snow; out.jungle = jungle;
  return out;
}
