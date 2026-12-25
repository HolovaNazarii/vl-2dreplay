'use strict';
// What happened in each round: money spent, first kill, clutches, multikills.
// `studyRounds` stores it as `facts` on every round; the panels, the card at the end of a round and the "Rounds" tab show it.

const BUYS = { pistol: 'пістолети', eco: 'еко', force: 'форс', full: 'повна' };
const MULTI = 3;   // kills by one player worth mentioning

// Weapons and shields a team starts the round with. Abilities are not counted.
function teamBuy(team, r) {
  const t = (r.buyEnd ?? r.start) + 1, members = S.data.players.filter((p) => p.team === team);
  let value = 0, bank = 0, rifles = 0;
  for (const p of members) {
    const cost = S.api.weapons?.find((w) => w.dir === valueAt(p.state.gun, t))?.cost ?? 0, armor = valueAt(p.state.armor, t, 0);
    value += cost + (armor >= 50 ? 1000 : armor > 0 ? 400 : 0);
    bank += valueAt(p.state.money, t, 0);
    if (cost >= 2000) rifles++;
  }
  const kind = r.i === 0 || r.i === 12 ? 'pistol' : rifles >= members.length * 0.8 ? 'full' : value < members.length * 1500 ? 'eco' : 'force';
  return { value, bank, kind };
}

// The winner was left alone against two or more: { p, n }.
function clutchOf(r, kills) {
  if (!r.winner) return null;
  const end = r.combatEnd ?? roundEnd(r);
  const times = [...kills.map((k) => k.t), ...S.data.players.flatMap((p) => p.revives.filter((t) => t > r.start && t < end))].filter((t) => t <= end).sort((a, b) => a - b);
  let clutch = null;
  for (const t of times) {
    const alive = S.data.players.filter((p) => lifeAt(p, t).alive), own = alive.filter((p) => p.team === r.winner);
    if (own.length > 1) clutch = null;
    else if (own.length === 1 && !clutch) clutch = { p: own[0], n: alive.length - 1 };
  }
  return clutch?.n >= 2 ? clutch : null;
}

function studyRounds() {
  const known = S.api.weapons && S.data.players.some((p) => p.state.gun);
  for (const r of S.data.rounds) {
    const kills = S.data.kills.filter((k) => k.r === r.i && k.killer && k.victim && k.killer.team !== k.victim.team), count = new Map();
    for (const k of kills) count.set(k.killer, (count.get(k.killer) ?? 0) + 1);
    r.facts = {
      buy: known ? { Blue: teamBuy('Blue', r), Red: teamBuy('Red', r) } : null,
      first: kills[0],
      clutch: clutchOf(r, kills),
      multi: [...count].filter(([, n]) => n >= MULTI).sort((a, b) => b[1] - a[1]).map(([p, n]) => ({ p, n })),
    };
  }
}

function buyLines(r) {
  if (!r.facts?.buy) return [];
  const first = firstTeam();
  return [first, first === 'Blue' ? 'Red' : 'Blue'].map((team) => `${teamTitle(team)}: ${L(BUYS[r.facts.buy[team].kind])} · ${r.facts.buy[team].value}`);
}

function playerName(p, parent) {
  h('b', '', parent, p.label).style.color = teamColor(p.team);
}

// ---------- card after a round ----------
function renderRoundCard(t, r) {
  const box = $('roundCard'), shown = !!r.winner && !!r.combatEnd && t >= r.combatEnd;
  put(box, 'hidden', !shown);
  if (!shown) return;
  const sig = [S.data.id, r.i, lang, S.me, r.facts.first?.killer.label, teamColor(r.winner)].join('|');
  if (box._sig === sig) return;
  box._sig = sig;
  box.innerHTML = '';
  const title = h('div', 'title', box), { first, clutch, multi } = r.facts;
  h('b', '', title, teamTitle(r.winner)).style.color = teamColor(r.winner);
  if (RESULTS[r.result]) h('span', '', title, ` · ${L(RESULTS[r.result])}`);
  const line = (text, p, rest) => {
    const row = h('div', '', box, `${text} `);
    playerName(p, row);
    if (rest) { h('span', '', row, ' → '); playerName(rest, row); }
  };
  if (clutch) line(L('Клатч 1 на {}:', clutch.n), clutch.p);
  for (const m of multi) line(L('Вбивств — {}:', m.n), m.p);
  if (first) line(L('Перше вбивство:'), first.killer, first.victim);
}

// ---------- tab in the statistics window ----------
function roundsTab(box) {
  const first = firstTeam(), teams = [first, first === 'Blue' ? 'Red' : 'Blue'];
  h('p', 'hint', box, L('Натисни на раунд, щоб відкрити його. Числа — вартість зброї та щитів команди на старті.'));
  const table = h('table', 'rounds', box), head = h('tr', '', h('thead', '', table)), body = h('tbody', '', table);
  h('th', '', head, '№');
  h('th', '', head, L('Рахунок'));
  h('th', 'left', head, L('Переміг'));
  for (const team of teams) h('th', '', head, teamTitle(team)).style.color = teamColor(team);
  h('th', 'left', head, L('Перше вбивство'));
  h('th', 'left', head, L('Особливе'));
  const score = { Blue: 0, Red: 0 };
  for (const r of S.data.rounds) {
    if (r.winner) score[r.winner]++;
    const row = h('tr', r.i === S.ri ? 'now' : '', body), { buy, first: kill, clutch, multi } = r.facts;
    const go = h('button', '', h('td', '', row), String(r.i + 1));
    go.title = L('До початку раунду');
    row.onclick = () => { gotoRound(r.i); seek(r.buyEnd ?? r.start); $('stats').close(); };
    h('td', '', row, teams.map((x) => score[x]).join(' : '));
    const won = h('td', 'left', row);
    if (r.winner) h('b', '', won, teamTitle(r.winner)).style.color = teamColor(r.winner);
    if (RESULTS[r.result]) h('small', '', won, L(RESULTS[r.result]));
    for (const team of teams) {
      const cell = h('td', '', row, buy ? String(buy[team].value) : '—');
      if (buy) h('small', '', cell, L(BUYS[buy[team].kind]));
    }
    const fk = h('td', 'left', row);
    if (kill) { playerName(kill.killer, fk); h('span', '', fk, ' → '); playerName(kill.victim, fk); }
    const note = h('td', 'left', row);
    const tag = (text, p) => { const el = h('div', '', note, `${text} `); playerName(p, el); };
    if (clutch) tag(L('Клатч 1 на {}:', clutch.n), clutch.p);
    for (const m of multi) tag(L('Вбивств — {}:', m.n), m.p);
  }
}
