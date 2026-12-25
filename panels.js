'use strict';
// Everything around the map: team panels, kill feed, round strip, marks on the seek bar, nicknames.
// Shares globals (S, $, teamColor, ...) with viewer.js.

// ---------- nicknames ----------
// Replays only contain account ids (PUUID). Nicknames come from data/names.js (found by the converter through
// the Riot Client, "Name#TAG"); one typed in by hand wins and is remembered for every replay.
let foundNames = {};
window.vrfNames = (names) => { foundNames = names; buildPanels(); };

function nicknames() {
  try { return JSON.parse(store('vrf.names') || '{}'); } catch { return {}; }
}

function namePlayers() {
  const names = nicknames();
  for (const p of S.data.players) {
    const agent = agentName(p.dev), full = names[p.subject] || foundNames[p.subject], nick = full?.split('#')[0];
    p.fullNick = full;
    p.label = nick || agent;                      // panels
    p.name = nick ? `${nick} (${agent})` : agent; // map tooltips
  }
}

function editNick(p) {
  const names = nicknames();
  const nick = prompt(L("Нік гравця ({}). Запам'ятається для всіх реплеїв:", agentName(p.dev)), names[p.subject] || foundNames[p.subject] || '');
  if (nick === null) return;
  if (nick.trim() && nick.trim() !== foundNames[p.subject]) names[p.subject] = nick.trim(); else delete names[p.subject];
  store('vrf.names', JSON.stringify(names));
  buildPanels();
}

// ---------- helpers ----------
function h(tag, cls, parent, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  parent?.appendChild(el);
  return el;
}

// Writes only real changes, so panels can be refreshed every frame.
function put(el, key, value) {
  const cache = (el._put ??= {});
  if (cache[key] === value) return;
  cache[key] = value;
  if (key.startsWith('--') || key === 'opacity') el.style.setProperty(key, value); else el[key] = value;
}

function face(dev, color, parent) {
  const img = h('img', 'face', parent);
  img.alt = img.title = agentName(dev);
  img.style.borderColor = color;
  const src = agentInfo(dev)?.displayIconSmall;
  if (src) img.src = src;
  return img;
}

// Value of a [t, v, t, v, ...] series at time t.
function valueAt(series, t, fallback) {
  if (!series || !series.length || series[0] > t) return fallback;
  let lo = 0, hi = series.length / 2 - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (series[mid * 2] <= t) lo = mid; else hi = mid - 1; }
  return series[lo * 2 + 1];
}

function blindAt(p, t) {
  let best = null;
  for (const b of p.blinds) if (b.t <= t && b.end > t && (!best || b.end > best.end)) best = b;
  return best;
}

function firstTeam() { return meTeam() || 'Blue'; }

function teamTitle(team) {
  return L(team === meTeam() ? 'Моя команда' : meTeam() ? 'Суперники' : team === 'Blue' ? 'Сині' : 'Помаранчеві');
}

// ---------- team panels ----------
function buildPanels() {
  if (!S.data) return;
  namePlayers();
  const first = firstTeam();
  const second = first === 'Blue' ? 'Red' : 'Blue';
  const top = S.data.players.filter((p) => p.team !== second), bottom = S.data.players.filter((p) => p.team === second);
  S.data.order = [...top, ...bottom];   // keys 1–0
  buildTeam($('teamTop'), first, top);
  buildTeam($('teamBottom'), second, bottom);
  studyRounds();
  buildRoundButtons();
  S.panelSig = '';
}

function buildTeam(box, team, members) {
  box.innerHTML = '';
  box.style.setProperty('--tc', teamColor(team));
  const head = h('div', 'team-head', box);
  h('span', '', head, teamTitle(team));
  box._side = h('small', '', head);
  box._score = h('b', '', head);
  box._team = team;

  for (const p of members) {
    const root = h('div', 'player', box);
    root.onclick = () => {
      S.me = p.subject && p.subject === S.me ? null : p.subject;
      store('vrf.me', S.me);
      buildPanels();
    };
    const gear = h('div', 'gear', root), pill = h('div', 'pill', root);
    const el = { root, pill, abils: {} };
    el.spike = h('span', 'spike', gear, '◆');
    el.spike.title = L('Несе спайк');
    for (const key of ['C', 'Q', 'E', 'X']) {
      const ab = abilityInfo(p.dev, key);
      const a = h('span', 'abil', gear);
      if (ab.icon) { const i = h('img', '', a); i.src = ab.icon; i.alt = key; } else h('span', '', a, key);
      el.abils[key] = { root: a, n: h('i', '', a), info: ab };
    }
    el.gun = h('img', 'gun', gear);
    el.shield = h('span', 'shield', gear);
    el.armor = h('span', 'armor', gear);
    el.hp = h('span', 'hp', gear);
    el.hp.title = 'HP';
    el.armor.title = el.shield.title = L('Щит');
    face(p.dev, teamColor(team), pill);
    h('span', 'nick', pill, p.label);
    const cam = h('button', 'edit cam', pill, '◎');
    cam.title = `${L('Стежити камерою')} (${(S.data.order.indexOf(p) + 1) % 10})`;
    cam.onclick = (e) => { e.stopPropagation(); cam.blur(); follow(p); };
    const edit = h('button', 'edit', pill, '✎');
    edit.title = L('Вписати нік');
    edit.onclick = (e) => { e.stopPropagation(); editNick(p); };
    el.blind = h('span', 'blind', pill);
    el.money = h('span', 'money', pill);
    p.el = el;
  }
}

