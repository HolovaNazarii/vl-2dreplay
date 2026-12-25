'use strict';
// How far abilities reach: reveal waves, explosions, zones and traps.
// Radii are in metres (1 m = 100 world units) from wiki.playvalorant.com, patch 13.11. Damage in our replays agrees with them.
// The game's own effects confirm 15 (KAY/O), 4.5 and 5.25 (Tejo), 6 (Brimstone), 6.25 (Vyse), 40 and 5.25 (Miks), 18 (Chamber).
// Abilities that need line of sight stop at the walls of the minimap (sight.js).

// Areas drawn together with the ability itself (areaOf); 4.5 m where nothing is known. Fire and slow fields
// of newer files are drawn by shapes.js with the outline from the replay; these circles are for files converted earlier.
const AREA_RADII = [
  [/Sarge_4_Smoke/, 4.15], [/Wraith_4_Smoke/, 4.1], [/Smonk_NewSmoke/, 4], [/Rift_E_Smoke/, 4.75], [/Wushu_4_Smoke/, 3.35], [/Iris_E_Smoke/, 4.72], [/Q_Cage$/, 3.72],
  [/Deadeye_E_Slow/, 6], [/Aggrobot_C_Explodey/, 6.2], [/Nox_BarbedWire/, 6.25], [/Cable_4_NetToss/, 6.5], [/Pandemic_X/, 9],
];

// [object, metres, kind, seconds shown (otherwise as long as the object), delay, needs line of sight, speed]
// wave = a ring that spreads out (metres per second), look = sees the whole area at once, blast = a flash,
// zone = works all the time it is there, trap = waits for an enemy
// Delays and speeds are measured on the moments when the game marked enemies as revealed or suppressed in 55 replays:
// Sova 531 marks, Fade 97, KAY/O's knife 474 and ultimate 601, Tejo's drone 13.
const ABILITY_RANGES = [
  [/Hunter_Q_SonarPing/, 30, 'wave', 2, 0.13, true, 20],        // Sova, Recon Bolt: every wave is an object of its own
  [/BountyHunter_E_LoSReveal/, 30, 'look', 1.3, 0.34, true],    // Fade, Haunt
  [/Cashew_4_SonarPing/, 16, 'wave', 1, 0.05, false, 28],       // Tejo, Stealth Drone
  [/Grenadier_E_SuppressionPulse/, 15, 'wave', 0.7, 1.05, false, 55], // KAY/O, ZERO/point
  [/Grenadier_X_UltPulse$/, 42.5, 'wave', 1.1, 0, false, 60],     // KAY/O, NULL/cmd
  [/Nox_DisarmPulse/, 28, 'zone', 5],                           // Vyse, Steel Garden: 4.4 s of wind-up
  [/Killjoy_X_Bomb/, 32.5, 'zone'],                             // Killjoy, Lockdown
  [/Hunter_4_ExplosiveBolt_Explosion/, 4, 'blast', 0.8, 0.5],   // Sova, Shock Bolt
  [/Cashew_E_Explosion/, 4.5, 'blast', 0.8],                    // Tejo, Guided Salvo
  [/Cashew_Q_ShellShockGrenade/, 5.25, 'blast', 1.2],           // Tejo, Special Delivery
  [/Rift_Q_FlashBurst/, 4.75, 'blast', 1.5],                    // Astra, Nova Pulse
  [/Rift_4_BlackHole/, 4.75, 'zone', 3],                        // Astra, Gravity Well
  [/Smonk_Q_DecayExplosion/, 4, 'blast', 1.2],                  // Clove, Meddle
  [/Terra_C_TimeSlowGrenade_Explosion/, 6, 'blast', 1.2],       // Waylay, Saturate
  [/BountyHunter_Tether_SphereExpansion/, 6.58, 'zone', 1.5],   // Fade, Seize
  [/Killjoy_4_BeeSwarm_Damage/, 4.5, 'zone'],                   // Killjoy, Nanoswarm
  [/Sarge_X_OrbitalStrike/, 9, 'zone'],                         // Brimstone, Orbital Strike
  [/Sarge_E_SpeedStim/, 6, 'zone'],                             // Brimstone, Stim Beacon
  [/Paprika_X_LevitateZone/, 7, 'zone'],                        // Hush, Suspension
  [/Guide_4_Heal_AOE/, 18, 'zone', null, 0, true],              // Skye, Regrowth
  [/Sprinter_Q_ElectricSphere/, 5, 'blast', 0.9, 1],            // Neon, Relay Bolt
  [/Thumper_ConcussPulse/, 5.25, 'blast', 0.9],                 // Miks, M-pulse
  [/Thumper_(Concuss|Heal)$/, 5.25, 'trap'],
  [/Pine_Q_Tether/, 6.58, 'zone'],                              // Veto, Chokehold
  [/Pine_Q_SeizeTrap/, 9, 'trap'],
  [/Pine_4_UsableTeleport/, 30, 'trap'],                        // Veto, Crosscut: works from this far
  [/Deadeye_E_Teleporter_Tether/, 18, 'trap'],                  // Chamber, Rendezvous: works from this far
  [/Deadeye_E_Trap$/, 10, 'trap'],                              // Chamber, Trademark
];
const PAWN_RANGES = [[/Killjoy_Q_StealthAlarmbot/, 5.5, 'trap'], [/Pine_E_RadEater/, 18, 'trap']];   // Killjoy, Alarmbot; Veto, Interceptor
// Grenades that leave no object: the circle belongs to the place where the projectile ends.
const PROJECTILE_RANGES = [
  [/Clay_4_Projectile_Primary$/, 5.5, 'blast', 0.8],            // Raze, Paint Shells
  [/Clay_4_Projectile_Secondary$/, 5.25, 'blast', 0.5],
];
const FRAG = /Grenadier_Q_SemtexBasic/;                         // KAY/O, FRAG/ment: burns for the last 4 s of its life

