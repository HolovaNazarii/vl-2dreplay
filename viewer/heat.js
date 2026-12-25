'use strict';
// "Map" tab of the statistics window: where kills, deaths and plants happen, in this match or in every stored match on the same map.
// Other matches are read one by one when asked for; only the few numbers needed here are kept.

const HEAT_SIZE = 640;
const heat = { scope: 'one', who: null, what: 'kills', side: '', points: [], hover: null, run: 0 };
const digests = new Map();   // replay id → events

function digest(d) {
  const player = new Map(d.players.map((p) => [p.id, p]));
  const events = [], add = (what, p, t, r, x, y, more) => {
    if (!p || x === undefined || y === undefined) return;
    const attacker = d.rounds[r]?.attacker;
    events.push({ id: d.id, what, subject: p.subject, dev: p.dev, t, x, y, side: !attacker ? '' : attacker === p.team ? 'attack' : 'defense', ...more });
  };
  for (const k of d.kills) {
    const a = player.get(k.k), b = player.get(k.v);
    if (!a || !b || a === b) continue;
    add('kills', a, k.t, k.r, k.kx, k.ky, { ox: k.vx, oy: k.vy, other: b.subject, otherDev: b.dev, w: k.w });
    add('deaths', b, k.t, k.r, k.vx, k.vy, { ox: k.kx, oy: k.ky, other: a.subject, otherDev: a.dev, w: k.w });
  }
  for (const e of d.spike) if (e.type === 'plant') add('plants', player.get(e.p), e.t, e.r, e.x, e.y);
  return events;
}

async function digestOf(id) {
  if (!digests.has(id)) digests.set(id, digest(id === S.data.id ? S.data : await readReplay(id)));
  return digests.get(id);
}

const nickOf = (subject, dev) => (nicknames()[subject] || foundNames[subject])?.split('#')[0] || agentName(dev);

