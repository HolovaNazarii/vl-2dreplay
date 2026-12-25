'use strict';
// True outlines of abilities: beams, waves, walls, cones and burning ground.
// The place, the direction and most outlines come from the replay itself; sizes in metres are from wiki.playvalorant.com, patch 13.11.
// Checked in 55 replays: all 103 hits of Sova's ultimate and 99% of the fire damage fall inside these shapes.
// Heights are ignored: the map is flat.

// Strips in front of the object: [object, from, to, width, wind-up, seconds it then lasts, how it spreads]
//   all = everything at once, front = a wave runs along it, steps = one segment after another, sides = opens from the middle to both sides
const STRIPS = [
  [/^Laser_Hunter_X/, 0, 66, 3.52, 1, 0.8, 'all'],               // Sova, Hunter's Fury
  [/Breach_E_SweetSpotFissure/, 0, 48, 8, 1.1, 0.8, 'all'],      // Breach, Fault Line: the length comes from the charge
  [/Breach_4_FusionBlast/, 0, 13, 6, 2.2, 0.8, 'all'],           // Breach, Aftershock: the wiki says 10 m, but it hit at 12.4 and 13 m
  [/Breach_X_Shockwave/, 0, 32, 18, 0.6, 2.05, 'front'],         // Breach, Rolling Thunder
  [/BountyHunter_X_WaveForm/, 0, 40, 20, 0.6, 3.55, 'front'],    // Fade, Nightfall
  [/Terra_X_DelayedBeam_Beam/, 0, 13.5, 36, 1, 0.6, 'sides'],    // Waylay, Convergent Paths
  [/Sequoia_X_LineCapture/, 0, 36, 15, 0.9, 0.8, 'all'],         // Iso, Kill Contract
  [/Cashew_X_SegmentManager/, 0, 32, 12, 3.08, 5, 'steps'],      // Tejo, Armageddon: 16 segments, one every 0.25 s
  [/SoundSensor_SweetSpotFissure/, 0, 9, 8, 0.5, 0.8, 'all'],    // Deadlock, Sonic Sensor going off
];
const CONES = [[/Iris_X_SonicWave/, 40, 60, 1.6, 0.8]];          // Miks, Bassquake: [object, metres, degrees, wind-up, seconds]
// Things that fly through walls: [projectile, radius]
const MISSILES = [[/Wraith_Q_NearsightMissile/, 4.3], [/Sequoia_Q_FragileMissile/, 3]];   // Omen, Paranoia; Iso, Undercut
const TURRET_ANGLE = 100, TURRET_SHOWN = 20;                      // Killjoy: the turret sees any distance, the cone fades out
const SAGE_SEGMENT = [2.6, 1.5], TUNNEL_WIDTH = 3.5;              // Sage: one of four pieces of the wall; Neon: distance between the walls
// Iso's moving wall seen from above, metres [forward, side]: measured from the bullets that hit its sides.
const COVER = [[-1.4, -2.15], [-1.15, -2], [0, -1.2], [0, 1.2], [-1.15, 2], [-1.4, 2.15]];
const SPIKE_TRAP = 0.08;                                         // opacity of things that are only waiting

const M = 100;   // world units in a metre
const turned = (x, y, yaw) => { const c = Math.cos(yaw * Math.PI / 180), s = Math.sin(yaw * Math.PI / 180); return (f, side) => [x + (f * c - side * s) * M, y + (f * s + side * c) * M]; };
const pairs = (flat, from = 0, step = 2) => { const out = []; for (let i = from; i + 1 < flat.length; i += step) out.push([flat[i], flat[i + 1]]); return out; };

// Outer edges of cells that lie next to each other.
function outerEdges(cells) {
  const edges = new Map(), id = (p) => `${Math.round(p[0] / 3)},${Math.round(p[1] / 3)}`;
  for (const c of cells) {
    c.points.forEach((a, i) => {
      const b = c.points[(i + 1) % c.points.length], key = [id(a), id(b)].sort().join('|');
      if (edges.has(key)) edges.set(key, null); else edges.set(key, [a, b, c.t]);
    });
  }
  return [...edges.values()].filter(Boolean);
}

