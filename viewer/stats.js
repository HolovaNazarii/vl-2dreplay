'use strict';
// Scoreboard window. Numbers come ready from the converter (`stats` in the replay data).

const signed = (n) => (n > 0 ? `+${n}` : String(n));
const tone = (n) => (n > 0 ? 'good' : n < 0 ? 'bad' : '');
const percent = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');

// [header, explanation, value, number whose sign sets the colour]
const STAT_COLUMNS = [
  ['ACS', 'Середні бойові очки за раунд', (s, n) => Math.round(s.score / n)],
  ['K', 'Вбивства', (s) => s.k],
  ['D', 'Смерті', (s) => s.d],
  ['A', 'Асисти', (s) => s.a],
  ['+/−', 'Вбивства мінус смерті', (s) => signed(s.k - s.d), (s) => s.k - s.d],
  ['K/D', 'Вбивства на одну смерть', (s) => (s.k / Math.max(1, s.d)).toFixed(1), (s) => s.k - s.d],
  ['DDΔ', 'Завдана шкода мінус отримана, за раунд', (s, n) => signed(Math.round((s.dmg - s.taken) / n)), (s, n) => Math.round((s.dmg - s.taken) / n)],
  ['ADR', 'Середня шкода за раунд', (s, n) => (s.dmg / n).toFixed(1)],
  ['HS%', 'Влучання в голову', (s) => percent(s.head, s.hits)],
  ['KAST', 'Раунди з убивством, асистом, виживанням або розміном', (s, n) => percent(s.kast, n)],
  ['FK', 'Перше вбивство раунду', (s) => s.fk],
  ['FD', 'Перша смерть раунду', (s) => s.fd],
  ['MK', 'Раунди з 3 і більше вбивствами', (s) => s.mk],
];

function playersTab(box) {
  const stats = S.data.stats || {}, n = S.data.rounds.length;
  if (!S.data.players.some((p) => stats[p.id])) {
    h('p', 'hint', box, L(S.data.stats
      ? 'У цьому реплеї немає статистики.'
      : S.polling ? 'Програма ще перераховує матчі. Таблиця з\'явиться тут сама.'
      : location.protocol === 'file:' ? 'Цей матч оброблено старою версією. Запусти програму ще раз: вона перерахує його, якщо файл .vrf ще є на ПК.'
      : 'Цей матч оброблено старою версією. Вибери його файл .vrf ще раз, і таблиця з\'явиться.'));
    return;
  }
  const table = h('table', 'players', box), first = firstTeam();
  for (const team of [first, first === 'Blue' ? 'Red' : 'Blue']) {
    const body = h('tbody', '', table);
    body.style.setProperty('--tc', teamColor(team));
    const head = h('tr', '', body), won = S.data.rounds.filter((r) => r.winner === team).length;
    const title = h('th', '', head, `${teamTitle(team)} `);
    h('b', '', title, String(won));
    h('th', '', head, L('Ранг'));
    for (const [name, hint] of STAT_COLUMNS) h('th', '', head, name).title = L(hint);

    const members = S.data.players.filter((p) => p.team === team && stats[p.id]).sort((a, b) => stats[b.id].score - stats[a.id].score);
    for (const p of members) {
      const row = h('tr', p.subject && p.subject === S.me ? 'me' : '', body), s = stats[p.id];
      const who = h('td', 'who', row);
      face(p.dev, teamColor(team), who);
      h('span', '', who, p.label);
      const tag = p.fullNick?.split('#')[1];
      if (tag) h('small', '', who, `#${tag}`);
      const rank = h('td', '', row), tier = S.api.tiers?.find((x) => x.tier === p.tier);
      if (tier?.icon) { const i = h('img', 'rank', rank); i.src = tier.icon; i.alt = i.title = tier.name; } else rank.textContent = '—';
      for (const [, , value, sign] of STAT_COLUMNS) h('td', sign ? tone(sign(s, n)) : '', row, String(value(s, n)));
    }
  }
}

// ---------- who killed whom ----------
function duelsTab(box) {
  const first = firstTeam(), mine = S.data.players.filter((p) => p.team === first), enemy = S.data.players.filter((p) => p.team !== first);
  const kills = (a, b) => S.data.kills.filter((k) => k.killer === a && k.victim === b).length;
  h('p', 'hint', box, L('Скільки разів гравець зліва вбив гравця згори і скільки разів загинув від нього.'));
  const table = h('table', '', box), head = h('tr', '', h('thead', '', table)), body = h('tbody', '', table);
  h('th', '', head);
  for (const e of enemy) { const th = h('th', '', head); face(e.dev, teamColor(e.team), th); h('div', 'cut', th, e.label); }
  h('th', '', head, L('Разом'));
  for (const p of mine) {
    const row = h('tr', p.subject && p.subject === S.me ? 'me' : '', body), who = h('td', 'who', row);
    row.style.setProperty('--tc', teamColor(first));
    face(p.dev, teamColor(p.team), who); h('span', '', who, p.label);
    let k = 0, d = 0;
    for (const e of enemy) {
      const a = kills(p, e), b = kills(e, p);
      k += a; d += b;
      h('td', tone(a - b), row, `${a} : ${b}`);
    }
    h('td', tone(k - d), row, `${k} : ${d}`);
  }
}

// ---------- used abilities ----------
function abilitiesTab(box) {
  const table = h('table', '', box), first = firstTeam(), n = S.data.rounds.length;
  for (const team of [first, first === 'Blue' ? 'Red' : 'Blue']) {
    const body = h('tbody', '', table), head = h('tr', '', body);
    body.style.setProperty('--tc', teamColor(team));
    h('th', '', head, teamTitle(team));
    for (const key of ['C', 'Q', 'E', 'X']) h('th', '', head, key);
    h('th', '', head, L('За раунд')).title = L('Скільки здібностей гравець використовує в середньому за раунд');
    for (const p of S.data.players.filter((x) => x.team === team)) {
      const row = h('tr', p.subject && p.subject === S.me ? 'me' : '', body), who = h('td', 'who', row);
      face(p.dev, teamColor(team), who); h('span', '', who, p.label);
      const used = S.data.casts.filter((c) => c.p === p);
      for (const key of ['C', 'Q', 'E', 'X']) {
        const info = abilityInfo(p.dev, key), cell = h('td', 'used', row);
        cell.title = info.name;
        if (info.icon) h('img', '', cell).src = info.icon;
        h('span', '', cell, String(used.filter((c) => c.key === key).length));
      }
      h('td', '', row, (used.length / n).toFixed(1));
    }
  }
}

// ---------- window ----------
const STAT_TABS = [['Гравці', playersTab], ['Раунди', roundsTab], ['Дуелі', duelsTab], ['Здібності', abilitiesTab], ['Карта', heatTab], ['Прогрес', careerTab]];
let statTab = 0;

function buildStats() {
  const nav = $('statsTabs'), box = $('statsBody');
  nav.innerHTML = box.innerHTML = '';
  STAT_TABS.forEach(([name], i) => {
    h('button', i === statTab ? 'active' : '', nav, L(name)).onclick = () => { statTab = i; buildStats(); };
  });
  STAT_TABS[statTab][1](box);
}

$('statsBtn').onclick = () => {
  if (!S.data) return;
  buildStats();
  $('stats').showModal();
};
$('statsClose').onclick = () => $('stats').close();
$('stats').onclick = (e) => { if (e.target === $('stats')) $('stats').close(); };   // click outside the table
$('stats').onkeydown = (e) => e.stopPropagation();   // keys do not control the replay behind it
