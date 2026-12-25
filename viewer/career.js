'use strict';
// "Progress" tab of the statistics window: one player over every stored match — trend, agents, maps, best moments.
// Matches are read one by one when the tab is opened; only the numbers needed here are kept.

const career = { who: null, metric: 'acs', run: 0 };
const careerMatches = new Map();   // replay id → { id, map, date, players: [...] }, null = nothing to count

const CAREER_METRICS = {
  acs: ['ACS', (s) => s.score / s.n, 0],
  kd: ['K/D', (s) => s.k / Math.max(1, s.d), 2],
  adr: ['ADR', (s) => s.dmg / s.n, 0],
  hs: ['HS%', (s) => 100 * s.head / Math.max(1, s.hits), 0],
  kast: ['KAST', (s) => 100 * s.kast / s.n, 0],
};
const metric = (key, s) => { const [, value, digits] = CAREER_METRICS[key]; return value(s).toFixed(digits) + (key === 'hs' || key === 'kast' ? '%' : ''); };

// Works on the raw file, unlike `studyRounds`, because these matches are not open.
function careerOf(d) {
  if (!d.stats || new Set(d.players.map((p) => p.team)).size < 2 || !d.rounds.length) return null;
  const byId = new Map(d.players.map((p) => [p.id, p])), moments = new Map(d.players.map((p) => [p.id, []]));
  for (const r of d.rounds) {
    const kills = d.kills.filter((k) => k.r === r.i && byId.has(k.v)), count = new Map();
    for (const k of kills) if (byId.has(k.k) && byId.get(k.k).team !== byId.get(k.v).team) (count.get(k.k) ?? count.set(k.k, []).get(k.k)).push(k.t);
    for (const [id, times] of count) if (times.length >= 4) moments.get(id).push({ kind: 'multi', n: times.length, r: r.i, t: times[0] });
    if (!r.winner) continue;
    // who was left alone against two or more and won
    const end = r.combatEnd ?? r.end ?? d.duration, alive = new Set(byId.keys());
    const events = [...kills.map((k) => [k.t, k.v, false]), ...(d.revives || []).filter(([t]) => t > r.start && t < end).map(([t, id]) => [t, id, true])].filter(([t]) => t <= end).sort((a, b) => a[0] - b[0]);
    let clutch = null;
    for (const [t, id, back] of events) {
      if (back) alive.add(id); else alive.delete(id);
      const own = [...alive].filter((x) => byId.get(x)?.team === r.winner);
      if (own.length > 1) clutch = null;
      else if (own.length === 1 && !clutch) clutch = { id: own[0], n: alive.size - 1, t };
    }
    if (clutch?.n >= 2) moments.get(clutch.id).push({ kind: 'clutch', n: clutch.n, r: r.i, t: clutch.t });
  }
  const won = (team) => d.rounds.filter((r) => r.winner === team).length;
  return {
    id: d.id, map: d.map, date: d.recordedAt,
    players: d.players.filter((p) => p.subject && d.stats[p.id]).map((p) => ({
      subject: p.subject, dev: p.dev, tier: p.tier, us: won(p.team), them: won(p.team === 'Blue' ? 'Red' : 'Blue'),
      s: { ...d.stats[p.id], n: d.rounds.length }, moments: moments.get(p.id),
    })),
  };
}

const sumStats = (list) => {
  const out = { n: 0 };
  for (const m of list) for (const [k, v] of Object.entries(m.s)) if (typeof v === 'number') out[k] = (out[k] ?? 0) + v;
  return out;
};
const wins = (list) => list.filter((m) => m.us > m.them).length;
const jumpTo = (id, t) => {
  $('stats').close();
  if (id === S.data.id) seek(t); else { S.pendingSeek = t; openReplay(id); }
};

