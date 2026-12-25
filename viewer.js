'use strict';
// VRF Viewer — draws a converted VALORANT replay (data/<id>.js) on a 2D minimap.
// Map images, map coordinate transforms and agent names come from valorant-api.com (cached in localStorage).

const API = 'https://valorant-api.com/v1';
const COLORS = { Blue: '#4a9eff', Red: '#f0a02e', '?': '#9aa3ad' };
const SPIKE_TIME = 45, ROUND_TIME = 100;

const FALLBACK_AGENTS = {
  Wushu: 'Jett', Vampire: 'Reyna', Smonk: 'Clove', Grenadier: 'KAY/O', Deadeye: 'Chamber', Wraith: 'Omen',
  Guide: 'Skye', Thorne: 'Sage', Clay: 'Raze', Sarge: 'Brimstone', Phoenix: 'Phoenix', Hunter: 'Sova',
  Pandemic: 'Viper', Gumshoe: 'Cypher', Breach: 'Breach', Killjoy: 'Killjoy', Stealth: 'Yoru', Rift: 'Astra',
  Sprinter: 'Neon', BountyHunter: 'Fade', Mage: 'Harbor', AggroBot: 'Gekko', Cable: 'Deadlock', Sequoia: 'Iso', Nox: 'Vyse',
  Cashew: 'Tejo', Terra: 'Waylay', Iris: 'Miks', Paprika: 'Hush', Pine: 'Veto',
};

// Replay files name abilities by Riot's internal folder (4, Q, E, X), which for some agents differs from the in-game key.
const SLOT_KEYS = { 4: 'C', Q: 'Q', E: 'E', X: 'X' };
const SLOT_KEYS_BY_AGENT = {
  Cable: { 4: 'E', E: 'C' }, Clay: { 4: 'E', E: 'C' }, Grenadier: { 4: 'Q', Q: 'C' },
  Hunter: { 4: 'Q', Q: 'E', E: 'C' }, Pandemic: { 4: 'Q', Q: 'C' }, Phoenix: { 4: 'Q', Q: 'C' },
  Thorne: { 4: 'Q', Q: 'E', E: 'C' }, Wraith: { 4: 'E', E: 'C' },
};
const KEY_TO_API = { C: 'Grenade', Q: 'Ability1', E: 'Ability2', X: 'Ultimate' };
const CAST_SHOWN = 2.5;       // seconds an ability stays next to its caster

// Helper objects that would only add noise next to the ability they belong to.
const HIDDEN_OBJECTS = /TrajectoryWarning|SecondWire|SmokeManager|ForceProxy|Spline|MotherNode|ConcussPulse|UltPulse$|CableDeployer|_Segment$|^Laser_|^Path_|SoundSensor_SweetSpot|Nox_Wall$|Pine_Q_Tether/;
// Besides smokes and fire, these also show how long they will stay.
const TIMED_OBJECTS = /FlameWallManager|Wall_Fortifying$|Killjoy_X_Bomb|OrbitalStrike|LevitateZone|E_SuppressionPulse/;
// Objects that outlive their effect in the replay: the game removes them a few seconds after the fire or slow is gone.
// Seconds from the moment the object appears: the last damage it dealt in our replays (13.08–13.11), otherwise the VALORANT wiki.
// Most fields also tell when they start to fade (shape.fade); then the earlier of the two counts.
// Smokes are not here: their objects end when the smoke does.
const EFFECT_SECONDS = [
  [/Sarge_Q_Molotov/, 8],          // Brimstone, Incendiary (object: 11 s)
  [/Phoenix_MolotovFire/, 4.5],    // Phoenix, Hot Hands (7.2 s)
  [/Pandemic_AcidMolotov/, 6.5],   // Viper, Snake Bite (7.5 s)
  [/Phoenix_Q_FlameWall/, 10],     // Phoenix, Blaze: up to 2 s of drawing + 8 s (10.7 s)
  [/Aggrobot_C_ExplodeyPatch/, 3.5], // Gekko, Mosh Pit: ends with the explosion (5 s)
  [/Sarge_X_OrbitalStrike/, 5.75], // Brimstone, Orbital Strike: 2 s wind-up + 3 s + 0.75 s fade (9.3 s)
  [/Paprika_X_LevitateZone/, 6],   // Hush, Suspension (7 s)
  [/Grenadier_E_SuppressionPulse/, 9], // KAY/O, ZERO/point: 1 s of wind-up + 8 s of suppression (15 s)
];
const MINOR_OBJECTS = { HealPool: 'душа', Reclaim_Orb: 'куля для підбору', X_Markers: 'зірка', Wall_Segment: 'секція стіни' };
const FALLBACK_MAPS = {
  Ascent: 'Ascent', Duality: 'Bind', Triad: 'Haven', Bonsai: 'Split', Port: 'Icebox', Foxtrot: 'Breeze',
  Canyon: 'Fracture', Pitt: 'Pearl', Jam: 'Lotus', Juliett: 'Sunset', Infinity: 'Abyss', Rook: 'Corrode',
};

const $ = (id) => document.getElementById(id);
const S = {
  index: [], data: null, t: 0, playing: false, speed: 1, ri: 0,
  view: { k: 1, ox: 0, oy: 0 }, base: 600, mapInfo: null, mapImg: null, bounds: null,
  api: { maps: null, agents: null, weapons: null }, me: store('vrf.me'), hits: [], lastFrame: 0, panelSig: '',
  follow: null, zoomTo: 0,   // player the camera follows; zoom it is still moving to
};

function store(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
  } catch { /* storage unavailable */ }
  return null;
}

// ---------- valorant-api.com ----------
// `pick` trims the answer before caching: localStorage is small.
async function apiGet(path, key, pick = (x) => x) {
  const cached = (() => { try { return JSON.parse(store(key) || 'null'); } catch { return null; } })();
  if (cached && Date.now() - cached.at < 3 * 864e5) return cached.data;
  try {
    const res = await fetch(API + path);
    const json = await res.json();
    const data = pick(json.data);
    store(key, JSON.stringify({ at: Date.now(), data }));
    return data;
  } catch {
    return cached ? cached.data : null;
  }
}

async function loadApi() {
  const [maps, agents, weapons, tiers] = await Promise.all([
    apiGet('/maps', 'vrf.api.maps'),
    apiGet('/agents?isPlayableCharacter=true', 'vrf.api.agents'),
    apiGet('/weapons', 'vrf.api.weapons2', (list) => list.map((w) => ({
      name: w.displayName, icon: w.killStreamIcon, cost: w.shopData?.cost ?? 0, dir: w.assetPath.split('/').slice(-3, -1).join('/'),   // "Rifles/AK"
    }))),
    apiGet('/competitivetiers', 'vrf.api.tiers', (sets) => sets.at(-1).tiers.map((x) => ({ tier: x.tier, name: titleCase(x.tierName), icon: x.smallIcon }))),
  ]);
  S.api.maps = maps; S.api.agents = agents; S.api.weapons = weapons; S.api.tiers = tiers;
  if (!maps) $('mapStatus').textContent = L('valorant-api.com недоступний — мапа без підкладки');
  renderIndex();
  if (S.data) { applyMap(); buildPanels(); }
}