function areaOf(name) {
  const smoke = /Q_Cage$/.test(name) || /smoke(?!ScreenManager)/i.test(name);
  if (!smoke && !/^Patch_/.test(name)) return null;
  return { r: (AREA_RADII.find(([re]) => re.test(name))?.[1] ?? 4.5) * 100, smoke };
}

// `abilities` are the prepared ones (their end is already the end of the effect), `d` is the raw replay.
function buildRanges(d, abilities, projectiles, pawns, byId) {
  const out = [], find = (table, name) => table.find(([re]) => re.test(name));
  const add = ([, metres, kind, seconds, delay = 0, sight, speed], e, t, end, x, y) =>
    out.push({ t: t + delay, end: seconds ? t + delay + seconds : end, x, y, r: metres * 100, metres, kind, sight, speed, owner: e.owner, dev: e.dev, key: e.key });
  const ends = new Map(abilities.map((a) => [`${a.name}|${a.t}|${a.x}|${a.y}`, a.end]));
  for (const [t, end, dev, name, x, y, owner, slot] of d.abilities || []) {
    const row = find(ABILITY_RANGES, name);
    if (row) add(row, { owner: byId.get(owner), dev, key: abilityKey(dev, slot) }, t, ends.get(`${name}|${t}|${x}|${y}`) ?? end, x, y);
  }
  for (const p of projectiles) {
    const n = p.track.t.length - 1, row = find(PROJECTILE_RANGES, p.name);
    if (n < 0) continue;
    if (row) add(row, p, p.end, p.end, p.track.x[n], p.track.y[n]);
    else if (FRAG.test(p.name)) add([FRAG, 4, 'zone'], p, Math.max(p.t, p.end - 4), p.end, p.track.x[n], p.track.y[n]);
  }
  for (const p of pawns) {
    const row = find(PAWN_RANGES, p.name), n = p.track.t.length - 1;
    if (row && n >= 0) add(row, p, p.track.t[0], p.end ?? p.track.t[n], p.track.x[0], p.track.y[0]);
  }
  return out.sort((a, b) => a.t - b.t);
}

// Path of everything closer than `reach` along rays of the given lengths (revealArea).
function traceRays(a, lengths, reach) {
  tracePoints(lengths.map((d, i) => { const w = i / lengths.length * Math.PI * 2, l = Math.min(d, reach); return [a.x + Math.cos(w) * l, a.y + Math.sin(w) * l]; }));
}

// Reveal that needs line of sight: bright where nothing is in the way, pale behind boxes and ledges.
function drawSight(a, col, reach, power, moving) {
  const { full, clear } = a.area;
  traceRays(a, full, reach);
  ctx.fillStyle = hexA(col, 0.1 * power); ctx.fill();
  traceRays(a, clear, reach);
  ctx.fillStyle = hexA(col, 0.24 * power); ctx.fill();
  if (!moving) { ctx.strokeStyle = hexA(col, 0.6 * power); ctx.lineWidth = 1.5; ctx.stroke(); return; }
  traceRays(a, full, a.r);   // how far it will get
  ctx.setLineDash([4, 6]); ctx.strokeStyle = hexA(col, 0.45 * power); ctx.lineWidth = 1; ctx.stroke(); ctx.setLineDash([]);
  if (reach >= a.r) return;
  const n = full.length, at = (i) => { const w = i / n * Math.PI * 2; return toScreen(a.x + Math.cos(w) * reach, a.y + Math.sin(w) * reach); };
  ctx.strokeStyle = hexA(col, 0.95 * power); ctx.lineWidth = 3;
  ctx.beginPath();
  for (let i = 0; i < n; i++) if (full[i] > reach && full[(i + 1) % n] > reach) { ctx.moveTo(...at(i)); ctx.lineTo(...at(i + 1)); }
  ctx.stroke();
}