async function careerTab(box) {
  const run = ++career.run, note = h('p', 'hint', box);
  let failed = 0;
  const ids = S.index.map((r) => r.id);
  if (!ids.includes(S.data.id)) ids.push(S.data.id);
  for (const [i, id] of ids.entries()) {
    if (careerMatches.has(id)) continue;
    note.textContent = L('Читаю матчі: {}', `${i + 1} / ${ids.length}`);
    await new Promise((r) => setTimeout(r));
    try { careerMatches.set(id, careerOf(id === S.data.id ? S.data : await readReplay(id))); } catch { failed++; }
    if (run !== career.run || !box.contains(note)) return;
  }
  const matches = ids.map((id) => careerMatches.get(id)).filter(Boolean).sort((a, b) => (a.date < b.date ? -1 : 1));
  const seen = new Map();
  for (const m of matches) for (const p of m.players) seen.set(p.subject, { n: (seen.get(p.subject)?.n ?? 0) + 1, dev: p.dev });
  if (!seen.size) { note.textContent = L('Немає матчів зі статистикою.'); return; }
  const people = [...seen].filter(([id, x]) => x.n > 1 || id === S.me || seen.size <= 10).sort((a, b) => b[1].n - a[1].n);
  if (!seen.has(career.who)) career.who = seen.has(S.me) ? S.me : (people[0] ?? [...seen][0])[0];
  note.remove();

  const bar = h('div', 'filters', box);
  const pick = (options, value, set) => {
    const sel = h('select', '', bar);
    for (const [v, text] of options) h('option', '', sel, text).value = v;
    sel.value = value;
    sel.onchange = () => { set(sel.value); buildStats(); };
  };
  if (!people.some(([id]) => id === career.who)) people.unshift([career.who, seen.get(career.who)]);
  pick(people.slice(0, 40).map(([id, x]) => [id, `${nickOf(id, x.dev)}${id === S.me ? ` (${L('ти')})` : ''} · ${x.n}`]), career.who, (v) => { career.who = v; });
  pick(Object.entries(CAREER_METRICS).map(([k, [name]]) => [k, name]), career.metric, (v) => { career.metric = v; });

  const list = matches.flatMap((m) => m.players.filter((p) => p.subject === career.who).map((p) => ({ ...p, id: m.id, map: m.map, date: m.date })));
  const total = sumStats(list), tiles = h('div', 'tiles', box);
  const tile = (name, value, more) => { const el = h('div', '', tiles); h('small', '', el, name); h('b', '', el, value); if (more) h('span', '', el, more); };
  tile(L('Матчі'), String(list.length), L('виграно {}', percent(wins(list), list.length)));
  // the last ten matches against the ones before them
  const recent = list.slice(-10), before = list.slice(0, -10);
  for (const [key, [name, value, digits]] of Object.entries(CAREER_METRICS)) {
    const diff = before.length >= 5 ? Number((value(sumStats(recent)) - value(sumStats(before))).toFixed(digits)) : null;
    tile(name, metric(key, total), diff === null ? '' : L('{} за останні 10', diff ? signed(diff) : '±0'));
  }

  if (list.length > 1) trendChart(box, list);
  const cols = h('div', 'cols', box);
  groupTable(h('div', '', cols), L('Агенти'), list, (m) => m.dev, (m, cell) => { face(m.dev, 'transparent', cell); h('span', '', cell, agentName(m.dev)); });
  groupTable(h('div', '', cols), L('Мапи'), list, (m) => m.map, (m, cell) => h('span', '', cell, mapName(m.map)));
  momentsList(box, list);
  matchTable(box, list);
  if (failed) h('p', 'hint', box, L('не вдалося прочитати матчів: {}', failed));
}

function svg(tag, attrs, parent, text) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  if (text !== undefined) el.textContent = text;
  parent?.appendChild(el);
  return el;
}

// One dot per match, full = won. The table below repeats every number.
function trendChart(box, list) {
  const [name, value] = CAREER_METRICS[career.metric], W = 860, H = 200, left = 40, right = 96, top = 14, bottom = 22;
  const vals = list.map((m) => value(m.s)), avg = value(sumStats(list));
  const step = [0.25, 0.5, 1, 5, 10, 20, 25, 50, 100, 200].find((x) => Math.max(...vals) / x <= 5) ?? 500, max = Math.ceil(Math.max(...vals, step) / step) * step;
  const X = (i) => left + (W - left - right) * i / (list.length - 1), Y = (v) => top + (H - top - bottom) * (1 - v / max);
  h('h3', '', box, L('{} за матчами', name));
  h('p', 'hint', box, L('Повна точка — перемога, порожня — поразка або нічия. Натисни, щоб відкрити матч.'));
  const wrap = h('div', 'trend', box), root = svg('svg', { viewBox: `0 0 ${W} ${H}` }, wrap);
  for (let v = 0; v <= max + 1e-6; v += step) {
    svg('line', { x1: left, x2: W - right, y1: Y(v), y2: Y(v), class: 'grid' }, root);
    svg('text', { x: left - 8, y: Y(v) + 4, 'text-anchor': 'end' }, root, String(Number(v.toFixed(2))));
  }
  const day = (m) => fmtDate(m.date).split(' ')[0];
  svg('text', { x: left, y: H - 4 }, root, day(list[0]));
  svg('text', { x: W - right, y: H - 4, 'text-anchor': 'end' }, root, day(list.at(-1)));
  svg('line', { x1: left, x2: W - right, y1: Y(avg), y2: Y(avg), class: 'avg' }, root);
  svg('text', { x: W - right + 10, y: Y(avg) + 4 }, root, L('середнє {}', metric(career.metric, sumStats(list))));
  svg('polyline', { points: vals.map((v, i) => `${X(i)},${Y(v)}`).join(' '), class: 'line' }, root);
  const hair = svg('line', { y1: top, y2: H - bottom, class: 'hair', visibility: 'hidden' }, root);
  const dots = list.map((m, i) => svg('circle', { cx: X(i), cy: Y(vals[i]), r: 4.5, class: m.us > m.them ? 'dot won' : 'dot' }, root));
  const tip = h('div', 'tip', wrap);
  tip.hidden = true;
  let at = -1;
  const show = (i) => {
    dots[at]?.setAttribute('r', 4.5);
    at = i;
    tip.hidden = i < 0;
    hair.setAttribute('visibility', i < 0 ? 'hidden' : 'visible');
    if (i < 0) return;
    const m = list[i];
    dots[i].setAttribute('r', 6.5);
    hair.setAttribute('x1', X(i)); hair.setAttribute('x2', X(i));
    tip.replaceChildren();
    h('b', '', tip, metric(career.metric, m.s));
    h('span', '', tip, `${agentName(m.dev)} · ${mapName(m.map)} ${m.us} : ${m.them}`);
    h('span', '', tip, `${m.s.k} / ${m.s.d} / ${m.s.a} · ${fmtDate(m.date)}`);
    tip.style.left = `${X(i) / W * 100}%`;
    tip.style.transform = `translateX(${i > list.length / 2 ? 'calc(-100% - 12px)' : '12px'})`;
  };
  root.onmousemove = (e) => {
    const b = root.getBoundingClientRect(), x = (e.clientX - b.left) / b.width * W;
    show(Math.max(0, Math.min(list.length - 1, Math.round((x - left) / (W - left - right) * (list.length - 1)))));
  };
  root.onmouseleave = () => show(-1);
  root.onclick = () => at >= 0 && jumpTo(list[at].id, null);
}