function agentInfo(dev) {
  const key = (dev || '').toLowerCase();   // "AggroBot" in replays, "Aggrobot" in the API
  return S.api.agents?.find((x) => x.developerName.toLowerCase() === key);
}

function abilityKey(dev, slot) {
  return SLOT_KEYS_BY_AGENT[dev]?.[slot] || SLOT_KEYS[slot] || '';
}

// { key, name, icon } of an ability by its in-game key.
function abilityInfo(dev, key) {
  const ab = agentInfo(dev)?.abilities.find((x) => x.slot === KEY_TO_API[key]);
  return { key, name: ab ? titleCase(ab.displayName) : key, icon: ab?.displayIcon };
}

// The API shouts some names ("TURRET"), but KAY/O's "ZERO/point" is meant to look like that.
function titleCase(s) {
  return s === s.toUpperCase() && s.length > 3 ? s.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()) : s;
}

// The site allows reading pixels (walls, video clips) only when asked; `?cors` keeps such copies apart from older ones in the browser's cache.
function loadImage(url, done) {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => done?.(img);
  img.onerror = () => { img.onerror = null; img.removeAttribute('crossorigin'); img.src = url; };
  img.src = `${url}?cors`;
  return img;
}

const images = new Map();
function image(url) {
  if (!url) return null;
  let img = images.get(url);
  if (!img) { img = loadImage(url); images.set(url, img); }
  return img.complete && img.naturalWidth ? img : null;
}

function agentName(dev) {
  return agentInfo(dev)?.displayName || FALLBACK_AGENTS[dev] || dev || '?';
}

function mapInfoFor(path) {
  return S.api.maps?.find((m) => m.mapUrl === path) || null;
}

function mapName(path) {
  const info = mapInfoFor(path);
  if (info) return info.displayName;
  const code = (path || '').split('/').pop();
  return FALLBACK_MAPS[code] || code || '?';
}

// ---------- replay list & loading ----------
// `left` = replays still being converted: the list is read again until it reaches zero.
window.vrfIndex = (list, left = 0) => {
  const first = !S.data && !S.index.length;
  S.index = list || [];
  renderIndex();
  if (left) $('indexHint').textContent += ` · ${L('готую ще {}', left)}`;
  $('empty').hidden = S.index.length > 0;
  S.emptyText = left ? "Готую реплеї… Перший з'явиться за кілька секунд."
    : "Реплеїв не знайдено. Завантаж матч у VALORANT (Кар'єра → матч → завантажити реплей) і запусти програму ще раз.";
  $('empty').textContent = L(S.emptyText);
  if (first) autoOpen();
  if (left) setTimeout(() => reload('index'), 3000);
  else if (S.polling) reload('names');
  S.polling = left > 0;
  // The open replay has just been converted by a newer version: show the new data at the same moment.
  if (S.data && S.index.find((r) => r.id === S.data.id)?.v > (S.data.v || 0)) {
    S.pendingSeek = S.t;
    S.resume = S.playing;
    openReplay(S.data.id);
  }
};
function reload(name) {
  const s = document.createElement('script');
  s.src = `../data/${name}.js?${Date.now()}`;
  s.onload = s.onerror = () => s.remove();
  document.body.appendChild(s);
}
window.vrfIndexMissing = () => {
  $('indexHint').innerHTML = L('Список реплеїв ще не створено. Запусти <code>vrf.cmd</code> у папці інструмента.');
};
window.vrfData = (d) => (document.currentScript?.onReplay ?? onData)(d);

// Reads a replay without showing it. The website replaces this function.
function readReplay(id) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = `../data/${encodeURIComponent(id)}.js`;
    s.onReplay = resolve;
    s.onload = () => { s.remove(); reject(new Error('empty')); };   // no effect once resolved
    s.onerror = () => { s.remove(); reject(new Error(s.src)); };
    document.body.appendChild(s);
  });
}

function fmtDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString(lang === 'en' ? 'en-GB' : 'uk-UA', { day: '2-digit', month: '2-digit' }) + ' ' +
    d.toLocaleTimeString(lang === 'en' ? 'en-GB' : 'uk-UA', { hour: '2-digit', minute: '2-digit' });
}

function renderIndex() {
  const ul = $('replayList');
  ul.innerHTML = '';
  $('indexHint').textContent = L('Реплеїв: {}', S.index.length);
  for (const r of S.index) {
    const li = document.createElement('li');
    li.dataset.id = r.id;
    if (S.data?.id === r.id) li.className = 'active';
    const s = r.score || {};
    li.innerHTML = `
      <div class="rmap">${mapName(r.map)}</div>
      <div class="rmeta"><span>${fmtDate(r.recordedAt)}</span>
        <span><b class="Blue-t">${s.Blue ?? 0}</b> : <b class="Red-t">${s.Red ?? 0}</b></span></div>
      <div class="ragents"></div>`;
    for (const p of r.players || []) face(p.dev, COLORS[p.team] || COLORS['?'], li.querySelector('.ragents'));
    li.onclick = () => { openReplay(r.id); $('sidebar').hidden = true; };
    ul.appendChild(li);
  }
}

function parseHash() {
  const [id, ...rest] = decodeURIComponent(location.hash.slice(1)).split('&');
  const t = rest.find((p) => p.startsWith('t='));
  return { id, t: t ? Number(t.slice(2)) : null };
}

function autoOpen() {
  const { id, t } = parseHash();
  S.pendingSeek = t;
  if (id && S.index.some((r) => r.id === id)) openReplay(id);
  else if (!S.data && S.index.length) openReplay(S.index[0].id);
}

function openReplay(id) {
  document.getElementById('replayScript')?.remove();
  const s = document.createElement('script');
  s.id = 'replayScript';
  s.src = `../data/${encodeURIComponent(id)}.js`;
  s.onerror = () => alert(L('Не вдалося завантажити {}', s.src));
  document.body.appendChild(s);
}

function parseReplay(text) {
  let body = text.replace(/^\uFEFF/, '').trim();
  if (body.startsWith('vrfData(')) body = body.slice(8, body.lastIndexOf(')'));
  return JSON.parse(body);
}
function loadFromText(text) { onData(parseReplay(text)); }

function unpackTrack(arr) {
  const n = Math.floor((arr?.length || 0) / 4);
  const tr = { t: new Float32Array(n), x: new Float32Array(n), y: new Float32Array(n), yaw: new Float32Array(n) };
  for (let i = 0; i < n; i++) {
    tr.t[i] = arr[i * 4]; tr.x[i] = arr[i * 4 + 1]; tr.y[i] = arr[i * 4 + 2]; tr.yaw[i] = arr[i * 4 + 3];
  }
  return tr;
}