function heatTab(box) {
  if (!S.mapInfo?.xMultiplier) { h('p', 'hint', box, L('Координати мапи невідомі — показую без підкладки')); return; }
  const same = S.index.filter((r) => r.map === S.data.map).map((r) => r.id);
  if (!same.includes(S.data.id)) same.push(S.data.id);
  if (heat.who === null || !S.data.players.some((p) => p.subject === heat.who)) heat.who = S.data.players.some((p) => p.subject && p.subject === S.me) ? S.me : '';

  const bar = h('div', 'filters', box);
  const choice = (key, options) => {
    const sel = h('select', '', bar);
    for (const [value, text] of options) { const o = h('option', '', sel, text); o.value = value; }
    sel.value = heat[key];
    sel.onchange = () => { heat[key] = sel.value; update(); };
  };
  choice('what', [['kills', L('Вбивства')], ['deaths', L('Смерті')], ['plants', L('Встановлення спайка')]]);
  choice('who', [['', L('Усі гравці')], ...S.data.order.filter((p) => p.subject).map((p) => [p.subject, p.subject === S.me ? `${p.label} (${L('ти')})` : p.label])]);
  choice('side', [['', L('Обидві сторони')], ['attack', L('Атака')], ['defense', L('Захист')]]);
  choice('scope', [['one', L('Цей матч')], ['all', `${L('Усі матчі на цій мапі')} (${same.length})`]]);
  const canvas = h('canvas', '', box), note = h('p', 'hint', box);
  canvas.width = canvas.height = HEAT_SIZE * 2;   // sharp on dense screens

  const where = (x, y) => { const [u, v] = toUV(x, y); return [u * HEAT_SIZE, v * HEAT_SIZE]; };
  const summary = () => `${L('Подій: {}', heat.points.length)}${heat.points.length ? ` · ${L('натисни на точку, щоб побачити момент')}` : ''}`;

  function paint() {
    const g = canvas.getContext('2d');
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.clearRect(0, 0, HEAT_SIZE, HEAT_SIZE);
    if (S.mapImg) { g.globalAlpha = 0.55; g.drawImage(S.mapImg, 0, 0, HEAT_SIZE, HEAT_SIZE); g.globalAlpha = 1; }
    g.drawImage(cloud(heat.points.map((e) => where(e.x, e.y))), 0, 0, HEAT_SIZE, HEAT_SIZE);
    const r = heat.points.length > 150 ? 1.8 : 3;
    for (const e of heat.points) {
      const [x, y] = where(e.x, e.y);
      g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 1;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke(); g.fill();
    }
    const e = heat.hover;
    if (!e) return;
    const [x, y] = where(e.x, e.y);
    g.strokeStyle = '#fff'; g.lineWidth = 2;
    g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.stroke();
    if (e.ox !== undefined) { g.setLineDash([5, 4]); g.beginPath(); g.moveTo(x, y); g.lineTo(...where(e.ox, e.oy)); g.stroke(); g.setLineDash([]); }
  }

  async function update() {
    const run = ++heat.run, stale = () => run !== heat.run || !canvas.isConnected;
    const ids = heat.scope === 'all' ? same : [S.data.id];
    let failed = 0;
    const events = [];
    for (const [i, id] of ids.entries()) {
      if (!digests.has(id)) {
        note.textContent = L('Читаю матчі: {}', `${i + 1} / ${ids.length}`);
        await new Promise((r) => setTimeout(r));   // lets the page redraw
      }
      try { events.push(...await digestOf(id)); } catch { failed++; }
      if (stale()) return;
    }
    heat.hover = null;
    heat.points = events.filter((e) => e.what === heat.what && (!heat.who || e.subject === heat.who) && (!heat.side || e.side === heat.side));
    note.textContent = summary() + (failed ? ` · ${L('не вдалося прочитати матчів: {}', failed)}` : '');
    paint();
  }

  canvas.onmousemove = (ev) => {
    const b = canvas.getBoundingClientRect(), mx = (ev.clientX - b.left) / b.width * HEAT_SIZE, my = (ev.clientY - b.top) / b.height * HEAT_SIZE;
    const near = heat.points.map((e) => { const [x, y] = where(e.x, e.y); return [Math.hypot(x - mx, y - my), e]; }).sort((a, c) => a[0] - c[0])[0];
    const hover = near && near[0] < 10 ? near[1] : null;
    if (hover === heat.hover) return;
    heat.hover = hover;
    canvas.style.cursor = hover ? 'pointer' : '';
    if (!hover) note.textContent = summary();
    else {
      const a = nickOf(hover.subject, hover.dev), b2 = hover.other && nickOf(hover.other, hover.otherDev), when = S.index.find((r) => r.id === hover.id);
      note.textContent = [hover.what === 'plants' ? a : hover.what === 'kills' ? `${a} → ${b2}` : `${b2} → ${a}`, hover.w, when && fmtDate(when.recordedAt)].filter(Boolean).join(' · ');
    }
    paint();
  };
  canvas.onclick = () => {
    const e = heat.hover;
    if (!e) return;
    $('stats').close();
    if (e.id === S.data.id) seek(e.t - 3);
    else { S.pendingSeek = e.t - 3; openReplay(e.id); }
  };
  update();
}

// Soft spots that add up, coloured from blue (few) to red (many).
const HEAT_COLORS = [[40, 90, 255], [0, 210, 220], [90, 230, 90], [255, 220, 40], [255, 60, 40]];
function cloud(points) {
  const size = HEAT_SIZE / 2, r = points.length > 60 ? 14 : 20, sum = new Float32Array(size * size);
  let top = 0;
  for (const [px, py] of points) {
    const cx = px / 2, cy = py / 2;
    for (let y = Math.max(0, Math.ceil(cy - r)); y < Math.min(size, cy + r); y++) {
      for (let x = Math.max(0, Math.ceil(cx - r)); x < Math.min(size, cx + r); x++) {
        const d = ((x - cx) ** 2 + (y - cy) ** 2) / (r * r);
        if (d < 1) top = Math.max(top, sum[y * size + x] += (1 - d) ** 2);
      }
    }
  }
  const out = document.createElement('canvas');
  out.width = out.height = size;
  const g = out.getContext('2d'), img = g.createImageData(size, size), steps = HEAT_COLORS.length - 1;
  top = Math.max(top, 2.5);   // a single event is not a hot spot
  for (let i = 0; i < sum.length; i++) {
    if (!sum[i]) continue;
    const v = Math.min(1, sum[i] / top), at = Math.min(steps - 1, Math.floor(v * steps)), f = v * steps - at;
    for (let c = 0; c < 3; c++) img.data[i * 4 + c] = HEAT_COLORS[at][c] + (HEAT_COLORS[at + 1][c] - HEAT_COLORS[at][c]) * f;
    img.data[i * 4 + 3] = 210 * Math.min(1, v * 3);
  }
  g.putImageData(img, 0, 0);
  return out;
}
