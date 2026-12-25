'use strict';
// What can be seen from a point: walls are the transparent parts of the minimap, smokes block players as well.
// Checked in our replays: the line from the killer to the victim is free of such walls in 99% of 7151 gun kills on six maps.
// Heights, boxes and doors are not known, so the real view can be smaller.

const SIGHT_SIZE = 1024;                     // the minimap is read at this size
const SIGHT_STEP = 25, WALL_MIN = 40;        // world units: length of one step; thinner gaps in the picture are not walls
const PLAYER_VIEW = 5000, PLAYER_FOV = 103;  // the game's field of view is 103° wide
const OPEN_VOID = /Infinity/;                // Abyss: the empty parts are pits one can look across

const sightMasks = new Map();   // map picture → 0 = wall, 1 = floor, 2 = bright line (outline of a box, a ledge or the wall itself)

function readWalls(img, url) {
  if (sightMasks.has(url)) return;
  const c = document.createElement('canvas');
  c.width = c.height = SIGHT_SIZE;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, SIGHT_SIZE, SIGHT_SIZE);
  try {
    const px = g.getImageData(0, 0, SIGHT_SIZE, SIGHT_SIZE).data, mask = new Uint8Array(SIGHT_SIZE * SIGHT_SIZE);
    for (let i = 0; i < mask.length; i++) mask[i] = px[i * 4 + 3] <= 100 ? 0 : Math.min(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]) > 165 ? 2 : 1;
    sightMasks.set(url, mask);
  } catch { /* the picture came without permission to read it: nothing blocks the view */ }
}

const wallMask = () => (S.mapInfo?.xMultiplier && !OPEN_VOID.test(S.data.map) && sightMasks.get(S.mapInfo.displayIcon)) || null;

// How far a ray gets, in world units. `smokes` = [{ x, y, r }]. `clearLength` = the part before the first box or ledge.
let clearLength = 0;
function rayLength(mask, x, y, dx, dy, far, smokes) {
  for (const s of smokes) {
    const mx = s.x - x, my = s.y - y, along = mx * dx + my * dy, off = mx * mx + my * my - along * along, r2 = s.r * s.r;
    if (off >= r2) continue;
    const half = Math.sqrt(r2 - off);
    if (along + half > 0) far = Math.min(far, Math.max(0, along - half));
  }
  clearLength = far;
  if (!mask) return far;
  let line = 0;
  const [u0, v0] = toUV(x, y), [u1, v1] = toUV(x + dx * SIGHT_STEP, y + dy * SIGHT_STEP);
  const du = (u1 - u0) * SIGHT_SIZE, dv = (v1 - v0) * SIGHT_SIZE;
  let u = u0 * SIGHT_SIZE, v = v0 * SIGHT_SIZE, gap = 0, open = false;
  for (let d = 0; d < far; d += SIGHT_STEP, u += du, v += dv) {
    if (u >= 0 && v >= 0 && u < SIGHT_SIZE && v < SIGHT_SIZE && mask[(v | 0) * SIGHT_SIZE + (u | 0)]) {
      if (!line && d > 75 && mask[(v | 0) * SIGHT_SIZE + (u | 0)] === 2) line = d;
      open = true; gap = 0;
      continue;
    }
    gap += SIGHT_STEP;
    if (open ? gap > WALL_MIN : d > 150) {   // an arrow sticks in the wall itself
      far = Math.max(0, d - gap + SIGHT_STEP);
      break;
    }
  }
  clearLength = line && far - line > 100 ? line : far;   // the last line is the wall
  return far;
}

// Outline of the visible area in world units; a full circle without `yaw`.
function sightArea(x, y, far, { yaw = 0, fov = 360, smokes = [] } = {}) {
  const mask = wallMask(), n = Math.ceil(fov / 1.5), pts = fov < 360 ? [[x, y]] : [];
  for (let i = 0; i <= n; i++) {
    const a = (yaw - fov / 2 + fov * i / n) * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a);
    const d = rayLength(mask, x, y, dx, dy, far, smokes);
    pts.push([x + dx * d, y + dy * d]);
  }
  return pts;
}

// What a reveal reaches: `full` stops at walls, `clear` also at the first box or ledge. Lengths for every half degree.
// In our replays 345 of 348 enemies revealed by Sova were inside `full`; boxes and heights hid half of the others who stood there,
// inside `clear` it was 71%. null = the device hangs above a building and looks over the walls.
const REVEAL_RAYS = 720;
function revealArea(x, y, far) {
  const mask = wallMask();
  if (!mask) return null;
  const at = (dx, dy) => { const [u, v] = toUV(x + dx, y + dy); return mask[(v * SIGHT_SIZE | 0) * SIGHT_SIZE + (u * SIGHT_SIZE | 0)]; };
  let floor = false;
  for (let r = 0; r <= 150 && !floor; r += 25) for (let a = 0; a < 16; a++) floor ||= !!at(Math.cos(a * Math.PI / 8) * r, Math.sin(a * Math.PI / 8) * r);
  if (!floor) return null;
  const full = [], clear = [];
  for (let i = 0; i < REVEAL_RAYS; i++) {
    const a = i / REVEAL_RAYS * Math.PI * 2;
    full.push(rayLength(mask, x, y, Math.cos(a), Math.sin(a), far, []));
    clear.push(clearLength);
  }
  return { full: noNeedles(full), clear: noNeedles(clear) };
}
// Rays that slip through a gap of the picture make needles; an opening narrower than 2.5° is dropped.
function noNeedles(d) {
  const n = d.length, w = 2, pass = (a, f) => a.map((_, i) => { let m = a[i]; for (let k = -w; k <= w; k++) m = f(m, a[(i + k + n) % n]); return m; });
  return pass(pass(d, Math.min), Math.max);
}

function tracePoints(pts) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => { const [sx, sy] = toScreen(x, y); if (i) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy); });
  ctx.closePath();
}

function smokesAt(t, r) {
  return S.data.abilities.filter((a) => a.area?.smoke && a.t <= t && a.until >= t && a.end >= t && a.t >= r.start - 1).map((a) => ({ x: a.x, y: a.y, r: a.area.r }));
}

// What a living player looks at, fading with the distance.
function drawView(pos, col, smokes) {
  const [x, y] = toScreen(pos.x, pos.y), far = unitsToPx(PLAYER_VIEW), g = ctx.createRadialGradient(x, y, 0, x, y, far);
  g.addColorStop(0, hexA(col, 0.32)); g.addColorStop(0.5, hexA(col, 0.14)); g.addColorStop(1, hexA(col, 0));
  tracePoints(sightArea(pos.x, pos.y, PLAYER_VIEW, { yaw: pos.yaw, fov: PLAYER_FOV, smokes }));
  ctx.fillStyle = g;
  ctx.fill();
}