function groupTable(box, title, list, keyOf, name) {
  const groups = new Map();
  for (const m of list) (groups.get(keyOf(m)) ?? groups.set(keyOf(m), []).get(keyOf(m))).push(m);
  h('h3', '', box, title);
  const table = h('table', '', box), head = h('tr', '', h('thead', '', table)), body = h('tbody', '', table);
  for (const x of ['', L('Матчі'), L('Перемоги'), 'ACS', 'K/D', 'ADR', 'HS%']) h('th', '', head, x);
  for (const [, g] of [...groups].sort((a, b) => b[1].length - a[1].length)) {
    const row = h('tr', '', body), s = sumStats(g);
    name(g[0], h('td', 'who', row));
    h('td', '', row, String(g.length));
    h('td', '', row, percent(wins(g), g.length));
    for (const key of ['acs', 'kd', 'adr', 'hs']) h('td', '', row, metric(key, s));
  }
}

const momentWeight = (x) => (x.kind === 'multi' ? { 4: 4, 5: 7 }[x.n] ?? 8 : x.n * 2);
function momentsList(box, list) {
  const all = list.flatMap((m) => m.moments.map((x) => ({ ...x, m }))).sort((a, b) => momentWeight(b) - momentWeight(a) || (a.m.date < b.m.date ? 1 : -1));
  if (!all.length) return;
  h('h3', '', box, L('Найкращі моменти'));
  const wrap = h('div', 'moments', box);
  for (const x of all.slice(0, 12)) {
    const b = h('button', '', wrap);
    face(x.m.dev, 'transparent', b);
    h('b', '', b, x.kind === 'clutch' ? L('Клатч 1 на {}', x.n) : x.n >= 5 ? L('Ейс') : L('{} вбивства за раунд', x.n));
    h('small', '', b, `${mapName(x.m.map)} · ${L('Раунд {}', x.r + 1)} · ${fmtDate(x.m.date).split(' ')[0]}`);
    b.onclick = () => jumpTo(x.m.id, x.t - 4);
  }
}

function matchTable(box, list) {
  h('h3', '', box, L('Усі матчі'));
  const table = h('table', 'rounds', box), head = h('tr', '', h('thead', '', table)), body = h('tbody', '', table);
  for (const x of ['', L('Мапа'), L('Рахунок'), L('Ранг'), 'K / D / A', 'ACS', 'K/D', 'ADR', 'HS%', 'KAST']) h('th', '', head, x);
  for (const m of [...list].reverse()) {
    const row = h('tr', m.id === S.data.id ? 'now' : '', body), who = h('td', 'who', row), tier = S.api.tiers?.find((x) => x.tier === m.tier);
    face(m.dev, 'transparent', who);
    h('button', '', who, fmtDate(m.date));
    h('td', '', row, mapName(m.map));
    h('td', tone(m.us - m.them), row, `${m.us} : ${m.them}`);
    const rank = h('td', '', row, tier?.icon ? undefined : '—');
    if (tier?.icon) { const i = h('img', 'rank', rank); i.src = tier.icon; i.alt = i.title = tier.name; }
    h('td', '', row, `${m.s.k} / ${m.s.d} / ${m.s.a}`);
    for (const key of ['acs', 'kd', 'adr', 'hs', 'kast']) h('td', '', row, metric(key, m.s));
    row.onclick = () => jumpTo(m.id, null);
  }
}
