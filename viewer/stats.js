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

function buildStats() {
  const box = $('statsBody'), stats = S.data.stats || {}, n = S.data.rounds.length;
  box.innerHTML = '';
  if (!S.data.players.some((p) => stats[p.id])) {
    h('p', 'hint', box, S.data.stats
      ? 'У цьому реплеї немає статистики.'
      : S.polling ? 'Програма ще перераховує матчі. Таблиця з\'явиться тут сама.'
      : location.protocol === 'file:' ? 'Цей матч оброблено старою версією. Запусти програму ще раз: вона перерахує його, якщо файл .vrf ще є на ПК.'
      : 'Цей матч оброблено старою версією. Вибери його файл .vrf ще раз, і таблиця з\'явиться.');
    return;
  }
  const table = h('table', '', box), first = firstTeam();
  for (const team of [first, first === 'Blue' ? 'Red' : 'Blue']) {
    const body = h('tbody', '', table);
    body.style.setProperty('--tc', teamColor(team));
    const head = h('tr', '', body), won = S.data.rounds.filter((r) => r.winner === team).length;
    const title = h('th', '', head, team === meTeam() ? 'Моя команда ' : meTeam() ? 'Суперники ' : team === 'Blue' ? 'Сині ' : 'Помаранчеві ');
    h('b', '', title, String(won));
    h('th', '', head, 'Ранг');
    for (const [name, hint] of STAT_COLUMNS) h('th', '', head, name).title = hint;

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

$('statsBtn').onclick = () => {
  if (!S.data) return;
  buildStats();
  $('stats').showModal();
};
$('statsClose').onclick = () => $('stats').close();
$('stats').onclick = (e) => { if (e.target === $('stats')) $('stats').close(); };   // click outside the table
$('stats').onkeydown = (e) => e.stopPropagation();   // keys do not control the replay behind it