function buildShapes(d, abilities, projectiles, pawns, byId) {
  const out = [];
  const flight = (owner, re, t) => projectiles.find((p) => p.owner?.id === owner && re.test(p.name) && Math.abs(p.t - t) < 1.5);
  const walk = (tr) => Array.from(tr.t, (t, i) => ({ t, p: [tr.x[i], tr.y[i]] }));
  for (const [t, end, , name, x, y, ownerId, , yaw, shape = {}] of d.abilities || []) {
    const owner = byId.get(ownerId), add = (kind, more) => out.push({ kind, t, end, owner, ...more });
    const line = shape.line && [[shape.line[0], shape.line[1]], [shape.line[2], shape.line[3]]];
    const strip = STRIPS.find(([re]) => re.test(name)), cone = CONES.find(([re]) => re.test(name));
    if (strip && yaw != null) {
      const [, from, to, width, delay, seconds, spread] = strip, fire = shape.fire ?? delay;
      add('strip', { at: turned(x, y, yaw), from, to: shape.len ?? to, half: width / 2, fire: t + fire, spread, end: t + fire + seconds });
    } else if (cone && yaw != null) {
      add('cone', { at: turned(x, y, yaw), r: cone[1], angle: cone[2], fire: t + cone[3], end: t + cone[3] + cone[4] });
    } else if (shape.cells) {
      const cells = shape.cells.map(([dt, ...p]) => ({ t: t + dt, points: pairs(p) }));
      const a = abilities.find((b) => b.name === name && b.t === t && b.x === x && b.y === y);
      if (a) { a.cells = cells; add('cells', { cells, edges: outerEdges(cells), end: a.end }); }
    } else if (/Wall_Segment_Fortifying/.test(name) && yaw != null) {
      add('block', { at: turned(x, y, yaw), long: SAGE_SEGMENT[0], thick: SAGE_SEGMENT[1] });
    } else if (/StealthingTrap_SoundSensor/.test(name) && yaw != null) {
      add('strip', { at: turned(x, y, yaw), from: 0, to: 9, half: 4, trap: true });
    } else if (/Rift_X_GlobalWall/.test(name) && yaw != null) {
      const at = turned(x, y, yaw);
      add('line', { points: [at(-200, 0), at(200, 0)], width: 1, from: t + 2.67 });
    } else if (/Nox_WallTrap/.test(name) && line) {
      add('line', { points: line, width: 0.2, trap: true });
    } else if (/Nox_Wall$/.test(name) && line) {
      add('line', { points: line, width: 1 });
    } else if (/CableJam_CableDeployer/.test(name) && line) {
      add('line', { points: line, width: 0.4, from: t + 0.3 });
    } else if (/FishingHook_Bouncing/.test(name) && line) {
      add('line', { points: line, width: 6, faint: true, end: Math.min(end, t + 1.2) });
    } else if (/^GameObject_Spline|Path_BountyHunter/.test(name) && shape.path) {
      add('trail', { track: pairs(shape.path, 1, 3).map((p, i) => ({ t: t + shape.path[i * 3], p })) });
    } else if (/SmokeScreenManager/.test(name)) {
      const pr = !shape.path && flight(ownerId, /SmokeScreen/, t);
      const track = shape.path ? pairs(shape.path, 1, 3).map((p, i) => ({ t: t + shape.path[i * 3], p })) : pr ? walk(pr.track) : null;
      if (track) add('wall', { track, on: shape.on ? pairs(shape.on).map(([dt, v]) => [t + dt, v]) : null });
    } else if (/FlameWallManager/.test(name)) {
      const pr = flight(ownerId, /FlameWall/, t);
      if (pr) add('wall', { track: walk(pr.track), end: Math.min(end, t + 10) });
    } else if (/Sprinter_4_Tunnel/.test(name)) {
      const pr = flight(ownerId, /Neon_C_Tunnel/, t);
      if (pr) add('tunnel', { track: walk(pr.track) });
    } else if (/Sequoia_4_MovingCover/.test(name) && shape.move && yaw != null) {
      const m = shape.move, n = m.length / 3, tr = { t: [], x: [], y: [], yaw: [] };
      for (let i = 0; i < n; i++) { tr.t.push(t + m[i * 3]); tr.x.push(m[i * 3 + 1]); tr.y.push(m[i * 3 + 2]); tr.yaw.push(yaw); }
      add('cover', { track: tr, yaw });
    } else if (/TripWire_SecondWire/.test(name)) {
      const a = d.abilities.find((b) => b[6] === ownerId && /TripWire$/.test(b[3]) && Math.abs(b[0] - t) < 0.2);
      if (a) add('line', { points: [[a[4], a[5]], [x, y]], width: 0.15 });
    }
  }
  for (const p of projectiles) {
    const m = MISSILES.find(([re]) => re.test(p.name));
    if (m && p.track.t.length) out.push({ kind: 'missile', t: p.t, end: p.end, owner: p.owner, track: p.track, r: m[1] });
  }
  for (const p of pawns) {
    const n = p.track.t.length;
    if (n && /Killjoy_E_Turret/.test(p.name)) out.push({ kind: 'turret', t: p.track.t[0], end: p.end ?? p.track.t[n - 1], owner: p.owner, track: p.track });
  }
  return out.sort((a, b) => a.t - b.t);
}