function onData(d) {
  const byId = new Map();
  const players = d.players.map((p) => {
    const pl = { ...p, name: agentName(p.dev), track: unpackTrack(d.tracks[p.id]), deaths: [], revives: [], blinds: [], found: [], state: d.state?.[p.id] || {} };
    // Charges by in-game key; Reyna's Dismiss uses the same souls as Devour.
    pl.charges = {};
    for (const slot of ['4', 'Q', 'E']) pl.charges[abilityKey(p.dev, slot)] = pl.state[slot];
    if (p.dev === 'Vampire') pl.charges.E = pl.charges.Q;
    pl.ultCost = Math.max(1, ...(pl.state.ult || []).filter((_, i) => i % 2));   // points stop at the cost
    byId.set(p.id, pl);
    return pl;
  });
  for (const [t, end, ps, kind] of d.blinds || []) byId.get(ps)?.blinds.push({ t, end, kind });
  for (const [t, end, ps, kind, dev, slot, who] of d.reveals || []) {
    const p = byId.get(ps), by = byId.get(who) ?? players.find((x) => x.dev === dev && x.team !== p?.team);
    if (p && by) p.found.push({ t, end, kind, dev, by, key: slot && abilityKey(dev, slot) });
  }
  const kills = d.kills.map((k) => ({ ...k, killer: byId.get(k.k), victim: byId.get(k.v) }));
  for (const k of kills) k.victim?.deaths.push(k);
  for (const [t, revived] of d.revives || []) byId.get(revived)?.revives.push(t);
  const abilities = (d.abilities || []).filter((a) => !HIDDEN_OBJECTS.test(a[3]))
    .map(([t, end, dev, name, x, y, owner, slot, , shape]) => ({
      t, fade: shape?.fade, end: Math.max(end, t + 1.5), dev, name, x, y, owner: byId.get(owner), key: abilityKey(dev, slot),
      minor: Object.keys(MINOR_OBJECTS).find((m) => name.includes(m)), area: areaOf(name),
      timed: !!areaOf(name) || TIMED_OBJECTS.test(name),
    }));
  const projectiles = (d.projectiles || []).map((p) => {
    const n = p.track.length / 3, tr = { t: new Float32Array(n), x: new Float32Array(n), y: new Float32Array(n), yaw: new Float32Array(n) };
    for (let i = 0; i < n; i++) { tr.t[i] = p.track[i * 3]; tr.x[i] = p.track[i * 3 + 1]; tr.y[i] = p.track[i * 3 + 2]; }
    return { ...p, t: tr.t[0], owner: byId.get(p.owner), key: abilityKey(p.dev, p.slot), track: tr, small: /Secondary/.test(p.name) };
  });
  // Objects removed by the round reset would show a too short timer: use how long that kind normally lives.
  const lives = {};
  const cutShort = (a) => d.rounds.some((r) => r.end && a.t < r.end && a.end > r.end - 1.5 && a.end < r.end + 5);
  const timed = abilities.filter((a) => a.timed);
  for (const a of timed) if (!(a.cut = cutShort(a))) (lives[a.name] ??= []).push(a.end - a.t);
  for (const k in lives) lives[k].sort((x, y) => x - y);
  for (const a of timed) {
    const l = lives[a.name];
    a.until = a.cut && l ? Math.max(a.end, a.t + l[l.length >> 1]) : a.end;
    const effect = Math.min(EFFECT_SECONDS.find(([re]) => re.test(a.name))?.[1] ?? Infinity, a.fade ?? Infinity);
    if (effect < Infinity) { a.until = Math.min(a.until, a.t + effect); a.end = Math.min(a.end, a.until); }
  }
  const casts = (d.casts || []).map(([t, ps, slot]) => ({ t, p: byId.get(ps), key: abilityKey(byId.get(ps)?.dev, slot) }));
  const pawns = (d.pawns || []).map((p) => ({ ...p, owner: byId.get(p.owner), key: abilityKey(p.dev, p.slot), track: unpackTrack(p.track) }));
  const ranges = buildRanges(d, abilities, projectiles, pawns, byId);
  const shapes = buildShapes(d, abilities, projectiles, pawns, byId);
  // Chamber's Headhunter has no charges in the replay; a burst of its shots counts as one use.
  const lastShot = new Map();
  for (const [t, ps, , , , , w] of d.shots || []) {
    if (!/headhunter/i.test(w)) continue;
    if (t - (lastShot.get(ps) ?? -99) > 5) casts.push({ t, p: byId.get(ps), key: 'Q' });
    lastShot.set(ps, t);
  }
  casts.sort((a, b) => a.t - b.t);
  const shots = (d.shots || []).map(([t, ps, x, y, dx, dy, w]) => ({ t, p: byId.get(ps), x, y, dx, dy, w }));
  const damage = (d.damage || []).map(([t, victim, ps, amount, fatal, head]) => ({ t, victim: byId.get(victim), p: byId.get(ps), amount, fatal, head }))
    .filter((g) => g.victim && g.amount > 0);
  const carrier = (d.carrier || []).map(([t, kind, ps]) => ({ t, kind, p: byId.get(ps) }));

  S.follow = S.data?.id === d.id ? byId.get(S.follow?.id) ?? null : null;
  S.data = { ...d, damage, damageT: Float64Array.from(damage, (g) => g.t), players, byId, kills, abilities, ranges, pawns, projectiles, shapes, casts, shots, shotT: Float64Array.from(shots, (s) => s.t), carrier };
  S.ri = 0;
  S.t = d.rounds[0]?.start ?? 0;
  S.playing = false;
  S.panelSig = '';
  if (parseHash().id !== d.id) history.replaceState(null, '', '#' + d.id);
  computeBounds();
  applyMap();
  buildPanels();
  renderIndex();
  showTitle();
  resetView();
  if (S.pendingSeek != null) { seek(S.pendingSeek); S.pendingSeek = null; }
  if (S.resume) { setPlaying(true); S.resume = false; }
  if ($('stats').open) buildStats();
}

function showTitle() {
  $('matchTitle').textContent = `${mapName(S.data.map)} · ${fmtDate(S.data.recordedAt)}`;
}

window.addEventListener('langchange', () => {
  renderIndex();
  if (S.emptyText) $('empty').textContent = L(S.emptyText);
  if (!S.data) return;
  showTitle();
  applyMap();
  buildPanels();
});