function gunIcon(p, gun) {
  if (gun?.startsWith('@')) return abilityInfo(p.dev, abilityKey(p.dev, gun.slice(1)));
  return S.api.weapons?.find((w) => w.dir === gun);
}

function healthAt(p, t) { return valueAt(p.state.hp, t, 100); }

function updatePlayer(p, t, stats, carrier) {
  const el = p.el, st = p.state, alive = lifeAt(p, t).alive;
  const hp = alive ? healthAt(p, t) : 0, armor = alive ? valueAt(st.armor, t, 0) : 0;
  put(el.root, 'className', 'player' + (p.subject && p.subject === S.me ? ' me' : '') + (alive ? '' : ' dead') + (S.follow === p ? ' followed' : ''));
  put(el.root, 'title', `${p.fullNick || p.label} · ${agentName(p.dev)} · HP ${hp} · ${L('щит')} ${armor} · K/D ${stats.k}/${stats.d}\n${L('Клікни, щоб позначити «це я»')}`);
  put(el.pill, '--hp', `${Math.min(100, hp)}%`);
  put(el.money, 'textContent', String(valueAt(st.money, t, '')));
  put(el.spike, 'hidden', carrier !== p);
  put(el.hp, 'textContent', String(hp));
  put(el.armor, 'textContent', armor ? String(armor) : '');
  put(el.shield, 'hidden', !armor);
  put(el.shield, '--a', `${Math.min(100, armor * 2)}%`);

  const gun = gunIcon(p, valueAt(st.gun, t));
  put(el.gun, 'src', gun?.icon || 'data:,');
  put(el.gun, 'title', gun?.name || '');
  put(el.gun, 'hidden', !gun);

  // Like grenades in CS: only what the player can still use.
  for (const key of ['C', 'Q', 'E', 'X']) {
    const a = el.abils[key];
    const left = key === 'X' ? Number(valueAt(st.ult, t, 0) >= p.ultCost) : valueAt(p.charges[key], t);
    put(a.root, 'hidden', left === 0);
    put(a.root, 'className', `abil${left === undefined ? ' unknown' : key === 'X' ? ' ready' : ''}`);
    put(a.root, 'title', `${a.info.name} (${key})${left === undefined ? ` · ${L('кількість невідома')}` : ''}`);
    put(a.n, 'textContent', left > 1 ? String(left) : '');
  }

  const b = alive ? blindAt(p, t) : null;
  put(el.blind, 'hidden', !b);
  if (b) {
    put(el.blind, 'className', `blind ${b.kind}`);
    put(el.blind, 'title', L(b.kind === 'near' ? 'Обмежений зір' : 'Засліплений'));
    put(el.blind, 'textContent', (b.end - t).toFixed(1));
  }
}

function renderPanels() {
  const t = S.t, r = round();
  const [phase, left] = clockAt(t);
  put($('clock'), 'innerHTML', `${phase === 'Раунд' ? '' : L(phase)} <b>${phase === 'Кінець раунду' || left === 0 && phase !== 'Раунд' ? '' : mmss(left)}</b>`);

  const score = { Blue: 0, Red: 0 };
  for (const rd of S.data.rounds) {
    if (rd.winner && (rd.i < r.i || (rd.i === r.i && rd.combatEnd && t >= rd.combatEnd))) score[rd.winner]++;
  }
  for (const box of [$('teamTop'), $('teamBottom')]) {
    put(box._score, 'textContent', String(score[box._team]));
    const buy = t >= (r.buyEnd ?? r.start) && r.facts?.buy?.[box._team];
    put(box._side, 'textContent', [r.attacker && L(r.attacker === box._team ? 'Атака' : 'Захист'), buy && L(BUYS[buy.kind])].filter(Boolean).join(' · '));
    put(box._side, 'title', buy ? `${L('Зброя та щити: {}', buy.value)}\n${L('Залишок грошей: {}', buy.bank)}` : '');
  }
  put($('followBtn'), 'hidden', !S.follow);
  if (S.follow) put($('followBtn'), 'textContent', `${L('Камера: {}', S.follow.label)} ✕`);
  renderRoundCard(t, r);

  const stats = new Map(S.data.players.map((p) => [p, { k: 0, d: 0 }]));
  for (const kl of S.data.kills) {
    if (kl.t > t) break;
    if (kl.killer && kl.killer !== kl.victim) stats.get(kl.killer).k++;
    if (kl.victim) stats.get(kl.victim).d++;
  }
  const { carrier } = spikeState(t);
  for (const p of S.data.players) updatePlayer(p, t, stats.get(p), carrier);

  renderKillfeed(t, r);
}