function drawRanges(t, r) {
  for (const a of S.data.ranges) {
    if (a.t > t) break;
    if (a.end < t || a.t < r.start - 1 || !onMap(a.x, a.y)) continue;
    const [x, y] = toScreen(a.x, a.y), rad = unitsToPx(a.r), col = teamColor(a.owner?.team), age = t - a.t, f = age / Math.max(0.01, a.end - a.t);
    if (a.sight && a.area === undefined && (wallMask() || S.mapImg)) a.area = revealArea(a.x, a.y, a.r);
    const circle = (radius) => { ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); };
    if (a.kind === 'wave') {
      const travel = a.metres / a.speed, front = Math.min(1, age / travel), power = 1 - Math.max(0, age - travel) / Math.max(0.01, a.end - a.t - travel);
      if (a.area) { drawSight(a, col, a.r * front, power, true); continue; }
      circle(rad * front);
      ctx.fillStyle = hexA(col, 0.16 * power); ctx.fill();
      ctx.strokeStyle = hexA(col, 0.95 * power); ctx.lineWidth = 2.5; ctx.stroke();
      circle(rad);
      ctx.setLineDash([5, 6]); ctx.strokeStyle = hexA(col, 0.5 * power); ctx.lineWidth = 1.2; ctx.stroke(); ctx.setLineDash([]);
    } else if (a.kind === 'look') {
      const power = Math.min(1, (1 - f) * 2);
      if (a.area) { drawSight(a, col, a.r, power, false); continue; }
      circle(rad);
      ctx.fillStyle = hexA(col, 0.1 * power); ctx.fill();
      ctx.setLineDash([5, 6]); ctx.strokeStyle = hexA(col, 0.7 * power); ctx.lineWidth = 1.2; ctx.stroke(); ctx.setLineDash([]);
    } else if (a.kind === 'blast') {
      circle(rad);
      ctx.fillStyle = hexA(col, 0.4 * (1 - f)); ctx.fill();
      ctx.strokeStyle = hexA(col, 0.9 * (1 - f)); ctx.lineWidth = 1.5; ctx.stroke();
    } else {
      const trap = a.kind === 'trap';
      if (a.area) traceRays(a, a.area.full, a.r); else circle(rad);
      ctx.fillStyle = hexA(col, trap ? 0.05 : a.metres > 15 ? 0.09 : 0.2); ctx.fill();
      if (trap) ctx.setLineDash([3, 5]);
      ctx.strokeStyle = hexA(col, trap ? 0.4 : 0.7); ctx.lineWidth = trap ? 1 : 1.5; ctx.stroke(); ctx.setLineDash([]);
    }
  }
}

// ---------- who was really found ----------
// The replay names every player an ability has revealed or suppressed (`reveals`), so these marks are facts, not geometry.
function foundAt(p, t) { return p.found.filter((q) => q.t <= t && q.end > t); }

// A line from the device that has found the player; `spot` = the player on the screen.
function drawFoundLine(q, spot, t) {
  const a = S.data.ranges.findLast((x) => x.owner === q.by && x.key === q.key && x.sight && x.t <= q.t + 0.2 && x.end >= q.t - 0.2);
  if (!a || !$('showRanges').checked) return;
  ctx.strokeStyle = hexA(teamColor(q.by?.team), 0.85 * Math.max(0, 1 - (t - q.t) / 1)); ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(...toScreen(a.x, a.y)); ctx.lineTo(...spot); ctx.stroke();
}

// Corners around the player in the colour of the team that sees them, and the ability that did it.
function drawFound(list, x, y, R) {
  const seen = list.find((q) => q.kind === 'reveal'), muted = list.find((q) => q.kind === 'suppress');
  if (seen) {
    const s = R + 7, c = 7;
    for (const [color, width] of [['rgba(0,0,0,.7)', 5], [teamColor(seen.by?.team), 2.5]]) {
      ctx.strokeStyle = color; ctx.lineWidth = width;
      ctx.beginPath();
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { ctx.moveTo(x + sx * s, y + sy * (s - c)); ctx.lineTo(x + sx * s, y + sy * s); ctx.lineTo(x + sx * (s - c), y + sy * s); }
      ctx.stroke();
    }
  }
  if (muted) {
    ctx.strokeStyle = '#c9d2dd'; ctx.lineWidth = 2; ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.arc(x, y, R + 4, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  }
  const q = seen ?? muted;
  if (q.key) drawAbility(q.dev, q.key, x - R - 9, y - 2, 9, teamColor(q.by?.team));
}

// Shown in the tooltip of the ability itself.
function rangeNote(a, t) {
  const near = S.data.ranges.find((x) => x.owner === a.owner && x.key === a.key && x.t <= t + 3 && x.end >= t - 3 && Math.hypot(x.x - a.x, x.y - a.y) < 200);
  return near ? ` · ${L('радіус {} м', near.metres)}${near.sight ? ` (${L('лише те, що в полі зору')})` : ''}` : '';
}