function computeBounds() {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of S.data.players) {
    for (let i = 0; i < p.track.t.length; i += 5) {
      const x = p.track.x[i], y = p.track.y[i];
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  const size = Math.max(maxX - minX, maxY - minY, 1) * 1.1;
  S.bounds = { minX: (minX + maxX) / 2 - size / 2, minY: (minY + maxY) / 2 - size / 2, size };
}

function applyMap() {
  if (!S.data) return;
  S.mapInfo = mapInfoFor(S.data.map);
  S.mapImg = null;
  if (S.mapInfo?.displayIcon) {
    const info = S.mapInfo;
    loadImage(info.displayIcon, (img) => {
      readWalls(img, info.displayIcon);
      if (S.mapInfo === info) S.mapImg = img;
    });
  }
  $('mapStatus').textContent = S.mapInfo ? '' : L('Координати мапи невідомі — показую без підкладки');
}

// ---------- geometry ----------
// valorant-api.com: u = y * xMultiplier + xScalarToAdd, v = x * yMultiplier + yScalarToAdd (0..1 on the minimap).
function toUV(x, y) {
  const m = S.mapInfo;
  if (m && m.xMultiplier) return [y * m.xMultiplier + m.xScalarToAdd, x * m.yMultiplier + m.yScalarToAdd];
  const b = S.bounds;
  return [(y - b.minY) / b.size, 1 - (x - b.minX) / b.size];
}
function toScreen(x, y) {
  const [u, v] = toUV(x, y);
  return [S.view.ox + u * S.base * S.view.k, S.view.oy + v * S.base * S.view.k];
}
function unitsToPx(units) {
  const m = S.mapInfo;
  const perUnit = m && m.xMultiplier ? Math.abs(m.xMultiplier) : 1 / S.bounds.size;
  return units * perUnit * S.base * S.view.k;
}
function onMap(x, y) {
  const [u, v] = toUV(x, y);
  return u > -0.3 && u < 1.3 && v > -0.3 && v < 1.3;
}
function screenAngle(x, y, yawDeg) {
  const r = (yawDeg * Math.PI) / 180;
  const [ax, ay] = toScreen(x, y);
  const [bx, by] = toScreen(x + Math.cos(r) * 100, y + Math.sin(r) * 100);
  return Math.atan2(by - ay, bx - ax);
}

// ---------- time & state ----------
function roundIndexAt(t) {
  const rs = S.data.rounds;
  for (let i = rs.length - 1; i >= 0; i--) if (t >= rs[i].start - 0.5) return i;
  return 0;
}
function round() { return S.data?.rounds[S.ri]; }
function roundEnd(r) { return r.end ?? S.data.duration; }

function posAt(tr, t) {
  const n = tr.t.length;
  if (!n || t < tr.t[0] - 0.5) return null;
  let lo = 0, hi = n - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (tr.t[mid] <= t) lo = mid; else hi = mid - 1; }
  let x = tr.x[lo], y = tr.y[lo], yaw = tr.yaw[lo];
  if (lo + 1 < n && t > tr.t[lo]) {
    const dt = tr.t[lo + 1] - tr.t[lo];
    if (dt > 0 && dt < 0.6) {
      const f = (t - tr.t[lo]) / dt;
      x += (tr.x[lo + 1] - x) * f; y += (tr.y[lo + 1] - y) * f;
      yaw += ((((tr.yaw[lo + 1] - yaw) % 360) + 540) % 360 - 180) * f;
    }
  }
  return { x, y, yaw, age: t - tr.t[lo], i: lo };
}

function lifeAt(p, t) {
  const from = S.data.rounds[roundIndexAt(t)].start - 0.5;
  let death = null, revive = -1;
  for (const k of p.deaths) if (k.t >= from && k.t <= t) death = k;
  for (const rt of p.revives) if (rt >= from && rt <= t) revive = Math.max(revive, rt);
  return !death || revive > death.t ? { alive: true } : { alive: false, death };
}

function spikeState(t) {
  const r = round();
  let plant = null, done = null, carrier = null;
  for (const e of S.data.spike) {
    if (e.r !== r.i || e.t > t) continue;
    if (e.type === 'plant') plant = e;
    if (e.type === 'defuse' || e.type === 'explode') done = e;
  }
  for (const c of S.data.carrier) {
    if (c.t < r.start - 0.5 || c.t > t) continue;
    carrier = c.kind === 'pickup' ? c.p : null;
  }
  if (plant) carrier = null;
  return { plant, done, carrier };
}

function clockAt(t) {
  const r = round();
  if (!r) return ['', 0];
  const buyEnd = r.buyEnd ?? r.start;
  const sp = spikeState(t);
  if (sp.done) return [sp.done.type === 'defuse' ? 'Спайк знешкоджено' : 'Спайк вибухнув', 0];
  if (t < buyEnd) return ['Закупівля', buyEnd - t];
  if (sp.plant) return ['Спайк', Math.max(0, SPIKE_TIME - (t - sp.plant.t))];
  if (r.combatEnd && t >= r.combatEnd) return ['Кінець раунду', 0];
  return ['Раунд', Math.max(0, ROUND_TIME - (t - buyEnd))];
}