// ---------- kill feed ----------
function renderKillfeed(t, r) {
  const kills = S.data.kills.filter((k) => k.r === r.i && k.t <= t).reverse();   // newest on top
  const sig = `${S.data.id}|${r.i}|` + kills.map((k) => (t - k.t < 6 ? 1 : 0)).join('');
  if (sig === S.panelSig) return;
  S.panelSig = sig;
  const box = $('killfeed');
  box.innerHTML = '';
  for (const k of kills) {
    const row = h('button', 'kill' + (t - k.t < 6 ? ' fresh' : ''), box);
    row.title = `${k.w}${k.hs ? ` · ${L('у голову')}` : ''} · ${L('перейти до моменту')}`;
    const who = (p) => { if (p) h('span', '', row, p.label).style.color = teamColor(p.team); };
    who(k.killer);
    const gun = S.api.weapons?.find((w) => w.name === k.w);
    if (gun) { const i = h('img', 'gunicon', row); i.src = gun.icon; i.alt = k.w; } else h('span', '', row, k.w);
    if (k.hs) h('span', 'hs', row);
    who(k.victim);
    row.onclick = () => seek(k.t - 3);
  }
}

// ---------- rounds ----------
const RESULTS = { elimination: 'усіх убито', defuse: 'спайк знешкоджено', detonate: 'спайк вибухнув', time_expired: 'час вийшов' };

function buildRoundButtons() {
  const box = $('rounds');
  box.innerHTML = '';
  S.data.rounds.forEach((r, i) => {
    if (i === 12 || (i >= 24 && i % 2 === 0)) h('span', 'half', box, '⇆').title = L('Зміна сторін');
    const b = h('button', '', box, String(i + 1));
    b.style.setProperty('--c', r.winner ? teamColor(r.winner) : '#8b95a3');
    b.title = [L('Раунд {}', i + 1) + (RESULTS[r.result] ? `: ${L(RESULTS[r.result])}` : ''), ...buyLines(r)].join('\n');
    for (const box of ['teamTop', 'teamBottom']) {   // how much each team has bought
      const buy = r.facts?.buy?.[$(box)._team];
      if (!buy) continue;
      const bar = h('i', '', b);
      bar.style.setProperty('--w', `${Math.min(100, buy.value / 200)}%`);
      bar.style.setProperty('--tc', teamColor($(box)._team));
    }
    b.onclick = () => gotoRound(i);
  });
  markRound();
}

// Highlights the current round and puts its phases, kills and spike events on the seek bar.
function markRound() {
  [...$('rounds').querySelectorAll('button')].forEach((b, i) => b.classList.toggle('active', i === S.ri));
  const r = round(), box = $('marks');
  const span = Math.max(0.001, roundEnd(r) - r.start);
  box.innerHTML = '';
  const mark = (t, text, color, title) => {
    const m = h('button', '', box, text);
    m.style.left = `${((t - r.start) / span) * 100}%`;
    m.style.setProperty('--c', color);
    m.title = title;
    m.onclick = () => seek(t - 3);
  };
  // buy phase, then the moment the barriers drop
  const buy = r.buyEnd ? ((r.buyEnd - r.start) / span) * 100 : 0;
  $('seek').style.setProperty('--buy', `${buy}%`);
  if (buy) {
    const phase = (cls, from, text, t) => {
      const b = h('button', cls, box, text);
      b.style.left = `${from}%`;
      b.onclick = () => seek(t);
      return b;
    };
    phase('phase', 0, L('Закупівля'), r.start).title = L('До початку закупівлі');
    phase('phase go', buy, L('Старт'), r.buyEnd).title = L('До початку раунду');
  }
  for (const k of S.data.kills) {
    if (k.r === r.i) mark(k.t, '✕', teamColor(k.victim?.team), `${k.killer?.label ?? '—'} → ${k.victim?.label ?? '?'}`);
  }
  for (const e of S.data.spike) {
    if (e.r !== r.i) continue;
    if (e.type === 'plant') mark(e.t, '◆', '#ff5252', L('Спайк встановлено'));
    if (e.type === 'defuse') mark(e.t, '⛨', '#fff', L('Спайк знешкоджено'));
  }
}