// ---------- drawing ----------

function trace(points, close) {
  points.forEach((p, i) => { const [x, y] = toScreen(p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
  if (close) ctx.closePath();
}
function polygon(points, fill, stroke, width = 1.5) {
  ctx.beginPath(); trace(points, true);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
}
function polyline(points, color, width) {
  if (points.length < 2) return;
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = 'round';
  ctx.beginPath(); trace(points); ctx.stroke();
}
const reached = (track, t) => track.filter((q) => q.t <= t).map((q) => q.p);
const box = (at, from, to, half) => [at(from, -half), at(to, -half), at(to, half), at(from, half)];

// Two walls, one on each side of the path.
function sideways(points, distance) {
  return points.map((p, i) => {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [p[0] - (b[1] - a[1]) / l * distance, p[1] + (b[0] - a[0]) / l * distance];
  });
}

function drawStrip(a, t, col) {
  const all = box(a.at, a.from, a.to, a.half);
  if (a.trap) { ctx.setLineDash([3, 5]); polygon(all, hexA(col, SPIKE_TRAP), hexA(col, 0.4), 1); ctx.setLineDash([]); return; }
  if (t < a.fire) {   // where it is going to hit
    const f = (t - a.t) / Math.max(0.01, a.fire - a.t);
    ctx.setLineDash([6, 5]); polygon(all, hexA(col, 0.06 + 0.12 * f), hexA(col, 0.8)); ctx.setLineDash([]);
    return;
  }
  const f = Math.min(1, (t - a.fire) / Math.max(0.01, a.end - a.fire));
  if (a.spread === 'all') return polygon(all, hexA(col, 0.6 * (1 - f)), hexA(col, 1 - f), 2);
  polygon(all, null, hexA(col, 0.6));
  if (a.spread === 'front') {
    const head = a.from + (a.to - a.from) * f;
    polygon(box(a.at, a.from, head, a.half), hexA(col, 0.14));
    polygon(box(a.at, Math.max(a.from, head - 4), head, a.half), hexA(col, 0.4));
  } else if (a.spread === 'sides') {
    polygon(box(a.at, a.from, a.to, a.half * Math.min(1, f * 1.5)), hexA(col, 0.45));
  } else {
    for (let i = 0; i < 16; i++) {
      const age = t - a.fire - i * 0.25, len = (a.to - a.from) / 16;
      if (age >= 0 && age < 1) polygon(box(a.at, a.from + i * len, a.from + (i + 1) * len, a.half), hexA(col, 0.6 * (1 - age * 0.6)));
    }
  }
}

function sector(at, r, angle) {
  const points = [at(0, 0)];
  for (let i = 0; i <= 24; i++) { const a = (i / 24 - 0.5) * angle * Math.PI / 180; points.push(at(Math.cos(a) * r, Math.sin(a) * r)); }
  return points;
}

function drawShape(a, t) {
  const col = teamColor(a.owner?.team);
  switch (a.kind) {
    case 'strip': return drawStrip(a, t, col);
    case 'cone': {
      const all = sector(a.at, a.r, a.angle);
      if (t < a.fire) { ctx.setLineDash([6, 5]); polygon(all, hexA(col, 0.05 + 0.1 * (t - a.t) / (a.fire - a.t)), hexA(col, 0.8)); ctx.setLineDash([]); return; }
      const f = (t - a.fire) / (a.end - a.fire);
      return polygon(all, hexA(col, 0.5 * (1 - f)), hexA(col, 1 - f), 2);
    }
    case 'cells':
      ctx.fillStyle = hexA(col, 0.32); ctx.beginPath();
      for (const c of a.cells) if (c.t <= t) trace(c.points, true);
      ctx.fill();
      ctx.strokeStyle = hexA(col, 0.85); ctx.lineWidth = 1.5; ctx.beginPath();
      for (const e of a.edges) if (e[2] <= t) trace([e[0], e[1]]);
      return ctx.stroke();
    case 'block': return polygon([a.at(-a.thick / 2, -a.long / 2), a.at(a.thick / 2, -a.long / 2), a.at(a.thick / 2, a.long / 2), a.at(-a.thick / 2, a.long / 2)], hexA(col, 0.55), hexA(col, 0.95), 1);
    case 'line': {
      if (a.trap || t < a.from) { ctx.setLineDash([4, 5]); polyline(a.points, hexA(col, 0.6), 1.5); ctx.setLineDash([]); return; }
      return polyline(a.points, hexA(col, a.faint ? 0.35 : 0.8), Math.max(1.5, unitsToPx(a.width * M)));
    }
    case 'trail': ctx.setLineDash([2, 5]); polyline(reached(a.track, t), hexA(col, 0.7), 2); ctx.setLineDash([]); return;
    case 'wall': {
      const on = !a.on || a.on.reduce((v, [at, state]) => (at <= t ? state : v), 0), points = reached(a.track, t);
      if (on) return polyline(points, hexA(col, 0.6), Math.max(4, unitsToPx(90)));
      ctx.setLineDash([2, 6]); polyline(points, hexA(col, 0.7), 2); ctx.setLineDash([]);   // Viper's emitters waiting
      return;
    }
    case 'tunnel': {
      const points = reached(a.track, t);
      if (points.length < 2) return;
      for (const side of [-1, 1]) polyline(sideways(points, side * TUNNEL_WIDTH / 2 * M), hexA(col, 0.75), Math.max(2, unitsToPx(30)));
      return;
    }
    case 'cover': {
      const p = posAt(a.track, t), at = p && turned(p.x, p.y, a.yaw);
      return at && polyline(COVER.map(([f, side]) => at(f, side)), hexA(col, 0.9), Math.max(3, unitsToPx(40)));
    }
    case 'missile': {
      const p = posAt(a.track, t);
      if (!p) return;
      const [x, y] = toScreen(p.x, p.y);
      polyline(Array.from(a.track.t, (q, i) => [q, [a.track.x[i], a.track.y[i]]]).filter(([q]) => q <= t).map(([, q]) => q), hexA(col, 0.12), unitsToPx(a.r * 2 * M));
      ctx.beginPath(); ctx.arc(x, y, unitsToPx(a.r * M), 0, Math.PI * 2);
      ctx.fillStyle = hexA(col, 0.35); ctx.fill(); ctx.strokeStyle = hexA(col, 0.9); ctx.lineWidth = 1.5; ctx.stroke();
      return;
    }
    case 'turret': {
      if (!$('showRanges').checked) return;
      const p = posAt(a.track, t);
      if (!p) return;
      const [x, y] = toScreen(p.x, p.y), glow = ctx.createRadialGradient(x, y, 0, x, y, unitsToPx(TURRET_SHOWN * M));
      glow.addColorStop(0, hexA(col, 0.3)); glow.addColorStop(1, hexA(col, 0));
      return polygon(sector(turned(p.x, p.y, p.yaw), TURRET_SHOWN, TURRET_ANGLE), glow);
    }
  }
}

function drawShapes(t, r) {
  for (const a of S.data.shapes) {
    if (a.t > t) break;
    if (a.end >= t && a.t >= r.start - 1) drawShape(a, t);
  }
}