function mmss(sec) {
  sec = Math.max(0, Math.floor(sec));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

function meTeam() {
  return S.data?.players.find((p) => p.subject && p.subject === S.me)?.team || null;
}
// With "me" chosen, my team is always blue and the enemy orange.
function teamColor(team) {
  const mine = meTeam();
  if (mine) return team === mine ? COLORS.Blue : COLORS.Red;
  return COLORS[team] || COLORS['?'];
}

// ---------- drawing ----------
const canvas = $('map');
const ctx = canvas.getContext('2d');

function resize() {
  const dpr = window.devicePixelRatio || 1;
  const { width, height } = canvas.getBoundingClientRect();
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

// Middle of the free part of the map area: the teams are on the right.
function viewCenter() {
  const { width, height } = canvas.getBoundingClientRect();
  return [(width - Math.min(400, width / 3)) / 2, height / 2];
}

function zoomAt(mx, my, k) {
  const ratio = k / S.view.k;
  S.view.ox = mx - (mx - S.view.ox) * ratio;
  S.view.oy = my - (my - S.view.oy) * ratio;
  S.view.k = k;
}

// The same player again, or nobody, frees the camera.
function follow(p) {
  S.follow = p && p !== S.follow ? p : null;
  S.zoomTo = S.follow ? Math.max(2.2, S.view.k) : 0;
}

function moveCamera(dt) {
  const pos = S.follow && posAt(S.follow.track, S.t);
  if (!pos) return;
  const f = 1 - Math.exp(-dt * 6 * Math.max(1, S.speed)), [cx, cy] = viewCenter();
  if (S.zoomTo) {
    zoomAt(cx, cy, S.view.k + (S.zoomTo - S.view.k) * f);
    if (Math.abs(S.zoomTo - S.view.k) < 0.01) S.zoomTo = 0;
  }
  const [x, y] = toScreen(pos.x, pos.y);
  S.view.ox += (cx - x) * f;
  S.view.oy += (cy - y) * f;
}

function resetView() {
  follow(null);
  const { width, height } = canvas.getBoundingClientRect();
  const panel = Math.min(400, width / 3);   // teams on the right
  S.base = Math.max(100, Math.min(width - panel, height - 34));
  S.view = { k: 1, ox: Math.min((width - S.base) / 2, width - panel - S.base), oy: 32 + (height - 34 - S.base) / 2 };
}

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

function label(text, x, y, color = '#e6e9ee', size = 11) {
  ctx.font = `600 ${size}px Segoe UI, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(0,0,0,.75)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

// Name plates are placed last and stacked upwards in a crowd. The coloured part of a plate is the player's health.
// Without nicknames the plate shrinks to a health bar.
function drawPlates(plates, timers, showNames) {
  const H = showNames ? 17 : 6, taken = timers.map(([x, y]) => ({ x, y, w: 16, h: 14 }));
  ctx.font = '600 11px Inter, Segoe UI, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const hit = (a, b) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 1 && Math.abs(a.y - b.y) < (a.h + b.h) / 2;
  plates.sort((a, b) => b.y - a.y);   // from the bottom up, so the stack keeps the players' order
  for (const q of plates) {
    q.w = showNames ? ctx.measureText(q.p.label).width + 12 : 30; q.h = H;
    const below = q.y + 66;
    while (taken.some((b) => hit(q, b))) q.y -= 4;
    if (q.y < 42) {   // no room under the clock: stack downwards below the players
      q.y = below;
      while (taken.some((b) => hit(q, b))) q.y += 4;
    }
    taken.push(q);
  }
  for (const q of plates) {
    const x = q.x - q.w / 2, y = q.y - H / 2;
    ctx.globalAlpha = q.alpha;
    ctx.save();
    ctx.beginPath(); ctx.roundRect(x, y, q.w, H, Math.min(5, H / 2)); ctx.clip();
    ctx.fillStyle = 'rgba(17,22,29,.85)'; ctx.fillRect(x, y, q.w, H);
    ctx.fillStyle = hexA(q.col, showNames ? 0.5 : 1); ctx.fillRect(x, y, q.w * Math.min(1, q.hp / 100), H);
    ctx.restore();
    if (showNames) { ctx.fillStyle = '#fff'; ctx.fillText(q.p.label, q.x, q.y + 0.5); }
    const gun = q.gun && image(q.gun);
    if (gun) {
      const gh = 11, gw = Math.min(38, gh * gun.naturalWidth / gun.naturalHeight), spot = { x: q.x, y: q.y - H / 2 - 8.5, w: gw, h: gh };
      if (!taken.some((b) => hit(spot, b))) {
        ctx.globalAlpha = q.alpha * 0.9;
        ctx.drawImage(gun, spot.x - gw / 2, spot.y - gh / 2, gw, gh);
      }
    }
  }
  ctx.globalAlpha = 1;
}

// Team-coloured drop pointing where the player looks.
function dropPath(x, y, r, ang) {
  const tip = r * 1.6, a = Math.acos(r / tip);
  ctx.beginPath();
  ctx.arc(x, y, r, ang + a, ang - a + Math.PI * 2);
  ctx.lineTo(x + Math.cos(ang) * tip, y + Math.sin(ang) * tip);
  ctx.closePath();
}

function drawX(x, y, color, s = 6) {
  ctx.strokeStyle = color; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(x - s, y - s); ctx.lineTo(x + s, y + s); ctx.moveTo(x + s, y - s); ctx.lineTo(x - s, y + s); ctx.stroke();
}

function circleImage(img, x, y, r) {
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.clip();
  ctx.drawImage(img, x - r, y - r, r * 2, r * 2);
  ctx.restore();
}

// Agent portrait in a team-coloured circle; three letters while the picture is unavailable.
function drawPortrait(dev, x, y, r, col) {
  ctx.fillStyle = '#12161b';
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = hexA(col, 0.45); ctx.fill();
  const img = image(agentInfo(dev)?.displayIconSmall || agentInfo(dev)?.displayIcon);
  if (img) circleImage(img, x, y, r);
  else label(agentName(dev).slice(0, 3).toUpperCase(), x, y + 0.5, '#fff', 9);
}

// White API icon recoloured for the team, with a dark outline to stay readable on the map.
const tinted = new Map();
function tintedIcon(url, color) {
  const key = color + url;
  if (tinted.has(key)) return tinted.get(key);
  const img = image(url);
  if (!img) return null;
  const size = 72, pad = 5;
  const paint = (col) => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    g.drawImage(img, pad, pad, size - pad * 2, size - pad * 2);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = col; g.fillRect(0, 0, size, size);
    return c;
  };
  const out = document.createElement('canvas');
  out.width = out.height = size;
  const g = out.getContext('2d'), dark = paint('#0c0c11');
  for (let a = 0; a < 8; a++) g.drawImage(dark, Math.cos(a * Math.PI / 4) * 4, Math.sin(a * Math.PI / 4) * 4);
  g.drawImage(paint(color), 0, 0);
  tinted.set(key, out);
  return out;
}

function drawAbility(dev, key, x, y, half, col) {
  const info = abilityInfo(dev, key);
  const icon = tintedIcon(info.icon, col);
  if (icon) ctx.drawImage(icon, x - half, y - half, half * 2, half * 2);
  else label(key || '•', x, y, col, half + 2);
  return info;
}

// Ring that runs out together with the remaining time.
function drawCountdown(x, y, r, left, total, color, width = 3) {
  ctx.strokeStyle = color; ctx.lineWidth = width;
  ctx.beginPath(); ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(1, left / total))); ctx.stroke();
}

// Crossed-out eye next to a player who cannot see.
function drawBlindBadge(x, y, near) {
  ctx.fillStyle = near ? '#7b4fc0' : '#fff';
  ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = near ? '#fff' : '#111'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(x - 5.5, y); ctx.quadraticCurveTo(x, y - 6, x + 5.5, y); ctx.quadraticCurveTo(x, y + 6, x - 5.5, y); ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, 1.3, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - 5, y + 5); ctx.lineTo(x + 5, y - 5); ctx.stroke();
}

function drawLine(tr, t, from = 0) {
  ctx.beginPath();
  let first = true;
  for (let i = 0; i < tr.t.length && tr.t[i] <= t; i++) {
    if (tr.t[i] < from) continue;
    const [x, y] = toScreen(tr.x[i], tr.y[i]);
    if (first) { ctx.moveTo(x, y); first = false; } else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

function draw() {
  const { width, height } = canvas.getBoundingClientRect();
  ctx.clearRect(0, 0, width, height);
  S.hits = [];
  if (!S.data) return;
  const t = S.t, r = round(), k = S.view.k;
  const showNames = $('showNames').checked, plates = [];
  const timers = [];   // seconds left, drawn above the players
  const size = S.base * k;

  if (S.mapImg) ctx.drawImage(S.mapImg, S.view.ox, S.view.oy, size, size);
  else { ctx.strokeStyle = '#2a323c'; ctx.strokeRect(S.view.ox, S.view.oy, size, size); }

  if ($('showCallouts').checked && S.mapInfo?.callouts) {
    for (const c of S.mapInfo.callouts) {
      const [x, y] = toScreen(c.location.x, c.location.y);
      label(c.regionName, x, y, 'rgba(230,233,238,.45)', 10);
    }
  }

  if ($('showRanges').checked) drawRanges(t, r);

  // placed abilities: covered area + icon of the ability
  if ($('showUtil').checked) {
    drawShapes(t, r);
    const active = S.data.abilities.filter((a) => a.t <= t && a.end >= t && a.t >= r.start - 1 && onMap(a.x, a.y));
    for (const a of active) {
      if (!a.area || a.cells) continue;   // the replay knows the real outline
      const [x, y] = toScreen(a.x, a.y);
      const col = teamColor(a.owner?.team);
      ctx.fillStyle = a.area.smoke ? 'rgba(214,219,230,.6)' : hexA(col, 0.25);
      const rad = unitsToPx(a.area.r);
      ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = hexA(col, 0.3); ctx.lineWidth = 1.5; ctx.stroke();
      drawCountdown(x, y, rad, a.until - t, a.until - a.t, col);
    }
    const drawn = [];   // one icon per ability even when it consists of several objects
    for (const a of active) {
      const [x, y] = toScreen(a.x, a.y);
      const col = teamColor(a.owner?.team);
      const who = a.owner?.name ?? agentName(a.dev);
      if (a.minor === 'Wall_Segment') continue;   // drawn in its real size
      if (a.minor || !a.key) {
        ctx.fillStyle = hexA(col, 0.85); ctx.fillRect(x - 3, y - 3, 6, 6);
        S.hits.push({ x, y, r: 6, text: `${who}: ${L(MINOR_OBJECTS[a.minor] ?? 'здібність')}` });
        continue;
      }
      if (drawn.some((b) => b.owner === a.owner && b.key === a.key && Math.hypot(b.x - a.x, b.y - a.y) < 300)) continue;
      drawn.push(a);
      const left = a.timed ? Math.ceil(a.until - t) : 0;
      if (a.area?.smoke) {   // a smoke is recognisable by itself: only its time
        const name = abilityInfo(a.dev, a.key).name;
        timers.push([x, y, left]);
        S.hits.push({ x, y, r: Math.max(10, unitsToPx(a.area.r)), text: `${who}: ${name} (${a.key}) · ${L('ще {} с', left)}` });
        continue;
      }
      const info = drawAbility(a.dev, a.key, x, y, 11, col);
      if (left) timers.push([x, y + 16, left]);
      S.hits.push({ x, y, r: 12, text: `${who}: ${info.name} (${a.key})${left ? ` · ${L('ще {} с', left)}` : ''}${rangeNote(a, t)}` });
    }

    // grenades, flashes, arrows in flight, then a short ring where they ended
    for (const p of S.data.projectiles) {
      if (p.t > t) break;
      if (p.t < r.start - 1 || t > p.end + 0.8) continue;
      const pos = posAt(p.track, t);
      if (!pos || !onMap(pos.x, pos.y)) continue;
      const [x, y] = toScreen(pos.x, pos.y);
      const col = teamColor(p.owner?.team);
      if (t > p.end) {
        const f = (t - p.end) / 0.8;
        ctx.strokeStyle = /Fla(sh|re)/.test(p.name) ? `rgba(255,250,190,${1 - f})` : hexA(col, 1 - f); ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(x, y, 6 + f * (p.small ? 8 : 18), 0, Math.PI * 2); ctx.stroke();
        continue;
      }
      if (p.small || !p.key) { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill(); continue; }
      ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]); drawLine(p.track, t); ctx.setLineDash([]);
      const info = drawAbility(p.dev, p.key, x, y, 8, col);
      S.hits.push({ x, y, r: 10, text: `${p.owner?.name ?? agentName(p.dev)}: ${info.name} (${p.key})` });
    }
  }

  // spike
  const sp = spikeState(t);
  if (sp.plant && sp.plant.x !== undefined) {
    const [x, y] = toScreen(sp.plant.x, sp.plant.y);
    const blink = sp.done ? 1 : 0.55 + 0.45 * Math.sin(t * 6);
    ctx.fillStyle = sp.done?.type === 'defuse' ? '#9aa3ad' : `rgba(255,70,70,${blink})`;
    ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
    S.hits.push({ x, y, r: 9, text: L('Спайк') + (sp.done ? ` (${L(sp.done.type === 'defuse' ? 'знешкоджено' : 'вибухнув')})` : '') });
  }

  // trails
  if ($('showTrails').checked) {
    for (const p of S.data.players) {
      const tr = p.track;
      const now = posAt(tr, t);
      if (!now) continue;
      ctx.strokeStyle = hexA(teamColor(p.team), 0.45); ctx.lineWidth = 2;
      ctx.beginPath();
      let first = true;
      for (let i = now.i; i >= 0 && tr.t[i] >= Math.max(t - 5, r.start); i -= 2) {
        const [x, y] = toScreen(tr.x[i], tr.y[i]);
        if (first) { ctx.moveTo(x, y); first = false; } else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  // shots: short-lived tracers
  if ($('showShots').checked) {
    const from = lowerBound(S.data.shotT, t - 0.3);
    for (let i = from; i < S.data.shots.length && S.data.shots[i].t <= t; i++) {
      const s = S.data.shots[i];
      const a = 1 - (t - s.t) / 0.3;
      const [x1, y1] = toScreen(s.x, s.y);
      const [x2, y2] = toScreen(s.x + s.dx * 1800, s.y + s.dy * 1800);
      ctx.strokeStyle = `rgba(255,236,150,${0.8 * a})`; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
  }

  // damage: a line from the attacker, and the sum of the last second next to the victim
  const hurt = new Map();
  if ($('showShots').checked) {
    for (let i = lowerBound(S.data.damageT, t - 1); i < S.data.damage.length && S.data.damage[i].t <= t; i++) {
      const g = S.data.damage[i], age = t - g.t, sum = hurt.get(g.victim) ?? { n: 0, head: 0 };
      sum.n += g.amount; sum.head ||= g.head; sum.age = age;
      hurt.set(g.victim, sum);
      const a = age < 0.5 && g.p && g.p !== g.victim && !g.fatal && posAt(g.p.track, g.t), b = a && posAt(g.victim.track, g.t);
      if (!b || !onMap(a.x, a.y) || !onMap(b.x, b.y)) continue;
      ctx.strokeStyle = hexA(teamColor(g.p.team), 0.8 * (1 - age / 0.5)); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(...toScreen(a.x, a.y)); ctx.lineTo(...toScreen(b.x, b.y)); ctx.stroke();
    }
  }

  // kill lines (fade out over 2.5 s) and death markers for the round
  for (const kl of S.data.kills) {
    if (kl.r !== r.i || kl.t > t) continue;
    const age = t - kl.t;
    if (age < 2.5 && kl.kx !== undefined && kl.vx !== undefined && onMap(kl.kx, kl.ky) && onMap(kl.vx, kl.vy)) {
      const [x1, y1] = toScreen(kl.kx, kl.ky);
      const [x2, y2] = toScreen(kl.vx, kl.vy);
      ctx.strokeStyle = hexA(teamColor(kl.killer?.team), 1 - age / 2.5); ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.setLineDash([]);
    }
    if (kl.victim && !lifeAt(kl.victim, t).alive && lifeAt(kl.victim, t).death === kl && kl.vx !== undefined) {
      const [x, y] = toScreen(kl.vx, kl.vy);
      const col = teamColor(kl.victim.team);
      drawX(x, y, hexA(col, 0.9), 5);
      S.hits.push({ x, y, r: 8, text: `${kl.victim.name} ✕ ${kl.killer?.name ?? '?'} · ${kl.w}${kl.hs ? ' · HS' : ''}` });
    }
  }

  // pawns (Skye's dog, Boomba, turrets, cameras, Clove after death, ...)
  for (const pw of S.data.pawns) {
    const tr = pw.track;
    if (!tr.t.length || t < tr.t[0] || tr.t[0] < r.start - 1 || t > (pw.end ?? tr.t[tr.t.length - 1]) + 0.3) continue;
    const pos = posAt(tr, t);
    if (!pos || !onMap(pos.x, pos.y)) continue;
    const [x, y] = toScreen(pos.x, pos.y);
    const col = teamColor(pw.owner?.team);
    if (/_PC$/.test(pw.name)) {   // the agent itself in another form
      ctx.globalAlpha = 0.5;
      drawPortrait(pw.dev, x, y, 9, col);
      ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.setLineDash([3, 2]); ctx.stroke(); ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      S.hits.push({ x, y, r: 10, text: `${agentName(pw.dev)}: ${L(/PostDeath/.test(pw.name) ? 'після смерті' : 'астральна форма')}` });
    } else if ($('showUtil').checked) {
      const info = drawAbility(pw.dev, pw.key, x, y, 10, col);
      S.hits.push({ x, y, r: 12, text: `${agentName(pw.dev)}: ${info.name}` });
    }
  }

  // players
  const smokes = $('showVision').checked ? smokesAt(t, r) : [];
  for (const p of S.data.players) {
    const life = lifeAt(p, t);
    if (!life.alive) continue;
    const pos = posAt(p.track, t);
    if (!pos) continue;
    const [x, y] = toScreen(pos.x, pos.y);
    const col = teamColor(p.team);
    const stale = pos.age > 3;
    const ang = screenAngle(pos.x, pos.y, pos.yaw);
    const R = 13;
    ctx.globalAlpha = stale ? 0.35 : 1;
    // view direction
    const blind = blindAt(p, t);
    if ($('showVision').checked && !blind) drawView(pos, col, smokes);
    const near = blind?.kind === 'near';
    dropPath(x, y, R, ang);
    ctx.fillStyle = !blind ? col : near ? '#7b4fc0' : '#fff'; ctx.fill();
    ctx.strokeStyle = p.subject && p.subject === S.me ? '#fff' : 'rgba(0,0,0,.45)'; ctx.lineWidth = 1.5; ctx.stroke();
    drawPortrait(p.dev, x, y, R - 2.5, col);
    if (blind) {
      const left = blind.end - t;
      ctx.fillStyle = hexA(near ? '#4b2a78' : '#ffffff', Math.min(0.6, 0.3 + left / 4));
      ctx.beginPath(); ctx.arc(x, y, R - 2.5, 0, Math.PI * 2); ctx.fill();
      drawCountdown(x, y, R + 9, left, blind.end - blind.t, near ? '#a77bf0' : '#fff', 2.5);
      drawBlindBadge(x - R, y + R, near);
    }
    const found = $('showUtil').checked ? foundAt(p, t) : [];
    for (const q of found) if (q.kind === 'reveal') drawFoundLine(q, [x, y], t);
    if (found.length) drawFound(found, x, y, R);
    const isMe = p.subject && p.subject === S.me;
    if (sp.carrier === p) { ctx.fillStyle = '#ff5252'; ctx.beginPath(); ctx.arc(x + R * 0.8, y + R * 0.8, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.stroke(); }
    plates.push({ p, x, y: y - R - (showNames ? 20 : 14), col, hp: healthAt(p, t), gun: gunIcon(p, valueAt(p.state.gun, t))?.icon, alpha: ctx.globalAlpha });
    ctx.globalAlpha = 1;
    S.hits.push({ x, y, r: R + 2, p, text: `${p.name}${isMe ? ` (${L('ти')})` : ''}${blind ? ` · ${L(blind.kind === 'near' ? 'обмежений зір' : 'засліплений')}` : ''}${found.map((q) => ` · ${L(q.kind === 'reveal' ? 'виявлений: {}' : 'здібності вимкнено: {}', q.key ? abilityInfo(q.dev, q.key).name : agentName(q.dev))}`).join('')}${stale ? ` · ${L('немає даних')}` : ''}` });
  }

  // abilities just used, lined up next to whoever used them
  if ($('showUtil').checked) {
    const stack = new Map();
    for (const c of S.data.casts) {
      if (c.t > t) break;
      if (c.t < t - CAST_SHOWN || c.t < r.start - 0.5 || !c.p) continue;
      const pos = posAt(c.p.track, t);
      if (!pos) continue;
      const n = stack.get(c.p) ?? 0;
      stack.set(c.p, n + 1);
      const [px, y] = toScreen(pos.x, pos.y);
      const x = px + 29 + n * 22;
      ctx.globalAlpha = Math.min(1, (CAST_SHOWN - (t - c.t)) / 0.5);
      drawAbility(c.p.dev, c.key, x, y, 10, '#ffffff');
      ctx.globalAlpha = 1;
    }
  }
  for (const [x, y, left] of timers) label(String(left), x, y, '#fff', 13);
  drawPlates(plates, timers, showNames);
  for (const [p, { n, head, age }] of hurt) {
    const pos = posAt(p.track, t);
    if (!pos || !onMap(pos.x, pos.y)) continue;
    const [x, y] = toScreen(pos.x, pos.y);
    ctx.globalAlpha = Math.min(1, (1 - age) * 3);
    label(`−${n}`, x - 32, y, head ? '#ffd54a' : '#ff7b7b', 13);
    ctx.globalAlpha = 1;
  }
  drawSketch();
  if (k > 1.05) shadeEdges(width, height);
}

// A zoomed map reaches under the texts at the edges: darken it there.
function shadeEdges(width, height) {
  const shade = (x0, y0, x1, y1, w, h, x = 0) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, 'rgba(11,17,24,.94)'); g.addColorStop(0.6, 'rgba(11,17,24,.8)'); g.addColorStop(1, 'rgba(11,17,24,0)');
    ctx.fillStyle = g; ctx.fillRect(x, 0, w, h);
  };
  shade(width, 0, width - 460, 0, 460, height, width - 460);
  shade(0, 0, 190, 0, 190, height);
  shade(0, 0, 0, 56, width, 56);
}

function lowerBound(arr, v) {
  let lo = 0, hi = arr.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid] < v) lo = mid + 1; else hi = mid; }
  return lo;
}

// ---------- playback ----------
function gotoRound(i) {
  const rs = S.data.rounds;
  S.ri = Math.max(0, Math.min(rs.length - 1, i));
  S.t = rs[S.ri].start;
  S.panelSig = '';
  markRound();
}

function seek(t) {
  if (!S.data) return;
  S.t = Math.max(0, Math.min(S.data.duration, t));
  const ri = roundIndexAt(S.t);
  if (ri !== S.ri) { S.ri = ri; markRound(); }
  S.panelSig = '';
}

function setPlaying(v) {
  S.playing = v;
  $('play').textContent = v ? '⏸' : '▶';
}

function frame(now) {
  const dt = S.lastFrame ? Math.min(0.1, (now - S.lastFrame) / 1000) : 0;
  S.lastFrame = now;
  if (S.data) {
    const r = round();
    if (S.playing) {
      S.t += dt * S.speed;
      if (S.t >= roundEnd(r)) {
        if (S.ri + 1 < S.data.rounds.length) gotoRound(S.ri + 1);
        else { S.t = roundEnd(r); setPlaying(false); }
      }
    }
    const rr = round();
    const span = Math.max(0.001, roundEnd(rr) - rr.start);
    if (document.activeElement !== $('seek')) $('seek').value = String(Math.round(((S.t - rr.start) / span) * 1000));
    renderPanels();
    moveCamera(dt);
  }
  draw();
  clipFrame();
  requestAnimationFrame(frame);
}

// ---------- input ----------
$('play').onclick = () => S.data && setPlaying(!S.playing);
$('prevRound').onclick = () => S.data && gotoRound(S.ri - 1);
$('nextRound').onclick = () => S.data && gotoRound(S.ri + 1);
$('speed').onchange = (e) => { S.speed = Number(e.target.value); store('vrf.speed', e.target.value); };
if (store('vrf.speed')) { $('speed').value = store('vrf.speed'); S.speed = Number($('speed').value) || 1; }

// What is shown on the map is remembered.
{
  const saved = (() => { try { return JSON.parse(store('vrf.toggles') || '{}'); } catch { return {}; } })();
  for (const b of document.querySelectorAll('#toggles input')) {
    b.checked = saved[b.id] ?? b.checked;
    b.onchange = () => { saved[b.id] = b.checked; store('vrf.toggles', JSON.stringify(saved)); };
  }
}
$('seek').oninput = (e) => {
  if (!S.data) return;
  const r = round();
  S.t = r.start + (Number(e.target.value) / 1000) * (roundEnd(r) - r.start);
  S.panelSig = '';
};

window.addEventListener('keydown', (e) => {
  if (!S.data || e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT' && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.code === 'Space') { e.preventDefault(); setPlaying(!S.playing); }
  else if (e.code === 'ArrowLeft') seek(S.t - (e.shiftKey ? 1 : 5));
  else if (e.code === 'ArrowRight') seek(S.t + (e.shiftKey ? 1 : 5));
  else if (e.code === 'BracketLeft') gotoRound(S.ri - 1);
  else if (e.code === 'BracketRight') gotoRound(S.ri + 1);
  else if (e.code === 'KeyR') resetView();
  else if (e.code === 'KeyF') follow(S.data.players.find((p) => p.subject && p.subject === S.me) ?? S.follow);
  else if (e.code === 'Escape') follow(null);
  else if (/^Digit\d$/.test(e.code)) { const p = S.data.order[(Number(e.code[5]) + 9) % 10]; if (p) follow(p); }
});

$('menuBtn').onclick = () => { $('sidebar').hidden = !$('sidebar').hidden; };
$('menuClose').onclick = () => { $('sidebar').hidden = true; };
$('followBtn').onclick = () => { follow(null); $('followBtn').blur(); };

// pan & zoom
let drag = null;
const hitAt = (mx, my, hits) => hits.map((h) => [Math.hypot(h.x - mx, h.y - my), h]).filter(([d, h]) => d <= h.r).sort((a, b) => a[0] - b[0])[0]?.[1];
canvas.addEventListener('mousedown', (e) => { if (e.button === 2) return; drag = { x: e.clientX, y: e.clientY, ox: S.view.ox, oy: S.view.oy }; canvas.classList.add('dragging'); });
window.addEventListener('mouseup', (e) => {
  if (drag && !drag.moved) {   // a click, not a drag
    const rect = canvas.getBoundingClientRect(), hit = hitAt(e.clientX - rect.left, e.clientY - rect.top, S.hits.filter((h) => h.p));
    if (hit) follow(hit.p);
  }
  drag = null; canvas.classList.remove('dragging');
});
window.addEventListener('mousemove', (e) => {
  if (drag && !drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4) {
    drag.moved = true;
    follow(null);
    drag.ox = S.view.ox + drag.x - e.clientX; drag.oy = S.view.oy + drag.y - e.clientY;   // the camera may have moved since the press
  }
  if (drag?.moved) { S.view.ox = drag.ox + e.clientX - drag.x; S.view.oy = drag.oy + e.clientY - drag.y; }
  const rect = canvas.getBoundingClientRect();
  const mx = e.clientX - rect.left, my = e.clientY - rect.top;
  const tip = $('tooltip');
  if (drag || mx < 0 || my < 0 || mx > rect.width || my > rect.height) { tip.hidden = true; return; }
  const best = hitAt(mx, my, S.hits);
  tip.hidden = !best;
  if (best) { tip.textContent = best.text; tip.style.left = `${mx + 14}px`; tip.style.top = `${my + 10}px`; }
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const rect = canvas.getBoundingClientRect();
  const at = S.follow ? viewCenter() : [e.clientX - rect.left, e.clientY - rect.top];
  S.zoomTo = 0;
  zoomAt(...at, Math.max(0.5, Math.min(8, S.view.k * Math.exp(-e.deltaY * 0.0015))));
}, { passive: false });
canvas.addEventListener('dblclick', resetView);

// open a converted file directly (drag & drop or picker)
function readFile(file) {
  const fr = new FileReader();
  fr.onload = () => { try { loadFromText(fr.result); } catch (err) { alert(L('Це не схоже на файл з папки data: {}', err.message)); } };
  fr.readAsText(file);
}
$('fileInput').onchange = (e) => e.target.files[0] && readFile(e.target.files[0]);
const dz = $('dropzone');
['dragenter', 'dragover'].forEach((ev) => document.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('over'); }));
['dragleave', 'drop'].forEach((ev) => document.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('over'); }));
document.addEventListener('drop', (e) => e.dataTransfer.files[0] && readFile(e.dataTransfer.files[0]));
window.addEventListener('hashchange', () => {
  const { id, t } = parseHash();
  if (id === S.data?.id && t != null) { seek(t); return; }
  S.pendingSeek = t;
  if (id && id !== S.data?.id && S.index.some((r) => r.id === id)) openReplay(id);
});

// Also fires when the round strip appears and takes some of the height.
new ResizeObserver(() => { resize(); if (S.data) resetView(); }).observe($('canvasWrap'));
resize();
resetView();
loadApi();
// Only when every script is there: over the network tools.js can come later than the first frame.
document.addEventListener('DOMContentLoaded', () => requestAnimationFrame(frame));
